import { useQuery } from '@tanstack/react-query'
import { fetchMailSwitch, setMailSwitch } from '../api/mailSwitch'
import { switchesMail } from '../domain/access'
import { useMyAuditRole } from './useMyAuditRole'
import { useWrite } from './useWrite'

const KEY = ['mail-switch']

/** The switch of the automatic Email 通知 (Q173), asked only for a 系統維護員: the page and the menu's 「已關閉」. */
export function useMailSwitch() {
  const role = useMyAuditRole()
  return useQuery({ queryKey: KEY, queryFn: fetchMailSwitch, enabled: switchesMail(role.data) })
}

export function useSetMailSwitch() {
  return useWrite(setMailSwitch, [KEY])
}
