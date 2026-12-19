import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// scripts/resetTenant.ts deletes a tenant's data and keeps its setup. Its WIPE list must never name a settings table.
// 2026-12-19: sports_auto_results is the Auto Results Settings toggles (exchange / bookmaker / fancy per sport), not
// result data, and it sat in WIPE: a gamx reset would have switched auto results off.
const source = readFileSync(fileURLToPath(new URL('../../scripts/resetTenant.ts', import.meta.url)), 'utf8')
const wiped = new Set([...source.slice(source.indexOf('const WIPE'), source.indexOf('\nconst c = new pg.Client')).matchAll(/table: '([a-z_0-9]+)'/g)].map((m) => m[1]))

const SETTINGS_TABLES = [
  'sports_auto_results', 'sports_auto_configs', 'sports_settings', 'league_settings', 'event_settings',
  'whitelabels', 'whitelabel_sharing_config', 'whitelabel_payment_methods', 'whitelabel_pg_settings', 'otp_providers',
  'whitelabel_casino_provider_settings', 'whitelabel_casino_vendor_settings', 'whitelabel_casino_game_settings',
  'casino_categories', 'roles', 'permissions', 'role_permissions', 'app_configs', 'vip_tiers', 'bonus_campaigns',
  'promotions', 'referral_programs', 'referral_rules', 'risk_config', 'automation_rules', 'matka_bid_rules', 'matka_default_rates',
]

test('the tenant reset keeps every settings table, Auto Results Settings included', () => {
  assert.ok(wiped.size > 50, `the WIPE list was read (${wiped.size} tables)`)
  for (const table of SETTINGS_TABLES) assert.equal(wiped.has(table), false, `${table} is a setting and must not be wiped`)
})

test('the tenant reset still wipes the auto-result run data', () => {
  for (const table of ['sports_results', 'sports_auto_runs']) assert.equal(wiped.has(table), true, `${table} is data`)
})
