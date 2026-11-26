-- Wave 3: per-account daily digest preferences (opt-in, default OFF).
CREATE TABLE "user_digest_prefs" (
  "user_id" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "hour" INTEGER NOT NULL DEFAULT 8,
  "webhook_url" VARCHAR(2048),
  "last_digest_at" TIMESTAMP(3),
  CONSTRAINT "user_digest_prefs_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "user_digest_prefs"
  ADD CONSTRAINT "user_digest_prefs_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
