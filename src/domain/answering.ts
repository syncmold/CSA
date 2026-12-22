// 呈現用純函式 for 答題 (#5). The rules themselves live in the database (ADR-0001): which 自評單位 the
// signed-in employee may answer comes from my_current_steps, completeness from submit_assessment_step.
// These only decide what the page shows and which edited rows a 暫存 sends.
import {
  DESIGN_OPTIONS,
  ELEMENT_EXECUTION_OPTIONS,
  EMPTY_ANSWER,
  EMPTY_CONCLUSION,
  EMPTY_SECTION_NA,
  EXECUTION_OPTIONS,
  SATISFACTION_OPTIONS,
  type Answer,
  type AnswerPayload,
  type Conclusion,
  type SectionNa,
  type Violation,
  type ViolationRule,
} from '../api/answerModel'
import type { TFunction } from 'i18next'
import type { AssessmentControlPoint, AssessmentSection, AssessmentView } from '../api/assessments'
import type { TemplateLayout } from '../api/templates'
import { outline } from './outline'
import { NO_UNIT } from './reservedUnits'

/** A tick-box column of the paper form: which answer field, its options, and its i18n group in `answering`. */
export interface ChoiceField {
  field: 'design' | 'execution' | 'satisfaction'
  /** i18n key of the column title */
  title: string
  /** i18n group holding one label per option */
  group: string
  options: readonly string[]
}

/** The tick-box columns of each layout, in paper order (ADR-0005). */
export function choiceFields(layout: TemplateLayout): ChoiceField[] {
  const execution = layout === 'control_activity' ? EXECUTION_OPTIONS : ELEMENT_EXECUTION_OPTIONS
  return [
    ...(layout === 'control_activity' ? [{ field: 'design' as const, title: 'design', group: 'designs', options: DESIGN_OPTIONS }] : []),
    { field: 'execution', title: 'execution', group: 'executions', options: execution },
    { field: 'satisfaction', title: 'satisfaction', group: 'satisfactions', options: SATISFACTION_OPTIONS },
  ]
}

/**
 * A column header of the answer matrix: `key` is `groups.<field>` or `options.<option>` under `headers` in answering.json.
 * A language may break a header between words the way the paper does (繁中: 內部控制／制度設計, 需要／加強); any other
 * shows its plain `label` and wraps freely. Only `language` itself is looked up: falling back to 繁中, as other texts
 * do, would put Chinese headers on an English page.
 */
export function matrixHeader(t: TFunction, language: string, key: string, label: string): string {
  return t(`headers.${key}`, { lngs: [language], defaultValue: label })
}

/**
 * The 自評單位 that answer this 自評表, in the order they first appear on paper (one 整體結論 each). 無自評單位 is
 * not one: nobody answers its rows (Q166).
 */
export function assessingUnits(assessment: Pick<AssessmentView, 'assessment_section'>): string[] {
  const units = assessment.assessment_section.flatMap((s) =>
    s.assessment_control_point.flatMap((p) => p.assessment_control_point_unit.map((u) => u.assessing_unit_name)),
  )
  return [...new Set(units)].filter((u) => u !== NO_UNIT)
}

/** A row nobody answers (Q166): its 自評單位 is 無自評單位, so it shows greyed out and prints crossed out. */
export const isNoUnitRow = (row: { unit: string | null }) => row.unit === NO_UNIT

/** Identifies one answer: a control point × one of its 自評單位 (a control point id never contains ':'). */
export function answerKey(controlPointId: string, unit: string): string {
  return `${controlPointId}:${unit}`
}

/** The control point and 自評單位 a row key names; a row without 自評單位 is keyed by its control point alone. */
export function splitAnswerKey(key: string): { control_point_id: string; assessing_unit_name: string | null } {
  const at = key.indexOf(':')
  if (at < 0) return { control_point_id: key, assessing_unit_name: null }
  return { control_point_id: key.slice(0, at), assessing_unit_name: key.slice(at + 1) }
}

/** One row of a merged-cell table (answer sheet, 範本管理): a control point × one 自評單位, as on paper (#46). */
export interface UnitRow<P> {
  key: string
  point: P
  /** null for a control point without 自評單位 (要素類, Q83(3)): one row of its own. */
  unit: string | null
  /** How many rows the control point's number and text span from this row (paper's merged cell); 0 on the rows below. */
  span: number
}

/** Each control point once per 自評單位 (in `unitsOf` order), its number and text merged over those rows. */
export function unitRows<P extends { id: string }>(points: readonly P[], unitsOf: (point: P) => string[]): UnitRow<P>[] {
  return points.flatMap((point): UnitRow<P>[] => {
    const units = unitsOf(point)
    if (units.length === 0) return [{ key: point.id, point, unit: null, span: 1 }]
    return units.map((unit, i) => ({
      key: answerKey(point.id, unit),
      point,
      unit,
      span: i === 0 ? units.length : 0,
    }))
  })
}

export type AnswerRow = UnitRow<AssessmentControlPoint>

/** The rows of one section of the answer sheet. */
export function answerRows(points: readonly AssessmentControlPoint[]): AnswerRow[] {
  return unitRows(points, (p) => p.assessment_control_point_unit.map((u) => u.assessing_unit_name))
}

/**
 * 只看我的題目 (#134): the rows of `unit` alone, each control point on a row of its own (nothing left to merge over).
 * `otherUnits` is how many rows of other 自評單位 are left out; rows nobody answers (none at all, or 無自評單位) are left
 * out without being counted.
 */
export function unitOnlyRows(points: readonly AssessmentControlPoint[], unit: string): { rows: AnswerRow[]; otherUnits: number } {
  const mine = points.filter((p) => p.assessment_control_point_unit.some((u) => u.assessing_unit_name === unit))
  const otherUnits = points.flatMap((p) => p.assessment_control_point_unit).filter((u) => u.assessing_unit_name !== unit && u.assessing_unit_name !== NO_UNIT).length
  return { rows: unitRows(mine, () => [unit]), otherUnits }
}

/**
 * Whether 「不適用」 leaves this column with nothing to fill in (Q189): 滿意度, and 內控設計 on 控制活動類. 「無此情形」 does
 * not: the control exists, it just had no case this year. A 自評表 結案 before Q189 may still hold a choice there; it is
 * shown as it was signed.
 */
export function isSkippedField(answer: Answer | undefined, field: ChoiceField['field']): boolean {
  return field !== 'execution' && answer?.execution === 'not_applicable' && answer[field] === null
}

/**
 * An answer after an edit. Choosing 「不適用」 empties the columns it skips (isSkippedField), so changing it back asks for
 * them again; the database's clear_not_applicable_answer does the same to whatever is written.
 */
export function editAnswer(answer: Answer | undefined, patch: Partial<Answer>): Answer {
  const next = { ...(answer ?? EMPTY_ANSWER), ...patch }
  return next.execution === 'not_applicable' ? { ...next, design: null, satisfaction: null } : next
}

/**
 * Whether one row (control point × 自評單位) counts as 已答: 執行情形 and 滿意度 chosen, and 內控設計 too on
 * 控制活動類; 「不適用」 is enough by itself (Q189). 改善措施 and other conditionally required text do not count; 送出
 * checks those. The same rule as the database's answer_is_complete, which 首頁's 已答 a／b 題 and 送出's 未作答 use
 * (tests/db/answer_progress.test.ts checks that they agree).
 */
export function isAnswered(layout: TemplateLayout, answer: Answer | undefined): boolean {
  if (!answer) return false
  if (answer.execution === 'not_applicable') return true
  return answer.execution !== null && answer.satisfaction !== null && (layout !== 'control_activity' || answer.design !== null)
}

export interface AnswerProgress {
  answered: number
  total: number
  /** The rows still to answer, in paper order. */
  unanswered: string[]
}

/**
 * 已答 a／b 題 over `rowKeys` (one 自評單位's rows in paper order) and what is left, from the answers on screen. A row in
 * a card ticked 整組不適用 (`notApplicable`, Q157) counts as answered, as the database's my_answer_progress counts it.
 */
export function answerProgress(
  layout: TemplateLayout,
  rowKeys: readonly string[],
  answers: Readonly<Record<string, Answer>>,
  notApplicable: ReadonlySet<string> = new Set(),
): AnswerProgress {
  const unanswered = rowKeys.filter((key) => !notApplicable.has(key) && !isAnswered(layout, answers[key]))
  return { answered: rowKeys.length - unanswered.length, total: rowKeys.length, unanswered }
}

/** Identifies one card × 自評單位's 整組不適用 (Q157): the card's 第一層 section and the unit, like an answer row's key. */
export const sectionNaKey = answerKey

/** The card (its 第一層 section) and the 自評單位 a sectionNaKey names. */
export function splitSectionNaKey(key: string): { section_id: string; assessing_unit_name: string | null } {
  const { control_point_id: section_id, assessing_unit_name } = splitAnswerKey(key)
  return { section_id, assessing_unit_name }
}

/** What a row of a card ticked 整組不適用 shows and prints (Q157): 不適用, nothing in 內控設計 or 滿意度. */
export const NOT_APPLICABLE_ANSWER: Answer = { ...EMPTY_ANSWER, execution: 'not_applicable' }

/**
 * The 自評單位 that ticked 整組不適用 on the card `cardId`, in `units` order (paper order, assessingUnits), with their
 * tick and 說明 from `naOf`: only units with rows in the card count, as only they get the tick (cardUnitRows).
 */
export function tickedUnits(
  cardId: string,
  units: readonly string[],
  cardRows: ReadonlyMap<string, string[]>,
  naOf: (key: string) => SectionNa | undefined,
): { unit: string; key: string; na: SectionNa }[] {
  return units.flatMap((unit) => {
    const key = sectionNaKey(cardId, unit)
    const na = naOf(key)
    return cardRows.has(key) && na?.not_applicable ? [{ unit, key, na }] : []
  })
}

/**
 * Each card's rows (answerKey) of each 自評單位, its 分段 included, keyed by sectionNaKey (the card's 第一層 section ×
 * the unit): what a 整組不適用 there covers (Q157). A card × unit without a row is not there: it gets no tick.
 */
export function cardUnitRows(sections: readonly AssessmentSection[]): Map<string, string[]> {
  const rows = new Map<string, string[]>()
  for (const card of outline(sections)) {
    const head = card.parts[0]!.section.id
    for (const { section } of card.parts) {
      for (const r of answerRows(section.assessment_control_point)) {
        if (!r.unit) continue
        const key = sectionNaKey(head, r.unit)
        rows.set(key, [...(rows.get(key) ?? []), r.key])
      }
    }
  }
  return rows
}

/**
 * The answer rows (answerKey) a ticked 整組不適用 covers (Q157): every row of each card × 自評單位 ticked in `state`
 * (keyed by sectionNaKey). The same rule as the database's is_section_not_applicable.
 */
export function notApplicableRows(cardRows: ReadonlyMap<string, string[]>, state: Readonly<Record<string, SectionNa>>): Set<string> {
  return new Set([...cardRows].flatMap(([key, rows]) => (state[key]?.not_applicable ? rows : [])))
}

/** The 整組不適用 stored for the 自評表, keyed by sectionNaKey. */
export function savedSectionNa(assessment: Pick<AssessmentView, 'assessment_section_na'>): Record<string, SectionNa> {
  return Object.fromEntries(
    assessment.assessment_section_na.map((n) => [sectionNaKey(n.section_id, n.assessing_unit_name), { not_applicable: n.not_applicable, note: n.note }]),
  )
}

/**
 * 下一題未填 (#134): the first row still to answer after `current` in paper order, back to the first one past the
 * last; null when every row is answered.
 */
export function nextUnanswered(rowKeys: readonly string[], unanswered: readonly string[], current: string | null): string | null {
  if (unanswered.length === 0) return null
  const from = current === null ? -1 : rowKeys.indexOf(current)
  const remaining = new Set(unanswered)
  return rowKeys.slice(from + 1).find((key) => remaining.has(key)) ?? unanswered[0]!
}

/**
 * 控制活動類 always has the 自評單位 column. The paper's 要素類 has none, because one unit answers the whole form;
 * it gets the column only when more than one 自評單位 answers it (Q92).
 */
export function showsUnitColumn(layout: TemplateLayout, assessment: Pick<AssessmentView, 'assessment_section'>): boolean {
  return layout === 'control_activity' || assessingUnits(assessment).length > 1
}

export interface ViolationIndex {
  /** control point id → broken rules, in the order the database listed them */
  points: Map<string, ViolationRule[]>
  /** 自評單位 name → broken rules of its 整體結論 */
  conclusions: Map<string, ViolationRule[]>
  /** sectionNaKey (card × 自評單位) → broken rules of its 整組不適用 (Q157) */
  sections: Map<string, ViolationRule[]>
}

/** Groups the database's violation list by what the page highlights: a control point row, a 整體結論 or a card's 整組不適用. */
export function indexViolations(violations: Violation[]): ViolationIndex {
  const index: ViolationIndex = { points: new Map(), conclusions: new Map(), sections: new Map() }
  for (const v of violations) {
    const [map, key] =
      v.kind === 'control_point'
        ? [index.points, v.control_point_id]
        : v.kind === 'section'
          ? [index.sections, sectionNaKey(v.section_id, v.assessing_unit_name)]
          : [index.conclusions, v.assessing_unit_name]
    map.set(key, [...(map.get(key) ?? []), v.rule])
  }
  return index
}

/** What the user has just edited: a control point row, a 整體結論, or a card's 整組不適用 (by sectionNaKey). */
export type EditedPart = { controlPointId: string } | { assessingUnitName: string } | { sectionNaKey: string }

/** Drops the highlights of what the user has just edited: the database re-checks it on the next 送出. */
export function clearViolations(violations: Violation[], edited: EditedPart): Violation[] {
  const next = violations.filter((v) => {
    if ('controlPointId' in edited) return !(v.kind === 'control_point' && v.control_point_id === edited.controlPointId)
    if ('sectionNaKey' in edited) return !(v.kind === 'section' && sectionNaKey(v.section_id, v.assessing_unit_name) === edited.sectionNaKey)
    return !(v.kind === 'conclusion' && v.assessing_unit_name === edited.assessingUnitName)
  })
  return next.length === violations.length ? violations : next
}

/**
 * What a 暫存 sends: only the rows (control point × 自評單位, keyed by answerKey) edited since the last 暫存, and the
 * 整體結論 if it was edited, and the 整組不適用 (sectionNaKey) edited (Q157). Sending untouched rows would overwrite answers
 * saved meanwhile from another tab with stale ones.
 */
export function buildPayload(
  answers: Readonly<Record<string, Answer>>,
  editedRows: ReadonlySet<string>,
  conclusion: { unit: string; value: Conclusion | undefined; edited: boolean } | null,
  sectionNa: { state: Readonly<Record<string, SectionNa>>; edited: ReadonlySet<string> } = { state: {}, edited: new Set() },
): AnswerPayload {
  return {
    answers: [...editedRows].flatMap((key) => {
      const answer = answers[key]
      const { control_point_id, assessing_unit_name } = splitAnswerKey(key)
      // A row without 自評單位 has no answer to send (nobody answers it, Q83(3)).
      return answer && assessing_unit_name !== null ? [{ control_point_id, assessing_unit_name, ...answer }] : []
    }),
    conclusions: conclusion?.edited ? [{ assessing_unit_name: conclusion.unit, ...(conclusion.value ?? EMPTY_CONCLUSION) }] : [],
    sectionNa: [...sectionNa.edited].flatMap((key) => {
      const { section_id, assessing_unit_name } = splitSectionNaKey(key)
      return assessing_unit_name === null ? [] : [{ section_id, assessing_unit_name, ...(sectionNa.state[key] ?? EMPTY_SECTION_NA) }]
    }),
  }
}

/**
 * The choices of an answer that ask for 改善措施／補充說明: 「否」 (a 反向題: 「是」, Q148), 「無內控規範」, 「需要加強」 and
 * 「不滿意」. The same rule as the database's improvement_required; needsText is all that 送出 asks text for.
 */
export function flaggedFields(answer: Answer | undefined, isReverse: boolean): ReadonlySet<ChoiceField['field']> {
  const flagged = new Set<ChoiceField['field']>()
  if (!answer) return flagged
  if (answer.design === 'no_rule') flagged.add('design')
  if (answer.execution === (isReverse ? 'yes' : 'no')) flagged.add('execution')
  if (answer.satisfaction === 'needs_improvement' || answer.satisfaction === 'dissatisfied') flagged.add('satisfaction')
  return flagged
}

/**
 * Whether 送出 asks this answer for its 改善措施／補充說明: something is flagged, or it is 「不適用」, which needs its reason
 * (Q190) without being flagged as something wrong. The same rule as the database's answer_violations; the page only uses
 * it to say so before 送出.
 */
export function needsText(answer: Answer | undefined, isReverse: boolean): boolean {
  return answer?.execution === 'not_applicable' || flaggedFields(answer, isReverse).size > 0
}

/** Whether 送出 will refuse this answer for its 改善措施／補充說明: one is needed and nothing is written. */
export function lacksImprovement(answer: Answer | undefined, isReverse: boolean): boolean {
  return needsText(answer, isReverse) && !answer?.improvement?.trim()
}

/** A row with nothing left to do before 送出: every choice made, and its 改善措施／補充說明 written where one is asked. */
export function isRowDone(layout: TemplateLayout, answer: Answer | undefined, isReverse: boolean): boolean {
  return isAnswered(layout, answer) && !lacksImprovement(answer, isReverse)
}

/** 作答摘要 on a phone, over one 自評單位's rows: how many are flagged, how many are 不適用, and which still lack their text. */
export interface AnswerSummary {
  flagged: number
  notApplicable: number
  /** Rows that need their 改善措施／補充說明 (needsText) and have none yet, in paper order. */
  lacking: string[]
}

export function answerSummary(
  rows: readonly { key: string; isReverse: boolean }[],
  answers: Readonly<Record<string, Answer>>,
  notApplicable: ReadonlySet<string> = new Set(),
): AnswerSummary {
  const summary: AnswerSummary = { flagged: 0, notApplicable: 0, lacking: [] }
  for (const { key, isReverse } of rows) {
    if (notApplicable.has(key)) {
      summary.notApplicable++
      continue
    }
    const answer = answers[key]
    if (answer?.execution === 'not_applicable') summary.notApplicable++
    if (flaggedFields(answer, isReverse).size > 0) summary.flagged++
    if (lacksImprovement(answer, isReverse)) summary.lacking.push(key)
  }
  return summary
}
