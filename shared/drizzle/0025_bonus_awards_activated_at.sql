-- When the player (or an admin) activated a bonus card (client, 2026-12-12): the player's bonus page shows, for a deposit,
-- which card was activated. Set by activateBonusAwardCore (both the instant cash -> completed and the bonus wallet ->
-- active paths), by switchBonusAwardCore on the new card, and by the admin manual grant that inserts its card active.
-- Null for a card never activated. Safe to run twice.
ALTER TABLE "bonus_awards" ADD COLUMN IF NOT EXISTS "activated_at" timestamp with time zone;
--> statement-breakpoint
-- Backfill, an APPROXIMATION: the activation time was never recorded, so cards that were activated (status active or
-- completed) get their award time. Cards cancelled or expired after being activated cannot be told apart from those
-- never activated and stay null.
UPDATE "bonus_awards" SET "activated_at" = "awarded_at" WHERE "activated_at" IS NULL AND "status" IN ('active', 'completed');
