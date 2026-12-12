-- Bonus wagering contributions (owner approved 2026-12-12). One row per (bonus card, bet): the stake that bet counted
-- toward the card's wagering. A re-settled or re-declared result and a repeated provider callback find the row and
-- count nothing more; a rollback / re-declare / refund takes exactly that amount back while the card is still active
-- and marks the row reversed (reversed_at), so a later settlement of the same bet counts it once again. A card that
-- already completed keeps its wagering (its release stays paid). bet_ref: 'sports:<sports_bets.id>',
-- 'matka:<matka_bets.id>', 'casino:<provider>:<casino_bets.id>' (PGA: 'casino:pga:<casino_bets.id>:<txId>', one per
-- growth of the round's valid stake). Rows go with their card (ON DELETE CASCADE). Safe to run twice.
CREATE TABLE IF NOT EXISTS "bonus_wagering_contributions" (
	"id" serial PRIMARY KEY NOT NULL,
	"award_id" integer NOT NULL,
	"bet_ref" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "bonus_wagering_contributions" ADD CONSTRAINT "bonus_wagering_contributions_award_id_bonus_awards_id_fk" FOREIGN KEY ("award_id") REFERENCES "public"."bonus_awards"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "bonus_wagering_contributions_award_bet_ref_unique" ON "bonus_wagering_contributions" USING btree ("award_id","bet_ref");
