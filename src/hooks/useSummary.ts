import { useQuery } from '@tanstack/react-query'
import { fetchMySummaries, fetchSummary, fetchSummaryChair, fetchSummaryOverview, issueSummary, setSummaryChair, signSummary } from '../api/summary'
import { useWrite } from './useWrite'

const OVERVIEW = 'summary-overview'
const DETAIL = 'summary'
const CHAIR = ['summary-chair']
const MY_SUMMARIES = 'my-summaries'

/** 自評彙整's list of a year (Q174); `year` null while the years load. */
export function useSummaryOverview(year: number | null) {
  return useQuery({ queryKey: [OVERVIEW, year], queryFn: () => fetchSummaryOverview(year!), enabled: year !== null })
}

export function useSummary(year: number, factoryCode: string) {
  return useQuery({ queryKey: [DETAIL, year, factoryCode], queryFn: () => fetchSummary(year, factoryCode), enabled: Number.isInteger(year) && !!factoryCode })
}

export function useSummaryChair() {
  return useQuery({ queryKey: CHAIR, queryFn: fetchSummaryChair })
}

/** The 彙整 issued to the signed-in employee (a 董事長); `staleTime` as useMyTasks. */
export function useMySummaries(empId: string | undefined, staleTime = 0) {
  return useQuery({ queryKey: [MY_SUMMARIES, empId], queryFn: fetchMySummaries, enabled: !!empId, staleTime })
}

export function useSummaryWrites() {
  const all = [[OVERVIEW], [DETAIL], CHAIR, [MY_SUMMARIES]]
  return {
    setChair: useWrite(setSummaryChair, all),
    issue: useWrite(issueSummary, all),
    sign: useWrite(signSummary, all),
  }
}
