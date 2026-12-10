import { check } from './result'
import { supabase } from './supabase'

/** The switch of the automatic Email 通知 (Q173) and who last changed it; null until someone has. */
export interface MailSwitch {
  enabled: boolean
  changed_by_emp_id: string | null
  changed_by_name: string | null
  changed_at: string | null
}

/** Null for anyone but a 系統維護員: the database gives them no row. */
export async function fetchMailSwitch(): Promise<MailSwitch | null> {
  const { data, error } = await supabase.rpc('mail_switch_state')
  if (error) throw error
  return (data as MailSwitch[])[0] ?? null
}

export function setMailSwitch(enabled: boolean): Promise<void> {
  return check(supabase.rpc('set_mail_switch', { p_enabled: enabled }))
}
