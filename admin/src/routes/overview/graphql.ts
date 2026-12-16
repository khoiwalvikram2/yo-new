import { gql } from '@apollo/client';

export const DASHBOARD_KPIS_QUERY = gql`
  query DashboardKPIs($dateRange: DashboardDateRange) {
    overviewKPIs(dateRange: $dateRange) {
      tenant
      turnover
      sportsTurnover
      casinoTurnover
      matkaTurnover
      ggr
      ngr
      liquidity
      exposure
      unmatchedOrders
      upcomingDrawCutoffs
      jackpotStatus
      alerts {
        id
        level
        message
        at
      }
      totalDeposits
      totalWithdrawals
      netDeposits
      sportsGGR
      casinoGGR
      matkaGGR
      bonusGGR
      activePlayers
      newPlayers
      totalPlayers
      totalBets
      sportsBets
      casinoBets
      matkaBets
      agentCommission
      bonusPayouts
      # Agent stats
    totalSettlement
    liveSettlement
    liveCommission
    totalCommission
    # Advanced metrics
    ftd
    ftdCount
    ltv
    arpu
    arppu
    conversionRate
    retentionRate
    churnRate
    dauMauRatio
    avgSessionDuration
    avgBetSize
    winRate
    riskScore
    complianceScore
    # Growth metrics
    revenueGrowth
    playerGrowth
    depositGrowth
    # Engagement metrics
    totalSessions
    avgSessionsPerUser
    bounceRate
    # "All whitelabels": the whitelabels these figures leave out (empty otherwise)
    leftOut
    # One whitelabel: the parts these figures could not read ("Sports", "Commission"; empty otherwise)
    unread
    }
  }
`;

/** The earlier window's two figures the dashboard compares with (its change pills), and the whitelabels they leave
 *  out in "All whitelabels" mode; nothing else of the KPIs. */
export const DASHBOARD_PREVIOUS_KPIS_QUERY = gql`
  query DashboardPreviousKPIs($dateRange: DashboardDateRange) {
    overviewKPIs(dateRange: $dateRange) {
      ngr
      netDeposits
      leftOut
      unread
    }
  }
`;

/* The bare days of Query.dashboardTrends, which cannot say what they leave out and fail when a part could not be
   read. The dashboard's mounted cards read dashboardTrendSeries instead; only RevenueChart and
   ProductRevenueTrendsChart, which no page mounts, still use this. */
export const DASHBOARD_TRENDS_QUERY = gql`
  query DashboardTrends($dateRange: DashboardDateRange) {
    dashboardTrends(dateRange: $dateRange) {
      date
      turnover
      ggr
      ngr
      deposits
      withdrawals
      netDeposits
      sportsGGR
      casinoGGR
      matkaGGR
      activePlayers
      betCount
    }
  }
`;

/** The dashboard home's daily charts: dashboardTrends' days, with the whitelabels "All whitelabels" mode leaves out
 *  of them (each whitelabel's money is in the platform's currency there). */
export const DASHBOARD_TREND_SERIES_QUERY = gql`
  query DashboardTrendSeries($dateRange: DashboardDateRange) {
    dashboardTrendSeries(dateRange: $dateRange) {
      leftOut
      unread
      days {
        date
        ngr
        deposits
        withdrawals
        activePlayers
      }
    }
  }
`;

/** The Financial tab's daily money: dashboardTrendSeries' days for the period, with the whitelabels "All
 *  whitelabels" mode leaves out of them and the parts it could not read. The tab's charts and its Financial summary
 *  table read this one document: the same field for the same period selected two ways would make each replace the
 *  other's days in the cache and ask again. */
export const DASHBOARD_FINANCIAL_SERIES_QUERY = gql`
  query DashboardFinancialSeries($dateRange: DashboardDateRange) {
    dashboardTrendSeries(dateRange: $dateRange) {
      leftOut
      unread
      days {
        date
        ggr
        ngr
        deposits
        withdrawals
        netDeposits
      }
    }
  }
`;

/** The Details tab's charts over their own windows: the KPI sparklines (the last 14 days) and the Revenue bars (14
 *  days, 12 weeks or 12 months). One document for both, for the same reason as above: their 14 days are the same
 *  window. What the days leave out is reported to the tab's line (chartGaps). */
export const DASHBOARD_REVENUE_SERIES_QUERY = gql`
  query DashboardRevenueSeries($dateRange: DashboardDateRange) {
    dashboardTrendSeries(dateRange: $dateRange) {
      leftOut
      unread
      days {
        date
        turnover
        ggr
        ngr
      }
    }
  }
`;

/* Only the whitelabels an answer leaves out, read from the cache (useTabLeftOut): the tab's own cards asked for the
   answer, so these are never sent. */
export const OPERATIONS_LEFT_OUT_QUERY = gql`
  query DashboardOperationsLeftOut($dateRange: DashboardDateRange) {
    dashboardOperations(dateRange: $dateRange) {
      leftOut
    }
  }
`;
export const TREND_SERIES_LEFT_OUT_QUERY = gql`
  query DashboardTrendSeriesLeftOut($dateRange: DashboardDateRange) {
    dashboardTrendSeries(dateRange: $dateRange) {
      leftOut
      unread
    }
  }
`;

/* The rail's "Real-time snapshot" card. What is happening now, not the selected period, so the
   field takes no arguments — in particular no dateRange. Money fields are raw whitelabel-currency
   amounts, converted and formatted on the client like every other figure on the page. */
export const REALTIME_SNAPSHOT_QUERY = gql`
  query DashboardRealtimeSnapshot {
    realtimeSnapshot {
      at
      activePlayers
      activityWindowMins
      activeBets
      depositsLastHour
      withdrawalsLastHour
      # false without finance or reporting access: the money fields are null then
      money
    }
  }
`;

/* The rail's "Exposure by market" card: the open book now, split by sport plus one matka row. It
   splits the Exposure figure of overviewKPIs (casino excluded, bet-tool bets included), but takes no
   arguments: it is what is open now, not the selected period. Amounts are raw whitelabel-currency
   figures, ordered largest first, with markets that have nothing open already left out. */
export const EXPOSURE_BY_MARKET_QUERY = gql`
  query DashboardExposureByMarket {
    exposureByMarket {
      at
      markets {
        key
        product
        label
        amount
      }
    }
  }
`;

/* The Overview's operations sections (the owner's list, 2026-10-29), which replaced Advanced Analytics.
   Period figures follow the dateRange; pending counts, online, balances, the chip pool and head counts
   are what is true now. showB2C / showCredit say which sections apply to the whitelabel being viewed.
   The credit scheme is on chips (spec 2026-11-02): the chips* figures are Deposit / Withdraw moves, and
   creditLimit / creditUsed / creditAvailable are the whitelabel pool's limit, given out and available. */
export const DASHBOARD_OPERATIONS_QUERY = gql`
  query DashboardOperations($dateRange: DashboardDateRange) {
    dashboardOperations(dateRange: $dateRange) {
      showB2C
      showCredit
      directDeposits
      manualDeposits
      directWithdrawals
      manualWithdrawals
      pendingDepositRequests
      pendingDepositAmount
      pendingWithdrawalRequests
      pendingWithdrawalAmount
      pendingPayoutAccounts
      onlineNow
      onlineWindowMins
      loggedInPlayers
      playersWhoBet
      playersWithOpenBet
      betsPlaced
      registeredToday
      inactivePlayers
      suspendedPlayers
      walletBalance
      bonusGiven
      sharingAgentsActive
      commissionAgentsActive
      chipsDepositedByWhitelabel
      chipsDepositedByAgents
      chipsWithdrawnByWhitelabel
      chipsWithdrawnByAgents
      chipsGivenToAgents
      creditLimit
      creditUsed
      creditAvailable
      chipsWithPlayers
      directPlayers
      agentPlayers
      creditAgentsActive
      staleSportsBets
      staleSportsEvents
      staleSportsHours
      stuckCasinoRounds
      casinoStuckMinutes
      overdueMatkaBets
      overdueMatkaMarkets
      # ISO time of the oldest request waiting now; null when none
      oldestPendingWithdrawalAt
      oldestPendingDepositAt
      # false without finance or reporting access: the money fields are null then
      money
      leftOut
    }
  }
`;

/** The Overview's insight cards: top risk events, and big bets and winners. (The credit scheme is on chips since
 *  2026-11-02: a CREDIT agent has no credit limit to be near, so the near-limit card is gone.) */
export const DASHBOARD_INSIGHTS_QUERY = gql`
  query DashboardInsights($dateRange: DashboardDateRange) {
    dashboardInsights(dateRange: $dateRange) {
      openExposure
      riskEvents {
        key
        product
        label
        detail
        startsAt
        exposure
        bets
        players
      }
      bigBets {
        id
        product
        userId
        username
        agent
        label
        amount
        outcome
        playerPl
        placedAt
      }
      topWinners {
        userId
        username
        agent
        profit
        staked
        bets
      }
    }
  }
`;

/** The Players tab's retention and conversion figures. */
export const DASHBOARD_PLAYER_RETENTION_QUERY = gql`
  query DashboardPlayerRetention($dateRange: DashboardDateRange) {
    dashboardPlayerRetention(dateRange: $dateRange) {
      dailyActive
      weeklyActive
      monthlyActive
      activeInPeriod
      activePrevious
      returning
      newPlayers
      newDepositors
      repeatDepositors
      depositors
      lapsing
    }
  }
`;

/** The Financial tab's casino providers P&L and bonus analysis. */
export const DASHBOARD_FINANCIAL_INSIGHTS_QUERY = gql`
  query DashboardFinancialInsights($dateRange: DashboardDateRange) {
    dashboardFinancialInsights(dateRange: $dateRange) {
      casinoProviders {
        vendor
        turnover
        payouts
        ggr
        bets
        players
      }
      casinoTotal {
        vendor
        turnover
        payouts
        ggr
        bets
        players
      }
      bonusGiven
      bonusAwards
      bonusByType {
        type
        amount
        awards
      }
      bonusOutstanding
      bonusOutstandingAwards
      bonusCompleted
      bonusExpired
      bonusStakes
    }
  }
`;

/** The Players tab: funnel, mix, daily sign-ups and first deposits, play by product, top players, period vs previous. */
export const DASHBOARD_PLAYERS_TAB_QUERY = gql`
  query DashboardPlayersTab($dateRange: DashboardDateRange) {
    dashboardPlayersTab(dateRange: $dateRange) {
      funnel { registered depositors bettors30 bettors7 bettorsToday }
      byStatus { key players }
      byType { key players }
      daily { day registrations firstDeposits firstDepositAmount }
      products { product bettors bets stake ggr }
      topStakers { userId username agent bets staked playerPl }
      topDepositors { userId username agent deposits amount }
      current { newPlayers bettors bets turnover depositors deposits depositAmount }
      previous { newPlayers bettors bets turnover depositors deposits depositAmount }
    }
  }
`;

/** The Agents tab: network, commission and settlement, leaderboard. Its credit agents card reads the chips API
 *  (Query.agents.chipDownline), the CREDIT scheme being on chips since 2026-11-02. */
export const DASHBOARD_AGENTS_TAB_QUERY = gql`
  query DashboardAgentsTab($dateRange: DashboardDateRange) {
    dashboardAgentsTab(dateRange: $dateRange) {
      network { total active suspended sharing commission credit topLevel levels newAgents playersUnderAgents directPlayers }
      commissionTotal
      commissionByDomain { domain amount }
      settlementOwed
      settlementOwing
      agentsWithBalance
      settlementsPosted
      settlementsAmount
      leaderboard { agentId username scheme status subAgents players activePlayers turnover ggr commission }
    }
  }
`;

/** The Time tab: weekday × hour heatmap, hourly and weekday profiles, this month's run rate. */
export const DASHBOARD_TIME_TAB_QUERY = gql`
  query DashboardTimeTab($dateRange: DashboardDateRange) {
    dashboardTimeTab(dateRange: $dateRange) {
      windowFrom
      windowTo
      windowDays
      widened
      heatmap { weekday hour bets stake }
      hourly { hour bets stake ggr players }
      weekdays { weekday bets stake ggr players }
      month { month daysElapsed daysInMonth ggr turnover bets previousGgr previousTurnover previousBets }
    }
  }
`;

/** The rows behind a dashboard figure, for its pop-up (DrilldownDialog). */
export const DASHBOARD_DRILLDOWN_QUERY = gql`
  query DashboardDrilldown($kind: String!, $arg: String, $dateRange: DashboardDateRange, $search: String, $limit: Int, $offset: Int) {
    dashboardDrilldown(kind: $kind, arg: $arg, dateRange: $dateRange, search: $search, limit: $limit, offset: $offset) {
      kind
      title
      subtitle
      columns { key label kind }
      rows { id cells playerId agentId currency }
      total
      page
    }
  }
`;

/* The new Overview's figures (dashboard rethink, 2026-12-16): the period hour by hour (Today) or day by day, the
   previous window of the same length, and the previous window up to the same elapsed time ("yesterday by 18:34").
   Money fields are null when `money` is false (no finance or reporting access). */
const PACE_POINT = `
  at turnover ggr ngr deposits withdrawals sportsGGR casinoGGR matkaGGR
  depositCount withdrawalCount firstDeposits newPlayers bets activePlayers returningPlayers
`;
const PACE_WINDOW = `
  from
  to
  points { ${PACE_POINT} }
  totals { ${PACE_POINT} }
  products { product turnover ggr bets players }
`;

export const DASHBOARD_PACE_QUERY = gql`
  query DashboardPace($dateRange: DashboardDateRange!, $bucket: DashboardBucket!) {
    dashboardPace(dateRange: $dateRange, bucket: $bucket) {
      bucket
      money
      leftOut
      current { ${PACE_WINDOW} }
      previous { ${PACE_WINDOW} }
      previousSameTime { ${PACE_POINT} }
    }
  }
`;

/** "All whitelabels": one row per whitelabel, money in the platform's base currency, sorted by NGR. */
export const DASHBOARD_WHITELABELS_QUERY = gql`
  query DashboardWhitelabels($dateRange: DashboardDateRange) {
    dashboardWhitelabels(dateRange: $dateRange) {
      currency
      leftOut
      rows {
        id
        name
        currency
        ngr
        ggr
        turnover
        ngrPrevious
        activePlayers
        pendingWithdrawals
        pendingWithdrawalAmount
      }
    }
  }
`;

/** The player drawer's short profile (the players page's own query, fewer fields). */
export const DASHBOARD_PLAYER_QUERY = gql`
  query DashboardPlayer($id: ID!) {
    playerProfile(id: $id) {
      id
      username
      status
      createdAt
      lastLogin
      kycStatus
      vipTierName
      wallet { currency balance }
    }
  }
`;
