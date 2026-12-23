// 系統監控 (Q178): what the page's one alert and the menu say, across the Email 通知 and the 使用紀錄, and how the
// 使用紀錄 reads what the database kept (error kinds, the day's 同時在線 curve, chart scales).
import type { ConcurrencyPoint, UsageAlerts, UsageErrorGroup, UsageLogin } from '../api/usage'
import type { Ink } from '../theme'
import { alertIsUrgent, flagIsUrgent, type MailAlert, type MailNavFlag } from './mail'

/** The tab a link or the alert opens. */
export const MONITOR_TABS = ['usage', 'mail'] as const
export type MonitorTab = (typeof MONITOR_TABS)[number]
export const monitorTabOf = (value: string | null): MonitorTab => (value === 'mail' ? 'mail' : 'usage')

export type UsageAlert = { kind: 'suspicious'; count: number } | { kind: 'surge'; count: number }

export function usageAlert(alerts: UsageAlerts | null | undefined): UsageAlert | null {
  if (!alerts) return null
  if (alerts.critical > 0) return { kind: 'suspicious', count: alerts.critical }
  if (alerts.error_surge) return { kind: 'surge', count: alerts.errors_last_hour }
  return null
}

export type MonitorAlert = { source: 'mail'; alert: MailAlert } | { source: 'usage'; alert: UsageAlert }

/**
 * The most serious thing of both tabs, one at a time (Q178 (3)): 授權失效 → 寄信程式停擺 → 嚴重的可疑活動 → 有信寄失敗 →
 * 錯誤暴增 → 授權密碼快到期／已到期.
 */
const RANK = { auth: 0, stalled: 1, suspicious: 2, failed: 3, surge: 4, secret: 5 } as const

export function monitorAlert(mail: MailAlert | null, alerts: UsageAlerts | null | undefined): MonitorAlert | null {
  const usage = usageAlert(alerts)
  if (!mail) return usage ? { source: 'usage', alert: usage } : null
  if (!usage || RANK[mail.kind] < RANK[usage.kind]) return { source: 'mail', alert: mail }
  return { source: 'usage', alert: usage }
}

/** What the menu's 系統監控 entry says beside its name: the mails' flag (Q176 (7)) or the 使用紀錄's, in the same order. */
export type MonitorNavFlag = MailNavFlag | { kind: 'suspicious' } | { kind: 'surge' }

const FLAG_RANK = { problem: 0, suspicious: 2, failed: 3, surge: 4, secret: 5, off: 6 } as const

export function monitorNavFlag(mail: MailNavFlag | null, alerts: UsageAlerts | null | undefined): MonitorNavFlag | null {
  const usage = usageAlert(alerts)
  if (!mail) return usage ? { kind: usage.kind } : null
  if (!usage || FLAG_RANK[mail.kind] < FLAG_RANK[usage.kind]) return mail
  return { kind: usage.kind }
}

/** Red for what is wrong now, orange for what to see to in time. */
export const monitorFlagIsUrgent = (flag: MonitorNavFlag): boolean =>
  flag.kind === 'suspicious' || flag.kind === 'surge' || flagIsUrgent(flag)

export const monitorAlertIsUrgent = (alert: MonitorAlert): boolean => alert.source === 'usage' || alertIsUrgent(alert.alert)

/** How an error's code reads on the page: a kind someone can act on, and how bad it is. */
export type ErrorKind = 'crash' | 'chunk' | 'export' | 'denied' | 'rule' | 'timeout' | 'session' | 'server' | 'network' | 'database'

/** The codes the database's rules raise when they say no to what someone asked (besides 42501): not a fault of the system. */
const RULE_CODES = new Set(['P0001', 'P0002', '23514', '23503', '23505', '22023', '22004', '22007', '40001'])

export function errorKindOf(e: Pick<UsageErrorGroup, 'code' | 'message'>): ErrorKind {
  const code = e.code
  if (code === 'crash' || code === 'chunk' || code === 'export') return code
  if (code === '42501') return 'denied'
  if (RULE_CODES.has(code)) return 'rule'
  if (code === '57014') return 'timeout'
  if (code === 'PGRST301' || code === 'PGRST303' || code === 'http401' || /JWT expired/i.test(e.message ?? '')) return 'session'
  if (/^http5\d\d$/.test(code)) return 'server'
  if (/^http\d+$/.test(code)) return 'network'
  return 'database'
}

export const ERROR_KIND_INK: Record<ErrorKind, Ink> = {
  crash: 'red', chunk: 'red', timeout: 'red', server: 'red',
  export: 'orange', denied: 'orange', rule: 'grey', session: 'orange', network: 'orange', database: 'orange',
}

/** The 同時在線 chart covers 07:00–19:00 台北時間, a point every 5 minutes. */
export const CURVE_FROM = 7 * 60
export const CURVE_TO = 19 * 60
export const CURVE_STEP = 5
const TAIPEI_OFFSET_MIN = 8 * 60

/** Minutes into the 台北 day of an instant (台北 has no summer time). */
export function taipeiMinutes(at: string | Date): number {
  const d = typeof at === 'string' ? new Date(at) : at
  return (d.getUTCHours() * 60 + d.getUTCMinutes() + TAIPEI_OFFSET_MIN) % (24 * 60)
}

export const clockOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export interface CurvePoint {
  /** Minutes into the day. */
  t: number
  n: number
}

/**
 * The day's curve from the slots somebody was there in: every 5 minutes from 07:00 to 19:00, 0 where nobody was. Today's
 * stops at the slot `now` is in, so the line does not drop to 0 for hours that have not come.
 */
export function concurrencyCurve(points: readonly ConcurrencyPoint[], nowMinutes: number | null): CurvePoint[] {
  const bySlot = new Map(points.map((p) => [taipeiMinutes(p.at), p.n]))
  const end = nowMinutes === null ? CURVE_TO : Math.min(CURVE_TO, Math.floor(nowMinutes / CURVE_STEP) * CURVE_STEP)
  const curve: CurvePoint[] = []
  for (let t = CURVE_FROM; t <= end; t += CURVE_STEP) curve.push({ t, n: bySlot.get(t) ?? 0 })
  return curve
}

/** The highest point, the earliest of equals; null for an empty or all-zero curve. */
export function curvePeak(curve: readonly CurvePoint[]): CurvePoint | null {
  let peak: CurvePoint | null = null
  for (const p of curve) if (p.n > 0 && (!peak || p.n > peak.n)) peak = p
  return peak
}

/** A round top for a chart's scale: at least 4, so the four gridlines are whole numbers. */
export function niceMax(value: number): number {
  for (const step of [4, 8, 12, 20, 40, 60, 80, 100, 200, 400]) if (value <= step) return step
  return Math.ceil(value / 200) * 200
}

/** A route pattern's name under monitor:pages.name; a pattern not here (an old redirect) shows as it is. */
export const PAGE_NAMES: Readonly<Record<string, string>> = {
  '/': 'home',
  '/assessments/:id': 'assessment',
  '/records': 'records',
  '/admin/template-mgmt': 'tplmgmt',
  '/admin/template-mgmt/:id': 'tplVersion',
  '/admin/signoff-settings': 'signoff',
  '/admin/launch': 'launch',
  '/admin/summary': 'summary',
  '/admin/summary/:year/:plant': 'summaryDetail',
  '/admin/tracking': 'tracking',
  '/admin/access': 'access',
  '/admin/monitor': 'monitor',
}

/** A browser and system someone can recognise out of a User-Agent: 「Edge・Windows」. The raw one stays in the tooltip. */
export function browserOf(userAgent: string | null): string {
  if (!userAgent) return ''
  const browser = /Edg\//.test(userAgent) ? 'Edge'
    : /Firefox\//.test(userAgent) ? 'Firefox'
    : /Chrome\//.test(userAgent) ? 'Chrome'
    : /Safari\//.test(userAgent) ? 'Safari'
    : null
  const system = /Windows/.test(userAgent) ? 'Windows'
    : /Android/.test(userAgent) ? 'Android'
    : /iPhone|iPad/.test(userAgent) ? 'iOS'
    : /Mac OS X/.test(userAgent) ? 'macOS'
    : /Linux/.test(userAgent) ? 'Linux'
    : null
  return [browser, system].filter(Boolean).join('・') || userAgent.slice(0, 40)
}

/** The day before or after a YYYY-MM-DD. */
export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

export const weekdayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay()

/** The deploy command's own check of the exchange (Q194): listed in the 登入紀錄, but nobody signing in. */
export const isDeployProbe = (login: Pick<UsageLogin, 'reason'>): boolean => login.reason === 'deploy_probe'

/** A sign-in someone tried and did not get: what 只看失敗 shows. */
export const isFailedLogin = (login: Pick<UsageLogin, 'ok' | 'reason'>): boolean => !login.ok && !isDeployProbe(login)
