// 自評彙整 (Q174): every read and write goes through the database's summary_* functions; the tables are closed.
// Who gets what is decided there (ADR-0001): 稽核主管 and 系統維護員 see every plant, the 董事長 only what was issued to him.
import { check } from './result'
import { supabase } from './supabase'
import type { MySummary, SummaryConclusion, SummaryDetail, SummaryOverviewRow, SummaryPerson } from './summaryModel'

export type * from './summaryModel'

export async function fetchSummaryOverview(year: number): Promise<SummaryOverviewRow[]> {
  const { data, error } = await supabase.rpc('summary_overview', { p_year: year })
  if (error) throw error
  return data as SummaryOverviewRow[]
}

/** Null when it does not exist or the caller may not see it. */
export async function fetchSummary(year: number, factoryCode: string): Promise<SummaryDetail | null> {
  const { data, error } = await supabase.rpc('summary_get', { p_year: year, p_factory_code: factoryCode })
  if (error) throw error
  return data as SummaryDetail | null
}

/** The 董事長 named now; null when none is, or for anyone but 稽核主管 and 系統維護員. */
export async function fetchSummaryChair(): Promise<SummaryPerson | null> {
  const { data, error } = await supabase.rpc('summary_chair')
  if (error) throw error
  return data as SummaryPerson | null
}

export function setSummaryChair(empId: string): Promise<void> {
  return check(supabase.rpc('summary_set_chair', { p_emp_id: empId }))
}

/**
 * `conclusion` is the 稽核主管's 整體結論 for the plant. The 全廠區 one has none (null): its 集團整體自評結論 is
 * written out in `comment`, which it requires.
 */
export function issueSummary(year: number, factoryCode: string, comment: string, conclusion: SummaryConclusion | null): Promise<void> {
  return check(supabase.rpc('summary_issue', { p_year: year, p_factory_code: factoryCode, p_comment: comment, p_conclusion: conclusion }))
}

export function signSummary(summaryId: string, approve: boolean, comment: string): Promise<void> {
  return check(supabase.rpc('summary_sign', { p_summary_id: summaryId, p_approve: approve, p_comment: comment }))
}

export async function fetchMySummaries(): Promise<MySummary[]> {
  const { data, error } = await supabase.rpc('summary_mine')
  if (error) throw error
  return data as MySummary[]
}
