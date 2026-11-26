-- Round-1 board tag palette: {"<tag name>": "<#hex>"} (docs/01 §4.2).
ALTER TABLE "boards" ADD COLUMN     "tag_colors" JSONB NOT NULL DEFAULT '{}';
