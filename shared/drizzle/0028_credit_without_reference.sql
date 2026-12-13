-- CREDIT scheme without a credit reference (owner 2026-12-13). The credit reference (CR) and the Ref P/L built on it
-- are gone: a CREDIT account has chips (Deposit / Withdraw from its direct parent) and its game P/L is settled in the
-- Settlement Center, 100% of the subtree P/L since the last settlement, by its direct parent.
-- 1. Every existing CREDIT agent starts its Unsettled P/L at 0 from this migration, even one with an old settlement
--    from before 2026-11-02: one opening settlement of 0 (period created_at .. now). The app never posts a 0 CREDIT
--    settlement itself, and the settlement history leaves 0-amount CREDIT rows out. A second run finds the opening
--    row (0, POSTED, period_to on or after 2026-12-13) and inserts nothing.
-- 2. The CR-only rows of the chip ledger (kind CREDIT_REFERENCE; they moved no chips, amount 0) and the ledger's CR
--    columns go. The enum value CREDIT_REFERENCE stays in the type (PostgreSQL cannot drop an enum value); nothing
--    writes it any more.
-- 3. agents.credit_limit and users.credit_limit (the CR) are dropped. whitelabels.credit_limit (the whitelabel pool)
--    and agent_player_credits.credit_limit (the retired credit-limit model) stay.
-- Safe to run twice.
INSERT INTO "agent_settlements" ("agent_id", "period_from", "period_to", "total_amount", "currency", "status", "posted_at", "settled_by_agent_id", "created_at")
SELECT a."id", a."created_at", now(), 0, 'INR', 'POSTED', now(), a."parent_agent_id", now()
FROM "agents" a
WHERE a."scheme_type" = 'CREDIT'
	AND NOT EXISTS (
		SELECT 1 FROM "agent_settlements" s
		WHERE s."agent_id" = a."id" AND s."status" = 'POSTED' AND s."total_amount" = 0 AND s."period_to" >= '2026-12-13T00:00:00Z'
	);
--> statement-breakpoint
DELETE FROM "credit_chip_ledger" WHERE "kind" = 'CREDIT_REFERENCE' AND "amount" = 0;
--> statement-breakpoint
ALTER TABLE "credit_chip_ledger" DROP COLUMN IF EXISTS "credit_reference_before";
--> statement-breakpoint
ALTER TABLE "credit_chip_ledger" DROP COLUMN IF EXISTS "credit_reference_after";
--> statement-breakpoint
ALTER TABLE "agents" DROP COLUMN IF EXISTS "credit_limit";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "credit_limit";
