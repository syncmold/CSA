import { useQuery } from '@tanstack/react-query'
import { fetchMyAssessments, fetchMyPastClosedCount } from '../api/myAssessments'
import type { MyAssessment } from '../api/myAssessmentsQuery'
import { useContentFields } from './useContentText'

/** 首頁's lists, the 範本, 廠區 and 關卡 names in the page's language (越南文 and 泰文 so far). */
export function useMyAssessments(empId: string | undefined) {
  const select = useContentFields<MyAssessment>('template_name', 'plant_name', 'current_step_name')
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
