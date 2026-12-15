import { describe, expect, it } from 'vitest'
import { BEAT_GAP_MS, BEAT_MS, createTracker, ERROR_WINDOW_MS, errorMessage, isChunkError, MAX_ERRORS, routePattern, SAME_ERROR_GAP_MS, type UsageEvent } from './tracker'

function tracker() {
  const sent: UsageEvent[] = []
  let now = 1_000_000
  const t = createTracker({ send: async (event) => void sent.push(event), now: () => now })
  return { t, sent, advance: (ms: number) => (now += ms) }
}

describe('usage tracker', () => {
  it('sends a page once, and again only when the page changes', () => {
    const { t, sent } = tracker()
    t.page('/records')
    t.page('/records')
    t.page('/assessments/:id')
    expect(sent.map((e) => [e.kind, e.page])).toEqual([['page', '/records'], ['page', '/assessments/:id']])
  })

  it('counts another 自評表 as a visit, though only the pattern is sent', () => {
    const { t, sent } = tracker()
    t.page('/assessments/:id', '/assessments/a')
    t.page('/assessments/:id', '/assessments/a')
    t.page('/assessments/:id', '/assessments/b')
    expect(sent.map((e) => e.page)).toEqual(['/assessments/:id', '/assessments/:id'])
  })

  it('sends the same page again for the next person to sign in on the tab', () => {
    const { t, sent } = tracker()
    t.page('/')
    t.signedOut()
    t.page('/')
    expect(sent).toHaveLength(2)
  })

  it('sends an error with the page it happened on, and the same one only once a minute', () => {
    const { t, sent, advance } = tracker()
    t.page('/records')
    t.error('42501', 'denied')
    t.error('42501', 'denied')
    t.error('57014', 'timeout')
    advance(SAME_ERROR_GAP_MS)
    t.error('42501', 'denied')
    expect(sent.filter((e) => e.kind === 'error').map((e) => [e.page, e.code, e.message])).toEqual([
      ['/records', '42501', 'denied'],
      ['/records', '57014', 'timeout'],
      ['/records', '42501', 'denied'],
    ])
  })

  it('stops after too many errors in ten minutes, and starts again later', () => {
    const { t, sent, advance } = tracker()
    for (let i = 0; i < MAX_ERRORS + 5; i++) t.error('crash', `error ${i}`)
    expect(sent).toHaveLength(MAX_ERRORS)
    advance(ERROR_WINDOW_MS)
    t.error('crash', 'later')
    expect(sent).toHaveLength(MAX_ERRORS + 1)
  })

  it('cuts a long message short and drops the browser\'s own layout notice', () => {
    const { t, sent } = tracker()
    t.error('crash', 'x'.repeat(1000))
    t.error('crash', 'ResizeObserver loop completed with undelivered notifications.')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.message).toHaveLength(300)
  })

  it('beats on every tick whatever else was sent, but not twice within a minute', () => {
    const { t, sent, advance } = tracker()
    t.beat()
    t.beat()
    advance(BEAT_GAP_MS - 1)
    t.beat()
    advance(1)
    t.page('/records')
    t.beat()
    advance(BEAT_MS)
    t.beat()
    expect(sent.map((e) => e.kind)).toEqual(['beat', 'page', 'beat', 'beat'])
  })

  it('never throws when sending fails', () => {
    const rejecting = createTracker({ send: () => Promise.reject(new Error('offline')), now: () => 0 })
    expect(() => rejecting.page('/records')).not.toThrow()
    const throwing = createTracker({
      send: () => {
        throw new Error('no client')
      },
      now: () => 0,
    })
    expect(() => throwing.error('crash', 'boom')).not.toThrow()
  })
})

describe('routePattern', () => {
  it('puts each parameter back to its name, so no id reaches the 使用紀錄', () => {
    expect(routePattern('/assessments/9f1c-22', { id: '9f1c-22' })).toBe('/assessments/:id')
    expect(routePattern('/admin/summary/2025/SY', { year: '2025', plant: 'SY' })).toBe('/admin/summary/:year/:plant')
    expect(routePattern('/admin/templates/a/b', { '*': 'a/b' })).toBe('/admin/templates/*')
    expect(routePattern('/records', {})).toBe('/records')
  })
})

describe('error helpers', () => {
  it('reads a message off whatever was thrown', () => {
    expect(errorMessage(new Error('a'))).toBe('a')
    expect(errorMessage('b')).toBe('b')
    expect(errorMessage({ code: '42501', message: 'c' })).toBe('c')
    expect(errorMessage(undefined)).toBe('undefined')
  })

  it('knows a code-split file that is gone after a deploy', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/pdf-1.js'))).toBe(true)
    expect(isChunkError(new Error('Importing a module script failed.'))).toBe(true)
    expect(isChunkError(new Error('Cannot read properties of undefined'))).toBe(false)
  })
})
