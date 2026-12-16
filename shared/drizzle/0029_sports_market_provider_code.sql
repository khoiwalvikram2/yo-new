-- The feed gateway's own id for a sports market (2026-12-13). Fancy markets are created by user-backend at bet time
-- with a made-up market_code (f-<first 8 of event uuid>-<sanitized line id>), so /get-market-results could never find
-- them (reason market_mapping_missing). provider_market_code holds the fancy line's catalogue marketId: the `id` of a
-- /get-fancy-markets line (and of the odds socket's fancy-<eventCode> rows), the key the gateway's result bindings
-- use. Not the line's exMarketId hash. user-backend sets it only when the live line was matched by that id; existing
-- rows stay null (settled by hand as before). Not unique: the gateway's ids are unique per event, not globally.
-- Safe to run twice.
ALTER TABLE "sports_markets" ADD COLUMN IF NOT EXISTS "provider_market_code" varchar(64);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sports_markets_provider_code_idx" ON "sports_markets" USING btree ("provider_market_code");
