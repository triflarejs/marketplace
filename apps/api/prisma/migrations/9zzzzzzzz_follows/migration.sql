-- Follows: one account following an extension (by Extensions.Id) or an author (by Users.Id).
CREATE TABLE IF NOT EXISTS "public"."Follows" (
    "Id" BIGSERIAL NOT NULL,
    "UserId" BIGINT NOT NULL,
    "TargetKind" TEXT NOT NULL,
    "TargetId" BIGINT NOT NULL,
    "CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "MutedAt" TIMESTAMPTZ(6),

    CONSTRAINT "Follows_pkey" PRIMARY KEY ("Id"),
    CONSTRAINT "Follows_UserId_fkey" FOREIGN KEY ("UserId") REFERENCES "public"."Users"("Id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "Follows_TargetKind_check" CHECK ("TargetKind" IN ('extension', 'user'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "Follows_UserId_TargetKind_TargetId_key" ON "public"."Follows"("UserId", "TargetKind", "TargetId");
CREATE INDEX IF NOT EXISTS "Follows_TargetKind_TargetId_idx" ON "public"."Follows"("TargetKind", "TargetId");
CREATE INDEX IF NOT EXISTS "Follows_UserId_Id_idx" ON "public"."Follows"("UserId", "Id" DESC);

-- Follower notifications add four kinds to the existing check constraint.
ALTER TABLE "public"."Notifications" DROP CONSTRAINT IF EXISTS "notifications_kind_check";
ALTER TABLE "public"."Notifications" ADD CONSTRAINT "notifications_kind_check" CHECK ("Kind" IN (
    'review.approved', 'review.rejected', 'terms.bumped', 'tokens.revoked', 'role.changed',
    'broadcast', 'extension.owner.added', 'extension.owner.removed',
    'extension.owner.invited', 'extension.owner.withdrawn',
    'extension.transfer.requested', 'extension.transfer.completed',
    'organization.owner.added', 'organization.owner.removed', 'driver.test',
    'extension.held', 'extension.released', 'version.yanked',
    'account.suspended', 'account.restored',
    'extension.release', 'extension.deprecated', 'extension.yanked', 'extension.advisory'
));
