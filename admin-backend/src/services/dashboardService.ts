import * as sportsReportingRepo from '@/repos/reporting/sportsReportingRepo.js';
import * as casinoReportingRepo from '@/repos/reporting/casinoReportingRepo.js';
import * as matkaReportingRepo from '@/repos/reporting/matkaReportingRepo.js';
import * as agentReportingRepo from '@/repos/reporting/agentReportingRepo.js';
import * as bonusReportingRepo from '@/repos/reporting/bonusReportingRepo.js';
import { getBonusWalletGgrDb, getBonusWalletGgrByDayDb, splitDashboardGgr, NO_BONUS_GGR, type BonusWalletGgr } from '@/repos/reporting/bonusWalletGgrRepo.js';
import { getLedgerAggregatesByWalletDb, getManualDepositWithdrawalStatsTenantDb } from '@/repos/players/walletsRepo.js';
import { listDepositRequests } from '@/repos/deposits/depositRequestsRepo.js';
import { listWithdrawalRequests } from '@/repos/payments/withdrawalRequestsRepo.js';
import { db } from '@/db/client.js';
import { users, ledgerEntries, wallets, agentLedger, agentSettlements, agents, userRoles, depositRequests, withdrawalRequests } from '@shared/db/schema.js';
import { eq, and, gte, lte, sql, count } from 'drizzle-orm';
import { escapeIanaTimezoneForSql, sqlDateBucketText, settlementDateExpr } from '@/shared/reportingSql.js';
import { getWhitelabelTimezone } from '@/shared/whitelabelConfig.js';
import { getUserRoleNames } from '@/repos/rbac/rbacRepo.js';
import { getAppConfigDb } from '@/repos/app-config/appConfigRepo.js';
import { CurrencyCode } from '@/types/currency.js';
import { createCommissionReportCalculator } from '@/domains/settlements/services/commissionReportCalculator.js';
import { AgentsRepo } from '@/repos/agents/AgentsRepo.js';
import { DateTime } from 'luxon';
import { exchangeRate, readEveryWhitelabel, scaled, sumCoreKPIs, type CoreDeps } from '@/services/dashboardCoreTotals.js';
import { UnreadParts, listed, readOr, type UnreadDetail } from '@/services/dashboardUnread.js';

/**
 * Staff accounts are not players: a user holding ANY role in its tenant (Whitelabel Admin, a support admin on
 * "SPORT BUILDER" or "Finance Manager", the Super Admin) is left out of the player counts, the same rule as the
 * players list (usersRepo's notStaffAccount). This used to leave out only roles NAMED like '%admin%' (owner, 2026-11-19).
 */
const userIsNotStaff = sql`NOT EXISTS (SELECT 1 FROM ${userRoles} WHERE ${userRoles.userId} = ${users.id} AND ${userRoles.tenant} = ${users.tenant})`;
const walletOwnerIsNotStaff = sql`NOT EXISTS (SELECT 1 FROM ${userRoles} WHERE ${userRoles.userId} = ${wallets.userId} AND ${userRoles.tenant} = ${wallets.tenant})`;

export interface DashboardDateRange {
  dateFrom?: Date | string;
  dateTo?: Date | string;
}

export interface DashboardKPIs {
  turnover: number;
  sportsTurnover: number;
  casinoTurnover: number;
  matkaTurnover: number;
  ggr: number;
  ngr: number;
  liquidity: number;
  exposure: number;
  unmatchedOrders: number;
  upcomingDrawCutoffs: number;
  jackpotStatus: string;
  alerts: Array<{ id: string; level: string; message: string; at: string }>;
  approvalsPending: Array<{ id: string; domain: string; action: string; resourceId: string; requestedAt: string }>;
  auditSpotlight: Array<{ id: string; actorId: string; domain: string; action: string; timestamp: string }>;
  // Enhanced financial metrics
  totalDeposits: number;
  totalWithdrawals: number;
  netDeposits: number;
  sportsGGR: number;
  casinoGGR: number;
  matkaGGR: number;
  /** GGR on bonus-wallet bets (owner 2026-12-14): ggr = the three product lines (cash) + this; ngr = the product lines. */
  bonusGGR: number;
  /** The GGR Breakdown card (owner 2026-12-19): settled casino bonus-wallet stakes; casino bets = casinoTurnover + this. */
  casinoBonusTurnover: number;
  /** bonusGGR by product: casino GGR = casinoGGR + casinoBonusGGR, matka GGR = matkaGGR + matkaBonusGGR. */
  casinoBonusGGR: number;
  matkaBonusGGR: number;
  activePlayers: number;
  newPlayers: number;
  totalPlayers: number;
  totalBets: number;
  sportsBets: number;
  casinoBets: number;
  matkaBets: number;
  agentCommission: number;
  bonusPayouts: number;
  // Agent stats
  totalSettlement: number;
  liveSettlement: number;
  liveCommission: number;
  totalCommission: number;
  // Advanced metrics
  ftd: number;
  ftdCount: number;
  ltv: number;
  arpu: number;
  arppu: number;
  conversionRate: number;
  retentionRate: number;
  churnRate: number;
  dauMauRatio: number;
  avgSessionDuration: number;
  avgBetSize: number;
  winRate: number;
  riskScore: number;
  complianceScore: number;
  // Growth metrics
  revenueGrowth: number;
  playerGrowth: number;
  depositGrowth: number;
  // Engagement metrics
  totalSessions: number;
  avgSessionsPerUser: number;
  bounceRate: number;
  /** "All whitelabels" only: the whitelabels these figures leave out (not readable, or no usable rate). */
  leftOut?: string[];
  /** One whitelabel: the parts its figures could not read (dashboardUnread), each kept at its old fallback. */
  unread?: string[];
}

export interface DashboardTrendPoint {
  date: string;
  turnover: number;
  ggr: number;
  ngr: number;
  deposits: number;
  withdrawals: number;
  netDeposits: number;
  sportsGGR: number;
  casinoGGR: number;
  matkaGGR: number;
  activePlayers: number;
  betCount: number;
}

/**
 * Safely convert a value to a Date object
 */
function toDate(value: Date | string | undefined, fallback: Date): Date {
  if (!value) return fallback;
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? fallback : value;
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    return isNaN(date.getTime()) ? fallback : date;
  }
  return fallback;
}

/**
 * The currency a whitelabel's dashboard money is filtered by and reported in:
 * app_configs.base_currency, or 'INR' when none is configured.
 *
 * Exported so that figures presented beside the KPIs (the "Exposure by market"
 * card) resolve the currency exactly as the KPIs do. Errors propagate; core mode
 * leaves a whitelabel whose currency cannot be read out (dashboardCoreTotals).
 * Not the same as whitelabelConfig.getWhitelabelCurrency, which caches for 60 s
 * and never throws; the KPIs have always read app_configs directly.
 */
export async function getWhitelabelBaseCurrency(tenant: string): Promise<CurrencyCode> {
  const appConfig = await getAppConfigDb(tenant);
  return (appConfig?.baseCurrency || 'INR') as CurrencyCode;
}

/**
 * What "All whitelabels" mode reads besides each whitelabel's figures: every whitelabel with its name, base
 * currencies as the KPIs read them (the platform's from the 'default' row), and the Currency Management rates.
 */
export const coreDeps: CoreDeps = {
  whitelabels: async () =>
    (await (await import('@src/repos/common/whitelabelRepo.js')).listWhitelabelsDb()).map(row => ({ id: row.id, name: row.name || row.id })),
  currency: getWhitelabelBaseCurrency,
  rate: exchangeRate,
};

/**
 * Compute the correct GROSS commission for a whitelabel across all its root agents.
 * Each root (top-level) agent's gross commission = entireTreeGGR × agentRate per domain.
 * This is the amount the whitelabel actually pays out in commission.
 */
async function computeWhitelabelGrossCommission(
  tenant: string,
  dateFrom: Date,
  dateTo: Date,
  currency: string,
  unread?: UnreadParts,
): Promise<number> {
  try {
    const parts = await computeWhitelabelGrossCommissionByRootAgent(tenant, dateFrom, dateTo, currency, unread);
    let total = 0;
    for (const part of parts) total += part.amount;
    return total;
  } catch (error) {
    // Still 0 as before, but the dashboard is told: Commission could not be read.
    unread?.add('Commission', error);
    return 0;
  }
}

/**
 * The parts computeWhitelabelGrossCommission adds up: each root agent's gross commission for the
 * period. Exported for the Gross Revenue and Net GGR drill-downs, whose rows must add up to the card
 * (DAS-KPI-DRILL-GGR). A root agent whose calculation fails is left out, as the sum leaves it out; the
 * dashboard's figures pass `unread` and are told (Commission could not be read).
 */
export async function computeWhitelabelGrossCommissionByRootAgent(
  tenant: string,
  dateFrom: Date,
  dateTo: Date,
  currency: string,
  unread?: UnreadParts,
): Promise<Array<{ agentId: string; amount: number }>> {
  const agentsRepo = new AgentsRepo();
  const allRootIds = await agentsRepo.listRootAgentIds(tenant);
  if (allRootIds.length === 0) return [];

  // Share hierarchy, effective rate rows and grouped bets inside this request.
  // Root selection/order, tally, carry and gross commission maths stay in the
  // existing commission engine. A later refresh creates a fresh reader.
  const tenantAgents = await agentsRepo.list(tenant);
  // COMMISSION trees only (2026-12-19): a CREDIT or SHARING root's tree earns no commission (an agent's parent has
  // its scheme), so it adds 0; asking the engine threw "Agent is not on commission scheme" and left the whitelabel out.
  const commissionIds = new Set(tenantAgents.filter((agent) => agent.schemeType === 'COMMISSION').map((agent) => agent.id));
  const rootAgentIds = allRootIds.filter((agentId) => commissionIds.has(agentId));
  if (rootAgentIds.length === 0) return [];
  const commissionService = await createCommissionReportCalculator(tenant, tenantAgents);

  const summaries = await Promise.all(
    rootAgentIds.map((agentId) =>
      commissionService
        .calculateCommissionSummary(agentId, dateFrom, dateTo, currency, 'gross')
        .catch((error) => {
          unread?.add('Commission', error);
          return null;
        }),
    ),
  );

  return rootAgentIds.flatMap((agentId, index) => {
    const summary = summaries[index];
    return summary ? [{ agentId: String(agentId), amount: summary.effectiveCalculatedTotal }] : [];
  });
}

/**
 * Fetch pending deposit and withdrawal requests for approvalsPending and alerts.
 * Filtered by tenant (whitelabel).
 */
async function getPendingApprovalsAndAlerts(tenant: string, unread?: UnreadParts): Promise<{
  approvalsPending: Array<{ id: string; domain: string; action: string; resourceId: string; requestedAt: string }>;
  alerts: Array<{ id: string; level: string; message: string; at: string }>;
}> {
  const approvalsPending: Array<{ id: string; domain: string; action: string; resourceId: string; requestedAt: string }> = [];
  const alerts: Array<{ id: string; level: string; message: string; at: string }> = [];
  const at = new Date().toISOString();
  try {
    const [depositsRes, withdrawalsRes] = await Promise.all([
      listDepositRequests({ status: 'PENDING' }, tenant, { offset: 0, limit: 20 }),
      listWithdrawalRequests({ status: 'PENDING' }, tenant, { offset: 0, limit: 20 }),
    ]);
    const pendingDeposits = depositsRes.items;
    const pendingWithdrawals = withdrawalsRes.items;
    for (const d of pendingDeposits) {
      const createdAt = d.createdAt instanceof Date ? d.createdAt : new Date(d.createdAt as any);
      approvalsPending.push({
        id: `d-${d.id}`,
        domain: 'deposits',
        action: 'review',
        resourceId: String(d.id),
        requestedAt: createdAt.toISOString(),
      });
    }
    for (const w of pendingWithdrawals) {
      const createdAt = w.createdAt instanceof Date ? w.createdAt : new Date(w.createdAt as any);
      approvalsPending.push({
        id: `w-${w.id}`,
        domain: 'withdrawals',
        action: 'review',
        resourceId: String(w.id),
        requestedAt: createdAt.toISOString(),
      });
    }
    if (pendingDeposits.length > 0) {
      alerts.push({
        id: 'pending-deposits',
        level: 'info',
        message: `${pendingDeposits.length} deposit(s) pending review`,
        at,
      });
    }
    if (pendingWithdrawals.length > 0) {
      alerts.push({
        id: 'pending-withdrawals',
        level: 'info',
        message: `${pendingWithdrawals.length} withdrawal(s) pending review`,
        at,
      });
    }
  } catch (err: any) {
    unread?.add('Pending approvals', err);
  }
  return { approvalsPending, alerts };
}

const REPORT_PLAYER_FIELDS = new Set(['activePlayers', 'newPlayers', 'totalPlayers']);
const REPORT_MONEY_FIELDS = new Set(['totalDeposits', 'totalWithdrawals', 'netDeposits']);

export interface DashboardReportDeps extends CoreDeps {
  /** Reports an active count it could not read to `unread`, as the full dashboard's reader does. */
  players: typeof getPlayerStatistics;
  ledger: typeof getLedgerAggregatesByWalletDb;
  manual: typeof getManualDepositWithdrawalStatsTenantDb;
}
const reportDeps: DashboardReportDeps = {
  ...coreDeps,
  players: getPlayerStatistics,
  ledger: getLedgerAggregatesByWalletDb,
  manual: getManualDepositWithdrawalStatsTenantDb,
};

/** A report asking only for player counts or completed deposit/withdrawal totals
 * does not need sports analytics, commissions, alerts or advanced metrics.
 * Use the same readers/date semantics as the full dashboard; in core mode the
 * same rule too: money in the platform's currency, a whitelabel that cannot be
 * read left out and named in leftOut. For one whitelabel an active count that could
 * not be read is named in unread; in core mode that whitelabel is left out. Unsupported
 * fields return null so the caller falls back to the complete calculation. */
export async function getDashboardReportKPIs(
  tenant: string | undefined,
  whitelabelId: string | undefined,
  dateRange: DashboardDateRange | undefined,
  fields: ReadonlySet<string> | undefined,
  deps: DashboardReportDeps = reportDeps,
): Promise<Partial<DashboardKPIs> | null> {
  if (!fields || [...fields].some(field => !REPORT_PLAYER_FIELDS.has(field) && !REPORT_MONEY_FIELDS.has(field) && field !== 'leftOut' && field !== 'unread')) return null;
  if (fields.size === 0) return {};
  const from = toDate(dateRange?.dateFrom, new Date(Date.now() - 7 * 86400000));
  const to = toDate(dateRange?.dateTo, new Date());
  const needPlayers = [...fields].some(field => REPORT_PLAYER_FIELDS.has(field));
  const needMoney = [...fields].some(field => REPORT_MONEY_FIELDS.has(field));
  const core = !tenant || !whitelabelId;
  const unread = new UnreadParts(tenant ?? '', deps.warnUnread);
  const readOne = async (id: string) => {
    const missed = core ? new UnreadParts(id, deps.warnUnread) : unread;
    const [players, ledger, manual] = await Promise.all([
      needPlayers ? deps.players(id, from, to, missed) : null,
      needMoney ? deps.ledger({ tenant: id, dateFrom: from, dateTo: to }) : null,
      needMoney ? deps.manual({ tenant: id, dateFrom: from, dateTo: to }) : null,
    ]);
    // "All whitelabels": a whitelabel with a part it could not read is left out whole.
    if (core) missed.orThrow();
    const totalDeposits = (ledger?.depositVolume ?? 0) + (manual?.manualDepositVolume ?? 0);
    const totalWithdrawals = (ledger?.withdrawalVolume ?? 0) + (manual?.manualWithdrawalVolume ?? 0);
    return { activePlayers: players?.activePlayers ?? 0, newPlayers: players?.newPlayers ?? 0, totalPlayers: players?.totalPlayers ?? 0,
      totalDeposits, totalWithdrawals, netDeposits: totalDeposits - totalWithdrawals };
  };
  const read = core
    ? await readEveryWhitelabel(deps, readOne)
    : { parts: [{ value: await readOne(tenant), factor: 1 }], leftOut: [] };
  const rows = read.parts.map(({ value, factor }) => scaled(value, factor, [...REPORT_MONEY_FIELDS] as Array<keyof typeof value>));
  const result: Partial<DashboardKPIs> = {};
  for (const field of fields) {
    if (field === 'leftOut') {
      result.leftOut = read.leftOut;
      continue;
    }
    if (field === 'unread') {
      result.unread = unread.list();
      continue;
    }
    const key = field as keyof typeof rows[number];
    const value = rows.reduce((sum, row) => sum + row[key], 0);
    result[key] = REPORT_PLAYER_FIELDS.has(key) ? Math.floor(value) : value;
  }
  return result;
}

type KpiFilter = { tenant: string; whitelabelId: string; dateFrom: Date; dateTo: Date; currency: string };
type GameKPIs = { totalStakes: number; grossGamingRevenue: number; totalExposure?: number; betCount: number };

/**
 * Where one whitelabel's KPIs come from; the unit tests stand in for them. The readers that used to count a
 * failure as 0 (commission, players' active count, agents, advanced metrics, approvals) still answer their old
 * fallback but report the failure to `unread`.
 */
export interface KpiSources {
  sports: (filter: KpiFilter) => Promise<GameKPIs>;
  casino: (filter: KpiFilter) => Promise<GameKPIs>;
  matka: (filter: KpiFilter) => Promise<GameKPIs>;
  bonus: (filter: KpiFilter) => Promise<{ totalRedeemed: number }>;
  bonusGgr: (filter: KpiFilter) => Promise<BonusWalletGgr>;
  commission: typeof computeWhitelabelGrossCommission;
  players: typeof getPlayerStatistics;
  agents: typeof getAgentStats;
  advanced: typeof getAdvancedMetrics;
  approvals: typeof getPendingApprovalsAndAlerts;
  ledger: typeof getLedgerAggregatesByWalletDb;
  manual: typeof getManualDepositWithdrawalStatsTenantDb;
}
export const kpiSources: KpiSources = {
  sports: filter => sportsReportingRepo.getSportsKPIs(filter as any),
  casino: filter => casinoReportingRepo.getCasinoKPIs(filter as any),
  matka: filter => matkaReportingRepo.getMatkaKPIs(filter as any),
  bonus: filter => bonusReportingRepo.getBonusKPIs(filter as any),
  bonusGgr: getBonusWalletGgrDb,
  commission: computeWhitelabelGrossCommission,
  players: getPlayerStatistics,
  agents: getAgentStats,
  advanced: getAdvancedMetrics,
  approvals: getPendingApprovalsAndAlerts,
  ledger: getLedgerAggregatesByWalletDb,
  manual: getManualDepositWithdrawalStatsTenantDb,
};

/** The reads behind getDashboardKPIs, on one object so the unit tests can stand in for them. */
export interface DashboardKPIDeps extends CoreDeps {
  /** "All whitelabels": one whitelabel's KPIs in its own `currency`; rejects when any of its reads fails. Defaults
   *  to readWhitelabelKPIs over `sources`. */
  kpis?: (tenant: string, currency: string, dateFrom: Date, dateTo: Date) => Promise<DashboardKPIs>;
  /** Where each whitelabel's KPIs come from (kpiSources). */
  sources?: KpiSources;
}

/**
 * One whitelabel's KPIs for "All whitelabels" mode, in its own `currency`. Every read must answer: a failure
 * rejects, and so does a part one of the fallback readers could not read (commission, active players, agents,
 * advanced metrics, approvals); core mode then leaves the whitelabel out and names it (it used to count as 0).
 */
async function readWhitelabelKPIs(
  wlId: string, wlCurrency: string, dateFrom: Date, dateTo: Date, sources: KpiSources, warnUnread?: (detail: UnreadDetail) => void,
): Promise<DashboardKPIs> {
  const unread = new UnreadParts(wlId, warnUnread);
  const commonFilter = { tenant: wlId, whitelabelId: wlId, dateFrom, dateTo, currency: wlCurrency };
  const [sportsKPIs, casinoKPIs, matkaKPIs, bonusKPIs, grossCommission, bonusGgr] = await Promise.all([
    sources.sports(commonFilter),
    sources.casino(commonFilter),
    sources.matka(commonFilter),
    sources.bonus(commonFilter),
    sources.commission(wlId, dateFrom, dateTo, wlCurrency, unread),
    sources.bonusGgr(commonFilter),
  ]);

  const turnover = sportsKPIs.totalStakes + casinoKPIs.totalStakes + matkaKPIs.totalStakes;
  // GGR is cash + bonus bets, NGR the cash part (owner 2026-12-14).
  const split = splitDashboardGgr({ sports: sportsKPIs.grossGamingRevenue, casino: casinoKPIs.grossGamingRevenue, matka: matkaKPIs.grossGamingRevenue }, bonusGgr);
  const exposure = (sportsKPIs.totalExposure ?? 0) + (matkaKPIs.totalExposure ?? 0);

  const [ledgerStats, manualStats] = await Promise.all([
    sources.ledger({ tenant: wlId, dateFrom, dateTo }),
    sources.manual({ tenant: wlId, dateFrom, dateTo }),
  ]);
  const combinedDepositVolume = (ledgerStats.depositVolume || 0) + (manualStats.manualDepositVolume || 0);
  const combinedWithdrawalVolume = (ledgerStats.withdrawalVolume || 0) + (manualStats.manualWithdrawalVolume || 0);

  const playerStats = await sources.players(wlId, dateFrom, dateTo, unread);
  const agentStats = await sources.agents(wlId, dateFrom, dateTo, unread);
  const advancedMetrics = await sources.advanced(wlId, dateFrom, dateTo, playerStats, ledgerStats, turnover, split.cashGGR, exposure, undefined, unread);
  const { approvalsPending, alerts } = await sources.approvals(wlId, unread);
  unread.orThrow();

  return {
    turnover,
    ggr: split.ggr,
    ngr: split.ngr,
    liquidity: turnover,
    exposure,
    unmatchedOrders: 0,
    upcomingDrawCutoffs: 0,
    jackpotStatus: 'Stable',
    alerts,
    approvalsPending,
    auditSpotlight: [],
    sportsTurnover: sportsKPIs.totalStakes || 0,
    casinoTurnover: casinoKPIs.totalStakes || 0,
    matkaTurnover: matkaKPIs.totalStakes || 0,
    totalDeposits: combinedDepositVolume,
    totalWithdrawals: combinedWithdrawalVolume,
    netDeposits: combinedDepositVolume - combinedWithdrawalVolume,
    sportsGGR: split.sportsGGR,
    casinoGGR: split.casinoGGR,
    matkaGGR: split.matkaGGR,
    bonusGGR: split.bonusGGR,
    casinoBonusTurnover: bonusGgr.casinoStake || 0,
    casinoBonusGGR: bonusGgr.casino || 0,
    matkaBonusGGR: bonusGgr.matka || 0,
    activePlayers: playerStats.activePlayers || 0,
    newPlayers: playerStats.newPlayers || 0,
    totalPlayers: playerStats.totalPlayers || 0,
    totalBets: (sportsKPIs.betCount || 0) + (casinoKPIs.betCount || 0) + (matkaKPIs.betCount || 0),
    sportsBets: sportsKPIs.betCount || 0,
    casinoBets: casinoKPIs.betCount || 0,
    matkaBets: matkaKPIs.betCount || 0,
    agentCommission: grossCommission || 0,
    bonusPayouts: bonusKPIs.totalRedeemed || 0,
    totalSettlement: agentStats.totalSettlement || 0,
    liveSettlement: agentStats.liveSettlement || 0,
    liveCommission: grossCommission || 0,
    totalCommission: agentStats.totalCommission || 0,
    ...advancedMetrics,
  };
}

const kpiDeps: DashboardKPIDeps = { ...coreDeps, sources: kpiSources };

/**
 * Get dashboard KPIs by aggregating data from all domains.
 *
 * Director core mode (no tenant or no whitelabel, "All whitelabels"): every whitelabel read on its own in its own
 * base currency, its money taken into the platform's currency before adding, and the whitelabels that could not be
 * read or converted named in `leftOut` (dashboardCoreTotals).
 */
export async function getDashboardKPIs(
  tenant: string | undefined,
  whitelabelId?: string | undefined,
  dateRange?: DashboardDateRange,
  deps: DashboardKPIDeps = kpiDeps,
): Promise<DashboardKPIs> {
  const sources = deps.sources ?? kpiSources;
  if (!tenant || !whitelabelId) {
    const dateFrom = toDate(dateRange?.dateFrom, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const dateTo = toDate(dateRange?.dateTo, new Date());
    const read = deps.kpis ?? ((id: string, currency: string, from: Date, to: Date) => readWhitelabelKPIs(id, currency, from, to, sources, deps.warnUnread));
    return { ...sumCoreKPIs(await readEveryWhitelabel(deps, (id, currency) => read(id, currency, dateFrom, dateTo))), unread: [] };
  }
  // One whitelabel: a part that could not be read keeps its old figure and is named in `unread`, never a silent 0.
  const unread = new UnreadParts(tenant, deps.warnUnread);
  // Convert date range to Date objects with validation
  let dateFrom: Date;
  let dateTo: Date;
  
  if (dateRange?.dateFrom) {
    if (typeof dateRange.dateFrom === 'string') {
      dateFrom = new Date(dateRange.dateFrom);
      if (isNaN(dateFrom.getTime())) {
        dateFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // Fallback to last 7 days
      }
    } else if (dateRange.dateFrom instanceof Date) {
      dateFrom = dateRange.dateFrom;
    } else {
      dateFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // Fallback to last 7 days
    }
  } else {
    dateFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // Default: last 7 days
  }

  if (dateRange?.dateTo) {
    if (typeof dateRange.dateTo === 'string') {
      dateTo = new Date(dateRange.dateTo);
      if (isNaN(dateTo.getTime())) {
        dateTo = new Date(); // Fallback to now
      }
    } else if (dateRange.dateTo instanceof Date) {
      dateTo = dateRange.dateTo;
    } else {
      dateTo = new Date(); // Fallback to now
    }
  } else {
    dateTo = new Date();
  }

  // Ensure dates are valid Date objects
  if (!(dateFrom instanceof Date) || isNaN(dateFrom.getTime())) {
    dateFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  }
  if (!(dateTo instanceof Date) || isNaN(dateTo.getTime())) {
    dateTo = new Date();
  }

  // Build common filter - ensure dates are valid Date objects
  const defaultDateFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const defaultDateTo = new Date();

  // Fetch whitelabel base currency so repos filter by it and return amounts in that currency (no round-trip)
  const whitelabelCurrency = await deps.currency(tenant);

  const commonFilter = {
    tenant,
    whitelabelId,
    dateFrom: toDate(dateFrom, defaultDateFrom),
    dateTo: toDate(dateTo, defaultDateTo),
    currency: whitelabelCurrency,
  };

  // Get KPIs from all domains in parallel with error handling
  const effectiveDateFrom = toDate(dateFrom, defaultDateFrom);
  const effectiveDateTo = toDate(dateTo, defaultDateTo);

  const noGames: GameKPIs = { totalStakes: 0, grossGamingRevenue: 0, totalExposure: 0, betCount: 0 };
  const [sportsKPIs, casinoKPIs, matkaKPIs, bonusKPIs, grossCommission, bonusGgr] = await Promise.all([
    readOr(() => sources.sports(commonFilter), 'Sports', noGames, unread),
    readOr(() => sources.casino(commonFilter), 'Casino', noGames, unread),
    readOr(() => sources.matka(commonFilter), 'Matka', noGames, unread),
    readOr(() => sources.bonus(commonFilter), 'Bonus', { totalRedeemed: 0 }, unread),
    sources.commission(tenant, effectiveDateFrom, effectiveDateTo, whitelabelCurrency, unread),
    readOr(() => sources.bonusGgr(commonFilter), 'Bonus GGR', NO_BONUS_GGR, unread),
  ]);

  const turnover = sportsKPIs.totalStakes + casinoKPIs.totalStakes + matkaKPIs.totalStakes;
  // GGR is cash + bonus bets, NGR the cash part (owner 2026-12-14): each product line cash, plus a bonus line.
  const { ggr, ngr, cashGGR, sportsGGR, casinoGGR, matkaGGR, bonusGGR } = splitDashboardGgr(
    { sports: sportsKPIs.grossGamingRevenue, casino: casinoKPIs.grossGamingRevenue, matka: matkaKPIs.grossGamingRevenue },
    bonusGgr,
  );
  const exposure = (sportsKPIs.totalExposure || 0) + (matkaKPIs.totalExposure || 0);
  const agentCommission = grossCommission;
  const bonusPayouts = bonusKPIs.totalRedeemed || 0;

  // Get deposits and withdrawals from request tables + manual admin deposits/withdrawals
  // These amounts are already stored in the local currency (not USD), so NO conversion needed
  const [ledgerStats, manualStats] = await Promise.all([
    sources.ledger({
      tenant,
      dateFrom: dateFrom,
      dateTo: dateTo,
    }),
    sources.manual({
      tenant,
      dateFrom: dateFrom,
      dateTo: dateTo,
    }),
  ]);
  
  // Combine user-initiated + manual admin deposits/withdrawals
  const convertedLedgerStats = {
    depositVolume: ledgerStats.depositVolume + manualStats.manualDepositVolume,
    withdrawalVolume: ledgerStats.withdrawalVolume + manualStats.manualWithdrawalVolume,
    depositCount: ledgerStats.depositCount + manualStats.manualDepositCount,
    withdrawalCount: ledgerStats.withdrawalCount + manualStats.manualWithdrawalCount,
  };

  // Get player statistics
  const playerStats = await sources.players(tenant, dateFrom, dateTo, unread);

  // Get agent settlement and commission stats
  let agentStats = await sources.agents(tenant, dateFrom, dateTo, unread);
  
  // Ensure agentStats is always a valid object with all required fields
  if (!agentStats || typeof agentStats !== 'object') {
    agentStats = { totalSettlement: 0, liveSettlement: 0, totalCommission: 0 };
  }
  
  // Ensure all fields are numbers (not null/undefined)
  agentStats = {
    totalSettlement: agentStats.totalSettlement != null ? Number(agentStats.totalSettlement) : 0,
    liveSettlement: agentStats.liveSettlement != null ? Number(agentStats.liveSettlement) : 0,
    totalCommission: agentStats.totalCommission != null ? Number(agentStats.totalCommission) : 0,
  };
  
  // Final validation - ensure no NaN or Infinity
  agentStats = {
    totalSettlement: isNaN(agentStats.totalSettlement) || !isFinite(agentStats.totalSettlement) ? 0 : agentStats.totalSettlement,
    liveSettlement: isNaN(agentStats.liveSettlement) || !isFinite(agentStats.liveSettlement) ? 0 : agentStats.liveSettlement,
    totalCommission: isNaN(agentStats.totalCommission) || !isFinite(agentStats.totalCommission) ? 0 : agentStats.totalCommission,
  };
  
  // Get advanced metrics (pass converted stats and currency conversion function)
  const advancedMetrics = await sources.advanced(
    tenant, 
    dateFrom, 
    dateTo, 
    playerStats, 
    convertedLedgerStats, 
    turnover, 
    cashGGR, 
    exposure,
    undefined,
    unread,
  );

  // Calculate liquidity (simplified: sum of all matched stakes + unmatched liability)
  const liquidity = turnover; // Simplified for now

  // Get unmatched orders count (simplified - would need actual query)
  const unmatchedOrders = 0; // TODO: Implement actual unmatched orders query

  // Get upcoming draw cutoffs (simplified - would need actual query)
  const upcomingDrawCutoffs = 0; // TODO: Implement actual draw cutoffs query

  // Get pending approvals and alerts from deposit/withdrawal requests
  const { approvalsPending, alerts } = await sources.approvals(tenant, unread);

  // Get audit spotlight (simplified - would need actual audit system)
  const auditSpotlight: Array<{ id: string; actorId: string; domain: string; action: string; timestamp: string }> = [];

  // Ensure all numeric values are numbers (not NaN or Infinity)
  const safeNumber = (val: any): number => {
    if (val == null) return 0;
    const num = Number(val);
    return isNaN(num) || !isFinite(num) ? 0 : num;
  };

  // Helper to safely convert any value to string (handles Date objects)
  const safeString = (val: any): string => {
    if (val == null) return '';
    if (val instanceof Date) {
      return val.toISOString();
    }
    return String(val);
  };

  return {
    turnover: safeNumber(turnover),
    sportsTurnover: safeNumber(sportsKPIs.totalStakes || 0),
    casinoTurnover: safeNumber(casinoKPIs.totalStakes || 0),
    matkaTurnover: safeNumber(matkaKPIs.totalStakes || 0),
    ggr: safeNumber(ggr),
    ngr: safeNumber(ngr),
    liquidity: safeNumber(liquidity),
    exposure: safeNumber(exposure),
    unmatchedOrders: Math.floor(safeNumber(unmatchedOrders)),
    upcomingDrawCutoffs: Math.floor(safeNumber(upcomingDrawCutoffs)),
    jackpotStatus: 'Stable', // TODO: Implement actual jackpot status
    alerts: alerts.map(a => ({
      id: safeString(a.id),
      level: safeString(a.level),
      message: safeString(a.message),
      at: safeString(a.at || new Date().toISOString()),
    })),
    approvalsPending: approvalsPending.map(a => ({
      id: safeString(a.id),
      domain: safeString(a.domain),
      action: safeString(a.action),
      resourceId: safeString(a.resourceId),
      requestedAt: safeString(a.requestedAt || new Date().toISOString()),
    })),
    auditSpotlight: auditSpotlight.map(a => ({
      id: safeString(a.id),
      actorId: safeString(a.actorId),
      domain: safeString(a.domain),
      action: safeString(a.action),
      timestamp: safeString(a.timestamp || new Date().toISOString()),
    })),
    // Enhanced metrics (using converted amounts in whitelabel currency)
    totalDeposits: safeNumber(convertedLedgerStats.depositVolume),
    totalWithdrawals: safeNumber(convertedLedgerStats.withdrawalVolume),
    netDeposits: safeNumber(convertedLedgerStats.depositVolume - convertedLedgerStats.withdrawalVolume),
    sportsGGR: safeNumber(sportsGGR),
    casinoGGR: safeNumber(casinoGGR),
    matkaGGR: safeNumber(matkaGGR),
    bonusGGR: safeNumber(bonusGGR),
    casinoBonusTurnover: safeNumber(bonusGgr.casinoStake || 0),
    casinoBonusGGR: safeNumber(bonusGgr.casino),
    matkaBonusGGR: safeNumber(bonusGgr.matka),
    activePlayers: Math.floor(safeNumber(playerStats.activePlayers)),
    newPlayers: Math.floor(safeNumber(playerStats.newPlayers)),
    totalPlayers: Math.floor(safeNumber(playerStats.totalPlayers)),
    totalBets: Math.floor(safeNumber(sportsKPIs.betCount + casinoKPIs.betCount + matkaKPIs.betCount)),
    sportsBets: Math.floor(safeNumber(sportsKPIs.betCount)),
    casinoBets: Math.floor(safeNumber(casinoKPIs.betCount)),
    matkaBets: Math.floor(safeNumber(matkaKPIs.betCount)),
    agentCommission: safeNumber(agentCommission),
    bonusPayouts: safeNumber(bonusPayouts),
    // Agent stats — amounts in agent_ledger / agent_settlements are already in whitelabel currency
    totalSettlement: safeNumber(agentStats.totalSettlement),
    liveSettlement: safeNumber(agentStats.liveSettlement),
    liveCommission: safeNumber(agentCommission),
    totalCommission: safeNumber(agentStats.totalCommission),
    // Advanced metrics
    ftd: safeNumber(advancedMetrics.ftd),
    ftdCount: Math.floor(safeNumber(advancedMetrics.ftdCount)),
    ltv: safeNumber(advancedMetrics.ltv),
    arpu: safeNumber(advancedMetrics.arpu),
    arppu: safeNumber(advancedMetrics.arppu),
    conversionRate: safeNumber(advancedMetrics.conversionRate),
    retentionRate: safeNumber(advancedMetrics.retentionRate),
    churnRate: safeNumber(advancedMetrics.churnRate),
    dauMauRatio: safeNumber(advancedMetrics.dauMauRatio),
    avgSessionDuration: safeNumber(advancedMetrics.avgSessionDuration),
    avgBetSize: safeNumber(advancedMetrics.avgBetSize),
    winRate: safeNumber(advancedMetrics.winRate),
    riskScore: safeNumber(advancedMetrics.riskScore),
    complianceScore: safeNumber(advancedMetrics.complianceScore),
    revenueGrowth: safeNumber(advancedMetrics.revenueGrowth),
    playerGrowth: safeNumber(advancedMetrics.playerGrowth),
    depositGrowth: safeNumber(advancedMetrics.depositGrowth),
    totalSessions: Math.floor(safeNumber(advancedMetrics.totalSessions)),
    avgSessionsPerUser: safeNumber(advancedMetrics.avgSessionsPerUser),
    bounceRate: safeNumber(advancedMetrics.bounceRate),
    unread: unread.list(),
  };
}

/** IST, the zone the admin client keys its chart days in: core-mode trends key their days here, and a
 *  whitelabel with no time zone falls back to it. */
const IST_TZ = 'Asia/Kolkata';

/** A betting domain's day as the reporting repos give it (sports, casino and matka alike). */
type GameTrendDay = { date: string; stakes: number; ggr: number; betCount: number };
type MoneyTrendDay = { date: string; deposits: number; withdrawals: number };
type PlayerTrendDay = { date: string; activePlayers: number };
type TrendFilter = { tenant: string; whitelabelId: string; dateFrom: Date; dateTo: Date; currency: string };

/** The reads behind getDashboardTrends, on one object so the unit tests can stand in for them. */
export interface DashboardTrendDeps extends CoreDeps {
  timezone: (tenant: string) => Promise<string>;
  sports: (filter: TrendFilter) => Promise<GameTrendDay[]>;
  casino: (filter: TrendFilter) => Promise<GameTrendDay[]>;
  matka: (filter: TrendFilter) => Promise<GameTrendDay[]>;
  money: (tenant: string, dateFrom: Date, dateTo: Date, tz: string) => Promise<MoneyTrendDay[]>;
  players: (tenant: string, dateFrom: Date, dateTo: Date, tz: string) => Promise<PlayerTrendDay[]>;
  /** Bonus-wallet bets' GGR by day (owner 2026-12-14: GGR is cash + bonus bets, NGR the cash part). */
  bonusGgr: (filter: TrendFilter) => Promise<Map<string, BonusWalletGgr>>;
}
/** The real readers behind getDashboardTrends (a test may replace some, e.g. the whitelabel list). */
export const dashboardTrendReaders: DashboardTrendDeps = {
  // The same whitelabels, currencies and rates the KPIs' core mode uses.
  ...coreDeps,
  timezone: async tenant => ((await getWhitelabelTimezone(tenant)) ?? '').trim() || IST_TZ,
  sports: filter => sportsReportingRepo.getSportsTrends(filter),
  casino: filter => casinoReportingRepo.getCasinoTrends(filter),
  matka: filter => matkaReportingRepo.getMatkaTrends(filter),
  money: getDepositWithdrawalTrends,
  players: getPlayerActivityTrends,
  bonusGgr: getBonusWalletGgrByDayDb,
};

/** One whitelabel's inputs to the trends: its days per source, its bonus-bet GGR included. */
interface TrendParts {
  games: Array<[GameTrendDay[], 'sportsGGR' | 'casinoGGR' | 'matkaGGR']>;
  money: MoneyTrendDay[];
  players: PlayerTrendDay[];
  bonusGgr: Map<string, BonusWalletGgr>;
}

/**
 * Reads one whitelabel's trend inputs: amounts in `currency`, money and player days keyed in `tz`. Every read must
 * answer, except the bonus-bet GGR: when it fails it counts as none but is named in `unread`. In core
 * mode the caller then leaves the whitelabel out (orThrow), as it does for any failed read.
 */
async function readTrendParts(
  tenant: string, whitelabelId: string, dateFrom: Date, dateTo: Date, currency: string, tz: string,
  deps: DashboardTrendDeps, unread: UnreadParts,
): Promise<TrendParts> {
  const filter: TrendFilter = { tenant, whitelabelId, dateFrom, dateTo, currency };
  const [sports, casino, matka, money, players, bonusGgr] = await Promise.all([
    deps.sports(filter),
    deps.casino(filter),
    deps.matka(filter),
    deps.money(tenant, dateFrom, dateTo, tz),
    deps.players(tenant, dateFrom, dateTo, tz),
    readOr(() => deps.bonusGgr(filter), 'Bonus GGR', new Map<string, BonusWalletGgr>(), unread),
  ]);
  return {
    games: [[sports, 'sportsGGR'], [casino, 'casinoGGR'], [matka, 'matkaGGR']],
    money, players, bonusGgr,
  };
}

/** One whitelabel's parts with its money multiplied by `factor` (into the platform's currency); counts kept. */
function scaleTrendParts(part: TrendParts, factor: number): TrendParts {
  if (factor === 1) return part;
  return {
    games: part.games.map(([days, field]) => [days.map(d => scaled(d, factor, ['stakes', 'ggr'])), field]),
    money: part.money.map(d => scaled(d, factor, ['deposits', 'withdrawals'])),
    players: part.players,
    bonusGgr: new Map([...part.bonusGgr].map(([date, b]) => [date, scaled(b, factor, ['casino', 'matka', 'total'])])),
  };
}

/**
 * Adds the parts day by day and keeps the calendar days of [dateFrom, dateTo] in `tz`, so "Yesterday" never
 * shows an extra UTC-offset day. A day's GGR is its cash GGR plus its bonus-bet GGR and its NGR the cash part,
 * as the KPIs count them.
 */
function mergeTrendParts(parts: TrendParts[], dateFrom: Date, dateTo: Date, tz: string): DashboardTrendPoint[] {
  const days = new Map<string, DashboardTrendPoint>();
  const day = (date: string) => {
    let point = days.get(date);
    if (!point) {
      point = { date, turnover: 0, ggr: 0, ngr: 0, deposits: 0, withdrawals: 0, netDeposits: 0, sportsGGR: 0, casinoGGR: 0, matkaGGR: 0, activePlayers: 0, betCount: 0 };
      days.set(date, point);
    }
    return point;
  };
  const bonusByDay = new Map<string, BonusWalletGgr>();
  for (const part of parts) {
    for (const [points, field] of part.games) {
      for (const p of points) {
        const point = day(p.date);
        point.turnover += p.stakes;
        point.ggr += p.ggr;
        point[field] += p.ggr;
        point.betCount += p.betCount;
      }
    }
    // Deposits and withdrawals are in the whitelabel's currency (request tables and manual ledger lines), or the
    // platform's once scaleTrendParts has taken them there.
    for (const p of part.money) {
      const point = day(p.date);
      point.deposits += p.deposits;
      point.withdrawals += p.withdrawals;
      point.netDeposits += p.deposits - p.withdrawals;
    }
    for (const p of part.players) day(p.date).activePlayers += p.activePlayers;
    part.bonusGgr.forEach((b, date) => {
      const sum = bonusByDay.get(date) ?? NO_BONUS_GGR;
      bonusByDay.set(date, { casino: sum.casino + b.casino, matka: sum.matka + b.matka, total: sum.total + b.total });
    });
  }

  // GGR is cash + bonus bets, NGR the cash part (owner 2026-12-14), day by day as the cards count them: the casino
  // points are cash rounds only and the matka points every matka bet, so each day's bonus-bet GGR goes in by product.
  bonusByDay.forEach((_bonus, date) => day(date));
  days.forEach(point => {
    const split = splitDashboardGgr({ sports: point.sportsGGR, casino: point.casinoGGR, matka: point.matkaGGR }, bonusByDay.get(point.date) ?? NO_BONUS_GGR);
    point.matkaGGR = split.matkaGGR;
    point.ggr = split.ggr;
    point.ngr = split.ngr;
  });

  const fromKey = DateTime.fromJSDate(dateFrom, { zone: tz }).toFormat('yyyy-MM-dd');
  const toKey = DateTime.fromJSDate(dateTo, { zone: tz }).toFormat('yyyy-MM-dd');
  return Array.from(days.values())
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.date >= fromKey && p.date <= toKey)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The daily charts' days, in "All whitelabels" mode the whitelabels they leave out, and for one whitelabel the
 *  parts it could not read (each empty otherwise). */
export interface DashboardTrendSeries {
  days: DashboardTrendPoint[];
  leftOut: string[];
  unread: string[];
}

/**
 * Get dashboard trends over time: one point per day of the window (default: the last 30 days).
 *
 * For a whitelabel, its figures in its base currency, days keyed in its own time zone (the admin client keys
 * days in IST; the two differ only for a whitelabel kept in another zone).
 *
 * Director core mode (no tenant and no whitelabel) mirrors overviewKPIs in core mode: every whitelabel is read
 * on its own, with tenant = whitelabel = its id, in ITS OWN base currency; its money is taken into the platform's
 * currency (dashboardCoreTotals) and added day by day under IST keys; a whitelabel that cannot be read or
 * converted is left out and named in leftOut. Betting days come from the reporting repos, which key them in each
 * whitelabel's own zone, so for a whitelabel kept outside IST only its money and player days are IST days.
 */
export async function getDashboardTrendSeries(
  tenant: string | undefined,
  whitelabelId?: string | undefined,
  dateRange?: DashboardDateRange,
  deps: DashboardTrendDeps = dashboardTrendReaders,
): Promise<DashboardTrendSeries> {
  const dateFrom = toDate(dateRange?.dateFrom, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
  const dateTo = toDate(dateRange?.dateTo, new Date());

  if (!tenant || !whitelabelId) {
    const read = await readEveryWhitelabel(deps, async (id, currency) => {
      const unread = new UnreadParts(id, deps.warnUnread);
      const parts = await readTrendParts(id, id, dateFrom, dateTo, currency, IST_TZ, deps, unread);
      unread.orThrow();
      return parts;
    });
    const parts = read.parts.map(({ value, factor }) => scaleTrendParts(value, factor));
    return { days: mergeTrendParts(parts, dateFrom, dateTo, IST_TZ), leftOut: read.leftOut, unread: [] };
  }

  const [currency, tz] = await Promise.all([deps.currency(tenant), deps.timezone(tenant)]);
  const unread = new UnreadParts(tenant, deps.warnUnread);
  const parts = await readTrendParts(tenant, whitelabelId, dateFrom, dateTo, currency, tz, deps, unread);
  return { days: mergeTrendParts([parts], dateFrom, dateTo, tz), leftOut: [], unread: unread.list() };
}

/** The days of getDashboardTrendSeries alone (Query.dashboardTrends, which other pages read). The bare days cannot
 *  say what they miss, so a part that could not be read fails them instead of showing as none. */
export async function getDashboardTrends(
  tenant: string | undefined,
  whitelabelId?: string | undefined,
  dateRange?: DashboardDateRange,
  deps: DashboardTrendDeps = dashboardTrendReaders,
): Promise<DashboardTrendPoint[]> {
  const series = await getDashboardTrendSeries(tenant, whitelabelId, dateRange, deps);
  if (series.unread.length > 0) throw new Error(`${listed(series.unread)} could not be read`);
  return series.days;
}

/**
 * Get agent settlement and commission stats
 */
async function getAgentStats(tenant: string, dateFrom: Date, dateTo: Date, unread?: UnreadParts) {
  try {
    
    // Total settlement (all time) - sum of all SETTLEMENT entries in agent ledger
    // Join with agents table to filter by tenant
    const totalSettlementResult = await db
      .select({
        total: sql<number>`COALESCE(SUM(${agentLedger.amount}::numeric), 0)`,
      })
      .from(agentLedger)
      .innerJoin(agents, eq(agentLedger.agentId, agents.id))
      .where(
        and(
          eq(agents.tenantId, tenant),
          eq(agentLedger.lineType, 'SETTLEMENT' as any)
        )
      )
      .limit(1);

    // Live settlement (current period) - sum of OPEN status settlements
    // Join with agents table to filter by tenant
    const liveSettlementResult = await db
      .select({
        total: sql<number>`COALESCE(SUM(${agentSettlements.totalAmount}::numeric), 0)`,
      })
      .from(agentSettlements)
      .innerJoin(agents, eq(agentSettlements.agentId, agents.id))
      .where(
        and(
          eq(agents.tenantId, tenant),
          eq(agentSettlements.status, 'OPEN' as any),
          gte(agentSettlements.periodFrom, dateFrom),
          lte(agentSettlements.periodTo, dateTo)
        )
      )
      .limit(1);

    // Total commission (all time) - sum of all COMMISSION entries in agent ledger
    // Join with agents table to filter by tenant
    const totalCommissionResult = await db
      .select({
        total: sql<number>`COALESCE(SUM(${agentLedger.amount}::numeric), 0)`,
      })
      .from(agentLedger)
      .innerJoin(agents, eq(agentLedger.agentId, agents.id))
      .where(
        and(
          eq(agents.tenantId, tenant),
          eq(agentLedger.lineType, 'COMMISSION' as any)
        )
      )
      .limit(1);

    // Safely extract values with proper fallbacks
    const totalSettlement = totalSettlementResult?.[0]?.total != null 
      ? Number(totalSettlementResult[0].total) 
      : 0;
    const liveSettlement = liveSettlementResult?.[0]?.total != null 
      ? Number(liveSettlementResult[0].total) 
      : 0;
    const totalCommission = totalCommissionResult?.[0]?.total != null 
      ? Number(totalCommissionResult[0].total) 
      : 0;

    // Ensure all values are valid numbers (not NaN or Infinity)
    return {
      totalSettlement: isNaN(totalSettlement) || !isFinite(totalSettlement) ? 0 : totalSettlement,
      liveSettlement: isNaN(liveSettlement) || !isFinite(liveSettlement) ? 0 : liveSettlement,
      totalCommission: isNaN(totalCommission) || !isFinite(totalCommission) ? 0 : totalCommission,
    };
  } catch (error: any) {
    // Always return valid numbers, never null or undefined; the dashboard is told they could not be read
    unread?.add('Agent settlements', error);
    return {
      totalSettlement: 0,
      liveSettlement: 0,
      totalCommission: 0,
    };
  }
}

/**
 * Get advanced metrics (FTD, LTV, ARPU, etc.)
 */
async function getAdvancedMetrics(
  tenant: string, 
  dateFrom: Date, 
  dateTo: Date,
  playerStats: any,
  ledgerStats: any,
  turnover: number,
  ggr: number,
  exposure: number,
  convertToWhitelabelCurrency?: (usdAmount: number) => number,
  unread?: UnreadParts,
) {
  try {
    // Calculate FTD (First Time Deposits) - players who made their first deposit in this period
    // Includes BOTH direct deposits (deposit_requests) and manual deposits (ledger_entries)

    // Step 1: Direct FTD from deposit_requests
    const [directFtdResult] = await db
      .select({
        count: sql<number>`COUNT(DISTINCT ${depositRequests.userId})`,
        total: sql<number>`COALESCE(SUM(${depositRequests.amount}::numeric), 0)`,
      })
      .from(depositRequests)
      .where(
        and(
          eq(depositRequests.tenant, tenant),
          eq(depositRequests.status, 'APPROVED' as any),
          // FTD is keyed by when the deposit was actually approved (money moved), not requested.
          gte(settlementDateExpr(depositRequests.reviewedAt, depositRequests.createdAt), dateFrom),
          lte(settlementDateExpr(depositRequests.reviewedAt, depositRequests.createdAt), dateTo),
          sql`NOT EXISTS (
            SELECT 1 FROM deposit_requests dr2
            WHERE dr2.user_id = ${depositRequests.userId}
            AND dr2.status = 'APPROVED'
            AND COALESCE(dr2.reviewed_at, dr2.created_at) < COALESCE(${depositRequests.reviewedAt}, ${depositRequests.createdAt})
          )`
        )
      );

    // Step 2: Manual FTD from ledger_entries — players whose first-ever deposit was a manual one in this period
    // A player is a manual FTD if:
    //   - They have a manual deposit (credit ledger entry) in this period
    //   - They have NO approved deposit_requests at all before the end of this period
    //   - They have NO manual deposit ledger entries before this period
    const [manualFtdResult] = await db
      .select({
        count: sql<number>`COUNT(DISTINCT ${wallets.userId})`,
        total: sql<number>`COALESCE(SUM(ABS(NULLIF(${ledgerEntries.meta}->>'originalAmount', '')::numeric)), 0)`,
      })
      .from(ledgerEntries)
      .innerJoin(wallets, eq(ledgerEntries.walletId, wallets.id))
      .where(
        and(
          eq(ledgerEntries.tenant, tenant),
          eq(ledgerEntries.type, 'credit'),
          sql`${ledgerEntries.meta} IS NOT NULL`,
          sql`(${ledgerEntries.meta}->>'type' IN ('deposit', 'admin_adjustment'))`,
          sql`(${ledgerEntries.meta}->>'depositRequestId' IS NULL OR ${ledgerEntries.meta}->>'depositRequestId' = '')`,
          gte(ledgerEntries.createdAt, dateFrom),
          lte(ledgerEntries.createdAt, dateTo),
          // No prior approved deposit_requests for this player
          sql`NOT EXISTS (
            SELECT 1 FROM deposit_requests dr
            WHERE dr.user_id = ${wallets.userId}
            AND dr.tenant = ${tenant}
            AND dr.status = 'APPROVED'
            AND dr.created_at < ${dateFrom}
          )`,
          // No prior manual deposits for this player
          sql`NOT EXISTS (
            SELECT 1 FROM ledger_entries le2
            INNER JOIN wallets w2 ON le2.wallet_id = w2.id
            WHERE w2.user_id = ${wallets.userId}
            AND le2.tenant = ${tenant}
            AND le2.type = 'credit'
            AND le2.meta IS NOT NULL
            AND (le2.meta->>'type' IN ('deposit', 'admin_adjustment'))
            AND (le2.meta->>'depositRequestId' IS NULL OR le2.meta->>'depositRequestId' = '')
            AND le2.created_at < ${dateFrom}
          )`,
          // Exclude players already counted in direct FTD
          sql`NOT EXISTS (
            SELECT 1 FROM deposit_requests dr3
            WHERE dr3.user_id = ${wallets.userId}
            AND dr3.tenant = ${tenant}
            AND dr3.status = 'APPROVED'
            AND dr3.created_at >= ${dateFrom}
            AND dr3.created_at <= ${dateTo}
          )`
        )
      );

    const ftdCount = Number(directFtdResult?.count || 0) + Number(manualFtdResult?.count || 0);
    const ftdAmount = Number(directFtdResult?.total || 0) + Number(manualFtdResult?.total || 0);

    // Calculate LTV (Lifetime Value) - average revenue per player
    const ltv = playerStats.totalPlayers > 0 ? ggr / playerStats.totalPlayers : 0;

    // Calculate ARPU (Average Revenue Per User)
    const arpu = playerStats.activePlayers > 0 ? ggr / playerStats.activePlayers : 0;

    // Calculate ARPPU (Average Revenue Per Paying User) - only players who deposited
    const payingPlayers = ledgerStats.depositCount > 0 ? ftdCount : 1;
    const arppu = payingPlayers > 0 ? ggr / payingPlayers : 0;

    // Calculate Conversion Rate (players who deposited / total players)
    // Only show conversion rate if there are actual players (non-admins)
    const conversionRate = (playerStats.totalPlayers > 0 && ledgerStats.depositCount > 0)
      ? (Math.min(payingPlayers, playerStats.totalPlayers) / playerStats.totalPlayers) * 100 
      : 0;

    // Calculate Retention Rate (active players / total players)
    // Only show retention rate if there are actual active players with real activity
    // Return 0 if no players have activity (prevents 100% for new/empty whitelabels)
    const retentionRate = (playerStats.totalPlayers > 0 && playerStats.activePlayers > 0)
      ? (playerStats.activePlayers / playerStats.totalPlayers) * 100
      : 0;

    // Calculate Churn Rate (100 - retention rate)
    // Only calculate if we have actual data to base it on
    const churnRate = (playerStats.totalPlayers > 0 && playerStats.activePlayers > 0)
      ? (100 - retentionRate)
      : 0;

    // Calculate DAU/MAU Ratio (using active players who had activity in the period)
    // Return 0 if no actual player activity (prevents misleading 100% for empty whitelabels)
    const dauMauRatio = (playerStats.activePlayers > 0 && playerStats.totalPlayers > 0)
      ? (playerStats.activePlayers / playerStats.totalPlayers) * 100
      : 0;

    // Calculate Average Bet Size
    const totalBets = turnover;
    const betCount = 1; // TODO: Get actual bet count
    const avgBetSize = betCount > 0 ? totalBets / betCount : 0;

    // Calculate Win Rate (simplified)
    const winRate = turnover > 0 ? ((turnover - ggr) / turnover) * 100 : 0;

    // Calculate Risk Score (0-100, based on exposure and volatility)
    // Return 0 if no actual data available (no exposure, no bets)
    const riskScore = (exposure > 0 || turnover > 0) ? 0 : 0; // TODO: Implement actual risk calculation when data is available

    // Calculate Compliance Score (0-100)
    // Return 0 if no actual data available
    const complianceScore = (playerStats.totalPlayers > 0 || turnover > 0) ? 0 : 0; // TODO: Implement actual compliance calculation when data is available

    // Calculate Growth Metrics (compare with previous period)
    const periodLength = dateTo.getTime() - dateFrom.getTime();
    const previousFrom = new Date(dateFrom.getTime() - periodLength);
    const previousTo = new Date(dateFrom.getTime());

    // Get previous period stats for comparison
    const [prevRevenueResult] = await db
      .select({
        prevGGR: sql<number>`COALESCE(SUM(${ledgerEntries.amount}::numeric), 0)`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.tenant, tenant),
          gte(ledgerEntries.createdAt, previousFrom),
          lte(ledgerEntries.createdAt, previousTo)
        )
      );

    const prevGGR = Number(prevRevenueResult?.prevGGR || 0);
    // Only calculate growth if both current and previous periods have data
    const revenueGrowth = (prevGGR > 0 && ggr > 0) 
      ? ((ggr - prevGGR) / prevGGR) * 100 
      : (ggr > 0 && prevGGR === 0) ? 100 : 0; // 100% growth if new data, 0 if no data

    // Get previous period player count (staff accounts are not players)
    const [prevPlayersResult] = await db
      .select({
        count: count(),
      })
      .from(users)
      .where(and(
        eq(users.tenant, tenant),
        gte(users.createdAt, previousFrom),
        lte(users.createdAt, previousTo),
        userIsNotStaff
      ));

    const prevPlayers = Number(prevPlayersResult?.count || 0);
    // Only calculate growth if both current and previous periods have data
    const playerGrowth = (prevPlayers > 0 && playerStats.newPlayers > 0)
      ? ((playerStats.newPlayers - prevPlayers) / prevPlayers) * 100
      : (playerStats.newPlayers > 0 && prevPlayers === 0) ? 100 : 0; // 100% growth if new data, 0 if no data

    const depositGrowth = revenueGrowth; // Simplified - use revenue growth as proxy

    // Engagement Metrics
    // Return 0 if no actual data available
    const totalSessions = 0; // TODO: Get actual session count from session tracking
    const avgSessionsPerUser = 0; // TODO: Calculate from actual session data
    const avgSessionDuration = 0; // TODO: Get actual session duration from session tracking
    const bounceRate = 0; // TODO: Get actual bounce rate from analytics

    return {
      ftd: ftdAmount,
      ftdCount,
      ltv,
      arpu,
      arppu,
      conversionRate,
      retentionRate,
      churnRate,
      dauMauRatio,
      avgSessionDuration,
      avgBetSize,
      winRate,
      riskScore,
      complianceScore,
      revenueGrowth,
      playerGrowth,
      depositGrowth,
      totalSessions,
      avgSessionsPerUser,
      bounceRate,
    };
  } catch (error: any) {
    unread?.add('Player metrics', error);
    return {
      ftd: 0,
      ftdCount: 0,
      ltv: 0,
      arpu: 0,
      arppu: 0,
      conversionRate: 0,
      retentionRate: 0,
      churnRate: 0,
      dauMauRatio: 0,
      avgSessionDuration: 0,
      avgBetSize: 0,
      winRate: 0,
      riskScore: 0,
      complianceScore: 0,
      revenueGrowth: 0,
      playerGrowth: 0,
      depositGrowth: 0,
      totalSessions: 0,
      avgSessionsPerUser: 0,
      bounceRate: 0,
    };
  }
}

/**
 * Get player statistics
 */
async function getPlayerStatistics(tenant: string, dateFrom: Date, dateTo: Date, unread?: UnreadParts) {
  // Ensure dates are Date objects
  const fromDate = dateFrom instanceof Date ? dateFrom : new Date(dateFrom);
  const toDate = dateTo instanceof Date ? dateTo : new Date(dateTo);
  
  if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
    throw new Error('Invalid date range provided to getPlayerStatistics');
  }

  // Total players (staff accounts are not players)
  const [totalResult] = await db
    .select({ count: count() })
    .from(users)
    .where(and(eq(users.tenant, tenant), userIsNotStaff));

  const totalPlayers = Number(totalResult?.count || 0);

  // New players (registered in date range, staff left out)
  const [newResult] = await db
    .select({ count: count() })
    .from(users)
    .where(and(
      eq(users.tenant, tenant),
      gte(users.createdAt, fromDate),
      lte(users.createdAt, toDate),
      userIsNotStaff
    ));

  const newPlayers = Number(newResult?.count || 0);

  // Active players - count ONLY players who had actual activity (ledger entries) in the date range
  // This prevents showing 100% retention/DAU-MAU for whitelabels with no actual player activity
  let activePlayersCount = 0;
  try {
    // Get distinct player IDs who have ledger activity in the period (excluding admins)
    const activePlayersQuery = await db
      .select({
        activeCount: sql<number>`COUNT(DISTINCT ${wallets.userId})`,
      })
      .from(ledgerEntries)
      .innerJoin(wallets, eq(ledgerEntries.walletId, wallets.id))
      .where(
        and(
          eq(ledgerEntries.tenant, tenant),
          gte(ledgerEntries.createdAt, fromDate),
          lte(ledgerEntries.createdAt, toDate),
          // Staff accounts are not players
          walletOwnerIsNotStaff
        )
      );
    
    activePlayersCount = Number(activePlayersQuery[0]?.activeCount || 0);
  } catch (error) {
    activePlayersCount = 0;
    unread?.add('Active players', error);
  }

  return {
    totalPlayers,
    newPlayers,
    activePlayers: activePlayersCount,
  };
}

/**
 * Get deposit/withdrawal trends, days keyed in `timeZone`
 */
async function getDepositWithdrawalTrends(tenant: string, dateFrom: Date, dateTo: Date, timeZone: string) {
  // Ensure dates are Date objects
  const fromDate = dateFrom instanceof Date ? dateFrom : new Date(dateFrom);
  const toDate = dateTo instanceof Date ? dateTo : new Date(dateTo);
  
  if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
    throw new Error('Invalid date range provided to getDepositWithdrawalTrends');
  }

  const tz = escapeIanaTimezoneForSql(timeZone);
  // Bucket deposits/withdrawals by the date money actually moved (approval), not request date.
  const depSettledAt = settlementDateExpr(depositRequests.reviewedAt, depositRequests.createdAt);
  const wdSettledAt = settlementDateExpr(withdrawalRequests.reviewedAt, withdrawalRequests.createdAt);
  const depDay = sqlDateBucketText(depSettledAt, tz);
  const wdDay = sqlDateBucketText(wdSettledAt, tz);
  const ledgerDayManualDeposit = sqlDateBucketText(ledgerEntries.createdAt, tz);
  const ledgerDayManualWithdrawal = sqlDateBucketText(ledgerEntries.createdAt, tz);

  // Query deposit/withdrawal request tables + manual admin deposits/withdrawals for accurate trends
  const [depositResults, withdrawalResults, manualDepositResults, manualWithdrawalResults] = await Promise.all([
    db
      .select({
        date: depDay,
        amount: sql<number>`COALESCE(SUM(${depositRequests.amount}::numeric), 0)`,
      })
      .from(depositRequests)
      .where(
        and(
          eq(depositRequests.tenant, tenant),
          eq(depositRequests.status, 'APPROVED' as any),
          gte(depSettledAt, fromDate),
          lte(depSettledAt, toDate)
        )
      )
      .groupBy(depDay),
    db
      .select({
        date: wdDay,
        amount: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}::numeric), 0)`,
      })
      .from(withdrawalRequests)
      .where(
        and(
          eq(withdrawalRequests.tenant, tenant),
          eq(withdrawalRequests.status, 'COMPLETED' as any),
          gte(wdSettledAt, fromDate),
          lte(wdSettledAt, toDate)
        )
      )
      .groupBy(wdDay),
    // Manual admin deposits from ledger_entries
    db
      .select({
        date: ledgerDayManualDeposit,
        amount: sql<number>`COALESCE(SUM(ABS((NULLIF(${ledgerEntries.meta}->>'originalAmount', '')::numeric))), 0)`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.tenant, tenant),
          eq(ledgerEntries.type, 'credit'),
          sql`${ledgerEntries.meta} IS NOT NULL`,
          sql`(${ledgerEntries.meta}->>'type' IN ('deposit', 'admin_adjustment'))`,
          sql`(${ledgerEntries.meta}->>'depositRequestId' IS NULL OR ${ledgerEntries.meta}->>'depositRequestId' = '')`,
          gte(ledgerEntries.createdAt, fromDate),
          lte(ledgerEntries.createdAt, toDate)
        )
      )
      .groupBy(ledgerDayManualDeposit),
    // Manual admin withdrawals from ledger_entries
    db
      .select({
        date: ledgerDayManualWithdrawal,
        amount: sql<number>`COALESCE(SUM(ABS((NULLIF(${ledgerEntries.meta}->>'originalAmount', '')::numeric))), 0)`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.tenant, tenant),
          eq(ledgerEntries.type, 'debit'),
          sql`${ledgerEntries.meta} IS NOT NULL`,
          sql`(${ledgerEntries.meta}->>'type' IN ('withdrawal', 'admin_adjustment'))`,
          gte(ledgerEntries.createdAt, fromDate),
          lte(ledgerEntries.createdAt, toDate)
        )
      )
      .groupBy(ledgerDayManualWithdrawal),
  ]);

  // Combine results by date (user-initiated + manual admin)
  const dateMap = new Map<string, { deposits: number; withdrawals: number }>();
  
  for (const r of depositResults) {
    const dateStr = String(r.date || '');
    const existing = dateMap.get(dateStr) || { deposits: 0, withdrawals: 0 };
    existing.deposits += Number(r.amount || 0);
    dateMap.set(dateStr, existing);
  }
  
  for (const r of manualDepositResults) {
    const dateStr = String(r.date || '');
    const existing = dateMap.get(dateStr) || { deposits: 0, withdrawals: 0 };
    existing.deposits += Number(r.amount || 0);
    dateMap.set(dateStr, existing);
  }
  
  for (const r of withdrawalResults) {
    const dateStr = String(r.date || '');
    const existing = dateMap.get(dateStr) || { deposits: 0, withdrawals: 0 };
    existing.withdrawals += Number(r.amount || 0);
    dateMap.set(dateStr, existing);
  }
  
  for (const r of manualWithdrawalResults) {
    const dateStr = String(r.date || '');
    const existing = dateMap.get(dateStr) || { deposits: 0, withdrawals: 0 };
    existing.withdrawals += Number(r.amount || 0);
    dateMap.set(dateStr, existing);
  }

  return Array.from(dateMap.entries()).map(([dateStr, values]) => {
    // If date is already in YYYY-MM-DD format, use it directly
    if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return {
        date: dateStr,
        deposits: values.deposits,
        withdrawals: values.withdrawals,
      };
    }
    // Otherwise, try to parse it
    try {
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) {
        return {
          date: date.toISOString().split('T')[0],
          deposits: values.deposits,
          withdrawals: values.withdrawals,
        };
      }
    } catch (e) {
      // Fallback to today's date if parsing fails
    }
    return {
      date: new Date().toISOString().split('T')[0],
      deposits: values.deposits,
      withdrawals: values.withdrawals,
    };
  });
}

/**
 * Get player activity trends, days keyed in `timeZone`
 */
async function getPlayerActivityTrends(tenant: string, dateFrom: Date, dateTo: Date, timeZone: string) {
  // Ensure dates are Date objects
  const fromDate = dateFrom instanceof Date ? dateFrom : new Date(dateFrom);
  const toDate = dateTo instanceof Date ? dateTo : new Date(dateTo);
  
  if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
    throw new Error('Invalid date range provided to getPlayerActivityTrends');
  }

  const tz = escapeIanaTimezoneForSql(timeZone);
  const activityDay = sqlDateBucketText(ledgerEntries.createdAt, tz);

  // Count unique players who have ledger entries in the period by joining with wallets; staff accounts are not
  // players, as in the headline's activePlayers (getPlayerStatistics)
  const results = await db
    .select({
      date: activityDay,
      activePlayers: sql<number>`COUNT(DISTINCT ${wallets.userId})::int`,
    })
    .from(ledgerEntries)
    .innerJoin(wallets, eq(ledgerEntries.walletId, wallets.id))
    .where(
      and(
        eq(ledgerEntries.tenant, tenant),
        eq(wallets.tenant, tenant),
        gte(ledgerEntries.createdAt, fromDate),
        lte(ledgerEntries.createdAt, toDate),
        walletOwnerIsNotStaff
      )
    )
    .groupBy(activityDay);

  return results.map(r => {
    // Convert date string to ISO format (YYYY-MM-DD)
    const dateStr = String(r.date || '');
    // If date is already in YYYY-MM-DD format, use it directly
    if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return {
        date: dateStr,
        activePlayers: Number(r.activePlayers || 0),
      };
    }
    // Otherwise, try to parse it
    try {
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) {
        return {
          date: date.toISOString().split('T')[0],
          activePlayers: Number(r.activePlayers || 0),
        };
      }
    } catch (e) {
      // Fallback to today's date if parsing fails
    }
    return {
      date: new Date().toISOString().split('T')[0],
      activePlayers: Number(r.activePlayers || 0),
    };
  });
}

