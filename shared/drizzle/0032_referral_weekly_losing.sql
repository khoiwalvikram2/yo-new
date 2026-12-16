-- Referral "Losing" rewards (owner 2026-12-14): the direct referrer earns a % of the referee's weekly loss, Monday to
-- Monday IST. Casino Losing reads casino only, Sports Losing sports only, Total Losing both netted together. The
-- admin-backend job (referral/weekly-losing) writes one earning per rule, referee and week; the unique index makes a
-- second run, or two servers at once, a no-op. Safe to run twice.
ALTER TYPE "public"."referral_rule_type" ADD VALUE IF NOT EXISTS 'CASINO_LOSING';
--> statement-breakpoint
ALTER TYPE "public"."referral_rule_type" ADD VALUE IF NOT EXISTS 'SPORTS_LOSING';
--> statement-breakpoint
ALTER TYPE "public"."referral_rule_type" ADD VALUE IF NOT EXISTS 'TOTAL_LOSING';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "referral_earnings_weekly_losing_unique" ON "referral_earnings" USING btree ("tenant","rule_id","referee_id",("event_data"->>'periodFrom')) WHERE ("event_data"->>'eventType') = 'weekly_losing';
