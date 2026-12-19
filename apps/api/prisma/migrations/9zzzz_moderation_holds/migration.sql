-- Extension holds and account suspension. A hold hides an extension from the
-- public and blocks owner changes until an admin lifts it or its expiry passes.
-- IF NOT EXISTS so a database that already holds some of these columns from an
-- earlier moderation experiment can still take this migration.
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "HoldReason" TEXT;
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "HeldAt" TIMESTAMPTZ(6);
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "HeldBy" BIGINT;
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "HeldByNamespace" TEXT;
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "HoldUntil" TIMESTAMPTZ(6);

ALTER TABLE "public"."Users" ADD COLUMN IF NOT EXISTS "SuspendedAt" TIMESTAMPTZ(6);
ALTER TABLE "public"."Users" ADD COLUMN IF NOT EXISTS "SuspensionReason" TEXT;
ALTER TABLE "public"."Users" ADD COLUMN IF NOT EXISTS "SuspendedByNamespace" TEXT;

-- New moderation notification kinds.
ALTER TABLE "public"."Notifications" DROP CONSTRAINT IF EXISTS "notifications_kind_check";
ALTER TABLE "public"."Notifications" ADD CONSTRAINT "notifications_kind_check" CHECK ("Kind" IN ('review.approved', 'review.rejected', 'terms.bumped', 'tokens.revoked', 'role.changed', 'broadcast', 'extension.owner.added', 'extension.owner.removed', 'extension.owner.invited', 'extension.owner.withdrawn', 'extension.transfer.requested', 'extension.transfer.completed', 'organization.owner.added', 'organization.owner.removed', 'driver.test', 'extension.held', 'extension.released', 'version.yanked', 'account.suspended', 'account.restored'));
