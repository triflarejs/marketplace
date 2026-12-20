-- Collections (ordered lists of extensions) and verified publisher marks.
ALTER TABLE "public"."Users" ADD COLUMN IF NOT EXISTS "VerifiedAt" TIMESTAMPTZ(6);
ALTER TABLE "public"."Users" ADD COLUMN IF NOT EXISTS "VerifiedByNamespace" TEXT;

CREATE TABLE IF NOT EXISTS "public"."Collections" (
    "Id" BIGSERIAL NOT NULL,
    "OwnerId" BIGINT NOT NULL,
    "Namespace" TEXT NOT NULL,
    "Slug" TEXT NOT NULL,
    "Title" TEXT NOT NULL,
    "Description" TEXT NOT NULL DEFAULT '',
    "Visibility" TEXT NOT NULL DEFAULT 'public',
    "FeaturedAt" TIMESTAMPTZ(6),
    "FeaturedBy" BIGINT,
    "CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Collections_pkey" PRIMARY KEY ("Id"),
    CONSTRAINT "Collections_OwnerId_fkey" FOREIGN KEY ("OwnerId") REFERENCES "public"."Users"("Id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE UNIQUE INDEX IF NOT EXISTS "Collections_Namespace_Slug_key" ON "public"."Collections"("Namespace", "Slug");
CREATE INDEX IF NOT EXISTS "Collections_OwnerId_idx" ON "public"."Collections"("OwnerId");

CREATE TABLE IF NOT EXISTS "public"."CollectionItems" (
    "CollectionId" BIGINT NOT NULL,
    "ExtensionId" BIGINT NOT NULL,
    "Position" INTEGER NOT NULL DEFAULT 0,
    "Note" TEXT NOT NULL DEFAULT '',
    "AddedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionItems_pkey" PRIMARY KEY ("CollectionId", "ExtensionId"),
    CONSTRAINT "CollectionItems_CollectionId_fkey" FOREIGN KEY ("CollectionId") REFERENCES "public"."Collections"("Id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "CollectionItems_ExtensionId_fkey" FOREIGN KEY ("ExtensionId") REFERENCES "public"."Extensions"("Id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS "CollectionItems_ExtensionId_idx" ON "public"."CollectionItems"("ExtensionId");
CREATE INDEX IF NOT EXISTS "CollectionItems_CollectionId_Position_idx" ON "public"."CollectionItems"("CollectionId", "Position");
