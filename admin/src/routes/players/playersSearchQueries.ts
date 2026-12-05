import { gql } from '@apollo/client'

/* The players list's reads: a page of players, their stats in batches, and the agents for the agent filter. */
export const UsersPageQuery = gql`
  query UsersPage(
    $query: String
    $status: PlayerStatus
    $balanceMin: Float
    $balanceMax: Float
    $registeredFrom: String
    $registeredTo: String
    $offset: Int
    $limit: Int
    $parentType: String
    $agentId: ID
    $onlyDirect: Boolean
    $playerType: String
  ) {
    usersPage(
      query: $query
      status: $status
      balanceMin: $balanceMin
      balanceMax: $balanceMax
      registeredFrom: $registeredFrom
      registeredTo: $registeredTo
      offset: $offset
      limit: $limit
      parentType: $parentType
      agentId: $agentId
      onlyDirect: $onlyDirect
      playerType: $playerType
    ) {
      items {
        id
        name
        email
        phone
        withdrawalLock
        vipTierId
        vipTierName
        username
        status
        wallet {
          userId
          currency
          balance
          bonus
          exposure
          updatedAt
        }
        sportsBetAllowed
        casinoBetAllowed
        matkaBetAllowed
        bonusAllowed
        sportsVisible
        casinoVisible
        matkaVisible
        riskType
        requirePasswordReset
        agentId
        playerType
        creditLimit
        parentAgent {
          id
          username
          schemeType
        }
        chips {
          accountType
          id
          username
          name
          status
          parentAgentId
          playerType
          currency
          creditReference
          balance
          exposure
          available
          downlineBalance
          refPnl
          downlineCount
        }
        referredBy {
          id
          username
          name
          phone
        }
        remark
      }
      total
    }
  }
`;

export const PlayerStatsByIdsQuery = gql`
  query PlayersStatsByIds($ids: [ID!]!) {
    playersStatsByIds(ids: $ids) {
      playerId
      stats {
        totalDeposits
        totalWithdrawals
        depositCount
        withdrawalCount
        manualDepositCount
        manualWithdrawalCount
        ggr
        profitLoss
        plTrend
        betCount
        totalExposure
        lastLogin
        lastActivityAt
        lastBetAt
        daysSinceLastBet
        turnover
        commissionEarned
        commissionTrend
      }
    }
  }
`;

// Query to fetch agents for the filter dropdown
export const AGENTS_FOR_SELECTOR_QUERY = gql`
  query AgentsForPlayerFilter($schemeType: AgentScheme) {
    agents {
      agentsPage(schemeType: $schemeType, limit: 500, includeStats: false) {
        items {
          id
          username
          schemeType
        }
      }
    }
  }
`;
