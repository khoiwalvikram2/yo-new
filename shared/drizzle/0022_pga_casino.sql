CREATE TABLE IF NOT EXISTS "pga_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant" varchar(128) NOT NULL,
	"user_id" integer NOT NULL,
	"launch_ref" uuid NOT NULL,
	"session_id" varchar(128),
	"wallet_type" varchar(16) DEFAULT 'cash' NOT NULL,
	"game_id" integer,
	"game_code" varchar(128),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pga_sessions_launch_ref_unique" ON "pga_sessions" USING btree ("launch_ref");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pga_sessions_session_id_idx" ON "pga_sessions" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pga_sessions_user_created_idx" ON "pga_sessions" USING btree ("user_id","created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pga_transactions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"operation" varchar(16) NOT NULL,
	"tx_id" varchar(64) NOT NULL,
	"tenant" varchar(128),
	"user_id" integer,
	"player_id" varchar(64) NOT NULL,
	"site_id" varchar(64),
	"session_id" varchar(128),
	"provider_id" varchar(64),
	"game_code" varchar(128),
	"game_type" varchar(32),
	"round_id" varchar(128),
	"round_closed" boolean,
	"round_type" varchar(16),
	"currency" varchar(8),
	"debit_amount" numeric(18, 2),
	"debit_kind" varchar(32),
	"credit_amount" numeric(18, 2),
	"credit_kind" varchar(32),
	"valid_bet" numeric(18, 2),
	"valid_win" numeric(18, 2),
	"jackpot_bet" numeric(18, 2),
	"jackpot_win" numeric(18, 2),
	"ref_tx_id" varchar(64),
	"wallet_type" varchar(16),
	"casino_bet_id" uuid,
	"moves" jsonb,
	"code" varchar(32) NOT NULL,
	"balance" numeric(18, 2),
	"message" text,
	"rolled_back_by" varchar(64),
	"reason" varchar(64),
	"replay_url" text,
	"transaction_time" timestamp with time zone,
	"trace_id" varchar(64),
	"attempt" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pga_transactions_operation_tx_unique" ON "pga_transactions" USING btree ("operation","tx_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pga_transactions_user_created_idx" ON "pga_transactions" USING btree ("user_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pga_transactions_round_idx" ON "pga_transactions" USING btree ("round_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pga_transactions_created_idx" ON "pga_transactions" USING btree ("created_at");
