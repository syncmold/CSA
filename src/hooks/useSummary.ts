import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchMySummaries, fetchSummary, fetchSummaryChair, fetchSummaryOverview, issueSummary, setSummaryChair, signSummary } from '../api/summary'
import type { MySummary, SummaryDetail, SummaryOverviewRow } from '../api/summaryModel'
import { useContentFields, useContentText } from './useContentText'
import { useWrite } from './useWrite'

const OVERVIEW = 'summary-overview'
const DETAIL = 'summary'
const CHAIR = ['summary-chair']
const MY_SUMMARIES = 'my-summaries'

/** 自評彙整's list of a year (Q174); `year` null while the years load. */
export function useSummaryOverview(year: number | null) {
  const select = useContentFields<SummaryOverviewRow>('plant_name')
  return useQuery({ queryKey: [OVERVIEW, year], queryFn: () => fetchSummaryOverview(year!), enabled: year !== null, select })
}

export function useSummary(year: number, factoryCode: string) {
  const tContent = useContentText()
  const select = useCallback((d: SummaryDetail | null) => d && translateSummary(d, tContent), [tContent])
  return useQuery({ queryKey: [DETAIL, year, factoryCode], queryFn: () => fetchSummary(year, factoryCode), enabled: Number.isInteger(year) && !!factoryCode, select })
}

/** One 彙整 with its 廠區, 公司, 範本 and 自評單位 names in the page's language. The PDF reads its own, in 中文 (Q20). */
function translateSummary(d: SummaryDetail, tContent: (text: string) => string): SummaryDetail {
  return {
    ...d,
    plant: { ...d.plant, name: tContent(d.plant.name) },
    company: { ...d.company, name: tContent(d.company.name) },
    forms: d.forms.map((f) => ({ ...f, name: tContent(f.name), units: f.units.map((u) => ({ ...u, unit: tContent(u.unit) })) })),
    plants: d.plants.map((p) => ({ ...p, plant_name: tContent(p.plant_name) })),
  }
}

export function useSummaryChair() {
  return useQuery({ queryKey: CHAIR, queryFn: fetchSummaryChair })
}

/** The 彙整 issued to the signed-in employee (a 董事長); `staleTime` as useMyTasks. */
export function useMySummaries(empId: string | undefined, staleTime = 0) {
  const select = useContentFields<MySummary>('plant_name')
  return useQuery({ queryKey: [MY_SUMMARIES, empId], queryFn: fetchMySummaries, enabled: !!empId, staleTime, select })
}

export function useSummaryWrites() {
  const all = [[OVERVIEW], [DETAIL], CHAIR, [MY_SUMMARIES]]
  return {
    setChair: useWrite(setSummaryChair, all),
    issue: useWrite(issueSummary, all),
    sign: useWrite(signSummary, all),
  }
}
