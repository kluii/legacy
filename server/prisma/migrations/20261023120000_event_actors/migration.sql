-- Wave 3: attribution for persisted board events. NULL = legacy/system rows.
ALTER TABLE "events"
  ADD COLUMN "actor_kind" TEXT,
  ADD COLUMN "actor_label" VARCHAR(64),
  ADD COLUMN "actor_user_id" TEXT;
