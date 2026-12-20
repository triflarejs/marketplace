import { isAdmin } from './auth.ts';
import { conflict } from './errors.ts';
import { notifyOwnerCandidate } from './notify.ts';

export const MODERATION_REASON_MAX = 500;

// A hold stops applying the moment its expiry passes, even before the
// maintenance sweep clears the row, so expiry is exact rather than periodic.
function activeHold(row, now = new Date()) {
  return Boolean(row && row.HeldAt && (!row.HoldUntil || row.HoldUntil > now));
}

export async function heldExtension(db, namespace, id) {
  const row = await db.Extensions.findUnique({
    where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
  });
  return activeHold(row) ? row : null;
}

export async function isHeld(db, namespace, id) {
  return Boolean(await heldExtension(db, namespace, id));
}

export function holdToObject(row) {
  if (!activeHold(row)) return null;
  return {
    reason: row.HoldReason ?? '',
    heldAt: row.HeldAt.toISOString(),
    heldBy: row.HeldByNamespace ?? null,
    until: row.HoldUntil ? row.HoldUntil.toISOString() : null,
  };
}

// A hold is addressed to every account that manages the extension: the
// namespace account and each account on the owner list, including organizations
// whose owner list is fanned out by notifyOwnerCandidate.
export async function notifyExtensionOwners(tx, namespace, id, kind, message, payload = {}) {
  const owners = await tx.$queryRaw`
    SELECT DISTINCT u."Id", u."Kind"
    FROM "Users" u
    WHERE u."Namespace" = ${namespace}
      OR u."Id" IN (
        SELECT o."OwnerId" FROM "ExtensionOwners" o
        WHERE o."Namespace" = ${namespace} AND o."ExtensionId" = ${id}
      )
  `;
  for (const owner of owners) {
    await notifyOwnerCandidate(tx, { Id: owner.Id, Kind: owner.Kind }, kind, message, payload);
  }
}

// Owner changes are refused while an extension is on hold. Admins pass so a
// moderator can still act (yank a release, delete an extension) while held.
export async function assertNotHeldForWrite(db, auth, namespace, id) {
  if (isAdmin(auth)) return;
  if (await isHeld(db, namespace, id)) {
    throw conflict('This extension is on hold. Contact the registry administrators.');
  }
}

export function heldMessage(namespace, id, reason, until) {
  const untilText = until ? ` until ${until.toISOString()}` : '';
  return `@${namespace}/${id} is on hold${untilText}: ${reason.trim()}`;
}

export function releasedMessage(namespace, id) {
  return `The hold on @${namespace}/${id} was lifted.`;
}

export function suspendedMessage(reason) {
  return `Your account was suspended: ${reason.trim()}`;
}

export function restoredMessage() {
  return 'Your account was restored.';
}
