import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { getQtechCasinoEnv } from '../../config/env.js'
import { verifyQtechPassKey } from '../../config/casino/qtechPassKey.js'
import { recordCasinoCallbackRejection } from '../../repos/casinoCallbackRejectionRepo.js'
import {
  qtechBalanceQuerySchema,
  qtechPlayerParamsSchema,
  qtechPromotionStatusSchema,
  qtechRewardsSchema,
  qtechRollbackSchema,
  qtechTransactionSchema,
  qtechVerifySessionQuerySchema,
} from './qtechCallbackSchemas.js'
import {
  QTECH_PROVIDER_KEY,
  handleQtechBalance,
  handleQtechCredit,
  handleQtechDebit,
  handleQtechRewards,
  handleQtechRollback,
  handleQtechVerifySession,
  isQtechError,
  qtechError,
  type QtechResponse,
} from './qtechCasinoService.js'

/**
 * QT Common Wallet callbacks (manual v2.50, chapter 3), mounted under /qtech. QT is given
 * https://<api host>/qtech as the wallet base URL.
 *
 * Every request carries the shared secret in the Pass-Key header; a wrong or missing one is 401
 * LOGIN_FAILED before anything else is read. Wallet-Session is the token minted at launch.
 * JSON bodies go through the root application/json parser that casinoCallbackRoutes registers;
 * this file adds none. The /qtech/ prefix is exempt from the public rate limit (index.ts).
 */

const LOG_PREFIX = '[QtechCallback]'

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name]
  if (typeof value === 'string') return value.trim() || undefined
  return undefined
}

/** 500 UNKNOWN_ERROR when QT is not configured, 401 when the Pass-Key is wrong; null admits. */
function authFailure(request: FastifyRequest): QtechResponse | null {
  const env = getQtechCasinoEnv()
  if (!env) {
    console.error(`${LOG_PREFIX} QTech is not configured (QT_API_BASE_URL, QT_USERNAME, QT_PASSWORD, QT_PASS_KEY)`)
    return qtechError('UNKNOWN_ERROR', 'Unexpected error')
  }
  if (!verifyQtechPassKey(header(request, 'pass-key'), env.QT_PASS_KEY)) {
    console.warn(`${LOG_PREFIX} pass-key rejected`, { url: request.url.split('?')[0], ip: request.ip })
    return qtechError('LOGIN_FAILED', 'The given pass-key is incorrect.')
  }
  return null
}

/**
 * Persist a refused callback (non-2xx) so a rejection storm is visible on our side. Only after
 * the Pass-Key passed: unauthenticated noise is not stored. Fire-and-forget, never throws.
 */
function recordIfRejected(endpoint: string, result: QtechResponse, fields: Record<string, unknown>): void {
  if (!isQtechError(result)) return
  recordCasinoCallbackRejection({
    providerKey: QTECH_PROVIDER_KEY,
    endpoint,
    errorCode: result.body.code,
    errorMessage: result.body.message,
    playerId: typeof fields.playerId === 'string' ? fields.playerId : null,
    gameCode: typeof fields.gameId === 'string' ? fields.gameId : null,
    roundId: typeof fields.roundId === 'string' ? fields.roundId : null,
    transId: typeof fields.txnId === 'string' ? fields.txnId : null,
    referenceId: typeof fields.betId === 'string' ? fields.betId : null,
    requestId: null,
    payload: fields,
  })
}

async function send(reply: FastifyReply, result: QtechResponse): Promise<void> {
  await reply.status(result.statusCode).type('application/json').send(result.body)
}

function invalid(message = 'Invalid request'): QtechResponse {
  return qtechError('REQUEST_DECLINED', message)
}

/**
 * Per-route options shared by every QTech endpoint (route-level, so no other route changes):
 *  - the Pass-Key is checked in onRequest, before the body is even parsed;
 *  - anything Fastify itself rejects (malformed JSON, oversized body) answers in QT's shape:
 *    a 4xx as REQUEST_DECLINED, anything else as UNKNOWN_ERROR.
 */
const qtechRoute = {
  onRequest: async (request: FastifyRequest, reply: FastifyReply) => {
    const denied = authFailure(request)
    if (denied) {
      await send(reply, denied)
      return reply
    }
  },
  errorHandler: (error: { statusCode?: number; message?: string }, request: FastifyRequest, reply: FastifyReply) => {
    // The shared root JSON parser (casinoCallbackRoutes) passes JSON.parse's bare SyntaxError on,
    // with no status code: that is a malformed request, not a server fault.
    const status = error instanceof SyntaxError ? 400 : Number(error?.statusCode ?? 500)
    const result = status >= 400 && status < 500 ? invalid('Invalid request body') : qtechError('UNKNOWN_ERROR', 'Unexpected error')
    if (status >= 500) console.error(`${LOG_PREFIX} request error`, { url: request.url.split('?')[0], message: error?.message })
    void send(reply, result)
  },
}

export async function registerQtechCallbackRoutes(app: FastifyInstance) {
  // 3.1 Verify Session
  app.get('/qtech/accounts/:playerId/session', qtechRoute, async (request, reply) => {
    const params = qtechPlayerParamsSchema.safeParse(request.params)
    const query = qtechVerifySessionQuerySchema.safeParse(request.query)
    const fields = { playerId: (request.params as Record<string, unknown>)?.playerId, gameId: (request.query as Record<string, unknown>)?.gameId }
    const walletSession = header(request, 'wallet-session')
    let result: QtechResponse
    if (!walletSession) result = qtechError('INVALID_TOKEN', 'Missing wallet session')
    else if (!params.success || !query.success) result = qtechError('INVALID_TOKEN', 'Invalid request parameters')
    else {
      try {
        result = await handleQtechVerifySession(params.data.playerId, walletSession, query.data.gameId || undefined)
      } catch (err) {
        console.error(`${LOG_PREFIX} verifySession error`, err)
        result = qtechError('UNKNOWN_ERROR', 'Unexpected error')
      }
    }
    recordIfRejected('session', result, fields)
    return send(reply, result)
  })

  // 3.2 Get Balance
  app.get('/qtech/accounts/:playerId/balance', qtechRoute, async (request, reply) => {
    const params = qtechPlayerParamsSchema.safeParse(request.params)
    const query = qtechBalanceQuerySchema.safeParse(request.query)
    const fields = { playerId: (request.params as Record<string, unknown>)?.playerId }
    let result: QtechResponse
    if (!params.success || !query.success) result = invalid('Invalid request parameters')
    else {
      try {
        result = await handleQtechBalance(params.data.playerId, header(request, 'wallet-session'))
      } catch (err) {
        console.error(`${LOG_PREFIX} balance error`, err)
        result = qtechError('UNKNOWN_ERROR', 'Unexpected error')
      }
    }
    recordIfRejected('balance', result, fields)
    return send(reply, result)
  })

  // 3.3 Withdrawal (DEBIT) and 3.4 Deposit (CREDIT)
  app.post('/qtech/transactions', qtechRoute, async (request, reply) => {
    const raw = (request.body ?? {}) as Record<string, unknown>
    const parsed = qtechTransactionSchema.safeParse(raw)
    const endpoint = parsed.success ? `transaction:${parsed.data.txnType}` : 'transaction'
    const walletSession = header(request, 'wallet-session')
    let result: QtechResponse
    if (!parsed.success) {
      console.warn(`${LOG_PREFIX} transaction schema error`, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`))
      result = invalid()
    } else if (parsed.data.txnType === 'DEBIT' && !walletSession) {
      result = qtechError('INVALID_TOKEN', 'Missing wallet session')
    } else {
      try {
        result = parsed.data.txnType === 'DEBIT'
          ? await handleQtechDebit(parsed.data, walletSession!)
          : await handleQtechCredit(parsed.data, walletSession)
      } catch (err) {
        console.error(`${LOG_PREFIX} transaction error`, { txnType: parsed.data.txnType, txnId: parsed.data.txnId, err })
        result = qtechError('UNKNOWN_ERROR', 'Unexpected error')
      }
    }
    recordIfRejected(endpoint, result, raw)
    return send(reply, result)
  })

  // 3.5 Rollback
  app.post('/qtech/transactions/rollback', qtechRoute, async (request, reply) => {
    const raw = (request.body ?? {}) as Record<string, unknown>
    const parsed = qtechRollbackSchema.safeParse(raw)
    let result: QtechResponse
    if (!parsed.success) {
      console.warn(`${LOG_PREFIX} rollback schema error`, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`))
      result = invalid()
    } else {
      try {
        result = await handleQtechRollback(parsed.data, header(request, 'wallet-session'))
      } catch (err) {
        console.error(`${LOG_PREFIX} rollback error`, { betId: parsed.data.betId, txnId: parsed.data.txnId, err })
        result = qtechError('UNKNOWN_ERROR', 'Unexpected error')
      }
    }
    recordIfRejected('rollback', result, raw)
    return send(reply, result)
  })

  // 3.6 Promotion Status: informational, logged and answered 204.
  app.post('/qtech/bonus/status', qtechRoute, async (request, reply) => {
    const parsed = qtechPromotionStatusSchema.safeParse(request.body ?? {})
    if (parsed.success) {
      console.log(`${LOG_PREFIX} promotion status`, { bonusId: parsed.data.bonusId, playerId: parsed.data.playerId, status: parsed.data.status })
    }
    return reply.status(204).send()
  })

  // 3.7 Rewards
  app.post('/qtech/bonus/rewards', qtechRoute, async (request, reply) => {
    const raw = (request.body ?? {}) as Record<string, unknown>
    const parsed = qtechRewardsSchema.safeParse(raw)
    let result: QtechResponse
    if (!parsed.success) {
      console.warn(`${LOG_PREFIX} rewards schema error`, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`))
      result = invalid()
    } else {
      try {
        result = await handleQtechRewards(parsed.data)
      } catch (err) {
        console.error(`${LOG_PREFIX} rewards error`, { txnId: parsed.data.txnId, err })
        result = qtechError('UNKNOWN_ERROR', 'Unexpected error')
      }
    }
    recordIfRejected('rewards', result, raw)
    return send(reply, result)
  })
}
