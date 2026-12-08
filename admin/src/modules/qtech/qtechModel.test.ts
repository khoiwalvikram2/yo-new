import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import {
  QTECH_DEFAULT_WINDOW_NOTE,
  QTECH_PAGE_SIZE,
  canViewQtech,
  isQtechBet,
  isWebUrl,
  qtechCountLabel,
  qtechFailure,
  qtechJackpot,
  qtechLabel,
  qtechMoneyTone,
  qtechPeriod,
  qtechSignedAmount,
  qtechStatusLabel,
  qtechStatusTone,
  qtechTransactionSign,
} from './qtechModel'

describe('which bets carry a QTech round', () => {
  test('a casino bet of the QTech provider with a round id does', () => {
    assert.equal(isQtechBet({ providerKey: 'qtechcasino', gameRoundId: 'r-1' }), true)
  })

  test('another provider, a missing provider key or a missing round id does not', () => {
    assert.equal(isQtechBet({ providerKey: 'gmag', gameRoundId: 'r-1' }), false)
    assert.equal(isQtechBet({ providerKey: null, gameRoundId: 'r-1' }), false)
    assert.equal(isQtechBet({ gameRoundId: 'r-1' }), false)
    assert.equal(isQtechBet({ providerKey: 'qtechcasino', gameRoundId: null }), false)
    assert.equal(isQtechBet({ providerKey: 'qtechcasino', gameRoundId: '  ' }), false)
  })
})

describe('who sees the QTech reports', () => {
  test('an admin needs casino.bets:view', () => {
    assert.equal(canViewQtech({ isAgent: false, permissions: [{ domain: 'casino.bets', actions: ['view'] }] }), true)
    assert.equal(canViewQtech({ isAgent: false, permissions: [{ domain: 'all', actions: ['*'] }] }), true)
    assert.equal(canViewQtech({ isAgent: false, permissions: [{ domain: 'players', actions: ['view'] }] }), false)
    assert.equal(canViewQtech({ isAgent: false, permissions: [] }), false)
    assert.equal(canViewQtech({ isAgent: false }), false)
  })

  test('an agent needs casino among its allowed domains, whatever permissions sit in the store', () => {
    assert.equal(canViewQtech({ isAgent: true, agentAllowedDomains: ['sports', 'casino'] }), true)
    assert.equal(canViewQtech({ isAgent: true, agentAllowedDomains: ['sports'] }), false)
    assert.equal(canViewQtech({ isAgent: true, agentAllowedDomains: null }), false)
    assert.equal(
      canViewQtech({ isAgent: true, agentAllowedDomains: ['matka'], permissions: [{ domain: 'all', actions: ['*'] }] }),
      false,
    )
  })
})

describe('labels', () => {
  test("QT's upper-case codes read as words", () => {
    assert.equal(qtechLabel('COMPLETED'), 'Completed')
    assert.equal(qtechLabel('FREE_SPIN'), 'Free Spin')
    assert.equal(qtechLabel('CASINO/SLOT/5REEL'), 'Casino / Slot / 5reel')
    assert.equal(qtechLabel('html5'), 'Html5')
  })

  test('nothing to show is a dash', () => {
    assert.equal(qtechLabel(null), '—')
    assert.equal(qtechLabel(undefined), '—')
    assert.equal(qtechLabel('  '), '—')
  })

  test('a round status has a label and a tone', () => {
    assert.equal(qtechStatusLabel('COMPLETED'), 'Completed')
    assert.equal(qtechStatusTone('COMPLETED'), 'ok')
    assert.equal(qtechStatusTone('PENDING'), 'warn')
    assert.equal(qtechStatusTone('FAILED'), 'neg')
    assert.equal(qtechStatusTone('CANCELLED'), 'neg')
    assert.equal(qtechStatusTone('SOMETHING_NEW'), 'neutral')
    assert.equal(qtechStatusLabel(null), 'Unknown')
    assert.equal(qtechStatusTone(null), 'muted')
  })
})

describe('money', () => {
  const format = (amount: number, currency = 'INR') => `${currency} ${amount.toFixed(2)}`

  test('a result is signed and toned from the player side', () => {
    assert.equal(qtechMoneyTone(12.5), 'pos')
    assert.equal(qtechMoneyTone(-0.01), 'neg')
    assert.equal(qtechMoneyTone(0), 'flat')
    assert.equal(qtechSignedAmount(12.5, 'INR', format), '+INR 12.50')
    assert.equal(qtechSignedAmount(-40, 'USD', format), '-USD 40.00')
    assert.equal(qtechSignedAmount(0, 'INR', format), 'INR 0.00')
  })

  test('a round without a currency falls back to the formatter default', () => {
    assert.equal(qtechSignedAmount(5, null, format), '+INR 5.00')
  })

  test('money leaving the wallet is a debit, money coming back a credit', () => {
    assert.equal(qtechTransactionSign('BET'), -1)
    assert.equal(qtechTransactionSign('PAYOUT'), 1)
    assert.equal(qtechTransactionSign('ROLLBACK'), 1)
    assert.equal(qtechTransactionSign('bet'), -1)
    assert.equal(qtechTransactionSign('SOMETHING_NEW'), 0)
    assert.equal(qtechTransactionSign(null), 0)
  })

  test('a jackpot figure shows only when there is one', () => {
    assert.equal(qtechJackpot(0, 'INR', format), '—')
    assert.equal(qtechJackpot(0.0101, 'INR', (amount) => `INR ${amount}`), 'INR 0.0101')
  })
})

describe('the period sent to QT', () => {
  test('the profile period is passed on as it is', () => {
    assert.deepEqual(qtechPeriod({ from: '2026-12-01', to: '2026-12-05' }), {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-05',
      defaulted: false,
    })
  })

  test('"All time" (no ends) sends no dates, so the server reads its default window', () => {
    assert.deepEqual(qtechPeriod({}), { dateFrom: null, dateTo: null, defaulted: true })
    assert.match(QTECH_DEFAULT_WINDOW_NOTE, /last 30 days/i)
  })

  test('one end alone is still a chosen period', () => {
    assert.deepEqual(qtechPeriod({ from: '2026-12-01' }), { dateFrom: '2026-12-01', dateTo: null, defaulted: false })
  })

  test('a page holds 20 rows', () => {
    assert.equal(QTECH_PAGE_SIZE, 20)
  })

  test('a count names what it counts', () => {
    assert.equal(qtechCountLabel(1, 'round'), '1 round')
    assert.equal(qtechCountLabel(45, 'round'), '45 rounds')
    assert.equal(qtechCountLabel(0, 'transaction'), '0 transactions')
  })
})

describe('a link QT hands over', () => {
  test('only a web address is opened', () => {
    assert.equal(isWebUrl('https://history.qt.example.com/player?token=abc'), true)
    assert.equal(isWebUrl('http://history.qt.example.com/'), true)
    for (const value of ['javascript:alert(1)', 'data:text/html,x', 'ftp://qt.example.com/x', '/relative', 'not a url', '', null, undefined]) {
      assert.equal(isWebUrl(value), false, String(value))
    }
  })
})

describe('what a failed read tells the admin', () => {
  test('the server message is shown as it is', () => {
    const failure = qtechFailure({ message: 'QTech did not answer in time. Try again.' })
    assert.equal(failure.message, 'QTech did not answer in time. Try again.')
    assert.equal(failure.notConfigured, false)
    assert.equal(failure.retry, true)
  })

  test('a server without QT keys is not something Retry can fix', () => {
    const failure = qtechFailure({ message: 'QTech is not configured on this server' })
    assert.equal(failure.notConfigured, true)
    assert.equal(failure.retry, false)
  })

  test('a refused caller is told so, without a Retry', () => {
    const failure = qtechFailure({ message: 'Forbidden' })
    assert.equal(failure.message, 'You do not have access to QTech reports.')
    assert.equal(failure.retry, false)
  })

  test('an empty error still says something', () => {
    assert.equal(qtechFailure(undefined).message, 'QTech data could not be loaded.')
    assert.equal(qtechFailure({ message: '' }).message, 'QTech data could not be loaded.')
  })
})
