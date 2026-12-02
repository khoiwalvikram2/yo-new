import test from 'node:test'
import assert from 'node:assert/strict'
import {
  qtechPlayerParamsSchema,
  qtechPromotionStatusSchema,
  qtechRewardsSchema,
  qtechRollbackSchema,
  qtechTransactionSchema,
  qtechVerifySessionQuerySchema,
} from './qtechCallbackSchemas.js'
import { parseQtechPlayerId, qtechGameAccessCode, splitAmount } from './qtechCasinoService.js'
import { qtechDeviceFor, qtechLaunchWalletType, qtechReturnUrl } from './qtechCasinoLaunchService.js'

const debit = {
  txnType: 'DEBIT', txnId: '5693761657f5d346ec6749a1', playerId: '42', roundId: 'round-1', amount: 10.5,
  currency: 'INR', gameId: 'TK-froggrog', completed: 'false',
}

test('a manual withdrawal parses; completed stays the string QT sends', () => {
  const parsed = qtechTransactionSchema.parse(debit)
  assert.equal(parsed.txnType, 'DEBIT'); assert.equal(parsed.amount, 10.5); assert.equal(parsed.completed, 'false')
  assert.equal(qtechTransactionSchema.parse({ ...debit, completed: 'true' }).completed, 'true')
  assert.equal(qtechTransactionSchema.parse({ ...debit, completed: 'TRUE' }).completed, 'true')
  assert.equal(qtechTransactionSchema.parse({ ...debit, completed: true }).completed, 'true', 'a boolean is tolerated')
})

test('unknown fields are accepted (future compatibility) and dropped', () => {
  const parsed = qtechTransactionSchema.parse({ ...debit, someFutureField: { a: 1 }, jpContributions: [{ id: 'x', amount: 1, balance: 2 }] })
  assert.equal('someFutureField' in parsed, false)
  assert.ok(qtechRollbackSchema.safeParse({ betId: 'b', txnId: 't', playerId: '42', roundId: 'r', amount: 1, currency: 'INR', newThing: 1 }).success)
  assert.ok(qtechRewardsSchema.safeParse({ rewardType: 'T', rewardTitle: 'Cup', txnId: 't', playerId: '42', amount: 5, currency: 'INR', extra: true }).success)
})

test('amounts must be complete decimals', () => {
  assert.equal(qtechTransactionSchema.parse({ ...debit, amount: '12.34' }).amount, 12.34)
  for (const amount of ['1junk', '', 'Infinity', '0x10', null, undefined, {}]) {
    assert.equal(qtechTransactionSchema.safeParse({ ...debit, amount }).success, false, JSON.stringify(amount))
  }
})

test('required fields, txnType and completed are enforced', () => {
  for (const key of ['txnType', 'txnId', 'playerId', 'roundId', 'amount', 'currency', 'gameId', 'completed']) {
    const body: Record<string, unknown> = { ...debit }
    delete body[key]
    assert.equal(qtechTransactionSchema.safeParse(body).success, false, key)
  }
  assert.equal(qtechTransactionSchema.safeParse({ ...debit, txnType: 'REFUND' }).success, false)
  assert.equal(qtechTransactionSchema.safeParse({ ...debit, completed: 'maybe' }).success, false)
  assert.equal(qtechTransactionSchema.safeParse({ ...debit, txnId: 'x'.repeat(129) }).success, false, 'ids fit casino_bets columns')
})

test('rewards need a reward type (the verifier sends one without it and expects REQUEST_DECLINED)', () => {
  const reward = { rewardType: 'TOURNAMENT_REWARD', rewardTitle: 'Cup', txnId: 't-1', playerId: '42', amount: 1200, currency: 'INR', created: '2015-10-22T20:34:59.703+08:00[Asia/Shanghai]' }
  assert.ok(qtechRewardsSchema.safeParse(reward).success)
  const { rewardType: _omit, ...missing } = reward
  assert.equal(qtechRewardsSchema.safeParse(missing).success, false)
})

test('rollback: betId and txnId are required; completed is optional', () => {
  const rollback = { betId: 'bet-1', txnId: 'rb-1', playerId: '42', roundId: 'r', amount: 10, currency: 'INR', gameId: 'g', completed: 'true' }
  assert.ok(qtechRollbackSchema.safeParse(rollback).success)
  const { completed: _c, gameId: _g, ...minimal } = rollback
  assert.ok(qtechRollbackSchema.safeParse(minimal).success)
  for (const key of ['betId', 'txnId', 'playerId', 'roundId', 'currency']) {
    const body: Record<string, unknown> = { ...rollback }
    delete body[key]
    assert.equal(qtechRollbackSchema.safeParse(body).success, false, key)
  }
})

test('path and query parameters', () => {
  assert.ok(qtechPlayerParamsSchema.safeParse({ playerId: '42' }).success)
  assert.equal(qtechPlayerParamsSchema.safeParse({ playerId: '' }).success, false)
  assert.ok(qtechVerifySessionQuerySchema.safeParse({}).success)
  assert.ok(qtechPromotionStatusSchema.safeParse({ bonusId: 1, playerId: '42', status: 'COMPLETED', more: 1 }).success)
})

test('playerId is our users.id as a positive integer string', () => {
  assert.equal(parseQtechPlayerId('42'), 42)
  for (const bad of ['', '0', '-1', '1.5', '42_1234', 'abc', '99999999999', '2147483648', ' 42']) assert.equal(parseQtechPlayerId(bad), null, bad)
})

test('splitAmount gives parts that add up exactly', () => {
  assert.deepEqual(splitAmount(0.1, 3), [0.04, 0.03, 0.03])
  assert.deepEqual(splitAmount(10, 2), [5, 5])
  assert.deepEqual(splitAmount(0, 2), [0, 0])
  assert.deepEqual(splitAmount(5, 0), [])
  for (const [total, n] of [[100.01, 7], [0.05, 9], [271.5, 3]] as const) {
    const parts = splitAmount(total, n)
    assert.equal(Math.round(parts.reduce((s, p) => s + p, 0) * 100), Math.round(total * 100))
  }
})

test('per-game refusals map to QT codes', () => {
  assert.equal(qtechGameAccessCode({ reason: 'max_win_reached', message: '' }), 'LIMIT_EXCEEDED')
  assert.equal(qtechGameAccessCode({ reason: 'bet_disabled', message: '' }), 'LIMIT_EXCEEDED')
  assert.equal(qtechGameAccessCode({ reason: 'premium_only', message: '' }), 'ACCOUNT_BLOCKED')
  assert.equal(qtechGameAccessCode({ reason: 'vip_tier', message: '' }), 'ACCOUNT_BLOCKED')
})

test('launch: return URL is the whitelabel domain; the override applies only outside production', () => {
  assert.equal(qtechReturnUrl({ domain: 'Royal-Spin.com' }), 'https://royal-spin.com/')
  assert.equal(qtechReturnUrl({ domain: 'https://royal-spin.com/path' }), 'https://royal-spin.com/')
  assert.equal(qtechReturnUrl({ domain: '' }), null)
  assert.equal(qtechReturnUrl({ domain: null }), null)
  assert.equal(qtechReturnUrl({ domain: 'site.com', redirectOverride: 'http://localhost:5173/', nodeEnv: 'development' }), 'http://localhost:5173/')
  assert.equal(qtechReturnUrl({ domain: 'site.com', redirectOverride: 'http://localhost:5173/', nodeEnv: 'production' }), 'https://site.com/')
})

test('launch: device from the user agent', () => {
  assert.equal(qtechDeviceFor('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'mobile')
  assert.equal(qtechDeviceFor('Mozilla/5.0 (Linux; Android 14) Mobile'), 'mobile')
  assert.equal(qtechDeviceFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'desktop')
  assert.equal(qtechDeviceFor(undefined), 'desktop')
})

test('launch: wallet choice', () => {
  const base = { creditPlayer: false, hasActiveCasinoBonus: true, bonusBalance: 50 }
  assert.equal(qtechLaunchWalletType({ ...base, requested: 'bonus' }), 'bonus')
  assert.equal(qtechLaunchWalletType({ ...base, requested: 'referralBonus' }), 'referralBonus')
  assert.equal(qtechLaunchWalletType({ ...base, requested: 'balance' }), 'cash')
  assert.equal(qtechLaunchWalletType({ ...base, requested: undefined }), 'bonus', 'no header: an active funded casino bonus')
  assert.equal(qtechLaunchWalletType({ ...base, requested: undefined, bonusBalance: 0 }), 'cash')
  assert.equal(qtechLaunchWalletType({ ...base, requested: undefined, hasActiveCasinoBonus: false }), 'cash')
  for (const requested of ['bonus', 'referralBonus', 'balance', undefined] as const) {
    assert.equal(qtechLaunchWalletType({ ...base, creditPlayer: true, requested }), 'cash', 'credit players play their chips in cash')
  }
})
