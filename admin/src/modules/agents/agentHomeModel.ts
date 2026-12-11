import type { ProductModule } from '@/shared/core/adminModules'
export interface AgentActivity { id: string; type?: string; timestamp?: string; playerName?: string; details?: string }
export interface ActivityResult { agents?: { agentActivity?: AgentActivity[] | null } }
export interface GgrTrend { date?: string; sportsGGR?: number; casinoGGR?: number; matkaGGR?: number; totalGGR?: number }
export interface GgrResult { reporting?: { ggrTrends?: GgrTrend[] | null } }
export interface DomainResult { reporting?: { domainBreakdown?: { domain?: string; ggr?: number; percentage?: number; totalBets?: number; totalStake?: number }[] | null } }
export interface PlayerActivityResult { reporting?: { playerActivity?: { date?: string; newPlayers?: number; activePlayers?: number; totalBets?: number; totalDeposits?: number }[] | null } }
/** Preserves the legacy raw Statistic values; conversion belongs to the existing caller. */
export function rawAmount(value: number, symbol: string): string {
  return `${symbol}${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
export function effectiveCommission(value: { effectiveCalculatedTotal?: number | null; calculatedTotal?: number | null }): number {
  return Number(value.effectiveCalculatedTotal ?? value.calculatedTotal ?? 0)
}
/** A product's GGR line on the agent's GGR chart: its series name and the trend field it reads. */
export const GGR_PRODUCT_SERIES: Record<ProductModule, { name: string; field: 'sportsGGR' | 'casinoGGR' | 'matkaGGR' }> = {
  sports: { name: 'Sports GGR', field: 'sportsGGR' },
  casino: { name: 'Casino GGR', field: 'casinoGGR' },
  matka: { name: 'Matka GGR', field: 'matkaGGR' },
}
/**
 * The GGR chart's rows: one value per product still on (a whitelabel's switched-off product draws no line, owner
 * 2026-12-10) and Total GGR as the server sent it.
 */
export function ggrChartRows(trends: readonly GgrTrend[], products: readonly ProductModule[], day: (date: string) => string): Array<Record<string, string | number>> {
  return trends.map((t) => {
    const row: Record<string, string | number> = { date: day(t.date ?? '') }
    for (const product of products) row[GGR_PRODUCT_SERIES[product].name] = t[GGR_PRODUCT_SERIES[product].field] ?? 0
    row['Total GGR'] = t.totalGGR ?? 0
    return row
  })
}
