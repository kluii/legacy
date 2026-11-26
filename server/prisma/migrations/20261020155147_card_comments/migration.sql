-- CreateTable
CREATE TABLE "card_comments" (
    "id" TEXT NOT NULL,
    "card_id" TEXT NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "author_type" TEXT NOT NULL,
    "author_label" VARCHAR(64) NOT NULL,
    "author_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "card_comments_card_id_created_at_idx" ON "card_comments"("card_id", "created_at");

-- AddForeignKey
ALTER TABLE "card_comments" ADD CONSTRAINT "card_comments_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
