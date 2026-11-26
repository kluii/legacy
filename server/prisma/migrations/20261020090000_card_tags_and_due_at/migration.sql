-- Round-1 cards: multiple tags + optional due date (docs/01 §4.2).
-- Existing singular `tag` values are migrated into the new text[] before the
-- old column is dropped. Empty/NULL tags become the empty array.
ALTER TABLE "cards" ADD COLUMN     "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "cards" ADD COLUMN     "due_at" TIMESTAMP(3);

UPDATE "cards" SET "tags" = ARRAY["tag"] WHERE "tag" IS NOT NULL AND "tag" <> '';

ALTER TABLE "cards" DROP COLUMN "tag";
