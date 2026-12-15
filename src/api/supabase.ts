// The only module allowed to import supabase-js (技術選型 §4). It is used purely
// as a PostgREST client (Q76): requests go to <origin>/rest/v1 and carry the CSA
// session token minted by the exchange, so RLS sees app_metadata.emp_id.
import { createClient } from '@supabase/supabase-js'
import { env } from '../env'
import { freshCsaToken } from '../auth/freshToken'
import { sessionStore } from '../auth/sessionStore'
import { connectUsageTracker, reportError } from '../usage/tracker'

// Empty VITE_SUPABASE_URL means "same origin": the dev server or the reverse
// proxy forwards /rest/v1 to PostgREST.
const apiOrigin = env.supabaseUrl || window.location.origin

const USAGE_TRACK = 'usage_track'

/**
 * 使用紀錄 (Q163): a request the database refused or failed goes to the 系統監控 page, under the database's own code
 * (42501, 57014, PGRST301…) and with which table or function it was. A rule saying no to what the person asked counts
 * too: the page tells them what to do, and the 使用紀錄 shows where people get stuck (domain/monitor's errorKindOf names
 * those apart). Left out: the tracker's own call, and "no such row" (PGRST116: a page answers it).
 */
async function noteFailure(url: string, response: Response): Promise<void> {
  const target = url.split('/rest/v1/')[1]?.split('?')[0] ?? ''
  if (target === `rpc/${USAGE_TRACK}`) return
  let code = `http${response.status}`
  let message = `HTTP ${response.status}`
  try {
    const body = (await response.json()) as { code?: unknown; message?: unknown }
    if (typeof body.code === 'string' && body.code) code = body.code
    if (typeof body.message === 'string' && body.message) message = body.message
  } catch {
    // Not JSON (a gateway's error page): the status says what there is to say.
  }
  if (code === 'PGRST116') return
  reportError(code, `${target}: ${message}`)
}

const trackedFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (!response.ok) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    void noteFailure(url, response.clone()).catch(() => {})
  }
  return response
}

export const supabase = createClient(apiOrigin, env.supabaseAnonKey, {
  accessToken: freshCsaToken,
  global: { fetch: trackedFetch },
})

connectUsageTracker(
  async (event) => {
    await supabase.rpc(USAGE_TRACK, { p_kind: event.kind, p_page: event.page, p_code: event.code, p_message: event.message, p_app_version: env.commit || null })
  },
  () => sessionStore.load() !== null,
)
