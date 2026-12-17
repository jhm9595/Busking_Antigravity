-- Brings the migration history in line with schema.prisma.
--
-- "admins", "venues" and "singers.dashboard_config" were previously created with
-- `prisma db push`, so they may or may not exist depending on the database.
-- Every statement here is idempotent so the migration is safe on both.

-- CreateTable
CREATE TABLE IF NOT EXISTS "admins" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'admin',
    "permissions" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "venues" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "owner_id" TEXT,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "images" TEXT,

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "venues" ADD COLUMN IF NOT EXISTS "images" TEXT;
ALTER TABLE "singers" ADD COLUMN IF NOT EXISTS "dashboard_config" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "payment_orders" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'kakao',
    "package_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "tid" TEXT,
    "return_path" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMP(3),

    CONSTRAINT "payment_orders_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_orders_profile_id_fkey') THEN
        ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_profile_id_fkey"
            FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "admins_email_key" ON "admins"("email");
CREATE INDEX IF NOT EXISTS "venues_owner_id_idx" ON "venues"("owner_id");
CREATE INDEX IF NOT EXISTS "point_transactions_profile_id_type_created_at_idx" ON "point_transactions"("profile_id", "type", "created_at");
CREATE INDEX IF NOT EXISTS "payment_orders_profile_id_created_at_idx" ON "payment_orders"("profile_id", "created_at");
CREATE INDEX IF NOT EXISTS "singers_team_id_idx" ON "singers"("team_id");
CREATE INDEX IF NOT EXISTS "songs_singer_id_is_repertoire_idx" ON "songs"("singer_id", "is_repertoire");
CREATE INDEX IF NOT EXISTS "performances_singer_id_status_start_time_idx" ON "performances"("singer_id", "status", "start_time");
CREATE INDEX IF NOT EXISTS "performances_status_start_time_idx" ON "performances"("status", "start_time");
CREATE INDEX IF NOT EXISTS "performance_songs_song_id_idx" ON "performance_songs"("song_id");
CREATE INDEX IF NOT EXISTS "song_requests_performance_id_created_at_idx" ON "song_requests"("performance_id", "created_at");
CREATE INDEX IF NOT EXISTS "booking_requests_singer_id_created_at_idx" ON "booking_requests"("singer_id", "created_at");
CREATE INDEX IF NOT EXISTS "follows_fan_id_idx" ON "follows"("fan_id");
