import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchMyAssessments, fetchMyPastClosedCount } from '../api/myAssessments'
import type { MyAssessment } from '../api/myAssessmentsQuery'
import { useContentText } from './useContentText'

/** 首頁's lists, the 範本 and 關卡 names in the page's language (越南文 and 泰文 so far). */
export function useMyAssessments(empId: string | undefined) {
  const tContent = useContentText()
  const select = useCallback(
    (rows: MyAssessment[]) =>
      rows.map((r) => ({ ...r, template_name: tContent(r.template_name), current_step_name: r.current_step_name && tContent(r.current_step_name) })),
    [tContent],
  )
  return useQuery({
    queryKey: ['my-assessments', empId],
    queryFn: fetchMyAssessments,
    enabled: !!empId,
    select,
  })
}

/** 首頁's line under 我參與的: how many 往年已結案 are no longer listed there (Q124 (1)). */
export function useMyPastClosedCount(empId: string | undefined) {
  return useQuery({ queryKey: ['my-assessments', empId, 'past-closed'], queryFn: fetchMyPastClosedCount, enabled: !!empId })
}
