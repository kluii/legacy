-- CreateTable
CREATE TABLE "board_webhooks" (
    "id" TEXT NOT NULL,
    "board_id" TEXT NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "last_delivery_at" TIMESTAMP(3),
    "last_status" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_webhooks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "board_webhooks_board_id_key" ON "board_webhooks"("board_id");

-- AddForeignKey
ALTER TABLE "board_webhooks" ADD CONSTRAINT "board_webhooks_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
