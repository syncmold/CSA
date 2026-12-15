import { useQuery } from '@tanstack/react-query'
import { fetchUsageAlerts, fetchUsageConcurrency, fetchUsageOverview } from '../api/usage'
import { switchesMail } from '../domain/access'
import { useMyAuditRole } from './useMyAuditRole'

/** The same pace as the Email 通知's status. */
const EVERY_MINUTE = 60_000

/** What the 使用紀錄 warns about (Q178 (3)), asked only for a 系統維護員: the page's alert and the menu's. */
export function useUsageAlerts() {
  const role = useMyAuditRole()
  return useQuery({ queryKey: ['usage-alerts'], queryFn: fetchUsageAlerts, enabled: switchesMail(role.data), staleTime: EVERY_MINUTE, refetchInterval: EVERY_MINUTE })
}

/** The 使用紀錄 tab's data (Q163). */
export function useUsageOverview() {
  const role = useMyAuditRole()
  return useQuery({ queryKey: ['usage-overview'], queryFn: fetchUsageOverview, enabled: switchesMail(role.data), refetchInterval: EVERY_MINUTE })
}

/** One day's 同時在線; today's keeps up, a past day's does not change. */
export function useUsageConcurrency(day: string | null, isToday: boolean) {
  const role = useMyAuditRole()
  return useQuery({
    queryKey: ['usage-concurrency', day],
    queryFn: () => fetchUsageConcurrency(day!),
    enabled: switchesMail(role.data) && day !== null,
    refetchInterval: isToday ? EVERY_MINUTE : false,
    staleTime: isToday ? 0 : Infinity,
  })
}
