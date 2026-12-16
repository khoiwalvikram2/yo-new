import { gql } from '@apollo/client'

/** The player drawer's figures for the dashboard's period: the player's own result and their bets (the players page's
 *  playerOverview, three fields of it). */
export const DETAIL_PLAYER_PERIOD_QUERY = gql`
  query DashboardPlayerPeriod($input: PlayerOverviewInput!) {
    playerOverview(input: $input) {
      kpis {
        profitLoss
        settledBetsCount
        openBetsCount
      }
    }
  }
`

/** The player drawer's latest bets, every product (the players page's playerBets, the fields a row names). */
export const DETAIL_PLAYER_BETS_QUERY = gql`
  query DashboardPlayerRecentBets($playerId: ID!, $filter: PlayerBetsFilter) {
    playerBets(playerId: $playerId, filter: $filter) {
      items {
        id
        product
        status
        stake
        createdAt
        eventName
        marketName
        selectionName
        gameName
        vendorName
        matkaName
        bidType
        bidNumbers
      }
    }
  }
`
