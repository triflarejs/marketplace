import { Prisma } from '../prisma/generated/client/index.js';

// Pre-rendered notification messages and insert helpers. Every insert takes
// the caller's transaction so a notification can never outlive the event that
// produced it. `tx` is the root client or an interactive-transaction client.
export async function notifyUser(tx, userId, kind, message, payload: any = {}) {
  await tx.Notifications.create({
    data: { UserId: userId, Kind: kind, Message: message, Payload: payload },
  });
}

// Fan out to every user matching a filter (used for terms bumps and
// broadcasts). Returns the number of rows inserted. The insert runs as one
// statement selecting from `users` so a concurrent change to the audience
// cannot land between the select and the insert; `where` is a parameterized
// `Prisma.sql` fragment (possibly `Prisma.empty`).
export async function notifyUsersMatching(tx, where, kind, message, payload: any = {}) {
  const rows = await tx.$queryRaw`
    INSERT INTO "Notifications" ("UserId", "Kind", "Message", "Payload")
    SELECT "Id", ${kind}, ${message}, ${payload}::jsonb FROM "Users" ${where}
    RETURNING 1
  `;
  return rows.length;
}

// An organization holds no inbox of its own, so anything addressed to one goes
// to the accounts on its owner list -- each of which can act for it, and each of
// which is the one that would have to accept an invitation.
export async function notifyOwnerCandidate(tx, candidate, kind, message, payload: any = {}) {
  if (candidate.Kind !== 'organization') {
    await notifyUser(tx, candidate.Id, kind, message, payload);
    return 1;
  }
  return notifyUsersMatching(
    tx,
    Prisma.sql`WHERE "Id" IN (SELECT "UserId" FROM "OrganizationOwners" WHERE "OrgId" = ${candidate.Id})`,
    kind,
    message,
    payload,
  );
}

export function reviewApprovedMessage(namespace, id, version) {
  return `${id}@${version} was approved and is live. View it at @${namespace}/${id}.`;
}

export function reviewRejectedMessage(id, version, reason) {
  return `${id}@${version} was rejected: ${reason.trim()}`;
}

export function termsBumpedMessage(version) {
  return `The Terms of Service were updated to version ${version}. Accept the new version before publishing again.`;
}

export function tokensRevokedMessage(actorNamespace) {
  return `Your password was reset by an admin (@${actorNamespace}); all sessions and automation tokens were revoked.`;
}

export function roleChangedMessage(role) {
  return `Your account role changed to "${role}".`;
}

export function addedAsOwnerMessage(actorNamespace, namespace, id) {
  return `You can now manage @${namespace}/${id} (added by @${actorNamespace}).`;
}

export function removedAsOwnerMessage(actorNamespace, namespace, id) {
  return `You were removed as an owner of @${namespace}/${id} by @${actorNamespace}.`;
}

// An invitation is not a grant, so it says what is still owed rather than what
// was given.
export function invitedAsOwnerMessage(actorNamespace, namespace, id) {
  return `You can now accept management of @${namespace}/${id}, invited by @${actorNamespace}.`;
}

export function withdrawnAsOwnerMessage(actorNamespace, namespace, id) {
  return `The invitation to manage @${namespace}/${id} was withdrawn by @${actorNamespace}.`;
}

// A transfer moves the address itself, so the message names both ends: what is
// being offered, and where it would land.
export function transferRequestedMessage(actorNamespace, namespace, id, toNamespace) {
  return `@${namespace}/${id} was offered to @${toNamespace} by @${actorNamespace}. Accept it to take the extension over.`;
}

export function transferOutcomeMessage(actorNamespace, namespace, id, toNamespace, outcome) {
  if (outcome === 'accepted') {
    return `@${namespace}/${id} now belongs to @${toNamespace}, accepted by @${actorNamespace}. The old address redirects.`;
  }
  return `The transfer of @${namespace}/${id} to @${toNamespace} was withdrawn by @${actorNamespace}.`;
}

// An organization names people rather than extensions, so these are the same
// two messages with the extension id left off.
export function addedAsOrgOwnerMessage(actorNamespace, namespace) {
  return `You can now manage @${namespace} (added by @${actorNamespace}).`;
}

export function removedAsOrgOwnerMessage(actorNamespace, namespace) {
  return `You were removed as an owner of @${namespace} by @${actorNamespace}.`;
}

// Fan out an event to everyone following the extension or its author. Both
// target kinds share one statement so an account following both gets one row,
// and owners are left out because they caused the event or already manage it.
export async function notifyFollowers(
  tx,
  { namespace, id, kind, message, payload = {}, actorId = null }: any,
) {
  const extension = await tx.Extensions.findUnique({
    where: { Namespace_ExtensionId: { Namespace: namespace, ExtensionId: id } },
    select: { Id: true },
  });
  if (!extension) return 0;
  const rows = await tx.$queryRaw`
    INSERT INTO "Notifications" ("UserId", "Kind", "Message", "Payload")
    SELECT DISTINCT u."Id", ${kind}, ${message}, ${payload}::jsonb
    FROM "Users" u
    WHERE (
      EXISTS (
        SELECT 1 FROM "Follows" f
        WHERE f."UserId" = u."Id"
          AND f."TargetKind" = 'extension'
          AND f."TargetId" = ${extension.Id}
      )
      OR EXISTS (
        SELECT 1
        FROM "Follows" f
        JOIN "Users" author ON author."Id" = f."TargetId"
        WHERE f."UserId" = u."Id"
          AND f."TargetKind" = 'user'
          AND author."Namespace" = ${namespace}
          AND author."Kind" IN ('user', 'organization')
      )
    )
    AND u."SuspendedAt" IS NULL
    AND u."Namespace" <> ${namespace}
    ${actorId === null ? Prisma.empty : Prisma.sql`AND u."Id" <> ${actorId}`}
    AND NOT EXISTS (
      SELECT 1
      FROM "OrganizationOwners" g
      JOIN "Users" org ON org."Id" = g."OrgId" AND org."Kind" = 'organization'
      WHERE g."UserId" = u."Id" AND org."Namespace" = ${namespace}
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "ExtensionOwners" eo
      WHERE eo."Namespace" = ${namespace}
        AND eo."ExtensionId" = ${id}
        AND (
          eo."OwnerId" = u."Id"
          OR EXISTS (
            SELECT 1 FROM "OrganizationOwners" og
            WHERE og."OrgId" = eo."OwnerId" AND og."UserId" = u."Id"
          )
        )
    )
    RETURNING 1
  `;
  return rows.length;
}

export function releaseFollowerMessage(name, namespace, id, version) {
  return `${name}@${version} was released at @${namespace}/${id}.`;
}

export function deprecatedFollowerMessage(namespace, id, version, message) {
  return `@${namespace}/${id}@${version} was deprecated: ${message}`;
}

export function yankedFollowerMessage(namespace, id, version) {
  return `@${namespace}/${id}@${version} was yanked from the registry.`;
}

export function advisoryFollowerMessage(namespace, id, message) {
  return `Security advisory for @${namespace}/${id}: ${message}`;
}
