// Prints what the admin Agents tab and the chips downline return for Demo Club (30 days). Run with DATABASE_URL pointing at the local gd_dev.
import { getAgentsTab } from '../src/services/dashboardTabsService.js'
import { chipService } from '../src/domains/agents/services/ChipService.js'
const to = new Date(); const from = new Date(to.getTime() - 30 * 86400000)
const t = await getAgentsTab({ tenant: 'demo-club' }, { dateFrom: from.toISOString(), dateTo: to.toISOString() })
console.log(JSON.stringify({ ...t, leaderboard: undefined }, null, 1))
console.table(t.leaderboard)
const d = await chipService.getDownline({ kind: 'admin', tenant: 'demo-club', userId: null }, {})
console.log('chip root downline', d.total, JSON.stringify(d.totals), JSON.stringify(d.pool))
console.table(d.items.map((i: any) => ({ u: i.username, type: i.accountType, status: i.status, balance: i.balance, downline: i.downlineBalance, count: i.downlineCount })))
process.exit(0)
