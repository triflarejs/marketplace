import { Router } from 'express';
import { requireAdmin, requireAuth } from '../auth.ts';
import { uniqueViolation } from '../db.ts';
import { conflict, fieldErrors, forbidden, HttpError, notFound, unauthorized } from '../errors.ts';
import { decodeCursor, keysetPage, pageToken, parseDir, parseLimit } from '../pagination.ts';
import { extensionSummaryFromRow } from '../serialize.ts';
import { audit } from '../audit.ts';
import { isValidExtensionId, isValidNamespace, normalizeApiRoot } from '../util.ts';
import { requireObjectBody } from './shared.ts';

const VISIBILITIES = new Set(['public', 'unlisted', 'private']);
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const RESERVED_SLUGS = new Set(['saved']);
const SAVED_SLUG = 'saved';
const TITLE_MAX = 80;
const DESCRIPTION_MAX = 400;
const NOTE_MAX = 200;

function parseRef(value) {
  if (typeof value !== 'string') return null;
  const text = value.startsWith('@') ? value.slice(1) : value;
  const slash = text.indexOf('/');
  if (slash <= 0) return null;
  const namespace = text.slice(0, slash);
  const id = text.slice(slash + 1);
  if (!isValidNamespace(namespace) || !isValidExtensionId(id)) return null;
  return { namespace, id };
}

function slugify(title) {
  // Runs of separators are already collapsed to one hyphen, so the ends hold at
  // most one hyphen each. Anchoring these checks avoids a backtracking regex
  // over a long run of dashes.
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 40)
    .replace(/-$/, '');
  return base || 'collection';
}

function collectionFields(body) {
  const errors: any[] = [];
  if (
    body.title !== undefined &&
    (typeof body.title !== 'string' ||
      body.title.trim().length === 0 ||
      body.title.trim().length > TITLE_MAX)
  ) {
    errors.push({
      field: 'title',
      message: `Must be a non-empty string of at most ${TITLE_MAX} characters.`,
    });
  }
  if (
    body.description !== undefined &&
    (typeof body.description !== 'string' || body.description.length > DESCRIPTION_MAX)
  ) {
    errors.push({
      field: 'description',
      message: `Must be a string of at most ${DESCRIPTION_MAX} characters.`,
    });
  }
  if (
    body.visibility !== undefined &&
    (typeof body.visibility !== 'string' || !VISIBILITIES.has(body.visibility))
  ) {
    errors.push({ field: 'visibility', message: 'Must be public, unlisted, or private.' });
  }
  if (body.slug !== undefined) {
    if (typeof body.slug !== 'string' || !SLUG_PATTERN.test(body.slug)) {
      errors.push({
        field: 'slug',
        message: 'Must be lowercase letters, digits, and hyphens; 1-40 characters.',
      });
    } else if (RESERVED_SLUGS.has(body.slug)) {
      errors.push({ field: 'slug', message: 'That slug is reserved.' });
    }
  }
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > NOTE_MAX)) {
    errors.push({ field: 'note', message: `Must be a string of at most ${NOTE_MAX} characters.` });
  }
  if (errors.length > 0) throw fieldErrors(errors);
}

export function makeCollectionsRouter({ db, config }: any) {
  const router = Router();
  const apiRoot = normalizeApiRoot(config.apiRoot);

  async function canManage(user, ownerId) {
    if (!user) return false;
    if (user.Role === 'admin') return true;
    if (Number(user.Id) === Number(ownerId)) return true;
    const row = await db.OrganizationOwners.findFirst({
      where: { UserId: user.Id, OrgId: ownerId },
      select: { OrgId: true },
    });
    return Boolean(row);
  }

  function serializeSummary(row) {
    return {
      namespace: row.Namespace,
      slug: row.Slug,
      title: row.Title,
      description: row.Description,
      visibility: row.Visibility,
      featured: row.FeaturedAt !== null,
      featuredAt: row.FeaturedAt ? row.FeaturedAt.toISOString() : null,
      itemCount: row._count?.Items ?? row.Items?.length ?? 0,
      createdAt: row.CreatedAt.toISOString(),
      updatedAt: row.UpdatedAt.toISOString(),
    };
  }

  async function latestPublished(namespace, extensionId) {
    const where = { Namespace: namespace, ExtensionId: extensionId };
    const orderBy = [{ PublishedAt: 'desc' as const }, { Id: 'desc' as const }];
    const published = await db.Versions.findFirst({
      where: { ...where, Status: 'published' },
      orderBy,
    });
    if (published) return published;
    return db.Versions.findFirst({ where: { ...where, Status: 'deprecated' }, orderBy });
  }

  async function resolveItem(item, canSeeRemoved) {
    const ext = item.Extensions;
    const now = Date.now();
    const held =
      ext.HeldAt !== null && (ext.HoldUntil === null || new Date(ext.HoldUntil).getTime() > now);
    const row = held ? null : await latestPublished(ext.Namespace, ext.ExtensionId);
    if (!row) {
      if (!canSeeRemoved) return null;
      return {
        position: item.Position,
        note: item.Note,
        removed: true,
        namespace: ext.Namespace,
        id: ext.ExtensionId,
      };
    }
    return { position: item.Position, note: item.Note, extension: extensionSummaryFromRow(row) };
  }

  async function serializeDetail(row, canManageRow) {
    const resolved = await Promise.all(row.Items.map((item) => resolveItem(item, canManageRow)));
    const items = resolved.filter(Boolean).map((item: any, index) => ({
      ...item,
      position: index,
    }));
    return {
      ...serializeSummary(row),
      itemCount: items.length,
      canEdit: canManageRow,
      items,
    };
  }

  async function loadCollection(namespace, slug) {
    if (!isValidNamespace(namespace) || !SLUG_PATTERN.test(slug)) throw notFound();
    const row = await db.Collections.findUnique({
      where: { Namespace_Slug: { Namespace: namespace, Slug: slug } },
      include: {
        Items: {
          orderBy: [{ Position: 'asc' }, { AddedAt: 'asc' }],
          include: {
            Extensions: {
              select: {
                Id: true,
                Namespace: true,
                ExtensionId: true,
                HeldAt: true,
                HoldUntil: true,
              },
            },
          },
        },
      },
    });
    if (!row) throw notFound('No such collection.');
    return row;
  }

  async function loadVisible(req, namespace, slug) {
    const row = await loadCollection(namespace, slug);
    const manager = await canManage(req.auth?.user, row.OwnerId);
    if (row.Visibility === 'private' && !manager) throw notFound('No such collection.');
    return { row, manager };
  }

  async function loadForWrite(req, namespace, slug) {
    const row = await loadCollection(namespace, slug);
    if (!(await canManage(req.auth.user, row.OwnerId))) {
      throw forbidden('Only the owner or an admin can change this collection.');
    }
    return row;
  }

  async function findExtensionRow(ref) {
    const parsed = parseRef(ref);
    if (!parsed) {
      throw fieldErrors([
        { field: 'extension', message: 'Must be an extension address like "@namespace/id".' },
      ]);
    }
    const ext = await db.Extensions.findUnique({
      where: {
        Namespace_ExtensionId: { Namespace: parsed.namespace, ExtensionId: parsed.id },
      },
      select: { Id: true, Namespace: true, ExtensionId: true, HeldAt: true, HoldUntil: true },
    });
    if (!ext) throw notFound('No such extension.');
    return ext;
  }

  async function resolveExtensionRow(ref) {
    const ext = await findExtensionRow(ref);
    const now = Date.now();
    const held =
      ext.HeldAt !== null && (ext.HoldUntil === null || new Date(ext.HoldUntil).getTime() > now);
    if (held || !(await latestPublished(ext.Namespace, ext.ExtensionId))) {
      throw notFound('No such extension.');
    }
    return ext;
  }

  async function appendItems(collectionId, refs, note = '') {
    const max = await db.CollectionItems.aggregate({
      where: { CollectionId: collectionId },
      _max: { Position: true },
    });
    let position = (max._max.Position ?? -1) + 1;
    let added = 0;
    const seen = new Set<string>();
    for (const ref of refs) {
      const parsed = parseRef(ref);
      if (!parsed) continue;
      const address = `${parsed.namespace}/${parsed.id}`;
      if (seen.has(address)) continue;
      seen.add(address);
      let ext;
      try {
        ext = await resolveExtensionRow(ref);
      } catch (error) {
        // Bulk saved upload skips entries that no longer resolve.
        if (error instanceof HttpError && (error.status === 404 || error.status === 422)) continue;
        throw error;
      }
      const existing = await db.CollectionItems.findUnique({
        where: {
          CollectionId_ExtensionId: { CollectionId: collectionId, ExtensionId: ext.Id },
        },
        select: { ExtensionId: true },
      });
      if (existing) continue;
      await db.CollectionItems.create({
        data: { CollectionId: collectionId, ExtensionId: ext.Id, Position: position, Note: note },
      });
      position += 1;
      added += 1;
    }
    return added;
  }

  // Public listing, featured list, and the signed-in caller's own collections
  // (all visibilities). `owner` scopes to one namespace.
  router.get('/collections', async (req, res) => {
    const limit = parseLimit(config, req.query.limit);
    const mine = req.query.mine === 'true';
    const featured = req.query.featured === 'true';
    const owner = typeof req.query.owner === 'string' ? req.query.owner : undefined;
    if (req.query.owner !== undefined && owner === undefined) {
      throw fieldErrors([{ field: 'owner', message: 'Must be a namespace.' }]);
    }
    if (owner !== undefined && !isValidNamespace(owner)) {
      throw fieldErrors([{ field: 'owner', message: 'Must be a namespace.' }]);
    }

    if (mine) {
      if (!req.auth) throw unauthorized();
      const cursor = decodeCursor(pageToken(req), { i: 'int' });
      const back = parseDir(req.query.dir);
      const where: any = { OwnerId: req.auth.user.Id };
      if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
      const rows = await db.Collections.findMany({
        where,
        orderBy: { Id: back ? 'asc' : 'desc' },
        take: limit + 1,
        include: { _count: { select: { Items: true } } },
      });
      res.json(
        keysetPage(req, rows, {
          limit,
          back,
          cursor,
          serialize: serializeSummary,
          keyOf: (row) => ({ i: Number(row.Id) }),
        }),
      );
      return;
    }

    if (featured) {
      const rows = await db.Collections.findMany({
        where: {
          Visibility: 'public',
          FeaturedAt: { not: null },
          ...(owner ? { Namespace: owner } : {}),
        },
        orderBy: { FeaturedAt: 'desc' },
        take: 12,
        include: { _count: { select: { Items: true } } },
      });
      res.json({
        data: rows.map(serializeSummary),
        _links: {
          self: `${apiRoot ? `/${apiRoot}` : ''}/collections?featured=true`,
          next: null,
          prev: null,
        },
      });
      return;
    }

    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const where: any = { Visibility: 'public' };
    if (owner) where.Namespace = owner;
    if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
    const rows = await db.Collections.findMany({
      where,
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
      include: { _count: { select: { Items: true } } },
    });
    res.json(
      keysetPage(req, rows, {
        limit,
        back,
        cursor,
        serialize: serializeSummary,
        keyOf: (row) => ({ i: Number(row.Id) }),
      }),
    );
  });

  // Public collections owned by a namespace, for the author and org pages.
  for (const prefix of ['users', 'orgs']) {
    router.get(`/${prefix}/:namespace/collections`, async (req, res) => {
      const { namespace } = req.params;
      if (!isValidNamespace(namespace)) throw notFound();
      const limit = parseLimit(config, req.query.limit);
      const cursor = decodeCursor(pageToken(req), { i: 'int' });
      const back = parseDir(req.query.dir);
      const where: any = { Namespace: namespace, Visibility: 'public' };
      if (cursor) where.Id = back ? { gt: cursor.i } : { lt: cursor.i };
      const rows = await db.Collections.findMany({
        where,
        orderBy: { Id: back ? 'asc' : 'desc' },
        take: limit + 1,
        include: { _count: { select: { Items: true } } },
      });
      res.json(
        keysetPage(req, rows, {
          limit,
          back,
          cursor,
          serialize: serializeSummary,
          keyOf: (row) => ({ i: Number(row.Id) }),
        }),
      );
    });
  }

  router.post('/collections', requireAuth, async (req, res) => {
    requireObjectBody(req);
    collectionFields(req.body);
    const { title, slug, description = '', visibility = 'public' } = req.body;
    if (title === undefined) {
      throw fieldErrors([{ field: 'title', message: 'Title is required.' }]);
    }
    const user = req.auth.user;
    let owner = user;
    if (req.body.namespace !== undefined) {
      if (typeof req.body.namespace !== 'string' || !isValidNamespace(req.body.namespace)) {
        throw fieldErrors([{ field: 'namespace', message: 'Must be a namespace.' }]);
      }
      if (req.body.namespace !== user.Namespace) {
        const account = await db.Users.findUnique({
          where: { Namespace: req.body.namespace },
        });
        if (!account) throw notFound('No such namespace.');
        if (!(await canManage(user, account.Id))) {
          throw forbidden('Only an owner or an admin can create a collection for this namespace.');
        }
        owner = account;
      }
    }
    const cleanTitle = title.trim();
    let chosenSlug = slug;
    if (chosenSlug !== undefined) {
      const taken = await db.Collections.findUnique({
        where: { Namespace_Slug: { Namespace: owner.Namespace, Slug: chosenSlug } },
        select: { Id: true },
      });
      if (taken) throw conflict('That slug is already in use.');
    } else {
      const base = slugify(cleanTitle);
      chosenSlug = base;
      for (let n = 2; n < 1000; n += 1) {
        const taken = await db.Collections.findUnique({
          where: { Namespace_Slug: { Namespace: owner.Namespace, Slug: chosenSlug } },
          select: { Id: true },
        });
        if (!taken) break;
        const suffix = `-${n}`;
        chosenSlug = `${base.slice(0, 40 - suffix.length).replace(/-+$/g, '')}${suffix}`;
      }
    }
    let row;
    try {
      row = await db.Collections.create({
        data: {
          OwnerId: owner.Id,
          Namespace: owner.Namespace,
          Slug: chosenSlug,
          Title: cleanTitle,
          Description: description,
          Visibility: visibility,
        },
        include: {
          Items: {
            include: {
              Extensions: {
                select: {
                  Id: true,
                  Namespace: true,
                  ExtensionId: true,
                  HeldAt: true,
                  HoldUntil: true,
                },
              },
            },
          },
        },
      });
    } catch (error) {
      if (uniqueViolation(error)) throw conflict('That slug is already in use.');
      throw error;
    }
    res
      .status(201)
      .location(`${apiRoot ? `/${apiRoot}` : ''}/collections/${owner.Namespace}/${row.Slug}`)
      .json(await serializeDetail(row, true));
  });

  router.get('/collections/:namespace/:slug', async (req, res) => {
    const { row, manager } = await loadVisible(req, req.params.namespace, req.params.slug);
    res.json(await serializeDetail(row, manager));
  });

  router.patch('/collections/:namespace/:slug', requireAuth, async (req, res) => {
    requireObjectBody(req);
    const row = await loadForWrite(req, req.params.namespace, req.params.slug);
    collectionFields(req.body);
    const data: any = {};
    if (req.body.title !== undefined) data.Title = req.body.title.trim();
    if (req.body.description !== undefined) data.Description = req.body.description;
    if (req.body.visibility !== undefined) data.Visibility = req.body.visibility;
    if (Object.keys(data).length === 0) {
      throw fieldErrors([
        { field: 'body', message: 'Provide at least one of title, description, visibility.' },
      ]);
    }
    data.UpdatedAt = new Date();
    const updated = await db.Collections.update({ where: { Id: row.Id }, data });
    const fresh = await loadCollection(updated.Namespace, updated.Slug);
    res.json(await serializeDetail(fresh, true));
  });

  router.delete('/collections/:namespace/:slug', requireAuth, async (req, res) => {
    const row = await loadForWrite(req, req.params.namespace, req.params.slug);
    await db.Collections.delete({ where: { Id: row.Id } });
    res.status(204).end();
  });

  router.post('/collections/:namespace/:slug/items', requireAuth, async (req, res) => {
    requireObjectBody(req);
    const row = await loadForWrite(req, req.params.namespace, req.params.slug);
    collectionFields(req.body);
    const ref = req.body.extension;
    if (ref === undefined) {
      throw fieldErrors([{ field: 'extension', message: 'Extension address is required.' }]);
    }
    const ext = await resolveExtensionRow(ref);
    const existing = await db.CollectionItems.findUnique({
      where: { CollectionId_ExtensionId: { CollectionId: row.Id, ExtensionId: ext.Id } },
      select: { ExtensionId: true, Note: true },
    });
    let created = false;
    if (existing) {
      if (req.body.note !== undefined && req.body.note !== existing.Note) {
        await db.CollectionItems.update({
          where: { CollectionId_ExtensionId: { CollectionId: row.Id, ExtensionId: ext.Id } },
          data: { Note: req.body.note },
        });
      }
    } else {
      const max = await db.CollectionItems.aggregate({
        where: { CollectionId: row.Id },
        _max: { Position: true },
      });
      await db.CollectionItems.create({
        data: {
          CollectionId: row.Id,
          ExtensionId: ext.Id,
          Position: (max._max.Position ?? -1) + 1,
          Note: req.body.note ?? '',
        },
      });
      await db.Collections.update({ where: { Id: row.Id }, data: { UpdatedAt: new Date() } });
      created = true;
    }
    const fresh = await loadCollection(row.Namespace, row.Slug);
    res.status(created ? 201 : 200).json(await serializeDetail(fresh, true));
  });

  router.delete(
    '/collections/:namespace/:slug/items/:extensionNamespace/:extensionId',
    requireAuth,
    async (req, res) => {
      const row = await loadForWrite(req, req.params.namespace, req.params.slug);
      const { extensionNamespace, extensionId } = req.params;
      if (!isValidNamespace(extensionNamespace) || !isValidExtensionId(extensionId)) {
        throw notFound();
      }
      const ext = await db.Extensions.findUnique({
        where: {
          Namespace_ExtensionId: { Namespace: extensionNamespace, ExtensionId: extensionId },
        },
        select: { Id: true },
      });
      if (!ext) throw notFound('That extension is not in this collection.');
      const removed = await db.CollectionItems.deleteMany({
        where: { CollectionId: row.Id, ExtensionId: ext.Id },
      });
      if (removed.count === 0) throw notFound('That extension is not in this collection.');
      await db.Collections.update({ where: { Id: row.Id }, data: { UpdatedAt: new Date() } });
      res.status(204).end();
    },
  );

  // Whole ordered list. Every current item must be named, each exactly once.
  router.put('/collections/:namespace/:slug/items', requireAuth, async (req, res) => {
    requireObjectBody(req);
    const row = await loadForWrite(req, req.params.namespace, req.params.slug);
    const refs = req.body.items;
    if (!Array.isArray(refs) || refs.some((ref) => typeof ref !== 'string')) {
      throw fieldErrors([{ field: 'items', message: 'Must be an array of extension addresses.' }]);
    }
    const ids: any[] = [];
    for (const ref of refs) {
      const ext = await findExtensionRow(ref);
      ids.push(ext.Id);
    }
    const current = await db.CollectionItems.findMany({
      where: { CollectionId: row.Id },
      select: { ExtensionId: true },
    });
    const currentSet = new Set<string>(current.map((item) => String(item.ExtensionId)));
    const nextSet = new Set<string>(ids.map((id) => String(id)));
    if (
      ids.length !== current.length ||
      nextSet.size !== ids.length ||
      currentSet.size !== nextSet.size ||
      [...currentSet].some((id) => !nextSet.has(id))
    ) {
      throw new HttpError(422, {
        title: 'Validation Error',
        detail: 'items must list every extension currently in the collection exactly once.',
      });
    }
    await db.$transaction(async (tx) => {
      for (let position = 0; position < ids.length; position += 1) {
        await tx.CollectionItems.update({
          where: { CollectionId_ExtensionId: { CollectionId: row.Id, ExtensionId: ids[position] } },
          data: { Position: position },
        });
      }
      await tx.Collections.update({ where: { Id: row.Id }, data: { UpdatedAt: new Date() } });
    });
    const fresh = await loadCollection(row.Namespace, row.Slug);
    res.json(await serializeDetail(fresh, true));
  });

  // Bulk upload of the browser-local saved list on first sign-in. Creates the
  // private `saved` collection lazily and skips entries that cannot be added.
  router.post('/me/collections/saved/items', requireAuth, async (req, res) => {
    requireObjectBody(req);
    const refs = req.body.extensions;
    if (!Array.isArray(refs) || refs.some((ref) => typeof ref !== 'string')) {
      throw fieldErrors([
        { field: 'extensions', message: 'Must be an array of extension addresses.' },
      ]);
    }
    const user = req.auth.user;
    let row = await db.Collections.findUnique({
      where: { Namespace_Slug: { Namespace: user.Namespace, Slug: SAVED_SLUG } },
    });
    if (!row) {
      try {
        row = await db.Collections.create({
          data: {
            OwnerId: user.Id,
            Namespace: user.Namespace,
            Slug: SAVED_SLUG,
            Title: 'Saved',
            Description: 'Extensions you saved for later.',
            Visibility: 'private',
          },
        });
      } catch (error) {
        if (!uniqueViolation(error)) throw error;
        row = await db.Collections.findUnique({
          where: { Namespace_Slug: { Namespace: user.Namespace, Slug: SAVED_SLUG } },
        });
      }
    }
    if (refs.length > 0) {
      await appendItems(row.Id, refs);
      await db.Collections.update({ where: { Id: row.Id }, data: { UpdatedAt: new Date() } });
    }
    const fresh = await loadCollection(row.Namespace, row.Slug);
    res.json(await serializeDetail(fresh, true));
  });

  router.get('/admin/collections', requireAdmin, async (req, res) => {
    const raw = typeof req.query.query === 'string' ? req.query.query.trim() : '';
    const rows = await db.Collections.findMany({
      where: raw
        ? {
            OR: [
              { Title: { contains: raw, mode: 'insensitive' } },
              { Slug: { contains: raw, mode: 'insensitive' } },
              { Namespace: { contains: raw, mode: 'insensitive' } },
            ],
          }
        : {},
      orderBy: { UpdatedAt: 'desc' },
      take: 50,
      include: { _count: { select: { Items: true } } },
    });
    res.json({ data: rows.map(serializeSummary) });
  });

  router.post('/admin/collections/:namespace/:slug/feature', requireAdmin, async (req, res) => {
    requireObjectBody(req);
    const featured = req.body.featured;
    if (typeof featured !== 'boolean') {
      throw fieldErrors([{ field: 'featured', message: 'Must be true or false.' }]);
    }
    const row = await loadCollection(req.params.namespace, req.params.slug);
    if (featured && row.Visibility !== 'public') {
      throw conflict('Only public collections can be featured.');
    }
    await db.$transaction(async (tx) => {
      await tx.Collections.update({
        where: { Id: row.Id },
        data: featured
          ? { FeaturedAt: new Date(), FeaturedBy: req.auth.user.Id, UpdatedAt: new Date() }
          : { FeaturedAt: null, FeaturedBy: null, UpdatedAt: new Date() },
      });
      await audit(
        tx,
        req.auth.user,
        featured ? 'collection.feature' : 'collection.unfeature',
        { namespace: row.Namespace },
        { slug: row.Slug },
      );
    });
    const fresh = await loadCollection(row.Namespace, row.Slug);
    res.json(await serializeDetail(fresh, true));
  });

  return router;
}
