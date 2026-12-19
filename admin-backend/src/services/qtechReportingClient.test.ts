import test from 'node:test'
import assert from 'node:assert/strict'
import { QtechReportingError, createQtechReportingClient, qtechTokenLifetimeMs } from './qtechReportingClient.js'

const config = { baseUrl: 'https://qt.invalid/', username: 'operator user', password: 'p&ss=word' }
const page = { playerId: '42', from: '2026-12-01T00:00:00', to: '2026-12-08T23:59:59', size: 20, timeZone: 'Asia/Kolkata' }
const TOKEN: [number, unknown] = [200, { access_token: 'tok-1', expires_in: 21_600_000 }]

type Call = { url: string; method: string; headers: Record<string, string>; body?: string }

/** A fetch stub answering from a queue of [status, json] and recording every call. */
function stubFetch(responses: Array<[number, unknown]>) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), method: String(init.method), headers: (init.headers ?? {}) as Record<string, string>, body: init.body as string | undefined })
    const next = responses.shift()
    if (!next) throw new Error('unexpected fetch ' + url)
    const [status, json] = next
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

const clientWith = (responses: Array<[number, unknown]>, now?: () => number) => {
  const { calls, fetchImpl } = stubFetch(responses)
  return { calls, client: createQtechReportingClient({ getConfig: () => config, fetch: fetchImpl, now }) }
}

async function kindOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (err) {
    assert.ok(err instanceof QtechReportingError, `expected a QtechReportingError, got ${err}`)
    return err.kind
  }
  throw new Error('expected the call to fail')
}

test('expires_in is milliseconds at or above 86400, seconds below it, capped at 6 hours', () => {
  assert.equal(qtechTokenLifetimeMs(21_600_000), 21_600_000)
  assert.equal(qtechTokenLifetimeMs(3600), 3_600_000)
  assert.equal(qtechTokenLifetimeMs(21_600_000_000), 21_600_000)
  assert.equal(qtechTokenLifetimeMs(undefined), 21_600_000)
})

test('without QT credentials every call fails as not_configured and nothing is fetched', async () => {
  const { calls, fetchImpl } = stubFetch([])
  const client = createQtechReportingClient({ getConfig: () => null, fetch: fetchImpl })
  assert.equal(await kindOf(() => client.gameRounds(page)), 'not_configured')
  assert.equal(await kindOf(() => client.playerServiceUrl({ playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US', timeZone: 'Asia/Kolkata' })), 'not_configured')
  assert.equal(calls.length, 0)
})

test('game rounds: a password-grant token, then the search with the Time-Zone header', async () => {
  const { calls, client } = clientWith([TOKEN, [200, { totalCount: 0, items: [] }]])
  assert.deepEqual(await client.gameRounds(page), { totalCount: 0, items: [] })

  const tokenUrl = new URL(calls[0].url)
  assert.equal(calls[0].method, 'POST')
  assert.equal(tokenUrl.origin + tokenUrl.pathname, 'https://qt.invalid/v1/auth/token')
  assert.equal(tokenUrl.searchParams.get('grant_type'), 'password')
  assert.equal(tokenUrl.searchParams.get('username'), 'operator user')
  assert.equal(tokenUrl.searchParams.get('password'), 'p&ss=word')

  const url = new URL(calls[1].url)
  assert.equal(calls[1].method, 'GET')
  assert.equal(url.origin + url.pathname, 'https://qt.invalid/v1/game-rounds')
  assert.deepEqual(Object.fromEntries(url.searchParams), { playerId: '42', from: '2026-12-01T00:00:00', to: '2026-12-08T23:59:59', size: '20' })
  assert.equal(calls[1].headers.Authorization, 'Bearer tok-1')
  assert.equal(calls[1].headers['Time-Zone'], 'Asia/Kolkata')
})

test('a cursor is sent only when there is one', async () => {
  const { calls, client } = clientWith([TOKEN, [200, {}], [200, {}]])
  await client.gameTransactions({ ...page, cursor: '1571289647423,5da7fa2f' })
  await client.gameTransactions({ ...page, cursor: null })
  assert.equal(new URL(calls[1].url).pathname, '/v1/game-transactions')
  assert.equal(new URL(calls[1].url).searchParams.get('cursor'), '1571289647423,5da7fa2f')
  assert.equal(new URL(calls[2].url).searchParams.has('cursor'), false)
})

test('the token is fetched once and reused until it is about to expire', async () => {
  let clock = 1_000_000
  const { calls, client } = clientWith([TOKEN, [200, {}], [200, {}], [200, { access_token: 'tok-2', expires_in: 21_600_000 }], [200, {}]], () => clock)
  await client.gameRounds(page)
  await client.gameRounds(page)
  assert.equal(calls.filter((c) => c.url.includes('/auth/token')).length, 1)
  clock += 21_600_000 // past the cached lifetime
  await client.gameRounds(page)
  assert.equal(calls.filter((c) => c.url.includes('/auth/token')).length, 2)
  assert.equal(calls[4].headers.Authorization, 'Bearer tok-2')
})

test('a 401 drops the token and the call is retried once with a new one', async () => {
  const { calls, client } = clientWith([TOKEN, [401, { code: 'INVALID_TOKEN' }], [200, { access_token: 'tok-2', expires_in: 21_600_000 }], [200, { totalCount: 3 }]])
  assert.deepEqual(await client.gameRounds(page), { totalCount: 3 })
  assert.equal(calls[3].headers.Authorization, 'Bearer tok-2')
})

test('a second 401 is an auth failure, not another retry', async () => {
  const { calls, client } = clientWith([TOKEN, [401, {}], [200, { access_token: 'tok-2', expires_in: 21_600_000 }], [401, {}]])
  assert.equal(await kindOf(() => client.gameRounds(page)), 'auth')
  assert.equal(calls.length, 4)
})

test('a refused token request is an auth failure', async () => {
  const { client } = clientWith([[401, { code: 'LOGIN_FAILED' }]])
  assert.equal(await kindOf(() => client.gameRounds(page)), 'auth')
})

test('round details: the round id is path-encoded; a 404 is null, not an error', async () => {
  const { calls, client } = clientWith([TOKEN, [200, { id: 'r/1' }], [404, { code: 'NOT_FOUND' }]])
  assert.deepEqual(await client.gameRoundDetails({ roundId: 'r/1', timeZone: 'Asia/Kolkata' }), { id: 'r/1' })
  assert.equal(calls[1].url, 'https://qt.invalid/v1/game-rounds/r%2F1')
  assert.equal(calls[1].headers['Time-Zone'], 'Asia/Kolkata')
  assert.equal(await client.gameRoundDetails({ roundId: 'gone', timeZone: 'Asia/Kolkata' }), null)
})

test('NGR asks for the items of one player in the given window', async () => {
  const { calls, client } = clientWith([TOKEN, [200, { items: [] }]])
  await client.ngrPlayer({ playerId: '42', from: page.from, to: page.to, timeZone: 'Asia/Kolkata' })
  const url = new URL(calls[1].url)
  assert.equal(url.pathname, '/v1/ngr-player')
  assert.deepEqual(Object.fromEntries(url.searchParams), { playerId: '42', from: page.from, to: page.to, embed: 'items' })
  assert.equal(calls[1].headers['Time-Zone'], 'Asia/Kolkata')
})

test('the service URL posts the player wallet details (no time zone) and returns the url', async () => {
  const { calls, client } = clientWith([TOKEN, [200, { url: 'https://ps.qt.invalid/abc' }]])
  const url = await client.playerServiceUrl({ playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US' })
  assert.equal(url, 'https://ps.qt.invalid/abc')
  assert.equal(calls[1].method, 'POST')
  assert.equal(calls[1].url, 'https://qt.invalid/v1/players/42/service-url')
  assert.equal(calls[1].headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[1].body!), { currency: 'INR', country: 'IN', lang: 'en_US' })
})

test('a service URL answer without a url is unavailable', async () => {
  const { client } = clientWith([TOKEN, [200, {}]])
  assert.equal(await kindOf(() => client.playerServiceUrl({ playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US' })), 'unavailable')
})

test("a refused call keeps QT's error code (both spellings QT uses); anything else in the body is dropped", async () => {
  const codeOf = async (body: unknown) => {
    const { client } = clientWith([TOKEN, [400, body]])
    try {
      await client.playerServiceUrl({ playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US' })
    } catch (err) {
      assert.ok(err instanceof QtechReportingError)
      assert.equal(err.kind, 'validation')
      return err.qtCode
    }
    throw new Error('expected the call to fail')
  }
  assert.equal(await codeOf({ errorcode: 'TIME_ZONE_NOT_SUPPORTED', errormessage: 'Time zone is not available.' }), 'TIME_ZONE_NOT_SUPPORTED')
  assert.equal(await codeOf({ code: 'VALIDATION_ERROR', message: 'The request could not be processed due to validation error.' }), 'VALIDATION_ERROR')
  assert.equal(await codeOf({ errorcode: 'see https://qt.invalid/x?token=abc' }), undefined)
  assert.equal(await codeOf('not json'), undefined)
})

test('422 is a validation failure; a 5xx is unavailable', async () => {
  const { client } = clientWith([TOKEN, [422, { code: 'VALIDATION_ERROR' }], [503, { code: 'QT_NOT_AVAILABLE' }], [500, {}]])
  assert.equal(await kindOf(() => client.gameRounds(page)), 'validation')
  assert.equal(await kindOf(() => client.gameRounds(page)), 'unavailable')
  assert.equal(await kindOf(() => client.gameTransactions(page)), 'unavailable')
})

test('a call that outlives the timeout is a timeout; a network failure is unavailable', async () => {
  const hanging = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })) as unknown as typeof fetch
  const slow = createQtechReportingClient({ getConfig: () => config, fetch: hanging, timeoutMs: 10 })
  assert.equal(await kindOf(() => slow.gameRounds(page)), 'timeout')

  const down = createQtechReportingClient({ getConfig: () => config, fetch: (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch })
  assert.equal(await kindOf(() => down.gameRounds(page)), 'unavailable')
})

test('an error never carries the password or the token', async () => {
  const { client } = clientWith([TOKEN, [500, { message: 'boom' }]])
  try {
    await client.gameRounds(page)
    assert.fail('expected a failure')
  } catch (err) {
    const text = String((err as Error).message) + String((err as Error).stack)
    assert.ok(!text.includes('p&ss=word') && !text.includes('tok-1'))
  }
})
