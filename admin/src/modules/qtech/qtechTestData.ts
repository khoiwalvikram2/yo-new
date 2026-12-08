/**
 * Test data only: answers shaped like the server's QTech fields, complete enough for the Apollo cache
 * (every selected field present, with its __typename). Not imported by the app.
 */
import type { QtechPlayerNgr, QtechRound, QtechRoundDetail, QtechRoundTransaction, QtechTransaction } from './qtechModel'

type Typed<T> = T & { __typename: string }

export function qtechRoundDetailData(overrides: Partial<QtechRoundDetail> = {}): Typed<QtechRoundDetail> {
  const transactions: Typed<QtechRoundTransaction>[] = [
    { __typename: 'QtechRoundTransaction', id: 'txn-bet', type: 'BET', amount: 100, betId: 'bet-1', status: 'COMPLETED', created: '2026-12-08T06:00:00.000Z', jpContribution: 0.5, jpPayout: 0 },
    { __typename: 'QtechRoundTransaction', id: 'txn-pay', type: 'PAYOUT', amount: 150, betId: 'bet-1', status: 'COMPLETED', created: '2026-12-08T06:00:05.000Z', jpContribution: 0, jpPayout: 0 },
  ]
  return {
    __typename: 'QtechRoundDetail',
    roundId: 'qt-round-1',
    status: 'COMPLETED',
    playerId: '42',
    operatorId: 'op-1',
    gameId: 'OGS-1429uncharted',
    gameName: 'Book of Riches',
    gameProvider: 'OGS',
    gameProviderRoundId: 'prov-778',
    gameCategory: 'CASINO/SLOT/5REEL',
    gameClientType: 'HTML5',
    gameClientRoundId: 'client-9',
    tableId: null,
    device: 'MOBILE',
    bonusType: null,
    currency: 'INR',
    totalBet: 100,
    totalPayout: 150,
    net: 50,
    totalBonusBet: 0,
    totalJpContribution: 0.5,
    totalJpPayout: 0,
    initiated: '2026-12-08T06:00:00.000Z',
    completed: '2026-12-08T06:00:05.000Z',
    gameResultUrl: 'https://results.example.com/round/qt-round-1',
    gameResultJsonUrl: 'https://results.example.com/round/qt-round-1.json',
    transactions,
    ...overrides,
  }
}

export function qtechRoundData(index: number, overrides: Partial<QtechRound> = {}): Typed<QtechRound> {
  return {
    __typename: 'QtechRound',
    roundId: `qt-round-${index}`,
    status: 'COMPLETED',
    gameId: 'OGS-1429uncharted',
    gameName: 'Book of Riches',
    gameProvider: 'OGS',
    gameProviderRoundId: `prov-${index}`,
    gameCategory: 'CASINO/SLOT/5REEL',
    gameClientType: 'HTML5',
    device: 'MOBILE',
    bonusType: null,
    currency: 'INR',
    totalBet: 100,
    totalPayout: 150,
    net: 50,
    totalBonusBet: 0,
    totalJpContribution: 0,
    totalJpPayout: 0,
    initiated: '2026-12-08T06:00:00.000Z',
    completed: '2026-12-08T06:00:05.000Z',
    ...overrides,
  }
}

export function qtechTransactionData(index: number, overrides: Partial<QtechTransaction> = {}): Typed<QtechTransaction> {
  return {
    __typename: 'QtechTransaction',
    id: `qt-txn-${index}`,
    type: 'BET',
    amount: 100,
    balance: 900,
    currency: 'INR',
    created: '2026-12-08T06:00:00.000Z',
    roundId: `qt-round-${index}`,
    gameId: 'OGS-1429uncharted',
    gameName: 'Book of Riches',
    gameProvider: 'OGS',
    gameCategory: 'CASINO/SLOT/5REEL',
    gameClientType: 'HTML5',
    device: 'MOBILE',
    betId: `bet-${index}`,
    tableId: null,
    jpContribution: 0,
    jpPayout: 0,
    ...overrides,
  }
}

export function qtechNgrData(overrides: Partial<QtechPlayerNgr> = {}): Typed<QtechPlayerNgr> {
  return {
    __typename: 'QtechPlayerNgr',
    playerId: '42',
    hasActivity: true,
    totalGames: 3,
    totalRounds: 12,
    totalBet: 1200,
    totalPayout: 900,
    totalNgr: 300,
    currency: 'INR',
    from: '2026-11-08T18:30:00.000Z',
    to: '2026-12-08T18:29:59.999Z',
    ...overrides,
  }
}
