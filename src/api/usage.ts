import { supabase } from './supabase'

/** One day of the last 30 (台北時間): how many people used CSA and how many errors they met. */
export interface UsageDay {
  day: string
  users: number
  errors: number
}

export interface UsagePage {
  /** The route pattern, e.g. /assessments/:id. */
  page: string
  views: number
  users: number
  errors: number
}

/** Today's errors of one kind, message and page, merged; `instances` are its latest 20. */
export interface UsageErrorGroup {
  /** crash, chunk, export, or the database's own code. */
  code: string
  message: string | null
  page: string | null
  n: number
  people: number
  last_at: string
  /** The commit of the front end that last met it. */
  app_version: string | null
  instances: { at: string; emp_id: string | null; name: string | null; user_agent: string | null }[]
}

export interface UsageLogin {
  at: string
  emp_id: string | null
  name: string | null
  ok: boolean
  /** The exchange's code when refused (not_authorized…); `deploy_probe` for the deploy command's own check (Q194). */
  reason: string | null
  renewal: boolean
  ip: string | null
  user_agent: string | null
}

export type SuspiciousRule = 'ip_failures' | 'refused' | 'denied' | 'night'
export type SuspiciousLevel = 'critical' | 'warning' | 'info'

/** Something the rules flagged in the last 7 days (Q163 (4)). */
export interface Suspicious {
  level: SuspiciousLevel
  rule: SuspiciousRule
  ip: string | null
  emp_id: string | null
  name: string | null
  n: number
  /** How many different 工號 the failures were for; those OMS could not name do not count. */
  people: number
  first_at: string
  last_at: string
}

/** Everything the 使用紀錄 tab shows but the day's 同時在線 curve (usage_overview). */
export interface UsageOverview {
  now: string
  /** 台北時間. */
  today: string
  online_now: number
  peak_today: { n: number; at: string } | null
  daily: UsageDay[]
  pages: UsagePage[]
  error_people_today: number
  errors_today: UsageErrorGroup[]
  login_failed_today: number
  /** The most failed sign-ins from one address today. */
  login_failed_top_ip: number
  logins_total_today: number
  /** Sign-ins and refusals of today, newest first, at most 500; successful renewals are left out. */
  logins_today: UsageLogin[]
  suspicious: Suspicious[]
}

/** How many people were there in one 5-minute slot. */
export interface ConcurrencyPoint {
  at: string
  n: number
}

/** What the 使用紀錄 warns about (usage_alerts). */
export interface UsageAlerts {
  /** Addresses with a burst of failed sign-ins in the last 24 hours. */
  critical: number
  error_surge: boolean
  errors_last_hour: number
}

/** Null for anyone but a 系統維護員. */
export async function fetchUsageOverview(): Promise<UsageOverview | null> {
  const { data, error } = await supabase.rpc('usage_overview')
  if (error) throw error
  // An object for a 系統維護員, null for anyone else.
  return data && typeof data === 'object' && !Array.isArray(data) ? (data as UsageOverview) : null
}

/** The slots of `day` (YYYY-MM-DD, 台北時間) somebody was there in; empty for anyone but a 系統維護員. */
export async function fetchUsageConcurrency(day: string): Promise<ConcurrencyPoint[]> {
  const { data, error } = await supabase.rpc('usage_concurrency', { p_day: day })
  if (error) throw error
  return (data ?? []) as ConcurrencyPoint[]
}

/** Null for anyone but a 系統維護員: the database gives them no row. */
export async function fetchUsageAlerts(): Promise<UsageAlerts | null> {
  const { data, error } = await supabase.rpc('usage_alerts')
  if (error) throw error
  return (data as UsageAlerts[])[0] ?? null
}
