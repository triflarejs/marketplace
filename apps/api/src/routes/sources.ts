import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Router } from 'express';
import {
  isAdmin,
  isExtensionOwner as isExtensionOwnerRow,
  isOrganizationOwner,
  requireAdmin,
} from '../auth.ts';
import { audit } from '../audit.ts';
import { fieldErrors, notFound } from '../errors.ts';
import { isHeld } from '../moderation.ts';
import { isValidExtensionId, isValidNamespace, maxVersionBySemver } from '../util.ts';
import { sourcePathFor } from '../sources.ts';
import { diffSourceFiles } from '../source-diff.ts';
import { readSourceArchiveFiles } from '../source-files.ts';
import { requireObjectBody } from './shared.ts';

const STATUSES = new Set(['pending', 'reviewed', 'flagged']);
const REVIEW_STATUSES = new Set(['reviewed', 'flagged']);
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const NOTE_MAX = 2000;

function serializeReview(row) {
  return {
    digest: row.SourceDigest,
    status: row.Status,
    note: row.Note || '',
    reviewedBy: row.ReviewedByNamespace ?? null,
    reviewedAt: row.ReviewedAt.toISOString(),
  };
}

export function makeSourcesRouter({ db, config }: any) {
  const router = Router();

  async function canReadPrivate(req, namespace, id) {
    if (!req.auth) return false;
    if (isAdmin(req.auth)) return true;
    const user = req.auth.user;
    if (user.Namespace === namespace) return true;
    if (await isExtensionOwnerRow(db, user, namespace, id)) return true;
    return isOrganizationOwner(db, user, namespace);
  }

  async function resolveVersion(namespace, id, version) {
    if (version === 'latest') {
      const rows = await db.Versions.findMany({
        where: {
          Namespace: namespace,
          ExtensionId: id,
          Status: { in: ['published', 'deprecated'] },
        },
      });
      if (rows.length === 0) return null;
      const published = rows.filter((row) => row.Status === 'published');
      const pool = published.length > 0 ? published : rows;
      const ceiling = maxVersionBySemver(pool.map((row) => row.Version));
      return pool.find((row) => row.Version === ceiling) ?? null;
    }
    const direct = await db.Versions.findFirst({
      where: { Namespace: namespace, ExtensionId: id, Version: version },
    });
    if (direct) return direct;
    if (!/^[a-zA-Z0-9-]{1,30}$/.test(version)) return null;
    const tag = await db.DistTags.findFirst({
      where: { Namespace: namespace, ExtensionId: id, Tag: version },
      select: { Version: true },
    });
    if (!tag) return null;
    return db.Versions.findFirst({
      where: { Namespace: namespace, ExtensionId: id, Version: tag.Version },
    });
  }

  async function loadReadableVersion(req, namespace, id, version) {
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    const row = await resolveVersion(namespace, id, version);
    if (!row || !row.SourceDigest || !row.SourcePath) throw notFound('Source is unavailable.');
    const privileged = await canReadPrivate(req, namespace, id);
    if (!privileged) {
      if (await isHeld(db, namespace, id)) throw notFound();
      if (row.Status !== 'published' && row.Status !== 'deprecated') throw notFound();
      if (!row.PublicSource) throw notFound('The author has not made this source public.');
    }
    return row;
  }

  async function loadArchive(row) {
    const abs = sourcePathFor(config.dataDir, row.SourceDigest);
    if (!existsSync(abs)) throw notFound('Source is missing.');
    const buffer = await readFile(abs);
    return readSourceArchiveFiles(buffer);
  }

  async function reviewForDigest(digest) {
    const row = await db.SourceReviews.findUnique({ where: { SourceDigest: digest } });
    return row ? serializeReview(row) : null;
  }

  // Public file list for a version whose author opted in with publicSource.
  router.get('/@:namespace/:id/versions/:version/source/files', async (req, res) => {
    const row = await loadReadableVersion(
      req,
      req.params.namespace,
      req.params.id,
      req.params.version,
    );
    const files = await loadArchive(row);
    res.json({
      digest: row.SourceDigest,
      publicSource: Boolean(row.PublicSource),
      review: await reviewForDigest(row.SourceDigest),
      files: files.map((file) => ({
        path: file.path,
        size: file.size,
        sha256: file.sha256,
        binary: file.binary,
      })),
    });
  });

  router.get('/@:namespace/:id/versions/:version/source/file', async (req, res) => {
    const row = await loadReadableVersion(
      req,
      req.params.namespace,
      req.params.id,
      req.params.version,
    );
    const requested = req.query.path;
    if (typeof requested !== 'string' || requested.length === 0 || requested.length > 512) {
      throw fieldErrors([{ field: 'path', message: 'A file path is required.' }]);
    }
    // The archive reader already strips unsafe paths; an exact lookup means a
    // traversal string simply matches nothing.
    const files = await loadArchive(row);
    const file = files.find((entry) => entry.path === requested);
    if (!file) throw notFound('No such file in this source archive.');
    res.json({
      digest: row.SourceDigest,
      review: await reviewForDigest(row.SourceDigest),
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      binary: file.binary,
      text: file.text,
      truncated: file.truncated,
    });
  });

  router.get('/@:namespace/:id/versions/:from/diff/:to', async (req, res) => {
    const fromRow = await loadReadableVersion(
      req,
      req.params.namespace,
      req.params.id,
      req.params.from,
    );
    const toRow = await loadReadableVersion(
      req,
      req.params.namespace,
      req.params.id,
      req.params.to,
    );
    const [left, right] = await Promise.all([loadArchive(fromRow), loadArchive(toRow)]);
    const files = diffSourceFiles(left, right);
    res.json({
      from: fromRow.Version,
      to: toRow.Version,
      tooLarge: files.some((file) => file.tooLarge),
      files,
    });
  });

  router.get('/admin/source-reviews', requireAdmin, async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    if (!STATUSES.has(status)) {
      throw fieldErrors([
        { field: 'status', message: `Must be one of: ${[...STATUSES].join(', ')}.` },
      ]);
    }
    if (status === 'pending') {
      const rows = await db.$queryRaw`
        SELECT vv.digest, vv.namespace, vv."extensionId", vv.version, vv.size, vv.created_at
        FROM (
          SELECT DISTINCT ON (v."SourceDigest")
            v."SourceDigest" AS digest, v."Namespace" AS namespace,
            v."ExtensionId" AS "extensionId", v."Version" AS version,
            v."SourceSize" AS size, v."CreatedAt" AS created_at
          FROM "Versions" v
          WHERE v."SourceDigest" IS NOT NULL
            AND v."Status" IN ('published', 'deprecated')
            AND NOT EXISTS (
              SELECT 1 FROM "SourceReviews" r WHERE r."SourceDigest" = v."SourceDigest"
            )
          ORDER BY v."SourceDigest", v."CreatedAt" DESC
        ) vv
        ORDER BY vv.created_at DESC
        LIMIT 100
      `;
      res.json({
        data: rows.map((row) => ({
          digest: row.digest,
          status: 'pending',
          note: '',
          reviewedBy: null,
          reviewedAt: null,
          namespace: row.namespace,
          extensionId: row.extensionId,
          version: row.version,
          size: Number(row.size ?? 0),
        })),
      });
      return;
    }
    const reviews = await db.SourceReviews.findMany({
      where: { Status: status },
      orderBy: { ReviewedAt: 'desc' },
      take: 100,
    });
    const digests = reviews.map((row) => row.SourceDigest);
    const versions = digests.length
      ? await db.Versions.findMany({
          where: { SourceDigest: { in: digests } },
          orderBy: { CreatedAt: 'desc' },
          select: {
            SourceDigest: true,
            Namespace: true,
            ExtensionId: true,
            Version: true,
            CreatedAt: true,
          },
        })
      : [];
    const example = new Map();
    for (const row of versions) {
      if (!example.has(row.SourceDigest)) example.set(row.SourceDigest, row);
    }
    res.json({
      data: reviews.map((row) => {
        const version = example.get(row.SourceDigest);
        return {
          ...serializeReview(row),
          namespace: version?.Namespace ?? null,
          extensionId: version?.ExtensionId ?? null,
          version: version?.Version ?? null,
        };
      }),
    });
  });

  router.post('/admin/source-reviews/:digest', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const { digest } = req.params;
    if (!DIGEST_PATTERN.test(digest)) throw notFound();
    const status = req.body.status;
    if (typeof status !== 'string' || !REVIEW_STATUSES.has(status)) {
      throw fieldErrors([{ field: 'status', message: 'Must be reviewed or flagged.' }]);
    }
    const note = req.body.note ?? '';
    if (typeof note !== 'string' || note.length > NOTE_MAX) {
      throw fieldErrors([
        { field: 'note', message: `Must be a string of at most ${NOTE_MAX} characters.` },
      ]);
    }
    const known = await db.Versions.findFirst({
      where: { SourceDigest: digest },
      select: { Id: true },
    });
    if (!known) throw notFound('No version uses that source digest.');
    const row = await db.$transaction(async (tx) => {
      const saved = await tx.SourceReviews.upsert({
        where: { SourceDigest: digest },
        create: {
          SourceDigest: digest,
          Status: status,
          Note: note.trim(),
          ReviewedBy: req.auth.user.Id,
          ReviewedByNamespace: req.auth.user.Namespace,
          ReviewedAt: new Date(),
        },
        update: {
          Status: status,
          Note: note.trim(),
          ReviewedBy: req.auth.user.Id,
          ReviewedByNamespace: req.auth.user.Namespace,
          ReviewedAt: new Date(),
        },
      });
      await audit(
        tx,
        req.auth.user,
        'source.review',
        { namespace: '' },
        { digest, status, note: saved.Note },
      );
      return saved;
    });
    res.json(serializeReview(row));
  });

  return router;
}
