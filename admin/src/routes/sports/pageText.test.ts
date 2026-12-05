import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { rangeSummary, sentenceCase, toolbarLine } from './pageText'

describe('pageText', () => {
  test('a status word reads in sentence case, whatever case or separator the server sends', () => {
    assert.equal(sentenceCase('DISABLED'), 'Disabled')
    assert.equal(sentenceCase('won'), 'Won')
    assert.equal(sentenceCase('in_play'), 'In play')
    assert.equal(sentenceCase('IN_PLAY'), 'In play')
    assert.equal(sentenceCase('not-started'), 'Not started')
    assert.equal(sentenceCase('Match Odds'), 'Match odds')
    assert.equal(sentenceCase('  '), '')
    assert.equal(sentenceCase(null), '')
    assert.equal(sentenceCase(undefined), '')
  })

  test('the toolbar line joins the section and the count, leaving out what is missing', () => {
    assert.equal(toolbarLine('Gaming', '133 bets'), 'Gaming · 133 bets')
    assert.equal(toolbarLine(null, '133 bets'), '133 bets')
    assert.equal(toolbarLine('Gaming', undefined), 'Gaming')
    assert.equal(toolbarLine(null, ''), undefined)
  })

  test('the pagination summary is the range and the total, nothing more', () => {
    assert.equal(rangeSummary({ range: '1–50', total: 1234 }), '1–50 of 1,234')
    assert.equal(rangeSummary({ range: '0', total: 0 }), '0 of 0')
  })
})
