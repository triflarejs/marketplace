import { Router } from 'express';
import {
  isExtensionOwner as isExtensionOwnerRow,
  isOrganizationOwner,
  requireAdmin,
  requireAuth,
} from '../auth.ts';
import { audit } from '../audit.ts';
import { fieldErrors, forbidden, notFound } from '../errors.ts';
import { decodeCursor, keysetPage, pageToken, parseDir, parseLimit } from '../pagination.ts';
import { profileImageUrl } from '../serialize.ts';
import { isHeld } from '../moderation.ts';
import { redirectFor } from '../transfer.ts';
import { isValidExtensionId, isValidNamespace } from '../util.ts';
import { requireObjectBody } from './shared.ts';

const BODY_MAX = 2000;

function ratingSummary(row) {
  const count = Number(row?.RatingCount ?? 0);
  const sum = Number(row?.RatingSum ?? 0);
  return { average: count > 0 ? Math.round((sum / count) * 100) / 100 : null, count };
}

function reviewToObject(row, config, { includeHidden = false } = {}) {
  const out: any = {
    id: String(row.Id),
    extension: {
      namespace: row.Extensions?.Namespace ?? null,
      id: row.Extensions?.ExtensionId ?? null,
    },
    author: {
      namespace: row.Users.Namespace,
      displayName: row.Users.DisplayName,
      verified: Boolean(row.Users.VerifiedAt),
      avatarUrl: profileImageUrl(row.Users, 'avatar', config),
    },
    rating: row.Rating,
    body: row.Body,
    createdAt: row.CreatedAt.toISOString(),
    updatedAt: row.UpdatedAt.toISOString(),
  };
  if (includeHidden) {
    out.hidden = row.HiddenAt !== null;
    if (row.HiddenAt) {
      out.hiddenAt = row.HiddenAt.toISOString();
      out.hiddenBy = row.HiddenByNamespace ?? null;
    }
  }
  return out;
}

async function recomputeRating(tx, extensionId) {
  const agg = await tx.Reviews.aggregate({
    where: { ExtensionId: extensionId, HiddenAt: null },
    _sum: { Rating: true },
    _count: { _all: true },
  });
  await tx.Extensions.update({
    where: { Id: extensionId },
    data: { RatingSum: agg._sum.Rating ?? 0, RatingCount: agg._count._all },
  });
}

function parseReviewBody(body) {
  const errors: any[] = [];
  if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
    errors.push({ field: 'rating', message: 'Must be an integer from 1 to 5.' });
  }
  if (body.body !== undefined && typeof body.body !== 'string') {
    errors.push({ field: 'body', message: 'Must be a string.' });
  } else if (typeof body.body === 'string' && body.body.trim().length > BODY_MAX) {
    errors.push({ field: 'body', message: `Must be at most ${BODY_MAX} characters.` });
  }
  if (errors.length) throw fieldErrors(errors);
  return { rating: body.rating, body: typeof body.body === 'string' ? body.body.trim() : '' };
}

export function makeReviewsRouter({ db, config, rateLimiter, termsGate }: any) {
  const router = Router();

  async function loadExtension(namespace, id) {
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    let address = { namespace, id };
    const moved = await redirectFor(db, namespace, id);
    if (
      moved &&
      !(await db.Extensions.findUnique({
        where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
      }))
    ) {
      address = { namespace: moved.namespace, id: moved.id };
    }
    const ext = await db.Extensions.findUnique({
      where: {
        Namespace_ExtensionId: { Namespace: address.namespace, ExtensionId: address.id },
      },
    });
    if (!ext) throw notFound('No such extension.');
    return { ext, namespace: address.namespace, id: address.id };
  }

  async function requireReviewable(namespace, id) {
    const loaded = await loadExtension(namespace, id);
    if (await isHeld(db, loaded.namespace, loaded.id)) throw notFound('No such extension.');
    const published = await db.Versions.findFirst({
      where: {
        Namespace: loaded.namespace,
        ExtensionId: loaded.id,
        Status: { in: ['published', 'deprecated'] },
      },
      select: { Id: true },
    });
    if (!published) throw notFound('No such extension.');
    return loaded;
  }

  async function isOwner(user, namespace, id) {
    if (user.Namespace === namespace) return true;
    if (await isExtensionOwnerRow(db, user, namespace, id)) return true;
    return isOrganizationOwner(db, user, namespace);
  }

  router.get('/@:namespace/:id/reviews', async (req, res) => {
    const { ext, namespace, id } = await loadExtension(req.params.namespace, req.params.id);
    const limit = parseLimit(config, req.query.limit);
    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const where: any = { ExtensionId: ext.Id, HiddenAt: null };
    if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
    const rows = await db.Reviews.findMany({
      where,
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
      include: { Users: true, Extensions: true },
    });
    let viewerReview = null;
    if (req.auth) {
      const mine = await db.Reviews.findUnique({
        where: { ExtensionId_UserId: { ExtensionId: ext.Id, UserId: req.auth.user.Id } },
        include: { Users: true, Extensions: true },
      });
      if (mine) {
        viewerReview = { ...reviewToObject(mine, config, { includeHidden: true }), mine: true };
      }
    }
    res.json(
      keysetPage(req, rows, {
        limit,
        back,
        cursor,
        serialize: (row) => reviewToObject(row, config),
        keyOf: (row) => ({ i: Number(row.Id) }),
        extra: {
          extension: { namespace, id },
          summary: ratingSummary(ext),
          viewerReview,
        },
      }),
    );
  });

  async function handleWrite(req, res) {
    requireObjectBody(req);
    const { rating, body } = parseReviewBody(req.body);
    const { ext, namespace, id } = await requireReviewable(req.params.namespace, req.params.id);
    if (await isOwner(req.auth.user, namespace, id)) {
      throw forbidden('Owners cannot review their own extension.');
    }
    // One window per account, shared with reports: reviews are public text and
    // the same per-account ceiling keeps one account from flooding a page.
    await rateLimiter.reportCheck(`review:${req.auth.user.Namespace}`)(res);
    const result = await db.$transaction(async (tx) => {
      const existing = await tx.Reviews.findUnique({
        where: { ExtensionId_UserId: { ExtensionId: ext.Id, UserId: req.auth.user.Id } },
      });
      // A hidden review stays hidden when its author edits it; a moderator
      // hid that content and an edit is not a way to publish it again.
      const row = existing
        ? await tx.Reviews.update({
            where: { Id: existing.Id },
            data: { Rating: rating, Body: body, UpdatedAt: new Date() },
            include: { Users: true, Extensions: true },
          })
        : await tx.Reviews.create({
            data: {
              ExtensionId: ext.Id,
              UserId: req.auth.user.Id,
              Rating: rating,
              Body: body,
            },
            include: { Users: true, Extensions: true },
          });
      await recomputeRating(tx, ext.Id);
      return { row, existed: Boolean(existing) };
    });
    const payload = { ...reviewToObject(result.row, config, { includeHidden: true }), mine: true };
    res.status(result.existed ? 200 : 201).json(payload);
  }

  router.post('/@:namespace/:id/reviews', requireAuth, termsGate, handleWrite);
  router.patch('/@:namespace/:id/reviews/mine', requireAuth, termsGate, handleWrite);

  router.delete('/@:namespace/:id/reviews/mine', requireAuth, termsGate, async (req, res) => {
    const { ext } = await loadExtension(req.params.namespace, req.params.id);
    const existing = await db.Reviews.findUnique({
      where: { ExtensionId_UserId: { ExtensionId: ext.Id, UserId: req.auth.user.Id } },
      select: { Id: true },
    });
    if (!existing) throw notFound('You have not reviewed this extension.');
    await db.$transaction(async (tx) => {
      await tx.Reviews.delete({ where: { Id: existing.Id } });
      await recomputeRating(tx, ext.Id);
    });
    res.status(204).end();
  });

  router.get('/admin/reviews', requireAdmin, async (req, res) => {
    const limit = parseLimit(config, req.query.limit);
    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const where: any = {};
    if (req.query.hidden === 'true') where.HiddenAt = { not: null };
    else if (req.query.hidden === 'false') where.HiddenAt = null;
    if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
    const rows = await db.Reviews.findMany({
      where,
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
      include: { Users: true, Extensions: true },
    });
    res.json(
      keysetPage(req, rows, {
        limit,
        back,
        cursor,
        serialize: (row) => reviewToObject(row, config, { includeHidden: true }),
        keyOf: (row) => ({ i: Number(row.Id) }),
      }),
    );
  });

  router.patch('/admin/reviews/:id', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    const hidden = req.body.hidden;
    if (typeof hidden !== 'boolean') {
      throw fieldErrors([{ field: 'hidden', message: 'Must be true or false.' }]);
    }
    const existing = await db.Reviews.findUnique({
      where: { Id: id },
      include: { Extensions: true },
    });
    if (!existing) throw notFound();
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.Reviews.update({
        where: { Id: id },
        data: hidden
          ? {
              HiddenAt: new Date(),
              HiddenBy: req.auth.user.Id,
              HiddenByNamespace: req.auth.user.Namespace,
            }
          : { HiddenAt: null, HiddenBy: null, HiddenByNamespace: null },
        include: { Users: true, Extensions: true },
      });
      await recomputeRating(tx, row.ExtensionId);
      await audit(
        tx,
        req.auth.user,
        hidden ? 'review.hide' : 'review.unhide',
        { namespace: row.Extensions.Namespace, id: row.Extensions.ExtensionId },
        { reviewId: String(row.Id) },
      );
      return row;
    });
    res.json(reviewToObject(updated, config, { includeHidden: true }));
  });

  return router;
}
