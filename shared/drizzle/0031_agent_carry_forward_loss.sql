-- The agent's "Carry Forward Loss" switch (owner 2026-12-14). Commission scheme only: on, the loss of last week (what
-- the floor removed from the agent's commission) comes off this week's, one week only; off, every week stands alone.
-- Every agent that exists now was carrying (the rule applied to all since the week of 2026-10-19), so the column is
-- added as true for them; new agents then default to off. Safe to run twice: a second run adds nothing and the
-- default stays false.
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "carry_forward_loss" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "carry_forward_loss" SET DEFAULT false;
