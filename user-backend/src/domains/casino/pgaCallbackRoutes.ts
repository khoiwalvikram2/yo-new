import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { ZodType } from 'zod'
import { checkPgaSignature } from '@shared/casino/pgaApi.js'
import { PGA_LOG_MAX_UNSIGNED_LINE, pgaLogBody, pgaLogHeaders, pgaTrace, pgaTraceId } from '@shared/casino/pgaLog.js'
import { getPgaCasinoEnv, isPgaLogEnabled } from '../../config/env.js'
import { recordCasinoCallbackRejection } from '../../repos/casinoCallbackRejectionRepo.js'
import { pgaBalanceSchema, pgaRollbackSchema, pgaTransactionSchema } from './pgaCallbackSchemas.js'
import {
  PGA_PROVIDER_KEY,
  handlePgaBalance,
  handlePgaRollback,
  handlePgaTransaction,
  type PgaWalletResponse,
} from './pgaCasinoService.js'

/**
 * PGA seamless-wallet callbacks (Operator API v1, guide §4), mounted under /primeclub: PGA was
 * given https://<api host>/primeclub as the wallet callback URL, and POSTs /balance, /transaction
 * and /rollback under it.
 *
 * Guide §2.3: the signature is verified against the exact bytes received, BEFORE parsing. The
 * root application/json parser (casinoCallbackRoutes) decodes the body to a string, so these
 * routes live in their own encapsulated plugin whose only parser keeps the raw Buffer; the body
 * is parsed here, after the signature passed. Nothing else in the app is affected.
 *
 * Guide §1.3: every business answer is HTTP 200 with a `code`; a non-200 means "outcome unknown"
 * to PGA. So every path here, errors included, answers 200 with one of the §8 wallet codes. The
 * /primeclub/ prefix is exempt from the public rate limit (index.ts).
 *
 * Trace (PGA_LOG, on by default): every callback prints "[PGA IN] request" as it arrives and
 * "[PGA IN] response" with what we answered, under one id (shared pgaLog.ts). A request whose
 * signature was refused may be anybody's, so its line is kept short.
 */

const LOG_PREFIX = '[PgaCallback]'
export const PGA_CALLBACK_PREFIX = '/primeclub'
/** A wallet callback is a few hundred bytes; 256 KiB leaves room for PGA's open `meta`. */
const BODY_LIMIT = 256 * 1024

type Endpoint = 'balance' | 'transaction' | 'rollback'

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name]
  if (typeof value === 'string') return value.trim() || undefined
  if (Array.isArray(value)) return value[0]?.trim() || undefined
  return undefined
}

function answer(reply: FastifyReply, body: PgaWalletResponse): FastifyReply {
  return reply.status(200).type('application/json').send(body)
}

function fail(code: PgaWalletResponse['code'], message: string): PgaWalletResponse {
  return { code, message }
}

/** Persist a refused callback (only after the signature passed: unsigned noise is not stored). */
function recordIfRefused(endpoint: Endpoint, result: PgaWalletResponse, body: Record<string, unknown> | null): void {
  if (result.code === 'OK') return
  const text = (k: string) => (body && typeof body[k] === 'string' ? (body[k] as string) : null)
  recordCasinoCallbackRejection({
    providerKey: PGA_PROVIDER_KEY,
    endpoint,
    errorCode: result.code,
    errorMessage: result.message ?? null,
    playerId: text('playerId'),
    gameCode: text('gameCode'),
    roundId: text('roundId'),
    transId: text('txId'),
    referenceId: text('refTxId'),
    requestId: text('traceId'),
    payload: body,
  })
}

/**
 * Signature, then JSON, then the payload schema, then our siteId. Returns the parsed body, or the
 * refusal to send (and whether the request was authentic, which decides if it is recorded).
 */
function admit<T>(
  request: FastifyRequest,
  schema: ZodType<T>
): { ok: true; data: T; raw: Record<string, unknown> } | { ok: false; result: PgaWalletResponse; raw: Record<string, unknown> | null; signed: boolean } {
  const env = getPgaCasinoEnv()
  if (!env) {
    console.error(`${LOG_PREFIX} PGA is not configured (PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY, PGA_API_SECRET)`)
    return { ok: false, result: fail('RETRYABLE_ERROR', 'Wallet not configured'), raw: null, signed: false }
  }
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0)
  const failure = checkPgaSignature({
    secret: env.PGA_API_SECRET,
    keyId: env.PGA_API_KEY,
    headerKey: header(request, 'x-agg-key'),
    headerTimestamp: header(request, 'x-agg-timestamp'),
    headerSignature: header(request, 'x-agg-signature'),
    rawBody,
  })
  if (failure) {
    console.warn(`${LOG_PREFIX} signature refused`, { url: request.url.split('?')[0], why: failure, ip: request.ip, ts: header(request, 'x-agg-timestamp') })
    return { ok: false, result: fail('INVALID_SIGNATURE', 'Signature verification failed'), raw: null, signed: false }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody.toString('utf8'))
  } catch {
    return { ok: false, result: fail('VALIDATION_ERROR', 'Body is not valid JSON'), raw: null, signed: true }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, result: fail('VALIDATION_ERROR', 'Body must be a JSON object'), raw: null, signed: true }
  }
  const raw = parsed as Record<string, unknown>
  const checked = schema.safeParse(raw)
  if (!checked.success) {
    const issue = checked.error.issues[0]
    const where = issue?.path?.length ? `${issue.path.join('.')}: ` : ''
    return { ok: false, result: fail('VALIDATION_ERROR', `${where}${issue?.message ?? 'invalid request'}`), raw, signed: true }
  }
  const siteId = typeof raw.siteId === 'string' ? raw.siteId.trim() : ''
  if (siteId && siteId !== env.PGA_SITE_ID) {
    console.warn(`${LOG_PREFIX} siteId mismatch`, { url: request.url.split('?')[0], siteId })
    return { ok: false, result: fail('VALIDATION_ERROR', 'Unknown siteId'), raw, signed: true }
  }
  return { ok: true, data: checked.data, raw }
}

function route<T>(endpoint: Endpoint, schema: ZodType<T>, handle: (body: T) => Promise<PgaWalletResponse>) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const started = Date.now()
    const admitted = admit(request, schema)
    const trace = isPgaLogEnabled()
    const traceId = trace ? pgaTraceId() : ''
    if (trace) {
      const signed = admitted.ok || admitted.signed
      pgaTrace('IN', 'request', {
        id: traceId,
        endpoint,
        method: request.method,
        url: request.url.split('?')[0],
        ip: request.ip,
        // Not named "signature": the trace shortens any field with a credential-like name.
        auth: signed ? 'signed' : 'refused',
        headers: pgaLogHeaders({ key: header(request, 'x-agg-key'), timestamp: header(request, 'x-agg-timestamp'), signature: header(request, 'x-agg-signature') }),
        body: pgaLogBody(Buffer.isBuffer(request.body) ? request.body : null),
      }, signed ? undefined : PGA_LOG_MAX_UNSIGNED_LINE)
    }
    const send = (out: PgaWalletResponse): FastifyReply => {
      if (trace) pgaTrace('IN', 'response', { id: traceId, endpoint, status: 200, ms: Date.now() - started, body: out })
      return answer(reply, out)
    }
    let result: PgaWalletResponse
    let body: Record<string, unknown> | null
    if (!admitted.ok) {
      result = admitted.result
      body = admitted.raw
      if (admitted.signed) recordIfRefused(endpoint, result, body)
      return send(result)
    }
    body = admitted.raw
    try {
      result = await handle(admitted.data)
    } catch (err) {
      // Nothing was booked (the callback's database transaction rolled back): PGA retries the same txId.
      console.error(`${LOG_PREFIX} ${endpoint} error`, { txId: body.txId, playerId: body.playerId, err })
      result = fail('RETRYABLE_ERROR', 'Temporary wallet error')
    }
    const ms = Date.now() - started
    if (ms > 2000) console.warn(`${LOG_PREFIX} ${endpoint} slow`, { ms, txId: body.txId, playerId: body.playerId })
    recordIfRefused(endpoint, result, body)
    return send(result)
  }
}

export async function registerPgaCallbackRoutes(app: FastifyInstance) {
  await app.register(async (scope) => {
    // Own parser for this plugin only: keep the raw bytes (any content type) for the signature.
    scope.removeAllContentTypeParsers()
    scope.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: BODY_LIMIT }, (_req, body, done) => {
      done(null, body)
    })
    // Anything Fastify itself refuses (oversized body, aborted upload) still answers 200 + a §8 code.
    scope.setErrorHandler((error: { statusCode?: number; message?: string }, request, reply) => {
      const status = Number(error?.statusCode ?? 500)
      const result = status >= 400 && status < 500 ? fail('VALIDATION_ERROR', 'Invalid request') : fail('RETRYABLE_ERROR', 'Temporary wallet error')
      if (status >= 500) console.error(`${LOG_PREFIX} request error`, { url: request.url.split('?')[0], message: error?.message })
      // Refused before any route ran (an oversized or aborted body): there is no request line, so this one says why.
      if (isPgaLogEnabled()) pgaTrace('IN', 'response', { url: request.url.split('?')[0], ip: request.ip, status: 200, refusedBy: `HTTP ${status}: ${String(error?.message ?? '').slice(0, 200)}`, body: result }, PGA_LOG_MAX_UNSIGNED_LINE)
      void answer(reply, result)
    })

    scope.post(`${PGA_CALLBACK_PREFIX}/balance`, route('balance', pgaBalanceSchema, handlePgaBalance))
    scope.post(`${PGA_CALLBACK_PREFIX}/transaction`, route('transaction', pgaTransactionSchema, handlePgaTransaction))
    scope.post(`${PGA_CALLBACK_PREFIX}/rollback`, route('rollback', pgaRollbackSchema, handlePgaRollback))
  })
}
