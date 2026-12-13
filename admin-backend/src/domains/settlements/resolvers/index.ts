import { settlementsQueryResolvers } from './queries';
import { settlementsMutationResolvers } from './mutations';
import { guardModuleMap } from '@src/domains/common/moduleAccess.js';
import { chipAccountUnsettledPnl } from '../services/creditSettlement.js';

// Every settlement and commission field belongs to the agents module. Several decide by identity (an agent reading
// its own commission history), so they are refused here while the whitelabel has agents switched off (owner,
// 2026-12-10) rather than relying on the permission marker alone.
export const settlementsResolvers = {
  Query: {
    ...guardModuleMap(settlementsQueryResolvers, 'agents'),
  },
  Mutation: {
    ...guardModuleMap(settlementsMutationResolvers, 'agents'),
  },
  /**
   * ChipAccount.unsettledPnl (owner 2026-12-13): an AGENT account's CREDIT P/L not yet settled with its direct parent
   * (> 0 the parent owes it, < 0 it owes its parent); null for a PLAYER. The ChipAccount it hangs off is already
   * scoped by ChipService (an admin reads its tenant's CREDIT accounts, an agent its own subtree).
   */
  ChipAccount: {
    unsettledPnl: (parent: any, args: unknown, ctx: any) => chipAccountUnsettledPnl(parent, args, ctx),
  },
};

