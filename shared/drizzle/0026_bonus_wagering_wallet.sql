-- Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12). A roll_over campaign of type deposit or
-- daily_first_deposit can count main (cash) wallet stakes instead of bonus wallet stakes: its card credits nothing on
-- activation, needs deposit x wagering of main-wallet stakes placed after activation, and on completion pays the card's
-- bonus amount into the main wallet. 'bonus' is the behaviour before this column, and every existing campaign keeps it.
-- bonus_awards.wagering_wallet is the card's snapshot of its campaign's value; null (every card made before this
-- migration) means 'bonus'. Safe to run twice.
DO $$ BEGIN
	CREATE TYPE "wagering_wallet" AS ENUM ('bonus', 'main');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
ALTER TABLE "bonus_campaigns" ADD COLUMN IF NOT EXISTS "wagering_wallet" "wagering_wallet" NOT NULL DEFAULT 'bonus';
--> statement-breakpoint
ALTER TABLE "bonus_awards" ADD COLUMN IF NOT EXISTS "wagering_wallet" "wagering_wallet";
