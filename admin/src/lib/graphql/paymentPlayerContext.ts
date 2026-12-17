import { gql } from '@apollo/client'

/** The player behind a withdrawal or deposit, read when a reviewer opens the request (the queue's Player section). */
export const ADMIN_PAYMENT_PLAYER_CONTEXT = gql`
  query AdminPaymentPlayerContext($userId: ID!) {
    adminPaymentPlayerContext(userId: $userId) { userId balance deposited30d withdrawn30d openBets joinedAt }
  }
`
