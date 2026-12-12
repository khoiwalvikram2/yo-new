/**
 * An open subscription follows the whitelabel's module switches as they stand when each event is delivered, not as
 * they stood when the socket connected (owner, 2026-12-12).
 *
 * Mercurius builds a WebSocket's context once, in onConnect, so the switches it carries are the ones of that moment.
 * A subscription opened before a module was switched off kept streaming that module's events until the browser
 * reconnected. guardSubscriptions now asks the switches again (through the same cached loader the HTTP context uses)
 * for every event: an event of a module now off is dropped, and the stream carries on, so switching the module on
 * again resumes it; an agent's stream ends while agents are off, as its session does.
 *
 * No database: the switches are read through the injected loader.
 */
import { after, afterEach, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { setModulesOffLoaderForTests, invalidateModulesOff } from '../moduleAccess.js'
import { guardSubscriptions } from '../guardSubscriptions.js'

const TENANT = 'wl-sub-switch'
let flags: Record<string, boolean> = {}

before(() => setModulesOffLoaderForTests(async () => ({ ...flags })))
after(() => setModulesOffLoaderForTests(null))
beforeEach(() => {
  flags = {}
  invalidateModulesOff()
})
afterEach(() => invalidateModulesOff())

/** Switches modules as App Configuration does: the stored flags change and this process forgets its copy. */
function switchTo(next: Record<string, boolean>) {
  flags = { ...flags, ...next }
  invalidateModulesOff(TENANT)
}

/** A stream the test pushes events into, as the pubsub does; records whether it was closed from outside. */
function channel<T>() {
  const queue: T[] = []
  const waiting: ((r: IteratorResult<T>) => void)[] = []
  let closed = false
  let returned = false
  const iterator: AsyncIterableIterator<T> = {
    next() {
      if (queue.length) return Promise.resolve({ done: false, value: queue.shift()! })
      if (closed) return Promise.resolve({ done: true, value: undefined })
      return new Promise((resolve) => waiting.push(resolve))
    },
    return() {
      returned = true
      closed = true
      for (const w of waiting.splice(0)) w({ done: true, value: undefined })
      return Promise.resolve({ done: true, value: undefined })
    },
    [Symbol.asyncIterator]() {
      return this
    },
  }
  return {
    iterator,
    push(value: T) {
      const w = waiting.shift()
      if (w) w({ done: false, value })
      else queue.push(value)
    },
    close() {
      closed = true
      for (const w of waiting.splice(0)) w({ done: true, value: undefined })
    },
    get returned() {
      return returned
    },
  }
}

/** Opens `name` through the guard for this caller; `async` makes the inner subscribe answer with a promise. */
async function open(name: string, ctx: unknown, source: AsyncIterableIterator<unknown>, async = true) {
  const guarded = guardSubscriptions({ [name]: { subscribe: async ? async () => source : () => source } }) as any
  const stream = await guarded[name].subscribe(null, {}, ctx, null)
  return (stream as AsyncIterable<unknown>)[Symbol.asyncIterator]()
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

const wlAdmin = (permissions: { domain: string; actions: string[] }[]) => ({
  tenant: TENANT,
  whitelabel: { id: TENANT },
  user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
  permissions,
  modulesOff: [],
})

describe('an open subscription and a module switched off after it opened', () => {
  it("drops that module's events from then on", async () => {
    const ch = channel<string>()
    const stream = await open('casinoLiveDashboard', wlAdmin([{ domain: 'casino.live-analysis', actions: ['view'] }]), ch.iterator)
    ch.push('before')
    assert.deepEqual(await stream.next(), { done: false, value: 'before' })

    switchTo({ casinoEnabled: false })
    ch.push('after-1')
    ch.push('after-2')
    ch.close()
    const next = await stream.next()
    assert.equal(next.done, true, `an event of a switched-off module was delivered: ${JSON.stringify(next.value)}`)
  })

  it('does the same for a subscribe that answers at once (not with a promise)', async () => {
    const ch = channel<string>()
    const stream = await open('casinoLiveDashboard', wlAdmin([{ domain: 'casino.live-analysis', actions: ['view'] }]), ch.iterator, false)
    switchTo({ casinoEnabled: false })
    ch.push('after')
    ch.close()
    assert.equal((await stream.next()).done, true, 'an event of a switched-off module was delivered')
  })

  it('resumes when the module is switched on again (the stream was not ended)', async () => {
    const ch = channel<string>()
    const stream = await open('casinoLiveDashboard', wlAdmin([{ domain: 'casino.live-analysis', actions: ['view'] }]), ch.iterator)
    switchTo({ casinoEnabled: false })
    ch.push('while-off')
    const pending = stream.next()
    await settle()
    switchTo({ casinoEnabled: true })
    ch.push('back-on')
    assert.deepEqual(await pending, { done: false, value: 'back-on' })
    assert.equal(ch.returned, false)
  })

  it("keeps delivering another module's events", async () => {
    const ch = channel<string>()
    const stream = await open('sportsLiveDashboard', wlAdmin([{ domain: 'sports.live-analysis', actions: ['view'] }]), ch.iterator)
    switchTo({ casinoEnabled: false, agentsEnabled: false })
    ch.push('sports')
    assert.deepEqual(await stream.next(), { done: false, value: 'sports' })
  })

  it("drops an agents-module stream for an admin when agents go off", async () => {
    const ch = channel<string>()
    const stream = await open('agentCommissionUpdated', wlAdmin([{ domain: 'agents.commission', actions: ['view'] }]), ch.iterator)
    switchTo({ agentsEnabled: false })
    ch.push('commission')
    ch.close()
    assert.equal((await stream.next()).done, true, 'an agents event was delivered while agents are off')
  })

  it("keeps the whitelabel's own pool stream when agents go off (overall money stays)", async () => {
    const ch = channel<string>()
    const stream = await open('whitelabelCreditUpdated', wlAdmin([{ domain: 'credit.management', actions: ['view'] }]), ch.iterator)
    switchTo({ agentsEnabled: false })
    ch.push('pool')
    assert.deepEqual(await stream.next(), { done: false, value: 'pool' })
  })

  it('ends an agent\'s stream when agents go off, as its session ends', async () => {
    const ch = channel<string>()
    const agent = {
      tenant: TENANT,
      whitelabel: { id: TENANT },
      user: { sub: 'a1', type: 'agent', agentId: 'a1', roles: [], agentAllowedDomains: ['sports'] },
      permissions: [{ domain: 'players.wallet', actions: ['view'] }],
      modulesOff: [],
    }
    const stream = await open('walletUpdated', agent, ch.iterator)
    ch.push('before')
    assert.deepEqual(await stream.next(), { done: false, value: 'before' })
    switchTo({ agentsEnabled: false })
    ch.push('after')
    assert.equal((await stream.next()).done, true, "an agent's stream kept delivering while agents are off")
    assert.equal(ch.returned, true, 'the source stream was not closed')
  })

  it('leaves a Super Admin alone', async () => {
    const ch = channel<string>()
    const superAdmin = {
      tenant: TENANT,
      whitelabel: { id: TENANT },
      user: { sub: '1', type: 'admin', roles: ['Super Admin'] },
      permissions: [{ domain: 'all', actions: ['*'] }],
      modulesOff: [],
    }
    const stream = await open('casinoLiveDashboard', superAdmin, ch.iterator)
    switchTo({ casinoEnabled: false })
    ch.push('casino')
    assert.deepEqual(await stream.next(), { done: false, value: 'casino' })
  })

  it('closes the source when the client unsubscribes', async () => {
    const ch = channel<string>()
    const stream = await open('casinoLiveDashboard', wlAdmin([{ domain: 'casino.live-analysis', actions: ['view'] }]), ch.iterator)
    await stream.return?.()
    assert.equal(ch.returned, true)
  })
})
