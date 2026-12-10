import { check } from './result'
import { supabase } from './supabase'

/** How the Email 通知 are doing (Q176), as the database sees it (mail_health_state). */
export interface MailHealth {
  /** The 部門信箱 has been authorized once: before that nothing is queued or sent (Q168 (6)). */
  launched: boolean
  auth_ok: boolean
  /** Since when the authorization does not work; null while it does. */
  auth_failed_at: string | null
  /** When the mailer last finished a run; null if it never has. */
  ran_at: string | null
  /** No run for over 10 minutes (it runs every minute). */
  stalled: boolean
  /** The 用戶端密碼's last day, from the deployment's settings; null if they do not say. */
  secret_expires_on: string | null
  secret_days_left: number | null
  /** Mails that failed while their signer is still waited for. */
  failed: number
  pending: number
}

export type MailLogKind = 'turn' | 'returned' | 'reminder' | 'deadline' | 'test'
/** What a mail is about: a 自評表's 關卡, a 自評彙整, a 範本版本's 核定, or nothing (a 測試信). */
export type MailLogFlow = 'assessment' | 'summary' | 'template' | 'test'
export type MailLogStatus = 'pending' | 'sent' | 'failed' | 'skipped'
/** Why a mail failed, was not sent or still waits; a code, never the mail server's own words. */
export type MailLogReason = 'no_email' | 'no_test_address' | 'unknown_kind' | 'rejected' | 'switched_off' | 'handled' | 'retrying'

/** One mail of the 寄送紀錄. The recipient by 工號 and name only: CSA keeps no Email (Q168 (3)). */
export interface MailLogRow {
  id: string
  /** When it was queued. */
  at: string
  kind: MailLogKind
  flow: MailLogFlow
  recipient_emp_id: string
  recipient_name: string | null
  year: number | null
  factory_code: string | null
  plant_name: string | null
  /** The 自評彙整 of 全廠區. */
  all_plants: boolean
  template_code: string | null
  template_name: string | null
  version_no: number | null
  step_name: string | null
  status: MailLogStatus
  reason: MailLogReason | null
  /** Failed, still waited for and not replaced by a newer mail: 重寄 puts it back in the queue. */
  can_resend: boolean
}

/** Null for anyone but a 系統維護員: the database gives them no row. */
export async function fetchMailHealth(): Promise<MailHealth | null> {
  const { data, error } = await supabase.rpc('mail_health_state')
  if (error) throw error
  return (data as MailHealth[])[0] ?? null
}

/** The mails queued in the last `days` days (null: all of them), newest first; empty for anyone but a 系統維護員. */
export async function fetchMailLog(days: number | null): Promise<MailLogRow[]> {
  const { data, error } = await supabase.rpc('mail_log', { p_days: days })
  if (error) throw error
  return (data ?? []) as MailLogRow[]
}

export function resendMail(id: string): Promise<void> {
  return check(supabase.rpc('mail_resend', { p_id: id }))
}
