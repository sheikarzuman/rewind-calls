// The gate in front of the model. Used by the local server and by Vercel.
import { handle } from './api.js'

const hostOf = (origin) => { try { return new URL(origin).host } catch { return null } }

// The count lives in memory, so each server copy has its own. Also set a spending cap at the model provider.
export function createGate(model, { code = '', limit = 150, windowMs = 10 * 60_000, clock = Date.now } = {}) {
  let visits = new Map()

  function isOverLimit(ip) {
    const now = clock()
    visits = new Map([...visits].filter(([, visit]) => now - visit.since <= windowMs))
    const { since, count } = visits.get(ip) ?? { since: now, count: 0 }
    visits.set(ip, { since, count: count + 1 })
    return count >= limit
  }

  return async function gate({ method, route, ip, host, origin, type, code: given, key, body }) {
    const no = (status, error) => ({ status, json: { error } })
    if (method !== 'POST') return no(405, 'Use POST.')
    if (!origin || hostOf(origin) !== host) return no(403, 'This only answers its own page.')
    if (!type?.startsWith('application/json')) return no(415, 'Send JSON.')
    if (isOverLimit(ip)) return no(429, 'That is a lot of replays. Please wait ten minutes.')
    if (code && given !== code) return no(401, 'This page needs its full link, including the part after #.')
    try {
      return { status: 200, json: await handle(route, body, (request) => model({ ...request, ...(key && { key }) })) }
    } catch (error) {
      if (!error.status) console.error(route, error.message, error.cause?.message ?? '')
      return no(error.status ?? 502, error.message)
    }
  }
}
