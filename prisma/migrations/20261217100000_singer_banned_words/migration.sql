-- Additive only: the singer's own chat banned words (used by the live chat filter).
ALTER TABLE "singers" ADD COLUMN IF NOT EXISTS "banned_words" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
