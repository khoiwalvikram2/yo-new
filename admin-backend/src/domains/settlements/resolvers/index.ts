import { settlementsQueryResolvers } from './queries';
import { settlementsMutationResolvers } from './mutations';
import { guardModuleMap } from '@src/domains/common/moduleAccess.js';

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
};

