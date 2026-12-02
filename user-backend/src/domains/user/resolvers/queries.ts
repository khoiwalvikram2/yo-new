import { getProfile } from '../services/authService.js'
import type { ResolverContext } from '../../../types/context.js'
import { findUserByPhone, isUsernameTaken, usernameIsAPlayersPhone } from '../../../repos/userRepo.js'
import { normalizePlayerUsername, playerUsernameProblem } from '@shared/validation/playerUsername.js'

export const userQueryResolvers = {
  me: async (_: unknown, __: unknown, ctx: ResolverContext) => {
    if (!ctx.auth.userId) return null
    return getProfile(ctx.auth.userId, ctx.auth.tenant)
  },
  userData: async (_: unknown, __: unknown, ctx: ResolverContext) => {
    if (!ctx.auth.userId) return null
    return getProfile(ctx.auth.userId, ctx.auth.tenant)
  },
  /**
   * Whether a username can be used for a signup, asked by the signup form when its username box is left (owner,
   * 2026-11-19). Open like checkPhoneAvailable: it says nothing registerUser does not already say before a code is
   * sent, and the service's rate limit covers both. The rule, the case-blind uniqueness and the phone clash are
   * registerUser's own, so the answer here is the one the signup will get.
   */
  checkUsernameAvailable: async (_: unknown, args: { username: string }, ctx: ResolverContext) => {
    const username = normalizePlayerUsername(args.username)
    const problem = playerUsernameProblem(username)
    if (problem) return { available: false, message: problem }
    const tenant = ctx.auth.requestTenant || 'default'
    const taken = await isUsernameTaken(username, tenant) || await usernameIsAPlayersPhone(username, tenant)
    return { available: !taken, message: taken ? 'This username is already taken' : null }
  },
  checkPhoneAvailable: async (_: unknown, args: { phone: string }, ctx: ResolverContext) => {
    // Validate input
    if (!args.phone || typeof args.phone !== 'string' || args.phone.trim() === '') {
      return {
        available: false,
        message: 'Please enter a valid phone number'
      }
    }
    
    // Validate phone format (minimum length)
    const phoneDigits = args.phone.replace(/\D/g, '')
    if (phoneDigits.length < 6) {
      return {
        available: false,
        message: 'Phone number must have at least 6 digits'
      }
    }
    
    try {
      const tenant = ctx.auth.requestTenant || 'default'
      // Normalize phone before checking (current site)
      const { normalizePhoneForStorage } = await import('../../../utils/phoneUtils.js')
      const normalizedPhone = normalizePhoneForStorage(args.phone)
      
      const existing = await findUserByPhone(normalizedPhone, tenant)
      const isAvailable = existing === null
      
      return {
        available: isAvailable,
        message: isAvailable 
          ? null 
          : 'This phone number is already registered'
      }
    } catch (error: any) {
      return {
        available: false,
        message: 'Unable to verify phone availability. Please try again.'
      }
    }
  },
}

