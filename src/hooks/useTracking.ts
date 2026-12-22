import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchTracking, fetchTrackingTemplates, type TrackingRow, type TrackingTemplate } from '../api/tracking'
import type { TrackingData } from '../domain/tracking'
import { useContentText } from './useContentText'
import { useLaunchedCycles } from './useLaunch'

/**
 * One 年度's 追蹤總覽: its 自評表 and the 範本 they sit among. 停留天數 is counted by the database, so both are fetched
 * again when the page is revisited; the 範本 do not depend on the 年度, so switching 年度 does not fetch them again.
 */
export function useTracking(year: number | null) {
  const rows = useTrackingRows(year)
  const tContent = useContentText()
  const select = useCallback((list: TrackingTemplate[]) => list.map((x) => ({ ...x, zh_template_name: x.template_name, template_name: tContent(x.template_name) })), [tContent])
  const templates = useQuery({ queryKey: ['tracking-templates'], queryFn: fetchTrackingTemplates, select })
  const data: TrackingData | undefined = rows.data && templates.data ? { rows: rows.data, templates: templates.data } : undefined
  return { data, isPending: rows.isPending || templates.isPending, error: rows.error ?? templates.error }
}

/** The 範本, 廠區, 公司 and 關卡 names in the page's language; the 中文 範本 name stays beside, the columns go by it. */
function useTrackingRows(year: number | null) {
  const tContent = useContentText()
  const select = useCallback(
    (rows: TrackingRow[]) =>
      rows.map((r) => ({
        ...r,
        zh_template_name: r.template_name,
        template_name: tContent(r.template_name),
        plant_name: tContent(r.plant_name),
        company_name: tContent(r.company_name),
        // The 分流 unit goes with the 關卡 name, so stepLabel still finds the one in the other.
        current_step_name: tContent(r.current_step_name),
        current_step_branch_unit: r.current_step_branch_unit && tContent(r.current_step_branch_unit),
      })),
    [tContent],
  )
  return useQuery({
    queryKey: ['tracking', year],
    queryFn: () => fetchTracking(year!),
    enabled: year !== null,
    select,
  })
}

/**
 * The newest launched 年度's 追蹤總覽 rows, for 首頁's 各廠填單進度 (Q115): shares its queries with 追蹤總覽, which opens on
 * the same 年度. `year` is null while the 年度 load or when none has been launched.
 */
export function useLatestTracking(): { year: number | null; rows: TrackingRow[]; isPending: boolean; error: Error | null } {
  const cycles = useLaunchedCycles()
  const year = cycles.data?.[0]?.year ?? null
  const rows = useTrackingRows(year)
  return {
    year,
    rows: rows.data ?? [],
    isPending: cycles.isPending || (year !== null && rows.isPending),
    error: cycles.error ?? rows.error,
  }
}
