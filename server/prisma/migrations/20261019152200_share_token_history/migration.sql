-- AlterTable
ALTER TABLE "boards" ADD COLUMN     "previous_share_token_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "boards_previous_share_token_hash_key" ON "boards"("previous_share_token_hash");

