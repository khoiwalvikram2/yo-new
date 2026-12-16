-- One deposit can give a player several bonus cards and the player keeps one of them (client, 2026-12-12): claiming a card
-- cancels the other cards of the same deposit, and the player site lists deposits before their cards. deposit_ref names the
-- deposit that created a card: 'dr:<deposit_requests.id>', 'wlp:<welivepay_orders.id>', 'adj:<id>' for an admin manual
-- deposit. Cards made before this column get 'legacy:<first award id>': one player's deposit-bonus cards with the same
-- deposit amount awarded within 2 minutes of each other count as one deposit. Safe to run twice.
ALTER TABLE "bonus_awards" ADD COLUMN IF NOT EXISTS "deposit_ref" varchar(64);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bonus_awards_user_deposit_ref_idx" ON "bonus_awards" ("user_id", "deposit_ref");
--> statement-breakpoint
WITH ordered AS (
  SELECT id, user_id, trigger_amount, awarded_at,
         CASE WHEN awarded_at - lag(awarded_at) OVER w <= interval '2 minutes' THEN 0 ELSE 1 END AS starts_group
  FROM bonus_awards
  WHERE deposit_ref IS NULL AND trigger_amount IS NOT NULL AND type IN ('deposit', 'daily_first_deposit')
  WINDOW w AS (PARTITION BY user_id, trigger_amount ORDER BY awarded_at, id)
), grouped AS (
  SELECT id, user_id, trigger_amount,
         sum(starts_group) OVER (PARTITION BY user_id, trigger_amount ORDER BY awarded_at, id) AS grp
  FROM ordered
), named AS (
  SELECT id, 'legacy:' || min(id) OVER (PARTITION BY user_id, trigger_amount, grp) AS ref
  FROM grouped
)
UPDATE bonus_awards AS b SET deposit_ref = named.ref FROM named WHERE b.id = named.id;
