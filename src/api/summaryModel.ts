// 自評彙整 (Q174): the shapes the pages read. Kept apart from the API module (which creates the browser client on
// import) so the domain helpers, the PDF and their tests use them without a client.
import type { PdfCompany } from './plants'

/** 董事長簽核中／董事長退回／董事長已簽核. A 彙整 not issued yet has no status (null). */
export type SummaryStatus = 'signing' | 'returned' | 'approved'
export type SummaryAction = 'issue' | 'approve' | 'return'
export type SummaryConclusion = 'satisfied' | 'satisfied_except'

/** One 自評單位's 整體結論 on one 自評表. */
export interface SummaryUnit {
  unit: string
  conclusion: SummaryConclusion
  /** 「除下列事項外」的說明. */
  exceptions: string | null
}

export interface SummaryForm {
  assessment_id: string
  code: string
  name: string
  layout: 'element' | 'control_activity'
  status: 'in_progress' | 'closed'
  /** 結案日; null while 簽核中. */
  closed_at: string | null
  units: SummaryUnit[]
}

/** One plant's row of the 全廠區 彙整: what the 稽核主管 concluded when issuing that plant's 彙整. */
export interface SummaryPlantRow {
  factory_code: string
  plant_name: string
  /** The plant's own 彙整; null while not issued. */
  status: SummaryStatus | null
  /** Null while the plant's 彙整 is not issued (or returned and not issued again). */
  conclusion: SummaryConclusion | null
  /** The 說明 the 稽核主管 gave with it (the 意見 at issue). */
  exceptions: string | null
}

export interface SummaryPerson {
  emp_id: string
  name: string | null
}

export interface SummarySignoff {
  serial_no: number
  action: SummaryAction
  signer_emp_id: string
  signer_name: string | null
  comment: string | null
  signed_at: string
}

/** One plant's 自評彙整 of one 年度, as rpc `summary_get` returns it. */
export interface SummaryDetail {
  year: number
  /** `factory_code` 'ALL' (and no id) is the year's 全廠區 彙整. */
  plant: { id: string | null; factory_code: string; name: string }
  company: PdfCompany
  summary_id: string | null
  status: SummaryStatus | null
  /** The plant's 自評表 of the year, and how many are 結案. */
  total: number
  closed: number
  /** Who signs (signed) it: the one it was issued to, or the 董事長 named now while it is not issued. */
  chair: SummaryPerson | null
  /** As the 自評表 stand while not issued or returned; the snapshot taken at issue otherwise. */
  forms: SummaryForm[]
  /** The 稽核主管's 整體結論 chosen at issue: for the plant, or (全廠區) for the group as a whole; null before that. */
  conclusion: SummaryConclusion | null
  /** The 全廠區 彙整's content: a row a plant. Empty on a plant's own. */
  plants: SummaryPlantRow[]
  /** 全廠區: how many plants' 彙整 are not issued yet (it cannot be issued until none). */
  plants_waiting: number
  signoffs: SummarySignoff[]
  can_issue: boolean
  can_sign: boolean
  is_admin: boolean
}

/** One plant's row of the list (rpc `summary_overview`). */
export interface SummaryOverviewRow {
  /** null on the 全廠區 row (factory_code 'ALL'). */
  plant_id: string | null
  factory_code: string
  plant_name: string
  total: number
  closed: number
  status: SummaryStatus | null
  issued_at: string | null
  signed_at: string | null
  /** 全廠區 row: how many plants' 彙整 are not issued yet (0 on a plant's row). */
  waiting: number
}

/** A 自評彙整 issued to the signed-in 董事長 (rpc `summary_mine`). */
export interface MySummary {
  summary_id: string
  year: number
  factory_code: string
  plant_name: string
  status: SummaryStatus
  issued_at: string | null
}
