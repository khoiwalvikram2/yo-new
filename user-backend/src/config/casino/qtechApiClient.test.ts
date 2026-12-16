import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createQtechApiClient,
  qtechLaunchUrlBody,
  qtechTokenLifetimeMs,
  QTECH_MAX_TOKEN_LIFETIME_MS,
  QTECH_TOKEN_SAFETY_MARGIN_MS,
  type QtechLaunchUrlParams,
} from './qtechApiClient.js'

const config = { baseUrl: 'https://qt.invalid/', username: 'operator user', password: 'p&ss=word' }
const launch: QtechLaunchUrlParams = {
  gameId: 'TK-froggrog', playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US', mode: 'real',
  device: 'mobile', returnUrl: 'https://site.invalid/', walletSessionId: 'session-1',
}

type Call = { url: string; method: string; auth?: string; body?: string }

/** A fetch stub answering from a queue of [status, json] and recording every call. */
function stubFetch(responses: Array<[number, unknown]>) {
  const calls: Call[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ url: String(url), method: String(init.method), auth: headers.Authorization, body: init.body as string | undefined })
    const next = responses.shift()
    if (!next) throw new Error('unexpected fetch ' + url)
    const [status, json] = next
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

test('expires_in is milliseconds at or above 86400, seconds below it, capped at 6 hours', () => {
  assert.equal(qtechTokenLifetimeMs(21_600_000), 21_600_000, "QT's documented 6h in ms")
  assert.equal(qtechTokenLifetimeMs(3_600_000), 3_600_000)
  assert.equal(qtechTokenLifetimeMs(86_400), 86_400, 'the threshold itself reads as ms')
  assert.equal(qtechTokenLifetimeMs(3600), 3_600_000, 'small values are seconds')
  assert.equal(qtechTokenLifetimeMs(21_600_000_000), QTECH_MAX_TOKEN_LIFETIME_MS, 'never cached past 6h')
  assert.equal(qtechTokenLifetimeMs(86_399), QTECH_MAX_TOKEN_LIFETIME_MS, '86399 s is a day, capped')
  for (const bad of [undefined, null, 0, -5, 'abc', Number.NaN]) assert.equal(qtechTokenLifetimeMs(bad), QTECH_MAX_TOKEN_LIFETIME_MS, String(bad))
  assert.equal(qtechTokenLifetimeMs('600000'), 600_000, 'a numeric string is read too')
})

test('the token request is a password grant with encoded credentials', async () => {
  const { calls, fetchImpl } = stubFetch([[200, { access_token: 'tok-1', expires_in: 21_600_000 }]])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  assert.equal(await client.getAccessToken(), 'tok-1')
  assert.equal(calls.length, 1)
  const url = new URL(calls[0].url)
  assert.equal(calls[0].method, 'POST')
  assert.equal(url.origin + url.pathname, 'https://qt.invalid/v1/auth/token', 'trailing slash of the base is dropped')
  assert.equal(url.searchParams.get('grant_type'), 'password')
  assert.equal(url.searchParams.get('response_type'), 'token')
  assert.equal(url.searchParams.get('username'), 'operator user')
  assert.equal(url.searchParams.get('password'), 'p&ss=word')
})

test('a token is cached until 5 minutes before expiry, then refreshed', async () => {
  let clock = 1_000_000
  const { calls, fetchImpl } = stubFetch([
    [200, { access_token: 'tok-1', expires_in: 3_600_000 }],
    [200, { access_token: 'tok-2', expires_in: 3_600_000 }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl, now: () => clock })
  assert.equal(await client.getAccessToken(), 'tok-1')
  clock += 3_600_000 - QTECH_TOKEN_SAFETY_MARGIN_MS - 1
  assert.equal(await client.getAccessToken(), 'tok-1', 'still inside the window')
  assert.equal(calls.length, 1)
  clock += 1
  assert.equal(await client.getAccessToken(), 'tok-2', 'refreshed 5 minutes early')
  assert.equal(calls.length, 2)
})

test('concurrent callers share one in-flight token request', async () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let requests = 0
  const fetchImpl = (async () => {
    requests++
    await gate
    return new Response(JSON.stringify({ access_token: 'shared', expires_in: 21_600_000 }), { status: 200 })
  }) as unknown as typeof fetch
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  const waiting = Promise.all(Array.from({ length: 5 }, () => client.getAccessToken()))
  release()
  assert.deepEqual(await waiting, Array(5).fill('shared'))
  assert.equal(requests, 1)
})

test('a failed token request throws and is not cached', async () => {
  const { calls, fetchImpl } = stubFetch([
    [401, { code: 'LOGIN_FAILED' }],
    [200, { access_token: 'tok-ok', expires_in: 21_600_000 }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  await assert.rejects(client.getAccessToken(), /QT auth failed: 401/)
  assert.equal(await client.getAccessToken(), 'tok-ok')
  assert.equal(calls.length, 2)
})

test('launch-url sends the bearer token and the documented body', async () => {
  const { calls, fetchImpl } = stubFetch([
    [200, { access_token: 'tok-1', expires_in: 21_600_000 }],
    [200, { url: 'https://games.invalid/play?x=1' }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  const url = await client.getGameLaunchUrl({ ...launch, displayName: 'neo', ipAddress: '203.0.113.9', maxWinAmount: 5000 })
  assert.equal(url, 'https://games.invalid/play?x=1')
  assert.equal(calls[1].url, 'https://qt.invalid/v1/games/TK-froggrog/launch-url')
  assert.equal(calls[1].method, 'POST')
  assert.equal(calls[1].auth, 'Bearer tok-1')
  assert.deepEqual(JSON.parse(calls[1].body!), {
    playerId: '42', currency: 'INR', country: 'IN', lang: 'en_US', mode: 'real', device: 'mobile',
    returnUrl: 'https://site.invalid/', walletSessionId: 'session-1', displayName: 'neo', ipAddress: '203.0.113.9', maxWinAmount: 5000,
  })
})

test('maxWinAmount is sent only when positive; empty optionals are left out', () => {
  for (const maxWinAmount of [undefined, 0, -1, Number.NaN]) {
    const body = qtechLaunchUrlBody({ ...launch, maxWinAmount })
    assert.equal('maxWinAmount' in body, false, String(maxWinAmount))
    assert.equal('displayName' in body, false)
    assert.equal('ipAddress' in body, false)
    assert.equal('tableId' in body, false)
  }
  assert.equal(qtechLaunchUrlBody({ ...launch, maxWinAmount: 0.5 }).maxWinAmount, 0.5)
})

test('a 401 drops the cached token and retries exactly once with a new one', async () => {
  const { calls, fetchImpl } = stubFetch([
    [200, { access_token: 'stale', expires_in: 21_600_000 }],
    [401, { code: 'INVALID_TOKEN', message: 'Missing, invalid or expired access token' }],
    [200, { access_token: 'fresh', expires_in: 21_600_000 }],
    [200, { url: 'https://games.invalid/ok' }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  assert.equal(await client.getGameLaunchUrl(launch), 'https://games.invalid/ok')
  assert.deepEqual(calls.map((c) => c.auth), [undefined, 'Bearer stale', undefined, 'Bearer fresh'])
  // The fresh token is now the cached one.
  assert.equal(await client.getAccessToken(), 'fresh')
  assert.equal(calls.length, 4)
})

test('a second 401 is thrown, not retried again, and leaves no token cached', async () => {
  const { calls, fetchImpl } = stubFetch([
    [200, { access_token: 'a', expires_in: 21_600_000 }],
    [401, {}],
    [200, { access_token: 'b', expires_in: 21_600_000 }],
    [401, {}],
    [200, { access_token: 'c', expires_in: 21_600_000 }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  await assert.rejects(client.getGameLaunchUrl(launch), /QT launch-url failed: 401/)
  assert.equal(calls.length, 4)
  assert.equal(await client.getAccessToken(), 'c', 'the next call starts with a new token')
})

test('a late 401 for an already-replaced token does not evict the newer token', async () => {
  // Launches A and B both start on token "old". A's 401 arrives first: A re-authenticates
  // ("new2") and succeeds. B's 401 for "old" arrives after that and must reuse "new2", not throw
  // it away and authenticate a third time.
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  let tokens = 0
  const pending: Array<(r: Response) => void> = []
  const launchAuth: string[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (String(url).includes('/auth/token')) {
      tokens++
      return json(200, { access_token: tokens === 1 ? 'old' : `new${tokens}`, expires_in: 21_600_000 })
    }
    launchAuth.push((init.headers as Record<string, string>).Authorization)
    return new Promise<Response>((resolve) => pending.push(resolve))
  }) as unknown as typeof fetch
  const waitFor = async (cond: () => boolean) => {
    for (let i = 0; i < 1000 && !cond(); i++) await new Promise((r) => setImmediate(r))
    assert.ok(cond(), 'timed out waiting for the stub')
  }
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  assert.equal(await client.getAccessToken(), 'old')
  const a = client.getGameLaunchUrl(launch)
  const b = client.getGameLaunchUrl(launch)
  await waitFor(() => pending.length === 2)
  pending[0](json(401, {}))
  await waitFor(() => pending.length === 3)
  pending[2](json(200, { url: 'https://games.invalid/a' }))
  assert.equal(await a, 'https://games.invalid/a')
  pending[1](json(401, {}))
  await waitFor(() => pending.length === 4)
  pending[3](json(200, { url: 'https://games.invalid/b' }))
  assert.equal(await b, 'https://games.invalid/b')
  assert.equal(tokens, 2, 'B reused the replacement instead of authenticating again')
  assert.deepEqual(launchAuth, ['Bearer old', 'Bearer old', 'Bearer new2', 'Bearer new2'])
})

test('other HTTP errors are thrown without a retry', async () => {
  const { calls, fetchImpl } = stubFetch([
    [200, { access_token: 'tok', expires_in: 21_600_000 }],
    [500, { code: 'UNKNOWN_ERROR' }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  await assert.rejects(client.getGameLaunchUrl(launch), /QT launch-url failed: 500/)
  assert.equal(calls.length, 2)
  assert.equal(await client.getAccessToken(), 'tok', 'a non-401 failure keeps the token')
})

test('a missing configuration fails before any request', async () => {
  const { calls, fetchImpl } = stubFetch([])
  const client = createQtechApiClient({ getConfig: () => null, fetch: fetchImpl })
  await assert.rejects(client.getAccessToken(), /not configured/)
  await assert.rejects(client.getGameLaunchUrl(launch), /not configured/)
  assert.equal(calls.length, 0)
})

test('a request that hangs is aborted at the timeout', async () => {
  const fetchImpl = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  })) as unknown as typeof fetch
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl, timeoutMs: 20 })
  await assert.rejects(client.getAccessToken(), /aborted/)
})

/** Capture console.log while `run` runs; returns the [QT ...] lines. */
async function captureTrace(run: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')) }
  try {
    await run().catch(() => undefined)
  } finally {
    console.log = original
  }
  return lines.filter((line) => line.startsWith('[QT '))
}

test('with trace on, every call prints a request and a response under one id, and no secret', async () => {
  const session = '3b03c260-2cf4-44c2-9706-8b3542590853'
  const { fetchImpl } = stubFetch([
    [200, { access_token: 'secret-access-token-1', expires_in: 21_600_000 }],
    [200, { url: `https://games.qt.invalid/play?token=${session}abcdef&lang=en` }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl, trace: () => true })
  const lines = await captureTrace(() => client.getGameLaunchUrl({ ...launch, walletSessionId: session }))
  assert.equal(lines.length, 4, lines.join('\n'))
  assert.match(lines[0], /^\[QT OUT\] request .*"call":"auth-token"/)
  assert.match(lines[1], /^\[QT OUT\] response .*"status":200/)
  assert.match(lines[2], /^\[QT OUT\] request .*"call":"launch-url"/)
  assert.match(lines[3], /^\[QT OUT\] response .*"status":200/)
  const id = (line: string) => JSON.parse(line.replace(/^\[QT OUT\] \w+ /, '')).id
  assert.equal(id(lines[0]), id(lines[1]))
  assert.equal(id(lines[2]), id(lines[3]))
  assert.notEqual(id(lines[0]), id(lines[2]))
  const all = lines.join('\n')
  for (const secret of ['p&ss=word', 'password=', 'secret-access-token-1', 'Bearer', session, 'operator user']) {
    assert.equal(all.includes(secret), false, `${secret} leaked:\n${all}`)
  }
  assert.equal(all.includes('3b03***(36)'), true, 'the session prints in its short form')
  assert.equal(all.includes('TK-froggrog'), true, 'the game is named')
})

test('with trace on, an error answer and a dead request still print a response line', async () => {
  const { fetchImpl } = stubFetch([
    [200, { access_token: 'tok', expires_in: 21_600_000 }],
    [404, { code: 'GAME_NOT_FOUND', message: 'Game is not available.' }],
  ])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl, trace: () => true })
  const lines = await captureTrace(() => client.getGameLaunchUrl(launch))
  assert.match(lines.at(-1) ?? '', /"status":404.*GAME_NOT_FOUND/)

  const hang = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })))
  })) as unknown as typeof fetch
  const slow = createQtechApiClient({ getConfig: () => config, fetch: hang, timeoutMs: 20, trace: () => true })
  const dead = await captureTrace(() => slow.getAccessToken())
  assert.equal(dead.length, 2, dead.join('\n'))
  assert.match(dead[1], /^\[QT OUT\] response .*"error":"timeout after 20 ms"/)
})

test('trace is off unless asked for', async () => {
  const { fetchImpl } = stubFetch([[200, { access_token: 'tok', expires_in: 21_600_000 }]])
  const client = createQtechApiClient({ getConfig: () => config, fetch: fetchImpl })
  assert.deepEqual(await captureTrace(() => client.getAccessToken()), [])
})
