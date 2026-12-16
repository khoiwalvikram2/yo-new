import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cleanMarketCodes, createMarketOddsSnapshots, MAX_SNAPSHOT_CODES } from './marketOddsSnapshot.js'

const market = (code: string, back = 1.5) => ({
  marketId: code,
  status: 'OPEN',
  inplay: true,
  runners: [{ selectionId: '1', ex: { availableToBack: [{ price: back, size: 10 }], availableToLay: [] } }],
})

function harness(answer: (codes: string[]) => Promise<unknown[]> | unknown[] = codes => codes.map(code => market(code))) {
  let clock = 1_000_000
  const calls: string[][] = []
  const snapshots = createMarketOddsSnapshots({
    fetchMarkets: async codes => { calls.push([...codes]); return answer(codes) },
    now: () => clock,
  })
  return { snapshots, calls, advance: (ms: number) => { clock += ms } }
}

describe('cleanMarketCodes', () => {
  it('keeps trimmed, unique feed market codes and drops anything else', () => {
    assert.deepEqual(
      cleanMarketCodes([' 1.266839196 ', '1.266839196', '', 'a b', 42, null, '1.x/../y', 'x'.repeat(65), '1.266841482']),
      ['1.266839196', '1.266841482'],
    )
    assert.deepEqual(cleanMarketCodes('1.2'), [])
  })

  it(`asks for at most ${MAX_SNAPSHOT_CODES} markets in one call`, () => {
    const many = Array.from({ length: MAX_SNAPSHOT_CODES + 15 }, (_, i) => `1.${i}`)
    assert.equal(cleanMarketCodes(many).length, MAX_SNAPSHOT_CODES)
  })
})

describe('createMarketOddsSnapshots', () => {
  it('returns the markets the gateway gave, for the codes asked, in one batch', async () => {
    const { snapshots, calls } = harness(codes => [...codes.map(code => market(code)), market('1.999'), 'junk', null])
    const data = await snapshots.get(['1.1', '1.2'])
    assert.deepEqual(calls, [['1.1', '1.2']])
    assert.deepEqual(data.map(m => m.marketId), ['1.1', '1.2'])
  })

  it('serves a repeat inside the cache window without calling the gateway again', async () => {
    const { snapshots, calls, advance } = harness()
    await snapshots.get(['1.1', '1.2'])
    advance(1500)
    const data = await snapshots.get(['1.2', '1.1'])
    assert.equal(calls.length, 1)
    assert.deepEqual(data.map(m => m.marketId), ['1.2', '1.1'])
  })

  it('refetches only the markets whose cached quote has aged out', async () => {
    const { snapshots, calls, advance } = harness()
    await snapshots.get(['1.1'])
    advance(1500)
    await snapshots.get(['1.2'])
    advance(1000)
    await snapshots.get(['1.1', '1.2'])
    assert.deepEqual(calls, [['1.1'], ['1.2'], ['1.1']])
  })

  it('shares one gateway call between overlapping requests', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    const { snapshots, calls } = harness(async codes => { await gate; return codes.map(code => market(code)) })
    const first = snapshots.get(['1.1', '1.2'])
    const second = snapshots.get(['1.2', '1.3'])
    release()
    const [a, b] = await Promise.all([first, second])
    assert.deepEqual(calls, [['1.1', '1.2'], ['1.3']])
    assert.deepEqual(a.map(m => m.marketId), ['1.1', '1.2'])
    assert.deepEqual(b.map(m => m.marketId), ['1.2', '1.3'])
  })

  it('keeps the last quote for a short while when the gateway fails, then gives nothing', async () => {
    let fail = false
    const { snapshots, advance } = harness(codes => {
      if (fail) throw new Error('gateway down')
      return codes.map(code => market(code, 2.5))
    })
    await snapshots.get(['1.1'])
    fail = true
    advance(5_000)
    assert.deepEqual((await snapshots.get(['1.1'])).map(m => m.marketId), ['1.1'])
    advance(60_000)
    assert.deepEqual(await snapshots.get(['1.1']), [])
  })

  it('waits one cache window before asking a failing gateway again', async () => {
    const { snapshots, calls, advance } = harness(() => { throw new Error('gateway down') })
    assert.deepEqual(await snapshots.get(['1.1']), [])
    advance(500)
    assert.deepEqual(await snapshots.get(['1.1']), [])
    assert.equal(calls.length, 1)
    advance(2_000)
    await snapshots.get(['1.1'])
    assert.equal(calls.length, 2)
  })

  it('does not call the gateway when no code is usable', async () => {
    const { snapshots, calls } = harness()
    assert.deepEqual(await snapshots.get(['', 'not a code']), [])
    assert.equal(calls.length, 0)
  })
})
