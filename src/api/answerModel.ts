// 答題 (#5) data shapes: the answer fields of the paper form (enum values of the migration) and what
// 暫存／送出 exchange with the database. No client here, so src/domain and tests can import it.

export type DesignStatus = 'has_rule' | 'no_rule'
export type ExecutionStatus = 'yes' | 'no' | 'not_applicable' | 'no_case'
export type SatisfactionLevel = 'very_satisfied' | 'satisfied' | 'adequate' | 'needs_improvement' | 'dissatisfied'
export type ConclusionKind = 'satisfied' | 'satisfied_except'

/** Paper column order of each enum in the migration; the page renders options in this order. */
export const DESIGN_OPTIONS: DesignStatus[] = ['has_rule', 'no_rule']
export const EXECUTION_OPTIONS: ExecutionStatus[] = ['yes', 'no', 'not_applicable', 'no_case']
/** 要素類 has no 內控設計 and no 無此情形. */
export const ELEMENT_EXECUTION_OPTIONS: ExecutionStatus[] = ['yes', 'no', 'not_applicable']
export const SATISFACTION_OPTIONS: SatisfactionLevel[] = ['very_satisfied', 'satisfied', 'adequate', 'needs_improvement', 'dissatisfied']
export const CONCLUSION_OPTIONS: ConclusionKind[] = ['satisfied', 'satisfied_except']

export interface Answer {
  design: DesignStatus | null
  execution: ExecutionStatus | null
  satisfaction: SatisfactionLevel | null
  improvement: string | null
}

export const EMPTY_ANSWER: Answer = { design: null, execution: null, satisfaction: null, improvement: null }

export interface Conclusion {
  conclusion: ConclusionKind | null
  exceptions: string | null
}

export const EMPTY_CONCLUSION: Conclusion = { conclusion: null, exceptions: null }

/** One 自評單位's answer to one control point, as written by 暫存 (#46). */
export type AnswerInput = Answer & { control_point_id: string; assessing_unit_name: string }
/** One 自評單位's 整體結論, as stored and as written by 暫存. */
export type UnitConclusion = Conclusion & { assessing_unit_name: string }

/**
 * 整組不適用 (Q157) of one card (its 第一層 section) for one 自評單位: ticked or not, and its 不適用說明. Unticking keeps
 * the 說明, and the answers of the card's rows are never rewritten.
 */
export interface SectionNa {
  not_applicable: boolean
  note: string | null
}

export const EMPTY_SECTION_NA: SectionNa = { not_applicable: false, note: null }

/** One card × 自評單位's 整組不適用, as stored and as written by 暫存. */
export type SectionNaInput = SectionNa & { section_id: string; assessing_unit_name: string }

/** What one 暫存 writes: only the rows that changed. */
export interface AnswerPayload {
  answers: AnswerInput[]
  conclusions: UnitConclusion[]
  sectionNa: SectionNaInput[]
}

export type ViolationRule = 'unanswered' | 'improvement_required' | 'reason_required' | 'explanation_required' | 'note_required'

export type Violation =
  | { kind: 'control_point'; control_point_id: string; section_position: number; position: number; rule: ViolationRule }
  | { kind: 'conclusion'; assessing_unit_name: string; rule: ViolationRule }
  /** A card ticked 整組不適用 without its 不適用說明 (Q157). */
  | { kind: 'section'; section_id: string; section_position: number; assessing_unit_name: string; rule: ViolationRule }

export type SubmitResult =
  /** The 關卡 the 分流 moved on to, like ApproveResult's; null while other 分流 are still running (Q116). */
  | { ok: true; current_step_position: number | null }
  | { ok: false; error: 'incomplete'; violations: Violation[] }
  | { ok: false; error: 'not_self_check_step' | 'no_next_step' }

/** The answer column an 答案修改紀錄 is about (Q155). */
export type AnswerField = 'design' | 'execution' | 'satisfaction' | 'improvement'
/** What an 答案修改紀錄 of a card's 整組不適用 is about (Q157): the tick ('true'／'false') or the 不適用說明. */
export type SectionNaField = 'not_applicable' | 'note'

/**
 * One 答案修改紀錄 (Q155): one column of one answer changed after the 自評單位's first 送出. Values are the database's
 * enum values (or the text, for 改善措施／補充說明); null is empty. Who changed it and at which 關卡 are snapshots;
 * `step_id` is the 關卡 whose next sign-off the change belongs to, null when it was not written through a 關卡.
 * A change of a card's 整組不適用 (Q157) has `section_id` (the card's 第一層 section) and no control point.
 */
export type AnswerChange = AnswerChangeRecord &
  ({ control_point_id: string; section_id: null; field: AnswerField } | { control_point_id: null; section_id: string; field: SectionNaField })

interface AnswerChangeRecord {
  id: number
  assessing_unit_name: string
  old_value: string | null
  new_value: string | null
  changed_by_emp_id: string | null
  changed_by_name: string | null
  step_id: string | null
  step_position: number | null
  step_name: string | null
  branch_unit_name: string | null
  changed_at: string
}

export const ANSWER_CHANGE_COLUMNS =
  'id,control_point_id,section_id,assessing_unit_name,field,old_value,new_value,changed_by_emp_id,changed_by_name,step_id,step_position,step_name,branch_unit_name,changed_at'
