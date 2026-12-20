import { Router } from 'express';
import { requireAuth } from '../auth.ts';
import { notFound } from '../errors.ts';
import { decodeCursor, keysetPage, pageToken, parseDir, parseLimit } from '../pagination.ts';
import { profileImageUrl } from '../serialize.ts';
import { redirectFor } from '../transfer.ts';
import { isValidExtensionId, isValidNamespace } from '../util.ts';

export function makeFollowsRouter({ db, config }: any) {
  const router = Router();

  async function loadExtension(namespace, id) {
    if (!isValidNamespace(namespace) || !isValidExtensionId(id)) throw notFound();
    let address = { namespace, id };
    const moved = await redirectFor(db, namespace, id);
    if (
      moved &&
      !(await db.Extensions.findUnique({
        where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
        select: { Id: true },
      }))
    ) {
      address = { namespace: moved.namespace, id: moved.id };
    }
    const extension = await db.Extensions.findUnique({
      where: {
        Namespace_ExtensionId: { Namespace: address.namespace, ExtensionId: address.id },
      },
      select: { Id: true, Namespace: true, ExtensionId: true },
    });
    if (!extension) throw notFound('No such extension.');
    return extension;
  }

  async function loadUser(namespace) {
    if (!isValidNamespace(namespace)) throw notFound();
    const user = await db.Users.findUnique({
      where: { Namespace: namespace },
      select: { Id: true },
    });
    if (!user) throw notFound('No such account.');
    return user;
  }

  async function followState(targetKind, targetId) {
    const followers = await db.Follows.count({
      where: { TargetKind: targetKind, TargetId: targetId },
    });
    return { following: true, followers };
  }

  async function setFollow(req, res, targetKind, targetId) {
    const userId = req.auth.user.Id;
    await db.Follows.upsert({
      where: {
        UserId_TargetKind_TargetId: { UserId: userId, TargetKind: targetKind, TargetId: targetId },
      },
      create: { UserId: userId, TargetKind: targetKind, TargetId: targetId },
      update: {},
    });
    res.json(await followState(targetKind, targetId));
  }

  async function removeFollow(req, res, targetKind, targetId) {
    const userId = req.auth.user.Id;
    await db.Follows.deleteMany({
      where: { UserId: userId, TargetKind: targetKind, TargetId: targetId },
    });
    const followers = await db.Follows.count({
      where: { TargetKind: targetKind, TargetId: targetId },
    });
    res.json({ following: false, followers });
  }

  router.post('/@:namespace/:id/follow', requireAuth, async (req, res) => {
    const extension = await loadExtension(req.params.namespace, req.params.id);
    await setFollow(req, res, 'extension', extension.Id);
  });

  router.delete('/@:namespace/:id/follow', requireAuth, async (req, res) => {
    const extension = await loadExtension(req.params.namespace, req.params.id);
    await removeFollow(req, res, 'extension', extension.Id);
  });

  router.get('/@:namespace/:id/followers', async (req, res) => {
    const extension = await loadExtension(req.params.namespace, req.params.id);
    const followers = await db.Follows.count({
      where: { TargetKind: 'extension', TargetId: extension.Id },
    });
    res.json({ followers });
  });

  router.post('/users/:namespace/follow', requireAuth, async (req, res) => {
    const target = await loadUser(req.params.namespace);
    await setFollow(req, res, 'user', target.Id);
  });

  router.delete('/users/:namespace/follow', requireAuth, async (req, res) => {
    const target = await loadUser(req.params.namespace);
    await removeFollow(req, res, 'user', target.Id);
  });

  router.get('/users/:namespace/followers', async (req, res) => {
    const target = await loadUser(req.params.namespace);
    const followers = await db.Follows.count({
      where: { TargetKind: 'user', TargetId: target.Id },
    });
    res.json({ followers });
  });

  router.get('/me/follows', requireAuth, async (req, res) => {
    const limit = parseLimit(config, req.query.limit);
    const cursor = decodeCursor(pageToken(req), { i: 'int' });
    const back = parseDir(req.query.dir);
    const rows = await db.Follows.findMany({
      where: {
        UserId: req.auth.user.Id,
        ...(cursor ? { Id: back ? { gt: cursor.i } : { lt: cursor.i } } : {}),
      },
      orderBy: { Id: back ? 'asc' : 'desc' },
      take: limit + 1,
    });

    const extensionIds = rows
      .filter((row) => row.TargetKind === 'extension')
      .map((row) => row.TargetId);
    const userIds = rows.filter((row) => row.TargetKind === 'user').map((row) => row.TargetId);
    const [extensions, users]: [any[], any[]] = await Promise.all([
      extensionIds.length
        ? db.Extensions.findMany({
            where: { Id: { in: extensionIds } },
            select: { Id: true, Namespace: true, ExtensionId: true },
          })
        : [],
      userIds.length
        ? db.Users.findMany({
            where: { Id: { in: userIds } },
            select: {
              Id: true,
              Namespace: true,
              DisplayName: true,
              Kind: true,
              VerifiedAt: true,
              AvatarBlobDigest: true,
              AvatarUrl: true,
            },
          })
        : [],
    ]);
    const extensionMap = new Map(extensions.map((row) => [String(row.Id), row]));
    const userMap = new Map(users.map((row) => [String(row.Id), row]));

    const addresses = extensions.map((row) => ({
      Namespace: row.Namespace,
      ExtensionId: row.ExtensionId,
    }));
    const versions = addresses.length
      ? await db.Versions.findMany({
          where: {
            OR: addresses,
            Status: { in: ['published', 'deprecated'] },
          },
          orderBy: [{ PublishedAt: 'desc' }, { Id: 'desc' }],
          select: {
            Namespace: true,
            ExtensionId: true,
            Name: true,
            Version: true,
            Description: true,
          },
        })
      : [];
    const versionMap = new Map();
    for (const version of versions) {
      const key = `${version.Namespace}/${version.ExtensionId}`;
      if (!versionMap.has(key)) versionMap.set(key, version);
    }

    const page = keysetPage(req, rows, {
      limit,
      back,
      cursor,
      serialize: (row) => {
        if (row.TargetKind === 'extension') {
          const extension = extensionMap.get(String(row.TargetId));
          if (!extension) return null;
          const latest = versionMap.get(`${extension.Namespace}/${extension.ExtensionId}`);
          return {
            id: String(row.Id),
            kind: 'extension',
            createdAt: row.CreatedAt.toISOString(),
            target: {
              namespace: extension.Namespace,
              id: extension.ExtensionId,
              name: latest?.Name ?? extension.ExtensionId,
              version: latest?.Version ?? null,
              description: latest?.Description ?? '',
            },
          };
        }
        const user = userMap.get(String(row.TargetId));
        if (!user) return null;
        return {
          id: String(row.Id),
          kind: 'user',
          createdAt: row.CreatedAt.toISOString(),
          target: {
            namespace: user.Namespace,
            displayName: user.DisplayName,
            kind: user.Kind ?? 'user',
            verified: Boolean(user.VerifiedAt),
            avatarUrl: profileImageUrl(user, 'avatar', config),
          },
        };
      },
      keyOf: (row) => ({ i: Number(row.Id) }),
    });
    page.data = page.data.filter(Boolean);
    res.json(page);
  });

  return router;
}
