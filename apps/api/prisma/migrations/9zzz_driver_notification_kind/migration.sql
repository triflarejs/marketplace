-- Driver triggers can send a test notification. Extend the notification kind
-- check to include it alongside the existing kinds.
ALTER TABLE "public"."Notifications" DROP CONSTRAINT "notifications_kind_check";
ALTER TABLE "public"."Notifications" ADD CONSTRAINT "notifications_kind_check" CHECK ("Kind" IN ('review.approved', 'review.rejected', 'terms.bumped', 'tokens.revoked', 'role.changed', 'broadcast', 'extension.owner.added', 'extension.owner.removed', 'extension.owner.invited', 'extension.owner.withdrawn', 'extension.transfer.requested', 'extension.transfer.completed', 'organization.owner.added', 'organization.owner.removed', 'driver.test'));
