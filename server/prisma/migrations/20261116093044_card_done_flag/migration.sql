-- Round-2 pilot feedback: a card carries its own done flag, so finishing a
-- card no longer means dragging it to another column. Additive and defaulted,
-- so every existing row keeps working untouched. (The DROP INDEX that prisma
-- diffed alongside it was noise — that index is not part of the schema.)
ALTER TABLE "cards" ADD COLUMN "done" BOOLEAN NOT NULL DEFAULT false;
