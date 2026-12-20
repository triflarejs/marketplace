-- Reviews, cached rating totals, public source opt-in, and source review marks.
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "RatingSum" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "public"."Extensions" ADD COLUMN IF NOT EXISTS "RatingCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "public"."Versions" ADD COLUMN IF NOT EXISTS "PublicSource" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."Reports" ADD COLUMN IF NOT EXISTS "TargetReviewId" BIGINT;

CREATE TABLE IF NOT EXISTS "public"."Reviews" (
    "Id" BIGSERIAL NOT NULL,
    "ExtensionId" BIGINT NOT NULL,
    "UserId" BIGINT NOT NULL,
    "Rating" INTEGER NOT NULL,
    "Body" TEXT NOT NULL DEFAULT '',
    "HiddenAt" TIMESTAMPTZ(6),
    "HiddenBy" BIGINT,
    "HiddenByNamespace" TEXT,
    "CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reviews_pkey" PRIMARY KEY ("Id"),
    CONSTRAINT "Reviews_ExtensionId_fkey" FOREIGN KEY ("ExtensionId") REFERENCES "public"."Extensions"("Id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "Reviews_UserId_fkey" FOREIGN KEY ("UserId") REFERENCES "public"."Users"("Id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "Reviews_Rating_check" CHECK ("Rating" >= 1 AND "Rating" <= 5)
);

CREATE UNIQUE INDEX IF NOT EXISTS "Reviews_ExtensionId_UserId_key" ON "public"."Reviews"("ExtensionId", "UserId");
CREATE INDEX IF NOT EXISTS "reviews_extension_created_idx" ON "public"."Reviews"("ExtensionId", "CreatedAt");
CREATE INDEX IF NOT EXISTS "reviews_extension_rating_idx" ON "public"."Reviews"("ExtensionId", "Rating");

CREATE TABLE IF NOT EXISTS "public"."SourceReviews" (
    "Id" BIGSERIAL NOT NULL,
    "SourceDigest" TEXT NOT NULL,
    "Status" TEXT NOT NULL DEFAULT 'reviewed',
    "Note" TEXT NOT NULL DEFAULT '',
    "ReviewedBy" BIGINT,
    "ReviewedByNamespace" TEXT,
    "ReviewedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceReviews_pkey" PRIMARY KEY ("Id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SourceReviews_SourceDigest_key" ON "public"."SourceReviews"("SourceDigest");
