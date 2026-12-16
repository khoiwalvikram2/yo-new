import type { NavigationSection, NavItem, NavChild, PermissionRequirement } from '../../components/sidebar/navigationData'
import { useUIStore } from './uiStore'
import { hasPermissionWithNested } from './nestedPermissionMapping'
import { allowedDomainsOn, isDomainInModules, moduleOfPath, productsOn, type AdminModule } from './adminModules'
import { modulesOffNow } from './moduleAccessStore'

export interface AgentAccount {
	id: string
	schemeType: 'COMMISSION' | 'SHARING' | 'CREDIT'
	allowedDomains: string[]
	levelIndex: number | null
}

export interface UserPermission {
	domain: string
	actions: string[]
}

export type UserRole = 'super_admin' | 'admin' | 'manager' | 'operator' | 'viewer'

/**
 * Filters navigation data for agents based on their allowedDomains and scheme type
 * Different navigation for Commission vs Sharing agents
 * `modulesOff`: the whitelabel's switched-off modules (owner 2026-12-10); a product off leaves the agent's allowed
 * domains, and referrals off takes the Referrals item. Defaults to the store's current value.
 */
export function getAgentNavigation(
	agent: AgentAccount,
	allowedDomains: string[],
	modulesOff: readonly AdminModule[] = modulesOffNow()
): Record<string, NavigationSection> {
	const filtered: Record<string, NavigationSection> = {}

	// Safety check: ensure allowedDomains is an array
	if (!Array.isArray(allowedDomains)) {
		allowedDomains = []
	}
	allowedDomains = allowedDomainsOn(allowedDomains, modulesOff)

	const isCommissionAgent = agent.schemeType === 'COMMISSION'
	const isSharingAgent = agent.schemeType === 'SHARING' || agent.schemeType === 'CREDIT'

	// 1. Dashboard - always show for agents (matches whitelabel admin)
	filtered.overview = {
		to: '/agent',
		icon: 'fa-solid fa-chart-line',
		label: 'Dashboard',
		isSpecial: true,
	}

	// 2. Trading Operations - only show domains in allowedDomains (matches whitelabel admin structure)
	const tradingItems: NavItem[] = []

	if (allowedDomains.includes('sports')) {
		tradingItems.push({
			key: 'sports',
			label: 'Sports exchange',
			subtitle: 'Markets & risk',
			icon: 'fa-solid fa-football',
			to: '/sports/events',
			children: [
				{ to: '/sports/events', icon: 'fa-solid fa-calendar-days', label: 'Sports running events' },
			],
		})
	}

	if (allowedDomains.includes('casino')) {
		tradingItems.push({
			key: 'casino',
			to: '/casino/live',
			icon: 'fa-solid fa-dice',
			label: 'Casino',
			subtitle: 'Casino live analysis',
			children: [
				{ to: '/casino/live', icon: 'fa-solid fa-wave-square', label: 'Casino live analysis' },
			],
		})
	}

	if (allowedDomains.includes('matka')) {
		// Matka results are declared by admins (/matka/results is admin-only and sends an agent back to
		// /agent), so an agent gets the live analysis only.
		tradingItems.push({
			key: 'matka',
			to: '/matka/live',
			icon: 'fa-solid fa-ticket',
			label: 'Matka',
			subtitle: 'Matka live analysis',
			children: [
				{ to: '/matka/live', icon: 'fa-solid fa-wave-square', label: 'Matka live analysis' },
			],
		})
	}

	// Bet List - show for all agents (data is scoped to their players by backend), while any product is on
	if (productsOn(modulesOff).length > 0) {
		tradingItems.push({
			key: 'bets',
			to: '/bets',
			icon: 'fa-solid fa-list-check',
			label: 'Bet list',
			subtitle: 'My players\' bets',
		})
	}

	if (tradingItems.length > 0) {
		filtered.trading = {
			label: 'Trading operations',
			icon: 'fa-solid fa-chart-simple',
			items: tradingItems,
		}
	}

	// 3. User Management - Combined Players and Agents (matches whitelabel admin structure)
	const userManagementItems: NavItem[] = []
	
	// Players - always available for agents
	userManagementItems.push({
		key: 'players',
		to: '/players',
		icon: 'fa-solid fa-users',
		label: 'Players',
		subtitle: 'Manage players',
		children: [
			{ to: '/players', icon: 'fa-solid fa-list', label: 'All players' },
			{ to: '/players/create', icon: 'fa-solid fa-user-plus', label: 'Create player' },
		],
	})
	
	// Agents / Sub-Agents - sharing/credit get full Agents; commission gets Sub-Agents (hierarchy + create)
	// SHARING/CREDIT: max hierarchy depth is 4 levels, so Level 4 agents have no sub-agents — hide entire section
	const canCreateSubAgent = agent.levelIndex == null || agent.levelIndex < 4

	if (isSharingAgent && canCreateSubAgent) {
		userManagementItems.push({
			key: 'agents',
			to: '/agents',
			icon: 'fa-solid fa-sitemap',
			label: 'Agents',
			subtitle: 'Management & credit',
			children: [
				{ to: '/agents', icon: 'fa-solid fa-list', label: 'All agents' },
				{ to: '/agent/create', icon: 'fa-solid fa-user-plus', label: 'Create agent' },
			],
		})
	} else if (isCommissionAgent) {
		userManagementItems.push({
			key: 'subagents',
			to: '/agents',
			icon: 'fa-solid fa-users',
			label: 'Sub-Agents',
			subtitle: 'List & create',
			children: [
				{ to: '/agents', icon: 'fa-solid fa-list', label: 'All Sub-Agents' },
				{ to: '/agent/create', icon: 'fa-solid fa-user-plus', label: 'Create Sub-Agent' },
			],
		})
	}
	
	filtered.userManagement = {
		label: 'User management',
		icon: 'fa-solid fa-users-gear',
		items: userManagementItems,
	}

	// 4. Marketing & Engagement - Referrals + Bonuses (Bonus reports under Bonus section)
	// The agent's own link follows the agents switch, as signup through it does (owner 2026-12-12), not referrals.
	const marketingItems: NavItem[] = []
	if ((agent.schemeType === 'SHARING' || agent.schemeType === 'COMMISSION') && !modulesOff.includes('agents')) {
		marketingItems.push({
			key: 'referrals',
			to: '/agent/referral',
			icon: 'fa-solid fa-user-group',
			label: 'Referrals',
			subtitle: 'Invite players',
			children: [
				{ to: '/agent/referral', icon: 'fa-solid fa-link', label: 'My referral link' },
			],
		})
	}
	filtered.marketing = {
		label: 'Marketing & engagement',
		icon: 'fa-solid fa-bullhorn',
		items: marketingItems,
	}

	// 5. Finance - Commission or Settlement (matches whitelabel admin structure)
	if (isCommissionAgent) {
		filtered.finance = {
			label: 'Finance',
			icon: 'fa-solid fa-landmark',
			items: [
				{
					key: 'commission',
					to: '/commission/overview',
					icon: 'fa-solid fa-sack-dollar',
					label: 'My commission',
					subtitle: 'Earnings & payments',
					children: [
						{ to: '/commission/overview', icon: 'fa-solid fa-chart-pie', label: 'Dashboard' },
						{ to: '/commission/history', icon: 'fa-solid fa-clock-rotate-left', label: 'Commission history' },
					],
				},
			],
		}
	} else if (isSharingAgent) {
		filtered.finance = {
			label: 'Finance',
			icon: 'fa-solid fa-landmark',
			// A CREDIT agent's finance is its Chips page (/agent/credit): its balance, its downline with Deposit /
			// Withdraw, and its chip statement (spec 2026-11-02 §8); and, since 2026-12-13 (owner), the Settlement
			// Center too, where it settles its direct CREDIT sub-agents' P/L (chips still move only by D / W).
			items: [
				...(agent.schemeType === 'CREDIT' ? [{
					key: 'credit',
					to: '/agent/credit',
					icon: 'fa-solid fa-coins',
					label: 'Chips',
					subtitle: 'Deposit & withdraw',
				}] : []),
				{
					key: 'settlements',
					to: '/settlement',
					icon: 'fa-solid fa-handshake',
					label: 'Settlement center',
					subtitle: 'Ledger & payments',
					// Single clickable button (no children) - agent goes to unified settlement page
				},
			],
		}
	}

	// 6. Reporting & Analytics (matches whitelabel admin structure with grouped reports)
	const businessReportChildren: NavChild[] = [
		{ to: '/reporting/pnl', icon: 'fa-solid fa-chart-line', label: 'P&L report' },
		{ to: '/reporting/exposure', icon: 'fa-solid fa-shield-halved', label: 'Exposure report' },
	]
	
	const domainReportChildren: NavChild[] = []
	if (allowedDomains.includes('sports')) {
		domainReportChildren.push({ to: '/reporting/sports', icon: 'fa-solid fa-futbol', label: 'Sports report' })
	}
	if (allowedDomains.includes('casino')) {
		domainReportChildren.push({ to: '/reporting/casino', icon: 'fa-solid fa-dice', label: 'Casino report' })
	}
	if (allowedDomains.includes('matka')) {
		domainReportChildren.push({ to: '/reporting/matka', icon: 'fa-solid fa-chart-bar', label: 'Matka report' })
	}
	
	const agentReportChildren: NavChild[] = [
		{ to: '/reporting/agents/performance', icon: 'fa-solid fa-chart-line', label: 'Agent performance' },
	]
	
	// Commission agents: hide Player Profitability report
	const playerReportChildren: NavChild[] = [
		{ to: '/reporting/players/activity', icon: 'fa-solid fa-chart-area', label: 'Player activity' },
		...(isCommissionAgent ? [] : [{ to: '/reporting/players/profitability', icon: 'fa-solid fa-dollar-sign', label: 'Player profitability' }]),
		{ to: '/reporting/players/nth-dw', icon: 'fa-solid fa-wallet', label: 'Nth D/W' },
	]

	const reportingItems: NavItem[] = [
		{
			key: 'reports',
			to: '/reporting/pnl',
			icon: 'fa-solid fa-chart-line',
			label: 'Business reports',
			subtitle: 'P&L & exposure',
			children: businessReportChildren,
		},
	]
	
	if (domainReportChildren.length > 0) {
		reportingItems.push({
			key: 'domain-reports',
			to: domainReportChildren[0].to,
			icon: 'fa-solid fa-chart-pie',
			label: 'Domain reports',
			subtitle: 'Sports, casino, Matka',
			children: domainReportChildren,
		})
	}
	
	reportingItems.push({
		key: 'agent-reports',
		to: '/reporting/agents/performance',
		icon: 'fa-solid fa-chart-bar',
		label: 'Agent reports',
		subtitle: 'Performance & commission',
		children: agentReportChildren,
	})
	
	reportingItems.push({
		key: 'player-reports',
		to: '/reporting/players/activity',
		icon: 'fa-solid fa-chart-area',
		label: 'Player reports',
		subtitle: 'Activity & profitability',
		children: playerReportChildren,
	})
	
	// Export Center for every agent scheme (agent features spec §4, owner decision 4, 2026-10-22).
	// The backend scopes each agent export to the agent's own subtree, in SQL before the row cap, and
	// refuses the whitelabel-level types (audit logs, bonus campaigns, GGR); the page lists only the
	// types the agent's scheme and domains may export (exportsPageModel.availableExportTypes).
	reportingItems.push({
		key: 'exports',
		to: '/reporting/exports',
		icon: 'fa-solid fa-download',
		label: 'Export center',
		subtitle: 'Download reports',
		keywords: ['export', 'download', 'reports', 'csv', 'excel'],
	})

	filtered.reporting = {
		label: 'Reporting & analytics',
		icon: 'fa-solid fa-chart-pie',
		items: reportingItems,
	}

	return withoutModulesOff(filtered, modulesOff)
}

function pathOf(to: string): string {
	return to.split(/[?#]/)[0]
}

function requirementList(requirement: NavItem['permissions']): readonly PermissionRequirement[] {
	if (!requirement) return []
	return Array.isArray(requirement) ? (requirement as readonly PermissionRequirement[]) : [requirement as PermissionRequirement]
}

/**
 * The navigation without what the whitelabel's switched-off modules own (owner 2026-12-10): every row whose page
 * belongs to an off module (MODULE_ROUTE_PREFIXES) or whose permission does, whatever showed it (a role rule such as
 * the Chips link, a forced Settlements or Security entry), and a needsProduct row (Bundles) once every product is off.
 * A group keeps the rows left and opens on the first of them when the module filter took its own page; a group or
 * section left empty goes. A Super Admin's list is empty.
 */
export function withoutModulesOff(
	navigation: Record<string, NavigationSection>,
	modulesOff: readonly AdminModule[]
): Record<string, NavigationSection> {
	if (modulesOff.length === 0) return navigation
	const pathOff = (to: string) => {
		const module = moduleOfPath(pathOf(to))
		return module !== null && modulesOff.includes(module)
	}
	const domainOff = (domain: string) => isDomainInModules(domain, modulesOff)
	const noProduct = productsOn(modulesOff).length === 0
	const childOff = (child: NavChild) => pathOff(child.to)
		|| (child.permissions !== undefined && domainOff(child.permissions.domain))
		|| (child.needsProduct === true && noProduct)
	const itemOff = (item: NavItem) => {
		const required = requirementList(item.permissions)
		return required.length > 0 && required.every((r) => domainOff(r.domain))
	}

	const result: Record<string, NavigationSection> = {}
	for (const [key, section] of Object.entries(navigation)) {
		if (!('items' in section)) {
			if (!pathOff(section.to)) result[key] = section
			continue
		}
		const items = section.items
			.map((item): NavItem | null => {
				if (itemOff(item)) return null
				if (!item.children) return pathOff(item.to) ? null : item
				const children = item.children.filter((child) => !childOff(child))
				if (children.length === 0) return null
				if (children.length === item.children.length && !pathOff(item.to)) return item
				const to = children.some((child) => child.to === item.to) ? item.to : children[0].to
				return { ...item, to, children }
			})
			.filter((item): item is NavItem => item !== null)
		if (items.length > 0) result[key] = { ...section, items }
	}
	return result
}

/**
 * Check if user has required permissions.
 * Uses nested RBAC: supports exact (nested or flat) match and flat→nested backward compat.
 * A list of requirements is met by any one of them.
 */
export function hasRequiredPermissions(
	requirementOrList: PermissionRequirement | readonly PermissionRequirement[] | undefined,
	userPermissions: UserPermission[]
): boolean {
	if (!requirementOrList) return true
	if (Array.isArray(requirementOrList)) {
		const list = requirementOrList as readonly PermissionRequirement[]
		return list.length === 0 || list.some(one => hasRequiredPermissions(one, userPermissions))
	}
	const requirement = requirementOrList as PermissionRequirement

	const mode = requirement.mode || 'OR'
	if (mode === 'AND') {
		return requirement.actions.every(action =>
			hasPermissionWithNested(userPermissions, requirement.domain, action)
		)
	}
	return requirement.actions.some(action =>
		hasPermissionWithNested(userPermissions, requirement.domain, action)
	)
}

/**
 * Filter navigation items based on user permissions
 */
export function filterNavItemsByPermissions(
	items: NavItem[],
	userPermissions: UserPermission[],
	userRoles: string[] = []
): NavItem[] {
	const childVisible = (child: NavChild) => {
		// Check permissions
		if (!hasRequiredPermissions(child.permissions, userPermissions)) {
			return false
		}
		// Check if hidden for user's roles
		if (child.hideForRoles && userRoles.some(role => child.hideForRoles?.includes(role))) {
			return false
		}
		// Check if shown only for specific roles (e.g. Super Admin only)
		if (child.showOnlyForRoles && child.showOnlyForRoles.length > 0) {
			if (!userRoles.some(role => child.showOnlyForRoles?.includes(role))) {
				return false
			}
		}
		// The linked page's own role-or-permission rule (T068: the Chips page)
		if (child.access && !child.access(userRoles, userPermissions)) {
			return false
		}
		// Hide Hierarchy for all admins (it's agent-only, agents use getAgentNavigation)
		if (child.to && child.to.includes('/agents/hierarchy')) {
			return false
		}
		return true
	}

	return items
		.map(item => {
			// Check if hidden for user's roles
			if (item.hideForRoles && userRoles.some(role => item.hideForRoles?.includes(role))) {
				return null
			}
			// Check if shown only for specific roles (e.g. Super Admin only)
			if (item.showOnlyForRoles && item.showOnlyForRoles.length > 0) {
				if (!userRoles.some(role => item.showOnlyForRoles?.includes(role))) {
					return null
				}
			}
			// Check permissions. A group the user's permissions leave out still shows the children whose own access
			// rule admits the user, and only those (T068: a Finance Manager without agent access reaches the Chips page
			// under Agents, and no agent page).
			if (!hasRequiredPermissions(item.permissions, userPermissions)) {
				const admitted = (item.children ?? []).filter(child => child.access !== undefined && childVisible(child))
				return admitted.length > 0 ? { ...item, children: admitted } : null
			}
			// Filter children if they exist
			if (item.children) {
				const filteredChildren = item.children.filter(childVisible)
				// Only include item if it has visible children
				if (filteredChildren.length === 0) return null
				return { ...item, children: filteredChildren }
			}
			return item
		})
		.filter((item): item is NavItem => item !== null)
}

/**
 * Filter complete navigation data based on user permissions
 */
export function filterNavigationByPermissions(
	navigation: Record<string, NavigationSection>,
	userPermissions: UserPermission[],
	userRoles: string[] = []
): Record<string, NavigationSection> {
	const filtered: Record<string, NavigationSection> = {}

	for (const [key, section] of Object.entries(navigation)) {
		// Check if it's a special item
		if ('isSpecial' in section && section.isSpecial) {
			if (hasRequiredPermissions(section.permissions, userPermissions)) {
				filtered[key] = section
			}
			continue
		}

		// It's a regular section
		// Check section-level permissions
		if (!hasRequiredPermissions(section.permissions, userPermissions)) {
			continue
		}

		// Filter items in the section (only if section has items property)
		if (!('items' in section) || !section.items) {
			continue
		}
		const filteredItems = filterNavItemsByPermissions(section.items, userPermissions, userRoles)

		// Only include section if it has visible items
		if (filteredItems.length > 0) {
			filtered[key] = {
				...section,
				items: filteredItems,
			}
		}
	}

	return filtered
}

/**
 * Sort navigation sections by role priority
 */
export function sortNavigationByRole(
	navigation: Record<string, NavigationSection>,
	role: UserRole
): Record<string, NavigationSection> {
	const entries = Object.entries(navigation)

	// Sort entries by priority for the given role
	const sorted = entries.sort(([_keyA, sectionA], [_keyB, sectionB]) => {
		// Special items always come first
		if ('isSpecial' in sectionA && sectionA.isSpecial) return -1
		if ('isSpecial' in sectionB && sectionB.isSpecial) return 1

		// Get priorities for the role
		const priorityA = ('priority' in sectionA && sectionA.priority?.[role]) || 999
		const priorityB = ('priority' in sectionB && sectionB.priority?.[role]) || 999

		return priorityA - priorityB
	})

	// Convert back to object
	return Object.fromEntries(sorted)
}

/**
 * Get user's primary role from roles array
 * Returns highest priority role
 */
export function getPrimaryRole(roles: string[]): UserRole {
	const rolePriority: Record<string, number> = {
		'Super Admin': 1,
		'super_admin': 1,
		'Admin': 2,
		'admin': 2,
		'Manager': 3,
		'manager': 3,
		'Operator': 4,
		'operator': 4,
		'Viewer': 5,
		'viewer': 5,
		// Whitelabel Admin should be treated as admin-level for navigation purposes
		'Whitelabel Admin': 2,
		'whitelabel_admin': 2,
	}

	// Find highest priority role
	let highestPriority = 999
	let primaryRole: UserRole = 'viewer'

	for (const role of roles) {
		const priority = rolePriority[role] || 999
		if (priority < highestPriority) {
			highestPriority = priority
			// Normalize to lowercase role name
			const normalized = role.toLowerCase().replace(' ', '_')
			if (['super_admin', 'admin', 'manager', 'operator', 'viewer'].includes(normalized)) {
				primaryRole = normalized as UserRole
			} else if (normalized.includes('whitelabel')) {
				// Whitelabel Admin should be treated as admin for navigation sorting
				primaryRole = 'admin'
			}
		}
	}

	return primaryRole
}

/**
 * Get filtered and sorted navigation for current user
 * Combines permission filtering and role-based sorting
 * CRITICAL: Only applies Super Admin mode filtering for Super Admin role
 * Whitelabel Admin and Agents use existing navigation logic (UNCHANGED)
 * Last, everything the whitelabel's switched-off modules own goes (withoutModulesOff); `modulesOff` defaults to the
 * store's current value, which is empty for a Super Admin.
 */
export function getNavigationForUser(
	navigation: Record<string, NavigationSection>,
	userPermissions: UserPermission[],
	userRoles: string[],
	modulesOff: readonly AdminModule[] = modulesOffNow()
): Record<string, NavigationSection> {
	// CRITICAL: Check if user is Super Admin
	const isSuperAdmin = userRoles.some(role =>
		role === 'Super Admin' || role.toLowerCase() === 'super_admin' || 
		(role.toLowerCase().includes('super') && role.toLowerCase().includes('admin'))
	)
	
	// Get Super Admin mode from UI store (only if Super Admin)
	// CRITICAL: Use UI store instead of direct localStorage access for consistency
	let directorMode: 'core' | 'whitelabel' | null = null
	if (isSuperAdmin && typeof window !== 'undefined') {
		try {
			// Use UI store directly (synchronous access)
			const mode = useUIStore.getState().directorMode
			if (mode === 'core' || mode === 'whitelabel') {
				directorMode = mode
			}
		} catch {}
	}
	// Special handling for Whitelabel Admin role - give them basic permissions if they don't have any
	// Use consistent role check pattern (matches backend and other frontend checks)
	const isWhitelabelAdmin = userRoles.some(role => 
		role === 'Whitelabel Admin' || role.toLowerCase() === 'whitelabel_admin' || role.toLowerCase().includes('whitelabel')
	)
	
	// CRITICAL: When Super Admin is in Whitelabel View mode, treat them as Whitelabel Admin for navigation filtering
	// This ensures they see the same navigation items that a Whitelabel Admin would see
	const shouldApplyWhitelabelAdminFiltering = isWhitelabelAdmin || (isSuperAdmin && directorMode === 'whitelabel')
	
	// If whitelabel admin has no permissions, give them basic read permissions for common domains
	if (isWhitelabelAdmin && (!userPermissions || userPermissions.length === 0)) {
		userPermissions = [
			{ domain: 'users', actions: ['read', 'write'] },
			{ domain: 'sports', actions: ['read'] },
			{ domain: 'casino', actions: ['read'] },
			{ domain: 'matka', actions: ['read'] },
			{ domain: 'promotions', actions: ['read'] },
			{ domain: 'bonuses', actions: ['read', 'write'] },
			{ domain: 'referrals', actions: ['read', 'write', 'manage'] },
			{ domain: 'jackpots', actions: ['read'] },
			{ domain: 'vip', actions: ['read'] },
			{ domain: 'finance', actions: ['read'] },
			{ domain: 'reporting', actions: ['read'] },
			{ domain: 'config', actions: ['read', 'write'] },
			{ domain: 'roles', actions: ['read', 'write', 'assign'] },
			{ domain: 'currency', actions: ['read'] },
			{ domain: 'deposits', actions: ['view', 'manage'] },
			{ domain: 'payments', actions: ['view', 'manage', 'write'] },
			{ domain: 'agents', actions: ['view', 'read', 'write', 'manage'] },
			{ domain: 'credit', actions: ['read', 'write'] },
		]
	}
	
	// First filter by permissions
	let filtered = filterNavigationByPermissions(navigation, userPermissions, userRoles)

	// CRITICAL: Apply Super Admin mode filtering (only for Super Admin)
	if (isSuperAdmin && directorMode) {
		// Filter sections by mode
		const modeFiltered: Record<string, NavigationSection> = {}
		for (const [key, section] of Object.entries(filtered)) {
			// Special handling for overview (isSpecial item)
			if ('isSpecial' in section && section.isSpecial) {
				// Dashboard shows in both modes
				const showInCore = ('showInCoreMode' in section && section.showInCoreMode !== false) || !('showInCoreMode' in section)
				const showInWhitelabel = ('showInWhitelabelMode' in section && section.showInWhitelabelMode !== false) || !('showInWhitelabelMode' in section)
				if ((directorMode === 'core' && showInCore) || (directorMode === 'whitelabel' && showInWhitelabel)) {
					modeFiltered[key] = section
				}
				continue
			}
			
			// Check if section should be shown in current mode
			if ('showInCoreMode' in section || 'showInWhitelabelMode' in section) {
				const showInCore = ('showInCoreMode' in section && (section as any).showInCoreMode !== false) || !('showInCoreMode' in section) // Default true if not specified
				const showInWhitelabel = ('showInWhitelabelMode' in section && (section as any).showInWhitelabelMode !== false) || !('showInWhitelabelMode' in section) // Default true if not specified
				
				if (directorMode === 'core' && showInCore) {
					// Filter items within section
					if ('items' in section) {
						const filteredItems = (section.items as any[]).filter((item: any) => {
							const itemShowInCore = ('showInCoreMode' in item && (item as any).showInCoreMode !== false) || !('showInCoreMode' in item)
							return itemShowInCore
						})
						// Also filter children in core mode
						const itemsWithFilteredChildren = filteredItems.map((item: any) => {
							if (item.children) {
								const filteredChildren = (item.children as any[]).filter((child: any) => {
									const childShowInCore = ('showInCoreMode' in child && (child as any).showInCoreMode !== false) || !('showInCoreMode' in child)
									return childShowInCore
								})
								return { ...item, children: filteredChildren }
							}
							return item
						})
						if (itemsWithFilteredChildren.length > 0) {
							modeFiltered[key] = { ...section, items: itemsWithFilteredChildren }
						}
					} else {
						modeFiltered[key] = section
					}
				} else if (directorMode === 'whitelabel' && showInWhitelabel) {
					// Filter items within section
					if ('items' in section) {
						// For Super Admin in whitelabel mode, get original items from navigation (before permission filtering)
						// This ensures items with hideForRoles that include Super Admin are still visible in whitelabel mode
						const originalSection = navigation[key]
						const itemsToFilter = ('items' in originalSection) ? (originalSection.items as any[]) : (section.items as any[])
						
						const filteredItems = itemsToFilter.filter((item: any) => {
							const itemShowInWhitelabel = ('showInWhitelabelMode' in item && (item as any).showInWhitelabelMode !== false) || !('showInWhitelabelMode' in item)
							return itemShowInWhitelabel
						})
						// Also filter children
						const itemsWithFilteredChildren = filteredItems.map((item: any) => {
							if (item.children) {
								const filteredChildren = (item.children as any[]).filter((child: any) => {
									const childShowInWhitelabel = ('showInWhitelabelMode' in child && (child as any).showInWhitelabelMode !== false) || !('showInWhitelabelMode' in child)
									return childShowInWhitelabel
								})
								return { ...item, children: filteredChildren }
							}
							return item
						})
						if (itemsWithFilteredChildren.length > 0) {
							modeFiltered[key] = { ...section, items: itemsWithFilteredChildren }
						}
					} else {
						modeFiltered[key] = section
					}
				}
			} else {
				// Section doesn't have mode properties - show in both modes (e.g., Dashboard)
				modeFiltered[key] = section
			}
		}
		filtered = modeFiltered
	}

	// CRITICAL: Only apply fallback logic if mode filtering didn't run
	// If mode filtering ran, it already handled the section visibility
	const modeFilteringRan = isSuperAdmin && directorMode !== null

	// Export Center: only show in whitelabel context (Whitelabel Admin or Super Admin in Whitelabel View)
	if (!shouldApplyWhitelabelAdminFiltering && filtered.reporting && 'items' in filtered.reporting) {
		const reportingItems = (filtered.reporting.items as any[]).filter((item: any) => item.key !== 'exports')
		if (reportingItems.length > 0) {
			filtered.reporting = { ...filtered.reporting, items: reportingItems }
		} else {
			delete filtered.reporting
		}
	}
	
	// Ensure System & Security section is visible if Security or Configuration items are visible
	// This handles cases where section might be filtered out but items should be visible
	// BUT: Skip if mode filtering already ran (it handles visibility based on mode)
	if (!modeFilteringRan && !filtered.system && navigation.system && 'items' in navigation.system) {
		const systemItems = filterNavItemsByPermissions(navigation.system.items, userPermissions, userRoles)
		if (systemItems.length > 0) {
			filtered.system = {
				...navigation.system,
				items: systemItems,
			}
		}
	}

	if (shouldApplyWhitelabelAdminFiltering && !modeFilteringRan) {
		// Ensure System & Security section exists
		// BUT: Skip if mode filtering already ran (it handles visibility based on mode)
		if (!filtered.system && navigation.system && 'items' in navigation.system) {
			const systemItems = filterNavItemsByPermissions(navigation.system.items, userPermissions, userRoles)
			if (systemItems.length > 0) {
				filtered.system = {
					...navigation.system,
					items: systemItems,
				}
			}
		}
		
		// Ensure Security item is visible for Whitelabel Admin (they have roles:read permission)
		if (filtered.system && 'items' in filtered.system) {
			const securityItemIndex = filtered.system.items.findIndex(item => item.key === 'security')
			const hasSecurityItem = securityItemIndex !== -1
			
			// Get original Security item from navigation
			const originalSecurityItem = navigation.system && 'items' in navigation.system 
				? navigation.system.items.find(item => item.key === 'security')
				: null
			
			if (originalSecurityItem) {
				// For Whitelabel Admin, always include both children (Roles Management and Support Admins)
				// Both require roles:read which Whitelabel Admin has
				// Explicitly include both children without filtering
				const allSecurityChildren = [
					{ to: "/security/roles", icon: "fa-solid fa-users-gear", label: "Roles management", keywords: ["roles", "create", "edit"] },
					{ to: "/security/support-admins", icon: "fa-solid fa-headset", label: "Support admins", permissions: { domain: "roles", actions: ["read"] }, keywords: ["admins", "support", "assign"] }
				]
				
				if (hasSecurityItem) {
					// Update existing Security item to include all children
					filtered.system.items[securityItemIndex] = {
						...filtered.system.items[securityItemIndex],
						children: allSecurityChildren, // Include all children for Whitelabel Admin
					}
				} else {
					// Add Security item with all children
					filtered.system.items.push({
						...originalSecurityItem,
						children: allSecurityChildren,
					})
				}
			}
		} else if (!filtered.system && navigation.system && 'items' in navigation.system) {
			// If system section doesn't exist, create it with Security item
			const originalSecurityItem = navigation.system.items.find(item => item.key === 'security')
			if (originalSecurityItem) {
				// Explicitly include both children for Whitelabel Admin
				const allSecurityChildren = [
					{ to: "/security/roles", icon: "fa-solid fa-users-gear", label: "Roles management", keywords: ["roles", "create", "edit"] },
					{ to: "/security/support-admins", icon: "fa-solid fa-headset", label: "Support admins", permissions: { domain: "roles", actions: ["read"] }, keywords: ["admins", "support", "assign"] }
				]
				filtered.system = {
					...navigation.system,
					items: [{
						...originalSecurityItem,
						children: allSecurityChildren,
					}],
				}
			}
		}
		
		// Ensure Finance section exists for all admins (including Whitelabel Admin)
		// This ensures both Payments and Settlements are visible
		if (navigation.finance && 'items' in navigation.finance) {
			// Get current finance items (if Finance section already exists) or filter from original
			let financeItems = filtered.finance && 'items' in filtered.finance 
				? [...filtered.finance.items] 
				: filterNavItemsByPermissions(navigation.finance.items, userPermissions, userRoles)
			
			// Find settlements item from original navigation
			const settlementsItem = navigation.finance.items.find(item => item.key === 'settlements')
			// Always include settlements item if it exists (for all admins including Whitelabel)
			if (settlementsItem && !financeItems.some(item => item.key === 'settlements')) {
				financeItems.push(settlementsItem)
			}
			
			// Always ensure Finance section exists if it has any items
			if (financeItems.length > 0 || settlementsItem) {
				filtered.finance = {
					...navigation.finance,
					items: financeItems.length > 0 ? financeItems : settlementsItem ? [settlementsItem] : [],
				}
			}
		}

		// Filter out Whitelabels menu and App Configuration from system configuration
		// For Whitelabel Admin, only show "Whitelabel Configuration" and "Advertisements"
		if (filtered.system && 'items' in filtered.system) {
			filtered = {
				...filtered,
				system: {
					...filtered.system,
					items: filtered.system.items
						.map(item => {
							if (item.key === 'configuration') {
								// Filter children: remove Whitelabels, OTP Providers, Currency Management
								// Keep App Configuration and Advertisements for Whitelabel Admin
								const filteredChildren = item.children?.filter(child => {
									// Remove Whitelabels menu
									if (child.to.includes('whitelabels')) return false
									// Remove OTP Providers, Currency Management
									if (child.to.includes('otp-providers') || child.to === '/currency') return false
									return true
								})
								// Don't include item if no children left
								if (!filteredChildren || filteredChildren.length === 0) return null
								return {
									...item,
									children: filteredChildren
								}
							}
							return item
						})
						.filter((item): item is NavItem => item !== null)
				}
			}
		}

		// Ensure Agents menu is visible for Whitelabel Admin (they should be able to manage agents)
		// Get the original Agents item from navigationData if it was filtered out
		if (filtered.trading && 'items' in filtered.trading) {
			const hasAgentsItem = filtered.trading.items.some(item => item.key === 'agents')
			if (!hasAgentsItem && navigation.trading && 'items' in navigation.trading) {
				// Find the original Agents item from navigationData
				const originalAgentsItem = navigation.trading.items.find(item => item.key === 'agents')
				if (originalAgentsItem) {
					// Add Agents item back for whitelabel admin, but remove Hierarchy (agent-only)
					const agentsItemWithoutHierarchy = {
						...originalAgentsItem,
						children: originalAgentsItem.children?.filter(child => !child.to.includes('/hierarchy'))
					}
					filtered.trading.items.push(agentsItemWithoutHierarchy)
				}
			} else if (hasAgentsItem) {
				// If Agents item already exists, remove Hierarchy from children for whitelabel admin
				filtered.trading.items = filtered.trading.items.map(item => {
					if (item.key === 'agents' && item.children) {
						return {
							...item,
							children: item.children.filter(child => !child.to.includes('/hierarchy'))
						}
					}
					return item
				})
			}
		}
	}

	// Nothing a switched-off module owns, including the entries forced in above (Settlements, the Chips role rule)
	filtered = withoutModulesOff(filtered, modulesOff)

	// Then sort by role priority
	const primaryRole = getPrimaryRole(userRoles)
	const sorted = sortNavigationByRole(filtered, primaryRole)

	return sorted
}

