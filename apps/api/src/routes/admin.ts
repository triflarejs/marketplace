import { Router } from 'express';
import { Prisma } from '../../prisma/generated/client/index.js';
import { requireAdmin } from '../auth.ts';
import { conflict, fieldErrors, forbidden, notFound } from '../errors.ts';
import { legalDocumentToObject, reportToObject } from '../serialize.ts';
import {
  advisoryFollowerMessage,
  notifyFollowers,
  notifyUser,
  notifyUsersMatching,
  termsBumpedMessage,
  yankedFollowerMessage,
} from '../notify.ts';
import { audit, auditRowToObject } from '../audit.ts';
import {
  MODERATION_REASON_MAX,
  heldMessage,
  notifyExtensionOwners,
  releasedMessage,
  restoredMessage,
  suspendedMessage,
} from '../moderation.ts';
import { isValidExtensionId, isValidNamespace } from '../util.ts';
import { makeWebhooks } from '../webhooks.ts';
import {
  applyServerConfig,
  configStorage,
  editableSettings,
  EDITABLE_SETTINGS,
} from '../server-config.ts';
import { decodeCursor, keysetPage, pageToken, parseDir, parseLimit } from '../pagination.ts';
import {
  MAX_REPORT_RESOLUTION_NOTE,
  REPORT_DECISIONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
} from '../reports.ts';

// trim() is applied to the broadcast message before insert, so this limit
// applies to the trimmed length.
const BROADCAST_MAX_LENGTH = 280;
import { requireObjectBody } from './shared.ts';

export function makeAdminRouter({
  db,
  config,
  termsGate,
  storageProbe = {},
  drivers,
  resolveTarget,
}: any) {
  const router = Router();
  const webhooks = makeWebhooks({ db, resolveTarget });

  function moderationReason(body, field = 'reason') {
    const reason = body?.[field];
    if (
      typeof reason !== 'string' ||
      reason.trim().length === 0 ||
      reason.length > MODERATION_REASON_MAX
    ) {
      throw fieldErrors([
        {
          field,
          message: `Must be a non-empty string of at most ${MODERATION_REASON_MAX} characters.`,
        },
      ]);
    }
    return reason.trim();
  }

  router.get('/admin/metrics', requireAdmin, async (req, res) => {
    res
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(await drivers.get('metrics').render(db, req.app.locals.telemetry));
  });

  // The instance's own configuration, as far as an admin is allowed to change
  // it. editable is false when the file cannot hold a change -- see
  // configStorage for why a file inside the container counts as read-only.
  router.get('/admin/config', requireAdmin, async (req, res) => {
    const storage = configStorage(config.configPath ?? 'config.yaml', storageProbe);
    res.json({
      editable: storage.persistent,
      reason: storage.reason,
      configPath: storage.path,
      settings: editableSettings(config),
    });
  });

  router.put('/admin/config', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const patch = req.body.settings;
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
      throw fieldErrors([{ field: 'settings', message: 'Must be an object of settings.' }]);
    }
    const known = new Set(EDITABLE_SETTINGS.map((setting) => setting.key));
    const unknown = Object.keys(patch).filter((key) => !known.has(key));
    if (unknown.length) {
      // Refused rather than ignored: silently dropping a key an admin believed
      // they had set is how somebody ends up believing the database URL moved.
      throw fieldErrors(
        unknown.map((key) => ({
          field: key,
          message: 'This setting cannot be changed from the admin interface.',
        })),
      );
    }

    const result = applyServerConfig({
      config,
      configPath: config.configPath ?? 'config.yaml',
      patch,
      ...storageProbe,
    });

    if (Object.keys(result.changes).length) {
      // Awaited, unlike the post-commit actions elsewhere. applyServerConfig has
      // already rewritten the file and the live config, and a file write cannot
      // be rolled back, so this row is the only record that the change happened.
      // Awaiting it does not make the two atomic; it makes a failed write reach
      // the admin instead of leaving an unlogged change behind a 200.
      await audit(db, req.auth.user, 'config.update', {}, { changed: result.changes });
    }
    res.json({
      changed: result.changes,
      restartRequired: result.restartRequired,
      settings: editableSettings(config),
    });
  });

  function makeLegalDocumentHandler(kind, bodyError) {
    return async (req, res) => {
      requireObjectBody(req);
      const body = req.body.body;
      if (typeof body !== 'string' || body.length === 0) {
        throw fieldErrors([{ field: 'body', message: bodyError }]);
      }
      const row = await db.$transaction(async (tx) => {
        const doc = await tx.LegalDocuments.upsert({
          where: { Kind: kind },
          create: { Kind: kind, Body: body },
          update: { Version: { increment: 1 }, Body: body, UpdatedAt: new Date() },
        });
        // A first insert (version 1) is not a bump, and only accounts that
        // accepted a previous version are blocked by the gate afterwards.
        if (kind === 'terms' && doc.Version > 1) {
          await notifyUsersMatching(
            tx,
            Prisma.sql`WHERE "TermsAcceptedVersion" IS NOT NULL`,
            'terms.bumped',
            termsBumpedMessage(doc.Version),
            { version: doc.Version, previousVersion: doc.Version - 1 },
          );
        }
        return doc;
      });
      termsGate.invalidate?.();
      res.json(legalDocumentToObject(row));
    };
  }

  router.patch(
    '/admin/terms',
    requireAdmin,
    termsGate,
    makeLegalDocumentHandler('terms', 'Terms body is required.'),
  );
  router.patch(
    '/admin/privacy',
    requireAdmin,
    termsGate,
    makeLegalDocumentHandler('privacy', 'Privacy body is required.'),
  );

  router.post('/admin/notifications', requireAdmin, termsGate, async (req, res) => {
    requireObjectBody(req);
    const { message } = req.body;
    if (
      typeof message !== 'string' ||
      message.trim().length === 0 ||
      message.length > BROADCAST_MAX_LENGTH
    ) {
      throw fieldErrors([
        {
          field: 'message',
          message: `A message is required, at most ${BROADCAST_MAX_LENGTH} characters.`,
        },
      ]);
    }
    const created = await db.$transaction((tx) =>
      notifyUsersMatching(tx, Prisma.empty, 'broadcast', message.trim()),
    );
    res.status(201).json({ created });
  });

  router.patch('/admin/users/:namespace/quota', requireAdmin, termsGate, async (req, res) => {
    requireObjectBody(req);
    const user = await db.Users.findUnique({ where: { Namespace: req.params.namespace } });
    if (!user) throw notFound('No such account.');
    const { maxBlobBytes } = req.body;
    if (maxBlobBytes !== null && (!Number.isInteger(maxBlobBytes) || maxBlobBytes <= 0)) {
      throw fieldErrors([
        { field: 'maxBlobBytes', message: 'Must be a positive integer, or null for the default.' },
      ]);
    }
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.Users.update({
        where: { Id: user.Id },
        data: { MaxBlobBytes: maxBlobBytes, UpdatedAt: new Date() },
        select: { Id: true, Namespace: true, BlobBytes: true, MaxBlobBytes: true },
      });
      // The audit detail is a JSON column, so the previous quota is folded to a
      // number rather than handed over as a BigInt.
      await audit(
        tx,
        req.auth.user,
        'quota.set',
        { namespace: user.Namespace },
        {
          maxBlobBytes,
          previousMaxBlobBytes: user.MaxBlobBytes === null ? null : Number(user.MaxBlobBytes),
        },
      );
      return row;
    });
    res.json({
      namespace: updated.Namespace,
      blobBytes: Number(updated.BlobBytes),
      maxBlobBytes: updated.MaxBlobBytes === null ? null : Number(updated.MaxBlobBytes),
    });
  });

  router.get('/admin/users/:namespace/quota', requireAdmin, async (req, res) => {
    const user = await db.Users.findUnique({
      where: { Namespace: req.params.namespace },
      select: { Namespace: true, BlobBytes: true, MaxBlobBytes: true },
    });
    if (!user) throw notFound('No such account.');
    res.json({
      namespace: user.Namespace,
      blobBytes: Number(user.BlobBytes),
      maxBlobBytes: user.MaxBlobBytes === null ? null : Number(user.MaxBlobBytes),
    });
  });

  // The report queue. A report is read here and nowhere else: the account
  // that filed it may look at its own, and a reviewer looks at these. Deciding
  // a report records who decided it, when, and why -- it does not act on the
  // target. Nothing counts reports and suspends anybody; enforcement stays a
  // decision somebody makes by hand.
  router.get('/admin/reports', requireAdmin, async (req, res) => {
    const limit = parseLimit(config, req.query.limit);
    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const where: any = {};
    const { status, targetType } = req.query;
    if (status !== undefined) {
      if (typeof status !== 'string' || !REPORT_STATUSES.includes(status)) {
        throw fieldErrors([
          { field: 'status', message: `Must be one of: ${REPORT_STATUSES.join(', ')}.` },
        ]);
      }
      where.Status = status;
    }
    if (targetType !== undefined) {
      if (typeof targetType !== 'string' || !REPORT_TARGET_TYPES.includes(targetType)) {
        throw fieldErrors([
          {
            field: 'targetType',
            message: `Must be one of: ${REPORT_TARGET_TYPES.join(', ')}.`,
          },
        ]);
      }
      where.TargetType = targetType;
    }
    if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
    const rows = await db.Reports.findMany({
      where,
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
    });
    res.json(
      keysetPage(req, rows, {
        limit,
        back,
        cursor,
        serialize: reportToObject,
        keyOf: (row) => ({ i: Number(row.Id) }),
      }),
    );
  });

  router.get('/admin/reports/:id', requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    const row = await db.Reports.findUnique({ where: { Id: id } });
    if (!row) throw notFound();
    res.json(reportToObject(row));
  });

  router.patch('/admin/reports/:id', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    const status = req.body.status;
    if (typeof status !== 'string' || !REPORT_DECISIONS.includes(status)) {
      throw fieldErrors([
        { field: 'status', message: `Must be one of: ${REPORT_DECISIONS.join(', ')}.` },
      ]);
    }
    const note = req.body.note ?? null;
    if (
      note !== null &&
      (typeof note !== 'string' ||
        note.trim().length === 0 ||
        note.length > MAX_REPORT_RESOLUTION_NOTE)
    ) {
      throw fieldErrors([
        {
          field: 'note',
          message: `Must be a non-empty string of at most ${MAX_REPORT_RESOLUTION_NOTE} characters.`,
        },
      ]);
    }
    const existing = await db.Reports.findUnique({ where: { Id: id } });
    if (!existing) throw notFound();
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.Reports.update({
        where: { Id: id },
        data: {
          Status: status,
          ReviewedBy: req.auth.user.Id,
          ReviewedByNamespace: req.auth.user.Namespace,
          ReviewedAt: new Date(),
          ResolutionNote: note === null ? null : note.trim(),
          UpdatedAt: new Date(),
        },
      });
      // The decision is the accountable half of a report, so it is written to
      // the audit trail with the reviewer who made it. A decision may be
      // revised; the trail keeps the earlier one.
      await audit(
        tx,
        req.auth.user,
        status === 'resolved' ? 'report.resolve' : 'report.dismiss',
        { namespace: row.TargetNamespace, id: row.TargetExtensionId || null },
        { reportId: String(row.Id), status: row.Status, note: row.ResolutionNote },
      );
      return row;
    });
    res.json(reportToObject(updated));
  });

  router.get('/admin/audit', requireAdmin, async (req, res) => {
    const limit = parseLimit(config, req.query.limit);
    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const rows = await db.AuditLog.findMany({
      where: cursor ? (back ? { Id: { gt: cursor.i } } : { Id: { lt: cursor.i } }) : {},
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
    });
    res.json(
      keysetPage(req, rows, {
        limit,
        back,
        cursor,
        serialize: auditRowToObject,
        keyOf: (row) => ({ i: Number(row.Id) }),
      }),
    );
  });

  // Moderation overview: every extension currently on hold and every suspended
  // account. A held row whose expiry has passed is already invisible to the
  // public and is left for the maintenance sweep to clear.
  router.get('/admin/moderation', requireAdmin, async (req, res) => {
    const held = await db.$queryRaw`
      SELECT e."Namespace" AS namespace, e."ExtensionId" AS id,
        COALESCE(v."Name", e."ExtensionId") AS name,
        e."HoldReason" AS reason, e."HeldAt" AS held_at,
        e."HeldByNamespace" AS held_by, e."HoldUntil" AS until
      FROM "Extensions" e
      LEFT JOIN LATERAL (
        SELECT "Name" FROM "Versions"
        WHERE "Namespace" = e."Namespace" AND "ExtensionId" = e."ExtensionId"
        ORDER BY "PublishedAt" DESC NULLS LAST, "Id" DESC
        LIMIT 1
      ) v ON true
      WHERE e."HeldAt" IS NOT NULL AND (e."HoldUntil" IS NULL OR e."HoldUntil" > now())
      ORDER BY e."HeldAt" DESC
      LIMIT 100
    `;
    const suspended = await db.$queryRaw`
      SELECT "Namespace" AS namespace, "DisplayName" AS display_name,
        "SuspensionReason" AS reason, "SuspendedAt" AS suspended_at,
        "SuspendedByNamespace" AS suspended_by
      FROM "Users"
      WHERE "SuspendedAt" IS NOT NULL AND "Kind" <> 'organization'
      ORDER BY "SuspendedAt" DESC
      LIMIT 100
    `;
    res.json({
      held: held.map((row) => ({
        namespace: row.namespace,
        id: row.id,
        name: row.name,
        reason: row.reason,
        heldAt: row.held_at.toISOString(),
        heldBy: row.held_by ?? null,
        until: row.until ? row.until.toISOString() : null,
      })),
      suspended: suspended.map((row) => ({
        namespace: row.namespace,
        displayName: row.display_name,
        reason: row.reason,
        suspendedAt: row.suspended_at.toISOString(),
        suspendedBy: row.suspended_by ?? null,
      })),
    });
  });

  router.post('/admin/extensions/:namespace/:id/hold', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const { namespace, id } = req.params;
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    const reason = moderationReason(req.body);
    let until: Date | null = null;
    if (req.body.until !== undefined && req.body.until !== null) {
      if (typeof req.body.until !== 'string') {
        throw fieldErrors([{ field: 'until', message: 'Must be an ISO date string, or null.' }]);
      }
      const parsed = new Date(req.body.until);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        throw fieldErrors([{ field: 'until', message: 'Must be a date in the future.' }]);
      }
      until = parsed;
    }
    const existing = await db.Extensions.findUnique({
      where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
    });
    if (!existing) throw notFound('No such extension.');
    const heldAt = new Date();
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.Extensions.update({
        where: { Id: existing.Id },
        data: {
          HoldReason: reason,
          HeldAt: heldAt,
          HeldBy: req.auth.user.Id,
          HeldByNamespace: req.auth.user.Namespace,
          HoldUntil: until,
        },
      });
      await audit(
        tx,
        req.auth.user,
        'extension.hold',
        { namespace, id },
        { reason, until: until ? until.toISOString() : null },
      );
      await notifyExtensionOwners(
        tx,
        namespace,
        id,
        'extension.held',
        heldMessage(namespace, id, reason, until),
        { namespace, id, reason, until: until ? until.toISOString() : null },
      );
      return row;
    });
    res.json({
      namespace,
      id,
      held: true,
      reason: updated.HoldReason,
      heldAt: updated.HeldAt.toISOString(),
      heldBy: updated.HeldByNamespace,
      until: updated.HoldUntil ? updated.HoldUntil.toISOString() : null,
    });
  });

  router.delete('/admin/extensions/:namespace/:id/hold', requireAdmin, async (req, res) => {
    const { namespace, id } = req.params;
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    const existing = await db.Extensions.findUnique({
      where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
    });
    if (!existing) throw notFound('No such extension.');
    await db.$transaction(async (tx) => {
      await tx.Extensions.update({
        where: { Id: existing.Id },
        data: {
          HoldReason: null,
          HeldAt: null,
          HeldBy: null,
          HeldByNamespace: null,
          HoldUntil: null,
        },
      });
      await audit(tx, req.auth.user, 'extension.release', { namespace, id }, { expired: false });
      await notifyExtensionOwners(
        tx,
        namespace,
        id,
        'extension.released',
        releasedMessage(namespace, id),
        { namespace, id },
      );
    });
    res.json({ namespace, id, held: false });
  });

  // A release-level takedown. The row moves to yanked, which is the registry's
  // existing "withdrawn release" state, and the owner is told why.
  router.post(
    '/admin/extensions/:namespace/:id/versions/:version/yank',
    requireAdmin,
    async (req, res) => {
      requireObjectBody(req);
      const { namespace, id, version } = req.params;
      if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
      const reason = moderationReason(req.body);
      const row = await db.Versions.findFirst({
        where: { Namespace: namespace, ExtensionId: id, Version: version },
      });
      if (!row || (row.Status !== 'published' && row.Status !== 'deprecated')) {
        throw notFound('No published or deprecated version matches that address.');
      }
      const updated = await db.$transaction(async (tx) => {
        const result = await tx.Versions.update({
          where: { Id: row.Id },
          data: { Status: 'yanked' },
        });
        await audit(
          tx,
          req.auth.user,
          'version.yank',
          { namespace, id, version },
          { reason, admin: true },
        );
        await notifyExtensionOwners(
          tx,
          namespace,
          id,
          'version.yanked',
          `${id}@${version} was withdrawn by a registry moderator: ${reason}`,
          { namespace, id, version, reason },
        );
        await notifyFollowers(tx, {
          namespace,
          id,
          kind: 'extension.yanked',
          message: yankedFollowerMessage(namespace, id, version),
          payload: { namespace, id, version, reason },
          actorId: req.auth.user.Id,
        });
        return result;
      });
      void webhooks.scheduleFor(namespace, id, 'version.yanked', {
        version,
        occurredAt: new Date().toISOString(),
        actor: req.auth.user.Namespace,
      });
      res.json({ namespace, id, version: updated.Version, status: updated.Status });
    },
  );

  router.post('/admin/extensions/:namespace/:id/advisory', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const { namespace, id } = req.params;
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (message.length === 0 || message.length > 2000) {
      throw fieldErrors([
        { field: 'message', message: 'Must be a non-empty string of at most 2000 characters.' },
      ]);
    }
    const version = req.body.version;
    if (version !== undefined && (typeof version !== 'string' || version.length === 0)) {
      throw fieldErrors([{ field: 'version', message: 'Must be a version string.' }]);
    }
    const existing = await db.Extensions.findUnique({
      where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
      select: { Id: true },
    });
    if (!existing) throw notFound('No such extension.');
    if (typeof version === 'string') {
      const found = await db.Versions.findFirst({
        where: { Namespace: namespace, ExtensionId: id, Version: version },
        select: { Id: true },
      });
      if (!found) throw notFound('No such version.');
    }
    const notified = await db.$transaction(async (tx) => {
      const count = await notifyFollowers(tx, {
        namespace,
        id,
        kind: 'extension.advisory',
        message: advisoryFollowerMessage(namespace, id, message),
        payload: {
          namespace,
          id,
          ...(typeof version === 'string' ? { version } : {}),
          advisory: message,
        },
        actorId: req.auth.user.Id,
      });
      await audit(
        tx,
        req.auth.user,
        'extension.advisory',
        { namespace, id },
        { message, version: typeof version === 'string' ? version : null, notified: count },
      );
      return count;
    });
    res.json({
      namespace,
      id,
      version: typeof version === 'string' ? version : null,
      notified,
    });
  });

  router.post('/admin/users/:namespace/suspend', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const { namespace } = req.params;
    if (!isValidNamespace(namespace)) throw notFound();
    const reason = moderationReason(req.body);
    const target = await db.Users.findUnique({ where: { Namespace: namespace } });
    if (!target || target.Kind === 'organization') throw notFound('No such account.');
    if (Number(target.Id) === Number(req.auth.user.Id)) {
      throw forbidden('You cannot suspend your own account.');
    }
    if (target.Role === 'admin') {
      throw conflict('Remove the admin role from this account before suspending it.');
    }
    const suspendedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.Users.update({
        where: { Id: target.Id },
        data: {
          SuspendedAt: suspendedAt,
          SuspensionReason: reason,
          SuspendedByNamespace: req.auth.user.Namespace,
        },
      });
      await tx.Sessions.deleteMany({ where: { UserId: target.Id } });
      await tx.AutomationTokens.deleteMany({ where: { UserId: target.Id } });
      await audit(tx, req.auth.user, 'user.suspend', { namespace: target.Namespace }, { reason });
      await notifyUser(tx, target.Id, 'account.suspended', suspendedMessage(reason), {
        reason,
        by: req.auth.user.Namespace,
      });
    });
    res.json({
      namespace: target.Namespace,
      suspended: true,
      reason,
      suspendedAt: suspendedAt.toISOString(),
      suspendedBy: req.auth.user.Namespace,
    });
  });

  router.delete('/admin/users/:namespace/suspend', requireAdmin, async (req, res) => {
    const { namespace } = req.params;
    if (!isValidNamespace(namespace)) throw notFound();
    const target = await db.Users.findUnique({ where: { Namespace: namespace } });
    if (!target || target.Kind === 'organization') throw notFound('No such account.');
    await db.$transaction(async (tx) => {
      await tx.Users.update({
        where: { Id: target.Id },
        data: { SuspendedAt: null, SuspensionReason: null, SuspendedByNamespace: null },
      });
      await audit(tx, req.auth.user, 'user.restore', { namespace: target.Namespace }, {});
      await notifyUser(tx, target.Id, 'account.restored', restoredMessage(), {});
    });
    res.json({ namespace: target.Namespace, suspended: false });
  });

  router.post('/admin/users/:namespace/verify', requireAdmin, async (req, res) => {
    const { namespace } = req.params;
    if (!isValidNamespace(namespace)) throw notFound();
    const target = await db.Users.findUnique({ where: { Namespace: namespace } });
    if (!target) throw notFound('No such account.');
    const verifiedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.Users.update({
        where: { Id: target.Id },
        data: { VerifiedAt: verifiedAt, VerifiedByNamespace: req.auth.user.Namespace },
      });
      await audit(
        tx,
        req.auth.user,
        'user.verify',
        { namespace: target.Namespace },
        { kind: target.Kind },
      );
    });
    res.json({ namespace: target.Namespace, verified: true, verifiedAt: verifiedAt.toISOString() });
  });

  router.delete('/admin/users/:namespace/verify', requireAdmin, async (req, res) => {
    const { namespace } = req.params;
    if (!isValidNamespace(namespace)) throw notFound();
    const target = await db.Users.findUnique({ where: { Namespace: namespace } });
    if (!target) throw notFound('No such account.');
    await db.$transaction(async (tx) => {
      await tx.Users.update({
        where: { Id: target.Id },
        data: { VerifiedAt: null, VerifiedByNamespace: null },
      });
      await audit(
        tx,
        req.auth.user,
        'user.unverify',
        { namespace: target.Namespace },
        { kind: target.Kind },
      );
    });
    res.json({ namespace: target.Namespace, verified: false });
  });

  return router;
}
