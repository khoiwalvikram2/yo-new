/**
 * Live scorecard proxy (owner 2026-12-17, asiasport247; ported from gw). The provider answers only whitelisted
 * server IPs, so players ask us. SCORECARD_API_URL in this server's .env turns it on; unset = no scorecard.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { createScorecardFetcher, curlLikeFetch, scorecardApiKeySetting, scorecardApiUrlSetting } from './sportsScorecard.js'

const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function fixture(
  reply: () => Response | Promise<Response>,
  known = new Set(['36155820']),
  baseUrl = 'https://scores.example/ap/getScoreClean',
  apiKey: string | null = null,
) {
  let time = 1_000_000
  const urls: string[] = []
  const headers: Array<Record<string, string> | undefined> = []
  const warnings: string[] = []
  const getScorecard = createScorecardFetcher({
    baseUrl,
    apiKey,
    eventExists: async (code) => known.has(code),
    fetchImpl: (async (url: URL, init?: { headers?: Record<string, string> }) => {
      urls.push(String(url))
      headers.push(init?.headers)
      return reply()
    }) as unknown as typeof fetch,
    now: () => time,
    warn: (message) => warnings.push(message),
  })
  return { getScorecard, urls, headers, warnings, advance: (ms: number) => { time += ms } }
}

describe('SCORECARD_API_URL turns the scorecard on', () => {
  const URL_ = 'https://card.hr08bets.in/ap/getScoreClean'
  it('an https or http URL is used, trimmed', () => {
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: URL_ }), URL_)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: `  ${URL_}?event_id=\n` }), `${URL_}?event_id=`)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: 'http://scores.example/x' }), 'http://scores.example/x')
  })
  it('unset, empty, or not http(s) means no scorecard (there is no default provider)', () => {
    assert.equal(scorecardApiUrlSetting({}), null)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: '' }), null)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: '   ' }), null)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: 'ftp://scores.example/x' }), null)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: 'javascript:alert(1)' }), null)
    assert.equal(scorecardApiUrlSetting({ SCORECARD_API_URL: 'not a url' }), null)
  })
})

describe('SCORECARD_API_KEY is the key for a provider that wants one', () => {
  it('is used trimmed; unset or blank means no key is sent', () => {
    assert.equal(scorecardApiKeySetting({ SCORECARD_API_KEY: '  abc123\n' }), 'abc123')
    assert.equal(scorecardApiKeySetting({}), null)
    assert.equal(scorecardApiKeySetting({ SCORECARD_API_KEY: '   ' }), null)
  })
})

/**
 * The key-based scorecard API (owner 2026-12-18, gamxstudio): GET http://<host>/api/scorecard/<eventId> with header
 * x-api-key. It answers { success, eventId, live, sport, score, tvUrl, updatedAt }; score has the same shape as the
 * getScoreClean provider, and is shown only while live is true.
 */
describe('key-based scorecard API (live + score + tvUrl)', () => {
  const BASE = 'http://scores.example/api/scorecard/{eventId}'
  const football = { success: true, sport: 'football', data: { match: { team1: 'A', team2: 'B', score: '1-0', time: "16'" } } }

  it('puts the event id in the path and sends the key as x-api-key', async () => {
    const f = fixture(() => response(200, { success: true, live: true, sport: 'football', score: football, tvUrl: 'https://tv.example/36155820' }), undefined, BASE, 'k-1')
    await f.getScorecard('36155820')
    assert.deepEqual(f.urls, ['http://scores.example/api/scorecard/36155820'])
    assert.equal(f.headers[0]?.['x-api-key'], 'k-1')
  })

  it('a live match returns the score part, which the player panel already reads', async () => {
    const f = fixture(() => response(200, { success: true, live: true, sport: 'football', score: football, tvUrl: 'https://tv.example/36155820' }), undefined, BASE, 'k-1')
    assert.deepEqual(await f.getScorecard('36155820'), football)
  })

  it('not live is null without a warning, even when an empty score shell comes with it', async () => {
    const shell = { success: true, sport: 'cricket', data: { match: { team1: '', team2: '' }, innings: [], batsmen: [], bowlers: [] } }
    const f = fixture(() => response(200, { success: true, live: false, sport: 'cricket', score: shell, tvUrl: 'https://tv.example/36155820' }), undefined, BASE, 'k-1')
    assert.equal(await f.getScorecard('36155820'), null)
    assert.deepEqual(f.warnings, [])
  })

  it('live without a score, or a score that says no data, is null', async () => {
    let body: unknown = { success: true, live: true, sport: 'cricket', score: null }
    const f = fixture(() => response(200, body), undefined, BASE, 'k-1')
    assert.equal(await f.getScorecard('36155820'), null)
    f.advance(3_000)
    body = { success: true, live: true, sport: 'cricket', score: { success: false, message: 'No score available' } }
    assert.equal(await f.getScorecard('36155820'), null)
    assert.deepEqual(f.warnings, [])
  })

  it('a wrong or missing key is null and warned, without printing the key', async () => {
    const f = fixture(() => response(401, { success: false, message: 'Wrong or missing API key' }), undefined, BASE, 'secret-key-1')
    assert.equal(await f.getScorecard('36155820'), null)
    assert.deepEqual(f.warnings, ['Scorecard provider: HTTP 401 - Wrong or missing API key'])
    assert.ok(!f.warnings.join(' ').includes('secret-key-1'))
  })

  it('no x-api-key header goes out when no key is set', async () => {
    const f = fixture(() => response(200, { success: true }))
    await f.getScorecard('36155820')
    assert.equal(f.headers[0]?.['x-api-key'], undefined)
  })
})

describe('sports scorecard proxy', () => {
  it('asks the provider with the Betfair event id and returns its JSON', async () => {
    const f = fixture(() => response(200, { success: true, data: { score: '120/3' } }))
    assert.deepEqual(await f.getScorecard('36155820'), { success: true, data: { score: '120/3' } })
    assert.deepEqual(f.urls, ['https://scores.example/ap/getScoreClean?event_id=36155820'])
  })

  it('replaces the empty event_id value when the API URL already contains it', async () => {
    const f = fixture(
      () => response(200, { success: true }),
      new Set(['36155820']),
      'https://scores.example/ap/getScoreClean?event_id=',
    )
    await f.getScorecard('36155820')
    assert.deepEqual(f.urls, ['https://scores.example/ap/getScoreClean?event_id=36155820'])
  })

  it('serves every viewer from one provider call per event for 3 seconds', async () => {
    const f = fixture(() => response(200, { success: true }))
    await Promise.all([f.getScorecard('36155820'), f.getScorecard('36155820'), f.getScorecard(' 36155820 ')])
    f.advance(2_999)
    await f.getScorecard('36155820')
    assert.equal(f.urls.length, 1)
    f.advance(1)
    await f.getScorecard('36155820')
    assert.equal(f.urls.length, 2)
  })

  it('never calls the provider for malformed or unknown event ids', async () => {
    const f = fixture(() => response(200, { success: true }))
    for (const code of ['', 'abc', '36155820; drop', '123', '1234567890123456', '99999999']) {
      assert.equal(await f.getScorecard(code), null)
    }
    assert.deepEqual(f.urls, [])
  })

  it('a failing catalogue lookup is null, and the provider is not asked', async () => {
    const urls: string[] = []
    const warnings: string[] = []
    const getScorecard = createScorecardFetcher({
      baseUrl: 'https://scores.example/ap/getScoreClean',
      eventExists: async () => { throw new Error('db down') },
      fetchImpl: (async (url: URL) => { urls.push(String(url)); return response(200, { success: true }) }) as unknown as typeof fetch,
      warn: (message) => warnings.push(message),
    })
    assert.equal(await getScorecard('36155820'), null)
    assert.deepEqual(urls, [])
    assert.deepEqual(warnings, ['Scorecard provider: db down'])
  })

  it('"No score available" is null without a warning', async () => {
    const f = fixture(() => response(200, { success: false, message: 'No score available' }))
    assert.equal(await f.getScorecard('36155820'), null)
    assert.deepEqual(f.warnings, [])
  })

  it('a rejected IP, a provider error or a network failure is null, warned at most once a minute', async () => {
    let reply: () => Response | Promise<Response> = () => response(403, { success: false, error: 'IP not allowed', your_ip: '1.2.3.4' })
    const f = fixture(() => reply())
    assert.equal(await f.getScorecard('36155820'), null)
    f.advance(3_000)
    reply = () => response(502, { message: 'Bad gateway' })
    assert.equal(await f.getScorecard('36155820'), null)
    f.advance(3_000)
    reply = () => { throw new Error('socket hang up') }
    assert.equal(await f.getScorecard('36155820'), null)
    assert.deepEqual(f.warnings, ['Scorecard provider: HTTP 403 - IP not allowed'])
    f.advance(60_000)
    assert.equal(await f.getScorecard('36155820'), null)
    assert.equal(f.warnings.length, 2)
    assert.match(f.warnings[1]!, /socket hang up/)
  })

  it('a non-JSON reply is null', async () => {
    const f = fixture(() => new Response('<html>busy</html>', { status: 200 }))
    assert.equal(await f.getScorecard('36155820'), null)
  })

  it('the real request carries only the two headers curl sends, and passes status and body through', async () => {
    const seen: Array<Record<string, unknown>> = []
    const server = createServer((req, res) => {
      seen.push(req.headers)
      const refused = req.url?.startsWith('/refused')
      res.writeHead(refused ? 403 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(refused ? { success: false, error: 'IP not allowed' } : { success: true, url: req.url }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = server.address() as AddressInfo
      const ok = await curlLikeFetch(new URL(`http://127.0.0.1:${port}/ap/getScoreClean?event_id=36155820`))
      assert.equal(ok.status, 200)
      assert.deepEqual(await ok.json(), { success: true, url: '/ap/getScoreClean?event_id=36155820' })
      // nothing of what Node's fetch adds: accept-language, sec-fetch-mode, accept-encoding, "node" user agent
      const { host: _host, connection: _connection, ...sent } = seen[0]!
      assert.deepEqual(sent, { accept: '*/*', 'user-agent': 'curl/8.5.0' })

      // The key-based API: the same two headers plus x-api-key, nothing else.
      await curlLikeFetch(new URL(`http://127.0.0.1:${port}/api/scorecard/36155820`), { headers: { 'x-api-key': 'k-1' } })
      const { host: _host2, connection: _connection2, ...sentWithKey } = seen[1]!
      assert.deepEqual(sentWithKey, { accept: '*/*', 'user-agent': 'curl/8.5.0', 'x-api-key': 'k-1' })

      const refused = await curlLikeFetch(`http://127.0.0.1:${port}/refused`)
      assert.equal(refused.status, 403)
      assert.deepEqual(await refused.json(), { success: false, error: 'IP not allowed' })
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
