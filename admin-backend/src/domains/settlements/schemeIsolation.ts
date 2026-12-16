/**
 * Settlement contract per agent scheme.
 * All commission-specific logic (payCommission, cycle, adjustments, readiness) MUST apply only to COMMISSION.
 * SHARING MUST use settleAgent (executeSettleAgent) only; it must never be routed to payCommission.
 * CREDIT uses settleAgent too (owner decision 2026-12-13): its direct parent settles 100% of its subtree's game P/L
 * since its last settlement (settlements/services/creditSettlement.ts), with no wallet or chip move. Its chips still
 * move only by Deposit / Withdraw from its direct parent (ChipService); the credit reference is gone. The retired
 * credit-limit money path (the credit-limit model's adjustPlayerCredit) stays refused with CREDIT_MOVES_AS_CHIPS.
 * Resolvers enforce this; tests in __tests__/schemeIsolation.test.ts provide non-regression coverage.
 */

export type AgentScheme = 'COMMISSION' | 'SHARING' | 'CREDIT';

/** Schemes that use settleAgent (P/L settlement). */
export const SETTLE_AGENT_SCHEMES: AgentScheme[] = ['SHARING', 'CREDIT'];

/** The refusal of every retired credit-limit money path (not settlement): credit moves as chips now. */
export const CREDIT_MOVES_AS_CHIPS = 'Credit now moves as chips: use Deposit / Withdraw';

/** Schemes that use payCommission (IST Monday–Monday full-cycle payout). */
export const PAY_COMMISSION_SCHEMES: AgentScheme[] = ['COMMISSION'];

export function isCommissionOnly(scheme: AgentScheme): boolean {
  return scheme === 'COMMISSION';
}

export function usesSettleAgent(scheme: AgentScheme): boolean {
  return SETTLE_AGENT_SCHEMES.includes(scheme);
}

export function usesPayCommission(scheme: AgentScheme): boolean {
  return PAY_COMMISSION_SCHEMES.includes(scheme);
}
