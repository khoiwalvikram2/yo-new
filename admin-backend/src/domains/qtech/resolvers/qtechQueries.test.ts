import test from 'node:test'
import assert from 'node:assert/strict'
import { QtechReportingError, type QtechReportingClient, type QtechReportingErrorKind } from '../../../services/qtechReportingClient.js'
import { createQtechQueryResolvers, qtechAdminMessage, type QtechQueryDeps } from './qtechQueries.js'

const ROUND = {
  id: 'r-1', status: 'COMPLETED', totalBet: '10.00', totalPayout: '25.00', currency: 'INR', playerId: '42',
  initiated: '2026-12-08T10:00:00+05:30[Asia/Kolkata]', completed: '2026-12-08T10:00:05+05:30[Asia/Kolkata]',
  gameProvider: 'TK', gameId: 'TK-froggrog', gameCategory: 'CASINO/SLOT/5REEL',
}
const TXN = { id: 't-1', type: 'BET', amount: 10, balance: 90, currency: 'INR', playerGameRoundId: 'r-1', gameId: 'TK-froggrog', created: '2026-12-08T10:00:00+05:30[Asia/Kolkata]' }

type Harness = { resolvers: ReturnType<typeof createQtechQueryResolvers>; calls: Array<[string, any]>; order: string[] }

/** Resolvers over a fake QT client and a fake scope; `overrides` replaces a client method or a dependency. */
function harness(overrides: Partial<QtechReportingClient> = {}, deps: Partial<QtechQueryDeps> = {}): Harness {
  const calls: Array<[string, any]> = []
  const order: string[] = []
  const record = (name: string, answer: unknown) => async (args: any) => {
    calls.push([name, args])
    order.push('qt')
    return answer
  }
  const client: QtechReportingClient = {
    gameRounds: record('gameRounds', { totalCount: 1, items: [ROUND], links: [{ rel: 'next', href: '/api/v1/game-rounds?cursor=c2' }] }),
    gameRoundDetails: record('gameRoundDetails', { ...ROUND, gameTransactions: [] }),
    gameTransactions: record('gameTransactions', { totalCount: 1, items: [TXN] }),
    ngrPlayer: record('ngrPlayer', { items: [{ playerId: '42', totalGames: 2, totalRounds: 9, totalBet: '100.00', totalPayout: '60.00', totalNGR: '40.00', currency: 'INR' }] }),
    playerServiceUrl: record('playerServiceUrl', 'https://ps.qt.invalid/abc') as any,
    reset() {},
    ...overrides,
  }
  const resolvers = createQtechQueryResolvers({
    client,
    requireAccess: (ctx: any) => {
      order.push('access')
      if (!ctx?.user) throw new Error('Unauthorized: authentication required')
    },
    resolvePlayer: async (_ctx: any, playerId: unknown) => {
      order.push('player')
      if (playerId === '999') throw new Error('Player not found')
      return { userId: Number(playerId), tenant: 'wl-1' }
    },
    timeZoneOf: async () => 'Asia/Kolkata',
    currencyOf: async () => 'INR',
    gameNames: async () => new Map([['TK-froggrog', 'Frog Grog']]),
    now: () => new Date('2026-12-08T10:00:00Z'),
    ...deps,
  })
  return { resolvers, calls, order }
}

const ctx = { user: { sub: '1' } }

test('every query checks access first, then the player, and only then asks QT', async () => {
  for (const name of ['qtechGameRounds', 'qtechRoundDetail', 'qtechGameTransactions', 'qtechPlayerNgr', 'qtechPlayerServiceUrl'] as const) {
    const h = harness()
    await assert.rejects(h.resolvers[name](null, { playerId: 'nonsense', roundId: '', cursor: 'x'.repeat(999) }, {}), /Unauthorized/, name)
    assert.deepEqual(h.order, ['access'], `${name}: nothing after a refused session`)

    const ok = harness()
    await ok.resolvers[name](null, { playerId: '42', roundId: 'r-1' }, ctx)
    assert.deepEqual(ok.order, ['access', 'player', 'qt'], name)
  }
})

test("a player outside the caller's scope is refused before QT is asked", async () => {
  const h = harness()
  await assert.rejects(h.resolvers.qtechGameRounds(null, { playerId: '999' }, ctx), /^Error: Player not found$/)
  assert.equal(h.calls.length, 0)
})

test('game rounds: the player id, the whitelabel zone, the chosen days and the page reach QT', async () => {
  const h = harness()
  const page = await h.resolvers.qtechGameRounds(null, { playerId: '42', dateFrom: '2026-12-01', dateTo: '2026-12-07', pageSize: 500, cursor: 'c1' }, ctx)
  assert.deepEqual(h.calls[0], ['gameRounds', { playerId: '42', from: '2026-12-01T00:00:00', to: '2026-12-07T23:59:59', size: 100, cursor: 'c1', timeZone: 'Asia/Kolkata' }])
  assert.equal(page.totalCount, 1)
  assert.equal(page.nextCursor, 'c2')
  assert.equal(page.items[0].roundId, 'r-1')
  assert.equal(page.items[0].net, 15)
  assert.equal(page.items[0].gameName, 'Frog Grog', "the game's name comes from GW's catalogue")
})

test('with no dates the reports cover the last 30 days, 20 rows a page', async () => {
  const h = harness()
  await h.resolvers.qtechGameTransactions(null, { playerId: '42' }, ctx)
  assert.deepEqual(h.calls[0], ['gameTransactions', { playerId: '42', from: '2026-11-08T15:30:00', to: '2026-12-08T15:30:00', size: 20, cursor: null, timeZone: 'Asia/Kolkata' }])
})

test('a game QT names that the catalogue does not know keeps a null name', async () => {
  const h = harness({}, { gameNames: async () => new Map() })
  const page = await h.resolvers.qtechGameTransactions(null, { playerId: '42' }, ctx)
  assert.equal(page.items[0].gameName, null)
  assert.equal(page.items[0].roundId, 'r-1')
})

test('an unreadable date or an oversized cursor is refused before QT is asked', async () => {
  const h = harness()
  await assert.rejects(h.resolvers.qtechGameRounds(null, { playerId: '42', dateFrom: 'yesterday-ish' }, ctx), /Invalid date range/)
  await assert.rejects(h.resolvers.qtechGameRounds(null, { playerId: '42', dateFrom: '2026-12-07', dateTo: '2026-12-01' }, ctx), /Invalid date range/)
  await assert.rejects(h.resolvers.qtechGameRounds(null, { playerId: '42', cursor: 'x'.repeat(513) }, ctx), /Invalid cursor/)
  assert.equal(h.calls.length, 0)
})

test("round details are returned only when QT says the round is this player's", async () => {
  const mine = harness()
  const detail = await mine.resolvers.qtechRoundDetail(null, { playerId: '42', roundId: ' r-1 ' }, ctx)
  assert.deepEqual(mine.calls[0], ['gameRoundDetails', { roundId: 'r-1', timeZone: 'Asia/Kolkata' }])
  assert.equal(detail?.roundId, 'r-1')
  assert.equal(detail?.gameName, 'Frog Grog')

  const someoneElses = harness()
  assert.equal(await someoneElses.resolvers.qtechRoundDetail(null, { playerId: '7', roundId: 'r-1' }, ctx), null, "player 42's round asked for as player 7")

  const unknown = harness({ gameRoundDetails: async () => null })
  assert.equal(await unknown.resolvers.qtechRoundDetail(null, { playerId: '42', roundId: 'gone' }, ctx), null)
})

test('a missing or oversized round id is refused before QT is asked', async () => {
  const h = harness()
  for (const bad of ['', '   ', 'x'.repeat(129), null, undefined]) {
    await assert.rejects(h.resolvers.qtechRoundDetail(null, { playerId: '42', roundId: bad }, ctx), /Invalid round ID/, String(bad))
  }
  assert.equal(h.calls.length, 0)
})

test("NGR is the player's own row over the chosen window", async () => {
  const h = harness()
  const ngr = await h.resolvers.qtechPlayerNgr(null, { playerId: '42', dateFrom: '2026-12-01', dateTo: '2026-12-07' }, ctx)
  assert.deepEqual(h.calls[0], ['ngrPlayer', { playerId: '42', from: '2026-12-01T00:00:00', to: '2026-12-07T23:59:59', timeZone: 'Asia/Kolkata' }])
  assert.deepEqual(ngr, {
    playerId: '42', hasActivity: true, totalGames: 2, totalRounds: 9, totalBet: 100, totalPayout: 60, totalNgr: 40, currency: 'INR',
    from: '2026-11-30T18:30:00.000Z', to: '2026-12-07T18:29:59.999Z',
  })
  const other = harness()
  assert.equal((await other.resolvers.qtechPlayerNgr(null, { playerId: '7' }, ctx)).hasActivity, false)
})

test("the history page is asked for in the whitelabel's currency, with no time zone", async () => {
  // QT answers 400 TIME_ZONE_NOT_SUPPORTED to timeZone "Asia/Kolkata" here (asiasport, 2026-12-19); the field is optional.
  const h = harness({}, { currencyOf: async () => 'BDT', timeZoneOf: async () => 'Asia/Dhaka' })
  assert.deepEqual(await h.resolvers.qtechPlayerServiceUrl(null, { playerId: '42' }, ctx), { url: 'https://ps.qt.invalid/abc' })
  assert.deepEqual(h.calls[0], ['playerServiceUrl', { playerId: '42', currency: 'BDT', country: 'IN', lang: 'en_US' }])
})

test('a refused history page names the page, not dates (the button sends none)', async () => {
  const h = harness({ playerServiceUrl: async () => { throw new QtechReportingError('validation', 'QT service-url failed: 400', 400) } })
  await assert.rejects(h.resolvers.qtechPlayerServiceUrl(null, { playerId: '42' }, ctx), (err: Error) => {
    assert.match(err.message, /^QTech did not accept the request/)
    assert.match(err.message, /history page/)
    assert.doesNotMatch(err.message, /date/i)
    return true
  })
})

test('a history link that is not a web address is not handed to the browser', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,<p>x</p>', 'ftp://ps.qt.invalid/abc', 'https://', '//ps.qt.invalid/abc', '']) {
    const h = harness({ playerServiceUrl: (async () => url) as any })
    await assert.rejects(h.resolvers.qtechPlayerServiceUrl(null, { playerId: '42' }, ctx), /QTech is not available right now/, url)
  }
  const ok = harness({ playerServiceUrl: (async () => 'http://ps.qt.invalid/abc?x=1') as any })
  assert.deepEqual(await ok.resolvers.qtechPlayerServiceUrl(null, { playerId: '42' }, ctx), { url: 'http://ps.qt.invalid/abc?x=1' })
})

test('a QT failure reaches the admin as a plain message; nothing else is rewritten', async () => {
  const messages: Record<QtechReportingErrorKind, RegExp> = {
    not_configured: /^Error: QTech is not configured on this server$/,
    auth: /^Error: QTech refused this server's credentials$/,
    validation: /^Error: QTech did not accept the request/,
    timeout: /^Error: QTech did not answer in time/,
    unavailable: /^Error: QTech is not available right now/,
  }
  for (const [kind, pattern] of Object.entries(messages) as Array<[QtechReportingErrorKind, RegExp]>) {
    const fail = async () => { throw new QtechReportingError(kind, `QT game-rounds failed: secret-detail-${kind}`, 500) }
    const h = harness({ gameRounds: fail, gameRoundDetails: fail, playerServiceUrl: fail })
    await assert.rejects(h.resolvers.qtechGameRounds(null, { playerId: '42' }, ctx), pattern, kind)
    await assert.rejects(h.resolvers.qtechRoundDetail(null, { playerId: '42', roundId: 'r-1' }, ctx), pattern, kind)
    await assert.rejects(h.resolvers.qtechPlayerServiceUrl(null, { playerId: '42' }, ctx), pattern, kind)
    assert.ok(!qtechAdminMessage(new QtechReportingError(kind, 'secret-detail')).includes('secret-detail'))
  }
  const bug = harness({ gameRounds: async () => { throw new TypeError('boom') } })
  await assert.rejects(bug.resolvers.qtechGameRounds(null, { playerId: '42' }, ctx), /^TypeError: boom$/)
})
