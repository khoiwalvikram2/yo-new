/**
 * Route configuration for dynamic breadcrumb generation
 * Maps URL patterns to breadcrumb labels and parent relationships
 */

export interface RouteConfig {
  label: string
  parent?: string
  segment?: string // For dynamic segments like :id, :eventId
  defaultRoute?: string // Default route for parent labels (e.g., Sports Exchange -> /sports/events)
}

export type RouteConfigMap = Record<string, RouteConfig>

/**
 * Default routes for parent labels (used when parent is just a label, not a route)
 */
export const parentDefaultRoutes: Record<string, string> = {
  'Sports exchange': '/sports/events',
  'Casino': '/casino/management',
  'Matka': '/matka/results',
  'Players': '/players/search',
  'Agents': '/agents',
  'Reporting': '/reporting/exposure',
  'Bonuses': '/bonuses',
  'Referrals': '/referrals',
  'VIP tiers': '/vip/tiers',
  'Security': '/security/roles',
  'Configuration': '/config/app-configuration',
  'Payments': '/payments/deposits',
  'Audit trail': '/audit/events',
  'Commission': '/commission/overview',
  'Settlement': '/settlement',
  'Categories': '/casino/categories',
  'Payment methods': '/payments/methods',
  'Roles management': '/security/roles',
  'Whitelabels': '/config/whitelabels',
  'Worli running markets': '/matka/worli',
}

/**
 * Comprehensive route configuration mapping
 * Routes are ordered from most specific to least specific for proper matching
 */
export const routeConfig: RouteConfigMap = {
  // Overview/Dashboard
  '/overview': { label: 'Dashboard' },
  '/': { label: 'Dashboard' },

  // Agent Dashboard
  '/agent': { label: 'Agent dashboard' },

  // Notifications (for agents)
  '/notifications': { label: 'Notifications', parent: 'Agent dashboard' },
  '/notifications/:id': { label: 'Notification details', parent: 'Notifications' },
  '/notifications/tasks/:id': { label: 'Task details', parent: 'Notifications' },

  // Commission routes (for commission agents)
  '/commission/overview': { label: 'Overview', parent: 'Commission' },
  '/commission/history': { label: 'Commission history', parent: 'Commission' },
  '/commission/report': { label: 'Reports', parent: 'Commission' },
  '/commission/payments': { label: 'Payment requests', parent: 'Commission' },

  // Settlement routes (unified page for both agents and admins)
  '/settlement': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/overview': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/ledger': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/history': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/report': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/reports': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/request': { label: 'Settlement center', parent: 'Settlement' },
  '/settlement/dashboard': { label: 'Settlement center', parent: 'Settlement' },
  // Bet List (Trading Operations)
  '/bets': { label: 'Bet list', parent: 'Trading operations' },
  '/bonus-awards': { label: 'Bonus cards', parent: 'Trading operations' },

  // Sports Exchange routes
  '/sports/events': { label: 'Sports running events', parent: 'Sports exchange' },
  '/sports/event/:eventId': { label: 'Event details', parent: 'Sports running events' },
  '/sports-exchange/builder': { label: 'Sports builder', parent: 'Sports exchange' },
  '/sports-exchange/configuration': { label: 'Configuration', parent: 'Sports exchange' },
  '/sports/live-analysis': { label: 'Live analysis', parent: 'Sports exchange' },
  '/sports/manual-results': { label: 'Results', parent: 'Sports exchange' },

  // Casino routes
  '/casino/management': { label: 'Management', parent: 'Casino' },
  '/casino/providers': { label: 'Providers', parent: 'Casino' },
  '/casino/categories': { label: 'Categories', parent: 'Casino' },
  '/casino/categories/:categoryId/add-games': { label: 'Add games', parent: 'Categories' },
  '/casino/live': { label: 'Live analysis', parent: 'Casino' },

  // Matka routes
  '/matka/running': { label: 'Running markets', parent: 'Matka' },
  '/matka/results': { label: 'Results', parent: 'Matka' },
  '/matka/live': { label: 'Live analysis', parent: 'Matka' },
  '/matka/list': { label: 'Matka management', parent: 'Matka' },
  '/matka/management': { label: 'Matka management', parent: 'Matka' },
  '/matka/create': { label: 'Create Matka', parent: 'Matka' },
  '/matka/edit/:id': { label: 'Edit Matka', parent: 'Matka' },
  '/matka/settings/:id': { label: 'Edit Matka settings', parent: 'Matka' },
  '/matka/:id': { label: 'Matka details', parent: 'Matka' },
  '/matka/worli': { label: 'Worli running markets', parent: 'Matka' },
  '/matka/worli/:id': { label: 'Market details', parent: 'Worli running markets' },

  // Player routes
  '/players': { label: 'Players' },
  '/players/search': { label: 'Search players', parent: 'Players' },
  '/players/create': { label: 'Create player', parent: 'Players' },
  '/players/profile/:playerId': { label: 'Player profile', parent: 'Players' },

  // Agent routes
  '/agents': { label: 'Agents' },
  '/agents/hierarchy': { label: 'Hierarchy', parent: 'Agents' },
  '/agents/create': { label: 'Create agent', parent: 'Agents' },
  '/agents/:id': { label: 'Agent profile', parent: 'Agents' },
  '/agents/:id/edit': { label: 'Edit agent', parent: 'Agents' },

  // Reporting routes
  '/reporting': { label: 'Reporting' },
  '/reporting/exposure': { label: 'Exposure', parent: 'Reporting' },
  '/reporting/pnl': { label: 'P&L', parent: 'Reporting' },
  '/reporting/sports': { label: 'Sports overview', parent: 'Reporting' },
  '/reporting/casino': { label: 'Casino overview', parent: 'Reporting' },
  '/reporting/sports/contributors/:kind/:id': { label: 'Contributor', parent: 'Sports overview' },
  '/reporting/casino/contributors/:kind/:id': { label: 'Contributor', parent: 'Casino overview' },
  '/reporting/matka': { label: 'Matka risk', parent: 'Reporting' },
  '/reporting/agent-overview': { label: 'Agent overview', parent: 'Reporting' },
  '/reporting/players': { label: 'Player reports', parent: 'Reporting' },
  '/reporting/players/nth-dw': { label: 'Nth D/W', parent: 'Player reports' },
  '/reporting/exports': { label: 'Export center', parent: 'Reporting' },
  '/reporting/agents': { label: 'Agent performance', parent: 'Reporting' },

  // Bonuses routes
  '/bonuses': { label: 'Bonuses' },
  '/bonuses/new': { label: 'Create bonus', parent: 'Bonuses' },
  '/bonuses/:id': { label: 'Bonus details', parent: 'Bonuses' },
  '/bonuses/:id/edit': { label: 'Edit bonus', parent: 'Bonuses' },
  '/bonuses/bundles': { label: 'Bundles', parent: 'Bonuses' },
  '/bonuses/bundles/new': { label: 'Create bundle', parent: 'Bonuses' },
  '/bonuses/bundles/:id/edit': { label: 'Edit bundle', parent: 'Bonuses' },

  // Referrals routes
  '/referrals': { label: 'Overview', parent: 'Referrals' },
  '/referrals/program': { label: 'Program settings', parent: 'Referrals' },
  '/referrals/rules': { label: 'Rules', parent: 'Referrals' },
  '/referrals/earnings': { label: 'Earnings', parent: 'Referrals' },
  '/referrals/top-referrers': { label: 'Top referrers', parent: 'Referrals' },
  '/referrals/referrers/:referrerId': { label: 'Referrer stats', parent: 'Referrals' },

  // VIP routes
  '/vip': { label: 'VIP tiers' },
  '/vip/tiers': { label: 'Tiers', parent: 'VIP tiers' },
  '/vip/tiers/create': { label: 'Create tier', parent: 'VIP tiers' },
  '/vip/tiers/:id': { label: 'Tier details', parent: 'VIP tiers' },
  '/vip/tiers/:id/edit': { label: 'Edit tier', parent: 'VIP tiers' },

  // Security routes
  '/security/roles': { label: 'Roles management', parent: 'Security' },
  '/security/roles/new': { label: 'Create role', parent: 'Roles management' },
  '/security/roles/:id/edit': { label: 'Edit role', parent: 'Roles management' },
  '/security/support-admins': { label: 'Support admins', parent: 'Security' },

  // Configuration routes
  '/config/app-configuration': { label: 'App configuration', parent: 'Configuration' },
  '/config/whitelabels': { label: 'Whitelabels', parent: 'Configuration' },
  '/config/whitelabels/create': { label: 'Create whitelabel', parent: 'Whitelabels' },
  '/config/whitelabels/:id/edit': { label: 'Edit whitelabel', parent: 'Whitelabels' },
  '/config/otp-providers': { label: 'OTP providers', parent: 'Configuration' },
  '/config/advertisements': { label: 'Advertisements', parent: 'Configuration' },

  // Currency routes
  '/currency': { label: 'Currency management' },

  // The whitelabel's and a CREDIT agent's Chips pages (Deposit/Withdraw chips, spec 2026-11-02 §8)
  '/credit': { label: 'Chips' },
  '/agent/credit': { label: 'Chips', parent: 'Agent' },
  '/agent/referral': { label: 'Invite players', parent: 'Agent' },

  // Payment routes
  '/payments/deposits': { label: 'Deposit requests', parent: 'Payments' },
  '/payments/withdrawal-requests': { label: 'Withdrawal requests', parent: 'Payments' },
  '/payments/payout-approvals': { label: 'Payout account approvals', parent: 'Payments' },
  '/payments/methods': { label: 'Payment methods', parent: 'Payments' },
  '/payments/methods/create': { label: 'Create payment method', parent: 'Payment methods' },
  '/payments/methods/edit/:type/:id': { label: 'Edit payment method', parent: 'Payment methods' },

  // Audit routes
  '/audit/events': { label: 'Audit events', parent: 'Audit trail' },
  '/audit/events/:id': { label: 'Event detail', parent: 'Audit events' },
  '/audit': { label: 'Audit trail' },

}

/**
 * Helper function to match a pathname against route patterns
 * Handles dynamic segments like :id, :eventId, etc.
 */
export function matchRoute(pathname: string): RouteConfig | null {
  // Try exact match first
  if (routeConfig[pathname]) {
    return routeConfig[pathname]
  }

  // Try pattern matching for dynamic routes
  const routeKeys = Object.keys(routeConfig)
  
  for (const routePattern of routeKeys) {
    // Convert route pattern to regex
    const regexPattern = routePattern
      .replace(/\//g, '\\/')
      .replace(/:[^/]+/g, '([^/]+)')
    
    const regex = new RegExp(`^${regexPattern}$`)
    
    if (regex.test(pathname)) {
      return routeConfig[routePattern]
    }
  }

  // Fallback: try to infer from path segments
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) {
    return { label: 'Dashboard' }
  }

  // Try to find a parent route
  const parentPath = '/' + segments.slice(0, -1).join('/')
  if (routeConfig[parentPath]) {
    const lastSegment = segments[segments.length - 1]
    return {
      label: formatLabel(lastSegment),
      parent: routeConfig[parentPath].label,
    }
  }

  // Default fallback
  return {
    label: formatLabel(segments[segments.length - 1]),
  }
}

/**
 * Format a URL segment into a readable label
 */
function formatLabel(segment: string): string {
  return segment
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/**
 * Get parent route path for a given route
 */
export function getParentRoutePath(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean)
  
  if (segments.length <= 1) {
    return null
  }

  // Remove the last segment to get parent path
  const parentPath = '/' + segments.slice(0, -1).join('/')
  
  // Check if parent path exists in config
  if (routeConfig[parentPath]) {
    return parentPath
  }

  // Try to find a matching parent pattern
  for (const routePattern of Object.keys(routeConfig)) {
    const regexPattern = routePattern
      .replace(/\//g, '\\/')
      .replace(/:[^/]+/g, '([^/]+)')
    
    const regex = new RegExp(`^${regexPattern}$`)
    
    if (regex.test(parentPath)) {
      return routePattern
    }
  }

  return null
}

