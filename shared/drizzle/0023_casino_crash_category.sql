-- The home page Crash Zone (user02): the admin marks a casino category as type 'crash' and its games fill the section.
-- Like 'lounge', a crash category never shows among the casino/slots lobby categories.
ALTER TYPE "public"."casino_category_type" ADD VALUE IF NOT EXISTS 'crash';
