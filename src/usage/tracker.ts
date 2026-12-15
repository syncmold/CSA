// 使用紀錄 (Q163, #249): what the browser tells the database about how CSA is used: each page entered, the errors people
// meet, and that the tab is still open (同時在線). Nothing here may break or slow what the person is doing: every send is
// fire-and-forget and every failure is swallowed. Who it is and where from are the database's to read off the request.

export type UsageKind = 'page' | 'error' | 'beat'

export interface UsageEvent {
  kind: UsageKind
  /** The route pattern (/assessments/:id), never a query string. */
  page: string | null
  /** An error's kind: crash, chunk, export, or the database's own code (42501, 57014, PGRST301…). */
  code: string | null
  message: string | null
}

export interface TrackerDeps {
  send: (event: UsageEvent) => Promise<void>
  now: () => number
}

/**
 * The same error from one tab is sent once in this long: short enough that someone refused over and over still reaches
 * the 可疑活動 rule (10 in 5 minutes), long enough that a loop sends 6 a minute, not hundreds.
 */
export const SAME_ERROR_GAP_MS = 10_000
/** One tab sends at most this many errors in ERROR_WINDOW_MS; a loop of failures must not fill the table. */
export const MAX_ERRORS = 30
export const ERROR_WINDOW_MS = 10 * 60_000
/** A tab in front says it is still there this often; the database counts people per 5 minutes. */
export const BEAT_MS = 5 * 60_000
/** Coming back to the tab says so too, but not more often than this. */
export const BEAT_GAP_MS = 60_000
const MESSAGE_LIMIT = 300

/** What the browser says when a code-split file is gone after a deploy (Q135). */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Failed to load module script|Loading chunk/i
/** Chrome's notice about its own layout pass; not an error anyone meets. */
const NOISE = /^ResizeObserver loop/

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') return (error as { message: string }).message
  return String(error)
}

export const isChunkError = (error: unknown): boolean => CHUNK_ERROR.test(errorMessage(error))

/** The route's pattern (/assessments/:id): the path with each parameter's value put back to its name. */
export function routePattern(pathname: string, params: Readonly<Record<string, string | undefined>>): string {
  let pattern = pathname
  for (const [name, value] of Object.entries(params)) {
    if (!value) continue
    pattern = pattern.replace(`/${value}`, name === '*' ? '/*' : `/:${name}`)
  }
  return pattern
}

export interface Tracker {
  /** The page the person is on, as its pattern; `path` tells one 自評表 from the next. The same path again (a re-render) is not sent. */
  page(pattern: string, path?: string): void
  /** Nobody is signed in any more: the next page is sent even if it is the same one. */
  signedOut(): void
  error(code: string, message: string): void
  /**
   * Sends a 在線報到, unless one went out within BEAT_GAP_MS. Every 5-minute tick sends one whatever else was sent: the
   * database's slots follow the clock, and a tick skipped after a page event would leave a slot empty.
   */
  beat(): void
}

export function createTracker(deps: TrackerDeps): Tracker {
  let currentPage: string | null = null
  let currentPath: string | null = null
  let lastBeatAt = -Infinity
  const lastSeen = new Map<string, number>()
  let recentErrors: number[] = []

  const send = (event: UsageEvent) => {
    try {
      void deps.send(event).catch(() => {})
    } catch {
      // A sender that throws at once is swallowed like one that rejects.
    }
  }

  return {
    page(pattern, path = pattern) {
      if (path === currentPath) return
      currentPath = path
      currentPage = pattern
      send({ kind: 'page', page: pattern, code: null, message: null })
    },
    signedOut() {
      currentPage = null
      currentPath = null
    },
    error(code, message) {
      const text = message.trim().slice(0, MESSAGE_LIMIT)
      if (NOISE.test(text)) return
      const now = deps.now()
      const key = `${code}\n${text}`
      const seen = lastSeen.get(key)
      if (seen !== undefined && now - seen < SAME_ERROR_GAP_MS) return
      recentErrors = recentErrors.filter((at) => now - at < ERROR_WINDOW_MS)
      if (recentErrors.length >= MAX_ERRORS) return
      lastSeen.set(key, now)
      recentErrors.push(now)
      send({ kind: 'error', page: currentPage, code, message: text || null })
    },
    beat() {
      if (deps.now() - lastBeatAt < BEAT_GAP_MS) return
      lastBeatAt = deps.now()
      send({ kind: 'beat', page: null, code: null, message: null })
    },
  }
}

// The one tracker of this tab. It sends nothing until api/supabase.ts gives it a sender (which keeps this module free
// of the database client, so that client can report its own errors here), and nothing while nobody is signed in.
let sender: ((event: UsageEvent) => Promise<void>) | null = null
let signedIn: () => boolean = () => false

const tab = createTracker({
  send: (event) => (sender && signedIn() ? sender(event) : Promise.resolve()),
  now: () => Date.now(),
})

export function connectUsageTracker(send: (event: UsageEvent) => Promise<void>, isSignedIn: () => boolean): void {
  sender = send
  signedIn = isSignedIn
}

export const trackPage = (pattern: string, path: string) => tab.page(pattern, path)
export const trackBeat = () => tab.beat()
export const trackSignedOut = () => tab.signedOut()

/** An error someone met: `code` says what kind, the message is kept short. Never throws. */
export function reportError(code: string, error: unknown): void {
  try {
    tab.error(code, errorMessage(error))
  } catch {
    // Reporting must never become the error.
  }
}

/** PostgREST's errors are plain objects with a code; the database client has already reported them (api/supabase.ts). */
const fromDatabase = (error: unknown): boolean => !!error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'

/** A failed export or download (PDF, Excel), with which one. A file gone after a deploy is loadChunk's to report. */
export function reportExportError(what: string, error: unknown): void {
  if (fromDatabase(error) || isChunkError(error)) return
  reportError('export', `${what}: ${errorMessage(error)}`)
}

/** Uncaught errors and unhandled rejections of the whole tab. Called once, from main.tsx. */
export function watchWindowErrors(target: Pick<Window, 'addEventListener'> = window): void {
  target.addEventListener('error', (event) => {
    const e = event as ErrorEvent
    // A failed <img> or <script> load also arrives here, without a message: not a crash.
    if (!e.message) return
    reportError(isChunkError(e.message) ? 'chunk' : 'crash', e.error ?? e.message)
  })
  target.addEventListener('unhandledrejection', (event) => {
    const reason = (event as PromiseRejectionEvent).reason
    if (fromDatabase(reason)) return
    reportError(isChunkError(reason) ? 'chunk' : 'crash', reason)
  })
}
