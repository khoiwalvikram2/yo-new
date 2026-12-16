-- Every bookmaker market is called "Bookmaker" in admin and on the player sites (owner 2026-12-13). The provider
-- calls it e.g. "Bookmaker 0 Commission"; ingest now stores "Bookmaker" (storedMarketName), and this renames the rows
-- stored before. Bets carry no market name of their own (they read sports_markets.name), so they follow. Safe to rerun.
UPDATE "sports_markets" SET "name" = 'Bookmaker', "updated_at" = now() WHERE "type" = 'bookmaker' AND "name" IS DISTINCT FROM 'Bookmaker';
