-- Marketplace metadata declared in extend.yml: category, tags, editor targets,
-- release changelog, and the dist-tag a held release should receive on approval.
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "Category" TEXT;
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "Tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "Targets" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "Changelog" TEXT NOT NULL DEFAULT '';
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "PendingTag" TEXT;
