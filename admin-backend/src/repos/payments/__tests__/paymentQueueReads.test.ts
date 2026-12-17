import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { groupUtrMatches, paymentDayWindow, reviewerDisplayName, utrKey } from '../paymentQueueReads.js'

describe('paymentDayWindow', () => {
  it('is the whitelabel calendar day around now', () => {
    // 2026-12-17 20:00 UTC is 2026-12-18 01:30 in Kolkata
    const { from, to } = paymentDayWindow(new Date('2026-12-17T20:00:00Z'), 'Asia/Kolkata')
    assert.equal(from.toISOString(), '2026-12-17T18:30:00.000Z')
    assert.equal(to.toISOString(), '2026-12-18T18:30:00.000Z')
  })
  it('uses IST when the whitelabel has no or a broken time zone', () => {
    for (const tz of [undefined, null, '', '  ', 'Not/AZone']) {
      assert.equal(paymentDayWindow(new Date('2026-12-17T10:00:00Z'), tz).from.toISOString(), '2026-12-16T18:30:00.000Z')
    }
  })
  it('follows another zone', () => {
    assert.equal(paymentDayWindow(new Date('2026-12-17T10:00:00Z'), 'UTC').from.toISOString(), '2026-12-17T00:00:00.000Z')
  })
})

describe('utrKey', () => {
  it('trims and lower-cases; blank is no UTR', () => {
    assert.equal(utrKey('  AbC123 \t'), 'abc123')
    assert.equal(utrKey('   '), null)
    assert.equal(utrKey(null), null)
    assert.equal(utrKey(undefined), null)
  })
})

describe('groupUtrMatches', () => {
  const at = (d: string) => new Date(`2026-12-${d}T00:00:00Z`)
  const rows = [
    { id: 1, utr: 'ABC', status: 'APPROVED', createdAt: at('01') },
    { id: 2, utr: ' abc ', status: 'PENDING', createdAt: at('03') },
    { id: 3, utr: 'xyz', status: 'REJECTED', createdAt: at('02') },
  ]
  it('lists the other requests with the same UTR, newest first, never the request itself', () => {
    const out = groupUtrMatches([{ id: '1', utr: 'abc' }, { id: '3', utr: 'XYZ' }, { id: '9', utr: '' }, { id: 'GW-4', utr: 'Abc' }], rows)
    assert.deepEqual(out.get('1'), [{ id: '2', status: 'PENDING', createdAt: '2026-12-03T00:00:00.000Z' }])
    assert.deepEqual(out.get('3'), [])
    assert.deepEqual(out.get('9'), [])
    assert.deepEqual(out.get('GW-4')?.map(m => m.id), ['2', '1'])
  })
})

describe('reviewerDisplayName', () => {
  it('prefers name, then username, email, phone', () => {
    assert.equal(reviewerDisplayName({ name: 'Ann', username: 'a', email: null, phone: null }), 'Ann')
    assert.equal(reviewerDisplayName({ name: ' ', username: null, email: 'a@b.c', phone: null }), 'a@b.c')
    assert.equal(reviewerDisplayName({ name: '', username: null, email: null, phone: null }), null)
  })
})
