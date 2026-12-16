import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clampPageSize,
  nextCursor,
  parseQtDate,
  qtechWindow,
  toQtechPlayerNgr,
  toQtechRoundDetail,
  toQtechRoundsPage,
  toQtechTransactionsPage,
} from './qtechReportModel.js'

// The payloads below are the examples of the QT Common Wallet manual v2.50 (8.4.2, 8.5.2, 8.6.2, 8.7.2).

const ROUNDS = {
  totalCount: 1437,
  items: [
    {
      id: '568a420c46e0fb00015c0329',
      status: 'COMPLETED',
      totalBet: '9.00',
      totalPayout: '4347.77',
      currency: 'CNY',
      initiated: '2016-01-04T17:57:32.929+08:00[Asia/Shanghai]',
      completed: '2016-01-04T17:57:33.790+08:00[Asia/Shanghai]',
      operatorId: 'keyops',
      playerId: 'daniel',
      device: 'desktop',
      gameProvider: 'TK',
      gameProviderRoundId: '970101',
      gameId: 'TK-froggrog',
      gameCategory: 'CASINO/SLOT/5REEL',
      gameClientType: 'HTML5',
      totalJpContribution: '0.93386',
      totalJpPayout: '4347.77',
    },
  ],
  links: [
    {
      href: '/api/v1/game-rounds?size=100&from=2016-01-01T00%3A00%3A00&to=2016-01-25T00%3A00%3A00&cursor=1571289647423%2C5da7fa2ffeaff60001a0c5a6&playerId=daniel',
      method: 'GET',
      rel: 'next',
      name: 'Next',
    },
  ],
}

const DETAIL = {
  id: '568a420c46e0fb00015c0329',
  status: 'COMPLETED',
  totalBet: '8.00',
  totalPayout: '16.00',
  currency: 'CNY',
  initiated: '2017-04-03T15:47:48.462+08:00[Asia/Shanghai]',
  completed: '2017-04-03T15:47:55.270+08:00[Asia/Shanghai]',
  operatorId: 'keyops',
  playerId: 'daniel',
  device: 'desktop',
  gameProvider: 'TK',
  gameId: 'TK-froggrog',
  gameCategory: 'CASINO/SLOT/5REEL',
  gameClientType: 'HTML5',
  gameClientRoundId: '3465351',
  gameResultUrl: 'https://results.qt.invalid/r/1',
  gameResult: 'https://results.qt.invalid/r/1.json',
  totalJpContribution: '0.02',
  totalJpPayout: '0.00',
  gameTransactions: [
    { type: 'BET', created: '2017-04-03T15:47:48.462+08:00[Asia/Shanghai]', amount: '8.00', id: '58e1fe246bf1180001766439', status: 'COMPLETED' },
    { type: 'PAYOUT', created: '2017-04-03T15:47:55.270+08:00[Asia/Shanghai]', amount: '16.00', id: '58e1fe2b8542ff0001922ae2', betId: '58e1fe246bf1180001766439', status: 'COMPLETED' },
  ],
}

const TRANSACTIONS = {
  totalCount: 113,
  items: [
    {
      id: '56498d238e1707b38e03b9af', type: 'BET', amount: 25.0, balance: 4678.0, currency: 'CNY',
      created: '2015-10-22T20:34:58.303+08:00[Asia/Shanghai]', playerId: '1234', playerDevice: 'MOBILE',
      playerGameRoundId: '5649921c8e1707b399665538', gameProvider: 'TK', gameId: 'TK-froggrog',
      gameCategory: 'CASINO/SLOT/5REEL', gameClientType: 'HTML5',
    },
    {
      id: '564993098e1707b39b79ed2a', type: 'PAYOUT', amount: 10.0, balance: 4688.0, currency: 'CNY',
      created: '2015-10-22T20:34:59.703+08:00[Asia/Shanghai]', playerId: '1234', playerDevice: 'MOBILE',
      playerGameRoundId: '5649921c8e1707b399665538', gameProvider: 'TK', gameId: 'TK-froggrog',
      gameCategory: 'CASINO/SLOT/5REEL', gameClientType: 'HTML5', betId: '56498d238e1707b38e03b9af',
      jpPayout: '10.00', tableId: 'Poker001',
    },
  ],
  links: [{ href: '/api/v1/game-transactions?playerId=1234&size=100&cursor=abc%2C123', rel: 'next', name: 'Next', method: 'GET' }],
}

const NGR = {
  totalCount: 2,
  items: [
    { playerId: 'daniel', operatorId: 'keyops', operatorName: 'KeyOps', totalGames: 5, totalRounds: 43, totalBet: '600.00', totalPayout: '20.00', totalNGR: '580.00', currency: 'CNY' },
    { playerId: '42', operatorId: 'keyops', operatorName: 'KeyOps', totalGames: 1, totalRounds: 56, totalBet: '340.00', totalPayout: '1045.00', totalNGR: '-705.00', currency: 'INR' },
  ],
}

test("QT's zoned date-time becomes an ISO instant; anything unreadable is null", () => {
  assert.equal(parseQtDate('2016-01-04T17:57:32.929+08:00[Asia/Shanghai]'), '2016-01-04T09:57:32.929Z')
  assert.equal(parseQtDate('2026-12-08T10:00:00+05:30'), '2026-12-08T04:30:00.000Z')
  for (const bad of [undefined, null, '', 'soon', 12]) assert.equal(parseQtDate(bad), null, String(bad))
})

test('the next cursor is read from the rel=next link; the last page has none', () => {
  assert.equal(nextCursor(ROUNDS.links), '1571289647423,5da7fa2ffeaff60001a0c5a6')
  assert.equal(nextCursor([{ href: '/api/v1/game-rounds?size=20', rel: 'next' }]), null, 'a next link with no cursor')
  assert.equal(nextCursor([{ href: '/x?cursor=a', rel: 'prev' }]), null)
  for (const none of [undefined, null, [], 'x']) assert.equal(nextCursor(none), null)
})

test('a rounds page: figures as numbers, net is payout less bet, dates as instants', () => {
  const page = toQtechRoundsPage(ROUNDS)
  assert.equal(page.totalCount, 1437)
  assert.equal(page.nextCursor, '1571289647423,5da7fa2ffeaff60001a0c5a6')
  assert.deepEqual(page.items[0], {
    roundId: '568a420c46e0fb00015c0329',
    status: 'COMPLETED',
    gameId: 'TK-froggrog',
    gameName: null,
    gameProvider: 'TK',
    gameProviderRoundId: '970101',
    gameCategory: 'CASINO/SLOT/5REEL',
    gameClientType: 'HTML5',
    device: 'desktop',
    bonusType: null,
    currency: 'CNY',
    totalBet: 9,
    totalPayout: 4347.77,
    net: 4338.77,
    totalBonusBet: 0,
    totalJpContribution: 0.93386,
    totalJpPayout: 4347.77,
    initiated: '2016-01-04T09:57:32.929Z',
    completed: '2016-01-04T09:57:33.790Z',
  })
})

test('a page with no items, no count and no links is an empty last page', () => {
  assert.deepEqual(toQtechRoundsPage({}), { items: [], totalCount: 0, nextCursor: null })
  assert.deepEqual(toQtechRoundsPage(null), { items: [], totalCount: 0, nextCursor: null })
  assert.deepEqual(toQtechTransactionsPage(undefined), { items: [], totalCount: 0, nextCursor: null })
})

test('round details: the result links, the player and the wallet transactions', () => {
  const detail = toQtechRoundDetail(DETAIL)
  assert.equal(detail.roundId, '568a420c46e0fb00015c0329')
  assert.equal(detail.playerId, 'daniel')
  assert.equal(detail.operatorId, 'keyops')
  assert.equal(detail.gameClientRoundId, '3465351')
  assert.equal(detail.gameResultUrl, 'https://results.qt.invalid/r/1')
  assert.equal(detail.gameResultJsonUrl, 'https://results.qt.invalid/r/1.json')
  assert.equal(detail.totalBet, 8)
  assert.equal(detail.totalPayout, 16)
  assert.equal(detail.net, 8)
  assert.equal(detail.tableId, null)
  assert.deepEqual(detail.transactions, [
    { id: '58e1fe246bf1180001766439', type: 'BET', amount: 8, betId: null, status: 'COMPLETED', created: '2017-04-03T07:47:48.462Z', jpContribution: 0, jpPayout: 0 },
    { id: '58e1fe2b8542ff0001922ae2', type: 'PAYOUT', amount: 16, betId: '58e1fe246bf1180001766439', status: 'COMPLETED', created: '2017-04-03T07:47:55.270Z', jpContribution: 0, jpPayout: 0 },
  ])
})

test('a result link that is not http(s) is dropped', () => {
  const detail = toQtechRoundDetail({ ...DETAIL, gameResultUrl: 'javascript:alert(1)', gameResult: 'https://...' })
  assert.equal(detail.gameResultUrl, null)
  assert.equal(detail.gameResultJsonUrl, null, "the manual's placeholder is not a URL")
  assert.deepEqual(toQtechRoundDetail({ id: 'r1' }).transactions, [])
})

test('a transactions page reads the round id and the device from QT field names', () => {
  const page = toQtechTransactionsPage(TRANSACTIONS)
  assert.equal(page.totalCount, 113)
  assert.equal(page.nextCursor, 'abc,123')
  assert.deepEqual(page.items[1], {
    id: '564993098e1707b39b79ed2a',
    type: 'PAYOUT',
    amount: 10,
    balance: 4688,
    currency: 'CNY',
    created: '2015-10-22T12:34:59.703Z',
    roundId: '5649921c8e1707b399665538',
    gameId: 'TK-froggrog',
    gameName: null,
    gameProvider: 'TK',
    gameCategory: 'CASINO/SLOT/5REEL',
    gameClientType: 'HTML5',
    device: 'MOBILE',
    betId: '56498d238e1707b38e03b9af',
    tableId: 'Poker001',
    jpContribution: 0,
    jpPayout: 10,
  })
  assert.equal(page.items[0].betId, null)
  assert.equal(page.items[0].balance, 4678)
})

test("NGR is the player's own row", () => {
  const window = { fromInstant: '2026-12-01T00:00:00.000Z', toInstant: '2026-12-08T00:00:00.000Z' }
  assert.deepEqual(toQtechPlayerNgr(NGR, '42', window), {
    playerId: '42', hasActivity: true, totalGames: 1, totalRounds: 56, totalBet: 340, totalPayout: 1045, totalNgr: -705, currency: 'INR',
    from: window.fromInstant, to: window.toInstant,
  })
})

test('a player with no NGR row has no activity: never the first row of someone else', () => {
  const window = { fromInstant: '2026-12-01T00:00:00.000Z', toInstant: '2026-12-08T00:00:00.000Z' }
  const none = { playerId: '7', hasActivity: false, totalGames: 0, totalRounds: 0, totalBet: 0, totalPayout: 0, totalNgr: 0, currency: null, from: window.fromInstant, to: window.toInstant }
  assert.deepEqual(toQtechPlayerNgr(NGR, '7', window), none)
  assert.deepEqual(toQtechPlayerNgr({}, '7', window), none)
  // "4" is not "42": the match is exact.
  assert.equal(toQtechPlayerNgr(NGR, '4', window).hasActivity, false)
})

test('the window is the chosen days, written as local time in the whitelabel zone', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  const w = qtechWindow(new Date('2026-11-30T18:30:00Z'), new Date('2026-12-08T18:29:59.999Z'), 'Asia/Kolkata', now)
  assert.equal(w.from, '2026-12-01T00:00:00')
  assert.equal(w.to, '2026-12-08T23:59:59')
  assert.equal(w.fromInstant, '2026-11-30T18:30:00.000Z')
  assert.equal(w.toInstant, '2026-12-08T18:29:59.999Z')
})

test('with no dates the window is the last 30 days, ending now', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  const w = qtechWindow(null, null, 'Asia/Kolkata', now)
  assert.equal(w.to, '2026-12-08T15:30:00')
  assert.equal(w.from, '2026-11-08T15:30:00')
})

test('one missing end is filled in; a reversed window is refused', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  assert.equal(qtechWindow(new Date('2026-12-01T00:00:00Z'), null, 'UTC', now).to, '2026-12-08T10:00:00')
  assert.equal(qtechWindow(null, new Date('2026-12-01T00:00:00Z'), 'UTC', now).from, '2026-11-01T00:00:00')
  assert.throws(() => qtechWindow(new Date('2026-12-08T00:00:00Z'), new Date('2026-12-01T00:00:00Z'), 'UTC', now), /date range/i)
})

test('page size is 20 by default and kept within 1 to 100', () => {
  assert.equal(clampPageSize(undefined), 20)
  assert.equal(clampPageSize(null), 20)
  assert.equal(clampPageSize(50), 50)
  assert.equal(clampPageSize(0), 1)
  assert.equal(clampPageSize(-3), 1)
  assert.equal(clampPageSize(5000), 100)
  assert.equal(clampPageSize(Number.NaN), 20)
  assert.equal(clampPageSize(12.7), 12)
})
