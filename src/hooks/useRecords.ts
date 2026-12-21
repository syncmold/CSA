import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchAssessmentRecords, fetchRecordScope } from '../api/records'
import type { AssessmentRecord } from '../api/recordsQuery'
import { useContentText } from './useContentText'

/**
 * 自評表紀錄's rows: every 自評表 the signed-in employee can see (Q124 (2)); fetched afresh when the page is opened.
 * The 範本 names in the page's language (越南文 and 泰文 so far).
 */
export function useAssessmentRecords() {
  const tContent = useContentText()
  const select = useCallback((rows: AssessmentRecord[]) => rows.map((r) => ({ ...r, template_name: tContent(r.template_name) })), [tContent])
  return useQuery({ queryKey: ['assessment-records'], queryFn: fetchAssessmentRecords, select })
}

/** Which plants those cover, for the label beside the title; keyed under the role's key so 權限管理 refreshes it too. */
export function useRecordScope(empId: string | undefined) {
  return useQuery({ queryKey: ['my-audit-role', 'record-scope', empId], queryFn: fetchRecordScope, enabled: !!empId, staleTime: 5 * 60_000 })
}
