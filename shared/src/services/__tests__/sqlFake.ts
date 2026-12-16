/**
 * A drizzle pg-proxy that answers from scripted routes and records every statement, for bonus tests that must not
 * reach a database. Not a test file itself: the *.test.ts files beside it import it.
 *
 * Rows are written as objects keyed by database column name; for array-mode reads the fake orders them by the
 * select (or returning) list of the statement. A select no route answers throws, so a query a test did not expect
 * fails it; an insert, update or delete no route answers returns no rows. `db.transaction` runs the callback on
 * the same proxy and records begin / commit / rollback, so a test can tell what ran inside the transaction.
 */
import { drizzle } from 'drizzle-orm/pg-proxy'

export type Statement = { flat: string; params: unknown[] }
export type Route = {
  match: (s: Statement) => boolean
  rows: Record<string, unknown>[] | ((s: Statement) => Record<string, unknown>[])
}

/** Every part appears in the statement (case-insensitive). */
export const has =
  (...parts: string[]) =>
  (s: Statement) =>
    parts.every((p) => s.flat.includes(p.toLowerCase()))

/** The result column names of a select or of a returning clause, in order. */
function resultColumns(flat: string): string[] {
  const sel = /^select (.+?) from /.exec(flat)
  const ret = / returning (.+)$/.exec(flat)
  const list = sel?.[1] ?? ret?.[1]
  if (!list) return []
  return list.split(/,\s*/).map((c) => {
    const ids = c.match(/"([^"]+)"/g)
    return ids ? ids[ids.length - 1].replace(/"/g, '') : c.trim()
  })
}

/** Column → value of a single-row insert ('default' columns are left out). */
export function insertedValues(s: Statement): Record<string, unknown> {
  const m = /^insert into "[^"]+" \((.+?)\) values \((.+?)\)(?: returning .+)?$/.exec(s.flat)
  if (!m) throw new Error(`not a single-row insert: ${s.flat}`)
  const cols = m[1].split(/,\s*/).map((c) => c.replace(/"/g, ''))
  const vals = m[2].split(/,\s*/)
  const out: Record<string, unknown> = {}
  cols.forEach((c, i) => {
    const v = vals[i]
    const p = /^\$(\d+)$/.exec(v ?? '')
    if (p) out[c] = s.params[Number(p[1]) - 1]
  })
  return out
}

export function sqlFake(routes: Route[]) {
  const statements: Statement[] = []
  const proxy = drizzle(async (sqlText: string, params: unknown[], method: string) => {
    const s: Statement = { flat: sqlText.replace(/\s+/g, ' ').trim().toLowerCase(), params }
    statements.push(s)
    const route = routes.find((r) => r.match(s))
    let rows: Record<string, unknown>[]
    if (route) rows = typeof route.rows === 'function' ? route.rows(s) : route.rows
    else if (/^(insert|update|delete) /.test(s.flat)) rows = []
    else throw new Error(`unexpected statement in test: ${s.flat}`)
    if (method === 'all') {
      const cols = resultColumns(s.flat)
      return { rows: rows.map((r) => cols.map((c) => r[c] ?? null)) }
    }
    return { rows }
  }) as any
  const mark = (flat: string) => statements.push({ flat, params: [] })
  // The handle a transaction callback gets (and `tx`): the proxy, except that its own .transaction() runs the
  // callback as a savepoint (recorded as savepoint / release savepoint / rollback to savepoint), as a real
  // transaction's does. The bare pg-proxy throws on .transaction().
  const savepoint = async <T>(fn: (tx: any) => Promise<T>): Promise<T> => {
    mark('savepoint')
    try {
      const out = await fn(tx)
      mark('release savepoint')
      return out
    } catch (error) {
      mark('rollback to savepoint')
      throw error
    }
  }
  const tx: any = new Proxy(proxy, {
    get(target, key) {
      if (key === 'transaction') return savepoint
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const db = {
    select: proxy.select.bind(proxy),
    insert: proxy.insert.bind(proxy),
    update: proxy.update.bind(proxy),
    delete: proxy.delete.bind(proxy),
    execute: proxy.execute.bind(proxy),
    transaction: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => {
      mark('begin')
      try {
        const out = await fn(tx)
        mark('commit')
        return out
      } catch (error) {
        mark('rollback')
        throw error
      }
    },
  }
  return { db, tx, statements }
}
