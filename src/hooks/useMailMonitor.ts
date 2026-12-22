import { useQuery } from '@tanstack/react-query'
import { fetchMailHealth, fetchMailLog, resendMail, type MailLogRow } from '../api/mailMonitor'
import { switchesMail } from '../domain/access'
import { useContentFields } from './useContentText'
import { useMyAuditRole } from './useMyAuditRole'
import { useWrite } from './useWrite'

const HEALTH = ['mail-health']
const LOG = ['mail-log']
/** The mailer runs every minute; the page and the menu's warning follow at the same pace. */
const EVERY_MINUTE = 60_000

/** How the Email 通知 are doing (Q176), asked only for a 系統維護員: the page's status and the menu's warning. */
export function useMailHealth() {
  const role = useMyAuditRole()
  return useQuery({ queryKey: HEALTH, queryFn: fetchMailHealth, enabled: switchesMail(role.data), staleTime: EVERY_MINUTE, refetchInterval: EVERY_MINUTE })
}

/** The 寄送紀錄 of the last `days` days (null: all). */
export function useMailLog(days: number | null) {
  const role = useMyAuditRole()
  const select = useContentFields<MailLogRow>('plant_name', 'template_name', 'step_name')
  return useQuery({ queryKey: [...LOG, days], queryFn: () => fetchMailLog(days), enabled: switchesMail(role.data), refetchInterval: EVERY_MINUTE, select })
}

export function useResendMail() {
  return useWrite(resendMail, [LOG, HEALTH])
}
