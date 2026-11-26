-- Board-scoped agent credentials (round-4): klub_ tokens issued per board by
-- the creator. See schema.prisma BoardKey.
CREATE TABLE "board_keys" (
    "id" TEXT NOT NULL,
    "board_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "last4" TEXT NOT NULL DEFAULT '',
    "level" "ShareMode" NOT NULL DEFAULT 'ro',
    "label" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "board_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "board_keys_key_hash_key" ON "board_keys"("key_hash");
CREATE INDEX "board_keys_board_id_idx" ON "board_keys"("board_id");
CREATE INDEX "board_keys_user_id_idx" ON "board_keys"("user_id");

ALTER TABLE "board_keys" ADD CONSTRAINT "board_keys_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "board_keys" ADD CONSTRAINT "board_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;