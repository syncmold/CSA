import { describe, expect, it } from 'vitest'
import { browserOf, clockOf, concurrencyCurve, curvePeak, errorKindOf, isDeployProbe, isFailedLogin, monitorAlert, monitorNavFlag, monitorTabOf, niceMax, shiftDay, taipeiMinutes, weekdayOf } from './monitor'

const QUIET = { critical: 0, error_surge: false, errors_last_hour: 0 }

describe('monitorAlert', () => {
  it('says the most serious thing of both tabs, one at a time (Q178 (3))', () => {
    const suspicious = { critical: 2, error_surge: true, errors_last_hour: 30 }
    const surge = { critical: 0, error_surge: true, errors_last_hour: 30 }
    expect(monitorAlert(null, QUIET)).toBeNull()
    expect(monitorAlert(null, null)).toBeNull()
    expect(monitorAlert({ kind: 'auth', pending: 1 }, suspicious)).toEqual({ source: 'mail', alert: { kind: 'auth', pending: 1 } })
    expect(monitorAlert({ kind: 'stalled', pending: 0 }, suspicious)).toMatchObject({ source: 'mail' })
    expect(monitorAlert({ kind: 'failed', failed: 3 }, suspicious)).toEqual({ source: 'usage', alert: { kind: 'suspicious', count: 2 } })
    expect(monitorAlert({ kind: 'failed', failed: 3 }, surge)).toMatchObject({ source: 'mail' })
    expect(monitorAlert({ kind: 'secret', days: 10 }, surge)).toEqual({ source: 'usage', alert: { kind: 'surge', count: 30 } })
    expect(monitorAlert({ kind: 'secret', days: 10 }, QUIET)).toMatchObject({ source: 'mail' })
  })
})

describe('monitorNavFlag', () => {
  it('follows the same order beside the menu entry, with 已關閉 last', () => {
    const suspicious = { critical: 1, error_surge: false, errors_last_hour: 0 }
    const surge = { critical: 0, error_surge: true, errors_last_hour: 25 }
    expect(monitorNavFlag(null, QUIET)).toBeNull()
    expect(monitorNavFlag({ kind: 'off' }, QUIET)).toEqual({ kind: 'off' })
    expect(monitorNavFlag({ kind: 'off' }, surge)).toEqual({ kind: 'surge' })
    expect(monitorNavFlag({ kind: 'problem' }, suspicious)).toEqual({ kind: 'problem' })
    expect(monitorNavFlag({ kind: 'failed', count: 2 }, suspicious)).toEqual({ kind: 'suspicious' })
    expect(monitorNavFlag({ kind: 'failed', count: 2 }, surge)).toEqual({ kind: 'failed', count: 2 })
    expect(monitorNavFlag({ kind: 'secret', urgent: false }, surge)).toEqual({ kind: 'surge' })
  })
})

describe('使用紀錄 helpers', () => {
  it('opens the 使用紀錄 tab unless the link asks for the mails', () => {
    expect(monitorTabOf(null)).toBe('usage')
    expect(monitorTabOf('mail')).toBe('mail')
    expect(monitorTabOf('nonsense')).toBe('usage')
  })

  it('reads an error code as a kind', () => {
    expect(errorKindOf({ code: 'crash', message: 'x' })).toBe('crash')
    expect(errorKindOf({ code: '42501', message: 'x' })).toBe('denied')
    expect(errorKindOf({ code: '57014', message: 'x' })).toBe('timeout')
    expect(errorKindOf({ code: 'PGRST301', message: 'x' })).toBe('session')
    expect(errorKindOf({ code: 'http401', message: 'answer: JWT expired' })).toBe('session')
    expect(errorKindOf({ code: 'http502', message: 'x' })).toBe('server')
    expect(errorKindOf({ code: '23514', message: 'x' })).toBe('rule')
    expect(errorKindOf({ code: '42P01', message: 'x' })).toBe('database')
  })

  it('tells the 台北 time of day of an instant', () => {
    expect(taipeiMinutes('2026-12-14T02:35:00Z')).toBe(10 * 60 + 35)
    expect(taipeiMinutes('2026-12-14T17:00:00Z')).toBe(60)
    expect(clockOf(10 * 60 + 5)).toBe('10:05')
  })

  it('draws a day from 07:00 to 19:00 with 0 where nobody was, and today only up to now', () => {
    const points = [{ at: '2026-12-14T02:35:00Z', n: 3 }, { at: '2026-12-13T20:00:00Z', n: 9 }]
    const past = concurrencyCurve(points, null)
    expect(past).toHaveLength(145)
    expect(past[0]).toEqual({ t: 420, n: 0 })
    expect(past.find((p) => p.t === 635)).toEqual({ t: 635, n: 3 })
    // 04:00 is outside the chart.
    expect(past.some((p) => p.n === 9)).toBe(false)
    const today = concurrencyCurve(points, 10 * 60 + 38)
    expect(today.at(-1)).toEqual({ t: 635, n: 3 })
    expect(concurrencyCurve(points, 6 * 60)).toEqual([])
    expect(curvePeak(past)).toEqual({ t: 635, n: 3 })
    expect(curvePeak(concurrencyCurve([], null))).toBeNull()
  })

  it('rounds a chart scale up', () => {
    expect(niceMax(0)).toBe(4)
    expect(niceMax(19)).toBe(20)
    expect(niceMax(45)).toBe(60)
    expect(niceMax(450)).toBe(600)
  })

  it('names a browser out of a User-Agent', () => {
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge・Windows')
    expect(browserOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15')).toBe('Safari・macOS')
    expect(browserOf('curl/8.4.0')).toBe('curl/8.4.0')
    expect(browserOf(null)).toBe('')
  })

  it('steps a day across a month and knows its weekday', () => {
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(weekdayOf('2026-12-14')).toBe(1)
  })
})

describe('isFailedLogin', () => {
  it("counts a refused sign-in, not a success nor the deploy command's own check (Q194)", () => {
    expect(isFailedLogin({ ok: false, reason: 'oms_token_invalid' })).toBe(true)
    expect(isFailedLogin({ ok: false, reason: 'exchange_failed' })).toBe(true)
    expect(isFailedLogin({ ok: true, reason: null })).toBe(false)
    expect(isFailedLogin({ ok: false, reason: 'deploy_probe' })).toBe(false)
    expect(isDeployProbe({ reason: 'deploy_probe' })).toBe(true)
    expect(isDeployProbe({ reason: 'oms_token_invalid' })).toBe(false)
  })
})
