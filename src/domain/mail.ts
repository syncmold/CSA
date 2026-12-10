// 呈現用純函式 (技術選型 §5): what the Email 通知 page and the menu say about the mails (Q176).
import type { TFunction } from 'i18next'
import type { MailHealth, MailLogKind, MailLogRow, MailLogStatus } from '../api/mailMonitor'
import { errorText } from './errors'
import { plantCodeName } from './plantChoice'

/** From this many days before the 用戶端密碼 expires the page warns (as the deployment's own check). */
export const SECRET_WARN_DAYS = 60
/** The 寄送紀錄 draws this many rows at most; the counts still cover them all. */
export const MAIL_LOG_SHOWN = 500

/**
 * The one thing wrong with the mails, the worst first: nothing goes out (授權失效, 寄信程式停擺), some did not arrive
 * (失敗), or it will stop soon (密碼到期). Null while all is well, and before the 部門信箱 was ever authorized.
 */
export type MailAlert =
  | { kind: 'auth' | 'stalled'; pending: number }
  | { kind: 'failed'; failed: number }
  /** `days` left until the 用戶端密碼 expires; negative once it has. */
  | { kind: 'secret'; days: number }

export function mailAlert(health: MailHealth | null | undefined): MailAlert | null {
  if (!health?.launched) return null
  if (!health.auth_ok) return { kind: 'auth', pending: health.pending }
  if (health.stalled) return { kind: 'stalled', pending: health.pending }
  if (health.failed > 0) return { kind: 'failed', failed: health.failed }
  if (health.secret_days_left !== null && health.secret_days_left <= SECRET_WARN_DAYS) return { kind: 'secret', days: health.secret_days_left }
  return null
}

/** Whether the alert means mails are not arriving (red) rather than a reminder to act in time (orange). */
export const alertIsUrgent = (alert: MailAlert): boolean => alert.kind !== 'secret' || alert.days < 0

/**
 * What the menu's Email 通知 entry says beside its name, so a 系統維護員 sees it from any page: the alert, else 「已關閉」
 * while the mails are switched off (Q173), else nothing.
 */
export type MailNavFlag = { kind: 'problem' } | { kind: 'failed'; count: number } | { kind: 'secret'; urgent: boolean } | { kind: 'off' }

export function mailNavFlag(health: MailHealth | null | undefined, enabled: boolean | undefined): MailNavFlag | null {
  const alert = mailAlert(health)
  if (alert?.kind === 'auth' || alert?.kind === 'stalled') return { kind: 'problem' }
  if (alert?.kind === 'failed') return { kind: 'failed', count: alert.failed }
  if (alert?.kind === 'secret') return { kind: 'secret', urgent: alertIsUrgent(alert) }
  return enabled === false ? { kind: 'off' } : null
}

/** Mails are not arriving (red) rather than something to see to in time (orange). */
export const flagIsUrgent = (flag: MailNavFlag): boolean => flag.kind === 'problem' || flag.kind === 'failed' || (flag.kind === 'secret' && flag.urgent)

export function mailFlagText(t: TFunction, flag: MailNavFlag): string {
  if (flag.kind === 'off') return t('mail:off')
  return flag.kind === 'failed' ? t('mail:flag.failed', { count: flag.count }) : t(`mail:flag.${flag.kind}`)
}

/** What a mail is about, as the pages name it: the 自評表, the 自評彙整 or the 範本版本; nothing for a 測試信. */
export function mailFormText(t: TFunction, r: MailLogRow): string {
  const plant = r.all_plants ? t('mail:log.form.allPlants') : plantCodeName(r.factory_code ?? '', r.plant_name ?? '')
  const template = [r.template_code, r.template_name].filter(Boolean).join(' ')
  if (r.flow === 'assessment') return t('mail:log.form.assessment', { year: r.year, plant, template })
  if (r.flow === 'summary') return t('mail:log.form.summary', { year: r.year, plant })
  if (r.flow === 'template') return t('mail:log.form.template', { template, no: r.version_no })
  return ''
}

/** Why 重寄 was refused, from the database's hint (mail_resend). */
export function mailResendError(t: TFunction, error: unknown): string {
  const hint = typeof error === 'object' && error && 'hint' in error ? String(error.hint) : ''
  if (hint === 'switched_off') return t('mail:log.resendOff')
  if (hint === 'not_resendable') return t('mail:log.resendGone')
  return errorText(error)
}

/** Whole minutes since the mailer last ran, for 「已 25 分鐘沒有執行」. */
export function minutesSince(at: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 60_000))
}

/** The 寄送紀錄's tabs: 失敗 first after 全部, as the one that needs someone. */
export const MAIL_LOG_TABS = ['all', 'failed', 'pending', 'sent', 'skipped'] as const
export type MailLogTab = (typeof MAIL_LOG_TABS)[number]
export const MAIL_LOG_KINDS: readonly MailLogKind[] = ['turn', 'returned', 'reminder', 'deadline', 'test']

export interface MailLogFilter {
  kind: MailLogKind | null
  /** Matches the recipient's name or 工號, the 廠區, the 範本 and the 年度. */
  query: string
}
export const NO_MAIL_LOG_FILTER: MailLogFilter = { kind: null, query: '' }

const searchText = (r: MailLogRow) =>
  [r.recipient_name, r.recipient_emp_id, r.year, r.factory_code, r.plant_name, r.template_code, r.template_name].filter((v) => v !== null).join(' ').toLowerCase()

export function filterMailLog(rows: MailLogRow[], filter: MailLogFilter): MailLogRow[] {
  const query = filter.query.trim().toLowerCase()
  return rows.filter((r) => (!filter.kind || r.kind === filter.kind) && (!query || searchText(r).includes(query)))
}

export function mailLogCounts(rows: MailLogRow[]): Record<MailLogTab, number> {
  const counts: Record<MailLogTab, number> = { all: rows.length, failed: 0, pending: 0, sent: 0, skipped: 0 }
  for (const r of rows) counts[r.status]++
  return counts
}

export const withMailStatus = (rows: MailLogRow[], tab: MailLogTab): MailLogRow[] => (tab === 'all' ? rows : rows.filter((r) => r.status === (tab satisfies MailLogStatus)))
