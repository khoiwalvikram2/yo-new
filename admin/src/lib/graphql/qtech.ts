import { gql } from '@apollo/client'

// QTech (QT Platform) reports, read live from QT by admin-backend. Every field needs casino.bets:view and a
// player the caller may see. dateFrom / dateTo are days or instants; without them the last 30 days are read.

export const QTECH_GAME_ROUNDS = gql`
  query QtechGameRounds($playerId: ID!, $dateFrom: String, $dateTo: String, $pageSize: Int, $cursor: String) {
    qtechGameRounds(playerId: $playerId, dateFrom: $dateFrom, dateTo: $dateTo, pageSize: $pageSize, cursor: $cursor) {
      items {
        roundId
        status
        gameId
        gameName
        gameProvider
        gameProviderRoundId
        gameCategory
        gameClientType
        device
        bonusType
        currency
        totalBet
        totalPayout
        net
        totalBonusBet
        totalJpContribution
        totalJpPayout
        initiated
        completed
      }
      totalCount
      nextCursor
    }
  }
`

export const QTECH_ROUND_DETAIL = gql`
  query QtechRoundDetail($playerId: ID!, $roundId: String!) {
    qtechRoundDetail(playerId: $playerId, roundId: $roundId) {
      roundId
      status
      playerId
      operatorId
      gameId
      gameName
      gameProvider
      gameProviderRoundId
      gameCategory
      gameClientType
      gameClientRoundId
      tableId
      device
      bonusType
      currency
      totalBet
      totalPayout
      net
      totalBonusBet
      totalJpContribution
      totalJpPayout
      initiated
      completed
      gameResultUrl
      gameResultJsonUrl
      transactions {
        id
        type
        amount
        betId
        status
        created
        jpContribution
        jpPayout
      }
    }
  }
`

export const QTECH_GAME_TRANSACTIONS = gql`
  query QtechGameTransactions($playerId: ID!, $dateFrom: String, $dateTo: String, $pageSize: Int, $cursor: String) {
    qtechGameTransactions(playerId: $playerId, dateFrom: $dateFrom, dateTo: $dateTo, pageSize: $pageSize, cursor: $cursor) {
      items {
        id
        type
        amount
        balance
        currency
        created
        roundId
        gameId
        gameName
        gameProvider
        gameCategory
        gameClientType
        device
        betId
        tableId
        jpContribution
        jpPayout
      }
      totalCount
      nextCursor
    }
  }
`

export const QTECH_PLAYER_NGR = gql`
  query QtechPlayerNgr($playerId: ID!, $dateFrom: String, $dateTo: String) {
    qtechPlayerNgr(playerId: $playerId, dateFrom: $dateFrom, dateTo: $dateTo) {
      playerId
      hasActivity
      totalGames
      totalRounds
      totalBet
      totalPayout
      totalNgr
      currency
      from
      to
    }
  }
`

/** QT's own history page for the player. The link is short-lived, so it is asked for on the click. */
export const QTECH_PLAYER_SERVICE_URL = gql`
  query QtechPlayerServiceUrl($playerId: ID!) {
    qtechPlayerServiceUrl(playerId: $playerId) {
      url
    }
  }
`

/** GW's own side of a QTech round: its open bets and why it cannot be resolved now. Super Admin only. */
export const QTECH_GW_ROUND = gql`
  query QtechGwRound($playerId: ID!, $roundId: String!) {
    qtechGwRound(playerId: $playerId, roundId: $roundId) {
      roundId
      currency
      openBets {
        id
        stake
        interimPaid
        walletType
        placedAt
      }
      totalStake
      interimPaid
      closedBets
      block
      adminResolution {
        action
        payout
        credit
        reason
        actorId
        at
      }
    }
  }
`

/** Settle a round QT left open with its total payout, or void it and refund the stakes. Super Admin only. */
export const RESOLVE_QTECH_ROUND = gql`
  mutation ResolveQtechRound($input: ResolveQtechRoundInput!) {
    resolveQtechRound(input: $input) {
      roundId
      action
      status
      betCount
      credited
      net
    }
  }
`
