import { paymentsQueryResolvers } from './queries.js'
import { paymentsMutationResolvers } from './mutations.js'
import { paymentsSubscriptionResolvers } from './subscriptions.js'
import { paymentQueueQueryResolvers, paymentQueueTypeResolvers } from './queueFields.js'

export const paymentsResolvers = {
  Query: { ...paymentsQueryResolvers, ...paymentQueueQueryResolvers },
  Mutation: paymentsMutationResolvers,
  Subscription: paymentsSubscriptionResolvers,
  ...paymentQueueTypeResolvers,
}

