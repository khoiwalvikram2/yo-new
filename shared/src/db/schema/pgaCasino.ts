import { pgTable, serial, bigserial, varchar, integer, numeric, boolean, timestamp, jsonb, uuid, text, index, uniqueIndex } from 'drizzle-orm/pg-core'

/**
 * PGA (Power Game Aggregator, Operator API v1, seamless wallet). Provider key 'pgacasino'.
 *
 * pga_sessions: one row per launch. /launch hands back PGA's sessionId, but PGA already calls our
 * /balance while that launch is in flight, so the row is written first (launch_ref) and the
 * session id is filled in when /launch answers. Callbacks find the wallet a session plays from
 * (and the launched game, for a gameCode we do not list) through it.
 *
 * pga_transactions: the wallet ledger of every /transaction and /rollback callback, and their
 * idempotency record (guide §7.1): one row per (operation, tx_id), written in the same database
 * transaction as the booking, holding the response code and balance that a repeat of the same
 * txId must replay verbatim, refusals included. A /transaction row also keeps what it actually
 * moved (`moves`), so /rollback can reverse that exact record (§4.3: the rollback carries no
 * amount).
 */
export const pgaSessions = pgTable(
  'pga_sessions',
  {
    id: serial('id').primaryKey(),
    tenant: varchar('tenant', { length: 128 }).notNull(),
    userId: integer('user_id').notNull(),
    /** Our own id for the launch, written before PGA answers. */
    launchRef: uuid('launch_ref').notNull(),
    /** PGA's sessionId from /launch; null until /launch answered OK. */
    sessionId: varchar('session_id', { length: 128 }),
    walletType: varchar('wallet_type', { length: 16 }).notNull().default('cash'),
    gameId: integer('game_id'),
    gameCode: varchar('game_code', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pga_sessions_launch_ref_unique').on(table.launchRef),
    // Not unique: the guide does not promise PGA never hands the same sessionId to a later launch.
    index('pga_sessions_session_id_idx').on(table.sessionId),
    index('pga_sessions_user_created_idx').on(table.userId, table.createdAt),
  ]
)

export const pgaTransactions = pgTable(
  'pga_transactions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** 'transaction' | 'rollback' */
    operation: varchar('operation', { length: 16 }).notNull(),
    /** PGA's txId: the idempotency key of this callback. */
    txId: varchar('tx_id', { length: 64 }).notNull(),
    tenant: varchar('tenant', { length: 128 }),
    userId: integer('user_id'),
    playerId: varchar('player_id', { length: 64 }).notNull(),
    siteId: varchar('site_id', { length: 64 }),
    sessionId: varchar('session_id', { length: 128 }),
    providerId: varchar('provider_id', { length: 64 }),
    gameCode: varchar('game_code', { length: 128 }),
    gameType: varchar('game_type', { length: 32 }),
    roundId: varchar('round_id', { length: 128 }),
    roundClosed: boolean('round_closed'),
    roundType: varchar('round_type', { length: 16 }),
    currency: varchar('currency', { length: 8 }),
    debitAmount: numeric('debit_amount', { precision: 18, scale: 2 }),
    debitKind: varchar('debit_kind', { length: 32 }),
    creditAmount: numeric('credit_amount', { precision: 18, scale: 2 }),
    creditKind: varchar('credit_kind', { length: 32 }),
    /** Valid-turnover basis (guide §6.2); equal to the item amounts when PGA sent no stats. */
    validBet: numeric('valid_bet', { precision: 18, scale: 2 }),
    validWin: numeric('valid_win', { precision: 18, scale: 2 }),
    jackpotBet: numeric('jackpot_bet', { precision: 18, scale: 2 }),
    jackpotWin: numeric('jackpot_win', { precision: 18, scale: 2 }),
    /** On a /transaction: PGA's related txId (bookkeeping only). On a /rollback: the reversed txId. */
    refTxId: varchar('ref_tx_id', { length: 64 }),
    walletType: varchar('wallet_type', { length: 16 }),
    casinoBetId: uuid('casino_bet_id'),
    /** Every wallet movement this callback made: [{ wallet, amount }] with signed amounts. */
    moves: jsonb('moves'),
    /** The response: code and the balance it reported (replayed verbatim on a repeat). */
    code: varchar('code', { length: 32 }).notNull(),
    balance: numeric('balance', { precision: 18, scale: 2 }),
    message: text('message'),
    /** On a /transaction row: the /rollback txId that reversed it. */
    rolledBackBy: varchar('rolled_back_by', { length: 64 }),
    reason: varchar('reason', { length: 64 }),
    replayUrl: text('replay_url'),
    transactionTime: timestamp('transaction_time', { withTimezone: true }),
    traceId: varchar('trace_id', { length: 64 }),
    attempt: integer('attempt'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('pga_transactions_operation_tx_unique').on(table.operation, table.txId),
    index('pga_transactions_user_created_idx').on(table.userId, table.createdAt),
    index('pga_transactions_round_idx').on(table.roundId),
    index('pga_transactions_created_idx').on(table.createdAt),
  ]
)
