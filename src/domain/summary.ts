// 呈現用純函式 (技術選型 §5): 自評彙整 (Q174).
import type { MySummary, SummaryDetail, SummaryForm, SummaryOverviewRow, SummaryPlantRow, SummarySignoff, SummaryStatus } from '../api/summaryModel'
import { safeFileName } from './fileName'
import { plantLabel } from './plantChoice'

/** The 廠區代碼 of the year's one 彙整 over every plant (全廠區). */
export const ALL_PLANTS = 'ALL'

/**
 * 「SY 台北總公司」 as everywhere; the 全廠區 one is `allLabel`: the page's own words for it (the database's name for
 * it is Chinese, which the PDF prints as it is).
 */
export const summaryPlantLabel = (factoryCode: string, name: string, allLabel = name) =>
  factoryCode === ALL_PLANTS ? allLabel : plantLabel({ key: factoryCode, code: factoryCode, name })

/** A list row's state: 自評表尚未全部結案, (全廠區) 還有廠區的彙整沒發出, 可以發出, then the 彙整's own status. */
export type OverviewState = 'open' | 'waiting' | 'ready' | SummaryStatus

export function overviewState(row: Pick<SummaryOverviewRow, 'total' | 'closed' | 'status' | 'waiting'>): OverviewState {
  if (row.status) return row.status
  if (row.total === 0 || row.closed < row.total) return 'open'
  return row.waiting > 0 ? 'waiting' : 'ready'
}

export interface SummaryCounts {
  forms: number
  /** 自評單位結論: one per 自評單位 per 自評表. */
  units: number
  satisfied: number
  exceptions: number
}

export function summaryCounts(forms: readonly SummaryForm[]): SummaryCounts {
  const units = forms.flatMap((f) => f.units)
  const exceptions = units.filter((u) => u.conclusion === 'satisfied_except').length
  return { forms: forms.length, units: units.length, satisfied: units.length - exceptions, exceptions }
}

export interface FormGroup {
  layout: SummaryForm['layout']
  forms: SummaryForm[]
}

/**
 * The 自評表 under 要素類 then 控制活動類, in the order given; a group with nothing to show is left out. With
 * `onlyExceptions` each 自評表 keeps only its 「除下列事項外」 units, and one with none goes.
 */
export function groupForms(forms: readonly SummaryForm[], onlyExceptions = false): FormGroup[] {
  const shown = onlyExceptions
    ? forms.map((f) => ({ ...f, units: f.units.filter((u) => u.conclusion === 'satisfied_except') })).filter((f) => f.units.length > 0)
    : [...forms]
  return (['element', 'control_activity'] as const)
    .map((layout) => ({ layout, forms: shown.filter((f) => f.layout === layout) }))
    .filter((g) => g.forms.length > 0)
}

/** The 全廠區 彙整 in numbers: plants, and how the 稽核主管 concluded on them. */
export function plantCounts(plants: readonly SummaryPlantRow[]): { plants: number; satisfied: number; exceptions: number; waiting: number } {
  const of = (c: SummaryPlantRow['conclusion']) => plants.filter((p) => p.conclusion === c).length
  return { plants: plants.length, satisfied: of('satisfied'), exceptions: of('satisfied_except'), waiting: of(null) }
}

/** The latest sign-off of each kind that still stands for the 彙整 as it is: the last 發出, and the 核准 after it. */
export function standingSignoffs(signoffs: readonly SummarySignoff[]): { issue: SummarySignoff | null; approve: SummarySignoff | null } {
  const issue = signoffs.findLast((g) => g.action === 'issue') ?? null
  const approve = signoffs.findLast((g) => g.action === 'approve') ?? null
  return { issue, approve: issue && approve && approve.serial_no > issue.serial_no ? approve : null }
}

/** The 退回 the 稽核主管 has to answer: the last sign-off, while the 彙整 is 退回. */
export function pendingReturn(detail: Pick<SummaryDetail, 'status' | 'signoffs'>): SummarySignoff | null {
  const last = detail.signoffs.at(-1)
  return detail.status === 'returned' && last?.action === 'return' ? last : null
}

/** 董事長's 待簽核 on 首頁 and in the menu's count. */
export const waitingSummaries = (rows: readonly MySummary[]) => rows.filter((r) => r.status === 'signing')

/** 「2026_福清富群_自評彙整.pdf」 */
export function summaryFileName(detail: Pick<SummaryDetail, 'year' | 'plant'>): string {
  return safeFileName(`${detail.year}_${detail.plant.name}_自評彙整.pdf`)
}

/** Where a plant's 彙整 of a year opens. */
export const summaryPath = (year: number, factoryCode: string) => `/admin/summary/${year}/${encodeURIComponent(factoryCode)}`
