import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import {
  buildSetWithdrawalStatusInput,
  buildWithdrawalRequestFilter,
  canUpdateWithdrawalStatus,
  getWithdrawalPresetFromRange,
  getWithdrawalRangeForPreset,
  withdrawalDefaultRange,
  withdrawalRangeOnTabChange,
  WITHDRAWAL_STATUS_TABS,
  withdrawalMethodLine,
  withdrawalStatusLabel,
  payToText,
  rejectStatusFor,
  withdrawalActionMode,
  withdrawalFlags,
} from './withdrawalRequestsModel'

const NOW = new Date('2026-01-02T20:00:00.000Z') // 03 Jan in IST

describe('withdrawal date presets', () => {
  test('uses IST calendar dates and keeps the legacy inclusive 7/30-day windows', () => {
    assert.deepStrictEqual(getWithdrawalRangeForPreset('today', NOW), {
      from: '2026-01-03',
      to: '2026-01-03',
    })
    assert.deepStrictEqual(getWithdrawalRangeForPreset('yesterday', NOW), {
      from: '2026-01-02',
      to: '2026-01-02',
    })
    assert.deepStrictEqual(getWithdrawalRangeForPreset('last7days', NOW), {
      from: '2025-12-27',
      to: '2026-01-03',
    })
    assert.deepStrictEqual(getWithdrawalRangeForPreset('last30days', NOW), {
      from: '2025-12-04',
      to: '2026-01-03',
    })
    assert.equal(getWithdrawalRangeForPreset('custom', NOW), null)
  })

  test('keeps the IST day when the browser-visible UTC date is still the previous day', () => {
    const justAfterIstMidnight = new Date('2026-03-31T18:31:00.000Z') // 01 Apr 00:01 IST
    assert.deepStrictEqual(getWithdrawalRangeForPreset('today', justAfterIstMidnight), {
      from: '2026-04-01',
      to: '2026-04-01',
    })
    const justBeforeIstMidnight = new Date('2026-03-31T18:29:00.000Z') // 31 Mar 23:59 IST
    assert.deepStrictEqual(getWithdrawalRangeForPreset('yesterday', justBeforeIstMidnight), {
      from: '2026-03-30',
      to: '2026-03-30',
    })
  })

  test('recognises every preset; an incomplete range is no date filter (All dates)', () => {
    for (const preset of ['today', 'yesterday', 'last7days', 'last30days'] as const) {
      assert.equal(
        getWithdrawalPresetFromRange(getWithdrawalRangeForPreset(preset, NOW), NOW),
        preset,
      )
    }
    assert.equal(
      getWithdrawalPresetFromRange({ from: '2025-12-01', to: '2025-12-31' }, NOW),
      'custom',
    )
    assert.equal(getWithdrawalPresetFromRange({ from: '2026-01-03' }, NOW), 'all')
    assert.equal(getWithdrawalPresetFromRange({}, NOW), 'all')
    assert.equal(getWithdrawalPresetFromRange(null, NOW), 'all')
    assert.deepStrictEqual(getWithdrawalRangeForPreset('all', NOW), {})
  })

  test('the Pending tab opens on every date (its count is of all pending); the other tabs on today', () => {
    assert.deepStrictEqual(withdrawalDefaultRange('PENDING', NOW), {})
    for (const status of ['PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED', '']) {
      assert.deepStrictEqual(withdrawalDefaultRange(status, NOW), { from: '2026-01-03', to: '2026-01-03' })
    }
  })

  test('a tab change moves a default range to the new tab\'s default and keeps a range the operator chose', () => {
    const today = { from: '2026-01-03', to: '2026-01-03' }
    assert.deepStrictEqual(withdrawalRangeOnTabChange('PENDING', 'COMPLETED', {}, NOW), today)
    assert.deepStrictEqual(withdrawalRangeOnTabChange('COMPLETED', 'PENDING', today, NOW), {})
    assert.deepStrictEqual(withdrawalRangeOnTabChange('COMPLETED', 'FAILED', today, NOW), today)
    const chosen = { from: '2025-12-01', to: '2025-12-31' }
    assert.deepStrictEqual(withdrawalRangeOnTabChange('PENDING', 'COMPLETED', chosen, NOW), chosen)
    assert.deepStrictEqual(withdrawalRangeOnTabChange('COMPLETED', 'PENDING', chosen, NOW), chosen)
  })
})

describe('buildWithdrawalRequestFilter', () => {
  test('omits empty values and search terms shorter than two trimmed characters, in the legacy key order', () => {
    const filter = buildWithdrawalRequestFilter('', ' x ', {})
    assert.deepStrictEqual(filter, {
      status: undefined,
      query: undefined,
      fromDate: undefined,
      toDate: undefined,
    })
    assert.deepStrictEqual(Object.keys(filter), ['status', 'query', 'fromDate', 'toDate'])
  })

  test('trims a valid debounced query and preserves the other server filter values', () => {
    assert.deepStrictEqual(
      buildWithdrawalRequestFilter('PENDING', '  9876  ', { from: '2026-01-01', to: '2026-01-03' }),
      {
        status: 'PENDING',
        query: '9876',
        fromDate: '2026-01-01',
        toDate: '2026-01-03',
      },
    )
  })
})

describe('status update rules', () => {
  test('only Pending and Processing requests stay open for a status change', () => {
    assert.equal(canUpdateWithdrawalStatus('PENDING'), true)
    assert.equal(canUpdateWithdrawalStatus('PROCESSING'), true)
    for (const settled of ['COMPLETED', 'FAILED', 'CANCELLED', 'ON_HOLD', '', null, undefined]) {
      assert.equal(canUpdateWithdrawalStatus(settled), false, String(settled))
    }
  })

  test('trims the optional note and omits it when blank', () => {
    assert.deepStrictEqual(buildSetWithdrawalStatusInput('wd-1', 'COMPLETED', '  paid out  '), {
      id: 'wd-1',
      status: 'COMPLETED',
      note: 'paid out',
    })
    const blank = buildSetWithdrawalStatusInput('wd-2', 'FAILED', '   ')
    assert.deepStrictEqual(blank, { id: 'wd-2', status: 'FAILED', note: undefined })
    assert.deepStrictEqual(Object.keys(blank), ['id', 'status', 'note'])
  })

})

test('withdrawalStatusLabel uses readable known labels and preserves unknown server values', () => {
  assert.equal(withdrawalStatusLabel('PENDING'), 'Pending')
  assert.equal(withdrawalStatusLabel('PROCESSING'), 'Processing')
  assert.equal(withdrawalStatusLabel('COMPLETED'), 'Completed')
  assert.equal(withdrawalStatusLabel('FAILED'), 'Failed')
  assert.equal(withdrawalStatusLabel('CANCELLED'), 'Cancelled')
  assert.equal(withdrawalStatusLabel('ON_HOLD'), 'ON_HOLD')
})

describe('withdrawal queue', () => {
  test('offers a tab for every status the list query takes, Pending first and every request last', () => {
    assert.deepStrictEqual(WITHDRAWAL_STATUS_TABS.map((tab) => [tab.value, tab.label]), [
      ['PENDING', 'Pending'],
      ['PROCESSING', 'Processing'],
      ['COMPLETED', 'Completed'],
      ['FAILED', 'Failed'],
      ['CANCELLED', 'Cancelled'],
      ['ALL', 'All'],
    ])
  })

  test('names the payout account in one short line: the bank and the last four digits, or the UPI ID', () => {
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'BANK', accountNumber: '90000770000077', bankName: 'Demo Bank' }), 'Demo Bank ·· 0077')
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'BANK', accountNumber: '90000770000077', bankName: '' }), 'Bank ·· 0077')
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'BANK', accountNumber: '' }), 'Bank')
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'UPI', accountNumber: 'asha@okbank' }), 'UPI · asha@okbank')
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'UPI', accountNumber: '' }), 'UPI')
    assert.equal(withdrawalMethodLine({ id: 'a', method: 'PAYTM', accountNumber: '9876543210' }), 'PAYTM ·· 3210')
    assert.equal(withdrawalMethodLine(null), '—')
  })

})

describe('the Split queue', () => {
  test('Reject asks what happened: Payout failed is FAILED, Cancel request is CANCELLED', () => {
    assert.equal(rejectStatusFor('failed'), 'FAILED')
    assert.equal(rejectStatusFor('cancelled'), 'CANCELLED')
  })

  test('the bar: nothing once settled; WeLivePay once sent; Pay via WeLivePay when it can be sent; else by hand', () => {
    const payout = { orderId: 'o', status: 'processing', amount: 1, utr: null, failureReason: null, merchantTransactionId: null, canReject: false }
    assert.equal(withdrawalActionMode({ status: 'COMPLETED', gatewayPayout: null }, null), 'none')
    assert.equal(withdrawalActionMode({ status: 'PROCESSING', gatewayPayout: payout }, { pay: false }), 'gateway')
    assert.equal(withdrawalActionMode({ status: 'PENDING', gatewayPayout: null }, { pay: true }), 'send')
    assert.equal(withdrawalActionMode({ status: 'PENDING', gatewayPayout: null }, { pay: false }), 'manual')
  })

  test('flags a deleted account and a pending note; Copy all reads the account a line a detail', () => {
    const account = { id: 'a', method: 'BANK', accountHolderName: 'Neha', accountNumber: '501', ifscCode: 'HDFC0001', bankName: 'HDFC Bank', deletedAt: '2026-12-01' }
    assert.deepEqual(withdrawalFlags({ account, note: 'today please', status: 'PENDING' }), [{ label: 'Account deleted', warn: true }, { label: 'Note' }])
    assert.deepEqual(withdrawalFlags({ account: null, note: 'paid', status: 'COMPLETED' }), [])
    assert.equal(payToText(account), 'Neha\n501\nHDFC0001\nHDFC Bank')
  })
})
