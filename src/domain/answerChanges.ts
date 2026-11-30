// 答案修改紀錄 (Q155) for the page and the PDF. What is recorded, and who sees it, is the database's (the trigger on
// assessment_answer, RLS on assessment_answer_change; ADR-0001); these only put the records where they are shown.
import type { AnswerChange, AnswerField, SectionNaField } from '../api/answerModel'
import type { Signoff } from '../api/signoffModel'
import { answerKey, sectionNaKey } from './answering'
import { inSignedOrder } from './signoff'

/** A change of an answer, not of a card's 整組不適用. */
export type PointChange = Extract<AnswerChange, { control_point_id: string }>
/** A change of a card's 整組不適用 (Q157). */
export type SectionChange = Extract<AnswerChange, { section_id: string }>

const isPointChange = (c: AnswerChange): c is PointChange => c.control_point_id !== null
const isSectionChange = (c: AnswerChange): c is SectionChange => c.section_id !== null

/** The changes of each answer row (answerKey: control point × 自評單位), oldest first. */
export function changesByRow(changes: readonly AnswerChange[]): Map<string, AnswerChange[]> {
  return groupInOrder(changes.filter(isPointChange), (c) => answerKey(c.control_point_id, c.assessing_unit_name))
}

/** The changes of each control point, all its 自評單位 together, oldest first: what the PDF prints under it. */
export function changesByPoint(changes: readonly AnswerChange[]): Map<string, AnswerChange[]> {
  return groupInOrder(changes.filter(isPointChange), (c) => c.control_point_id)
}

/** The changes of each card × 自評單位's 整組不適用 (sectionNaKey), oldest first (Q157). */
export function changesBySectionNa(changes: readonly AnswerChange[]): Map<string, AnswerChange[]> {
  return groupInOrder(changes.filter(isSectionChange), (c) => sectionNaKey(c.section_id, c.assessing_unit_name))
}

/** The changes of each card's 整組不適用, all its 自評單位 together, oldest first: what the PDF prints under its row. */
export function changesBySection(changes: readonly AnswerChange[]): Map<string, AnswerChange[]> {
  return groupInOrder(changes.filter(isSectionChange), (c) => c.section_id)
}

/**
 * How many times the answers were changed: one 暫存 that changes several columns writes a record per column, all at the
 * same moment by the same person, and counts once (「已修改 N 次」).
 */
export function saveCount(changes: readonly AnswerChange[]): number {
  return new Set(changes.map((c) => `${c.changed_at}|${c.changed_by_emp_id}`)).size
}

function groupInOrder<C extends AnswerChange, K>(changes: readonly C[], keyOf: (c: C) => K): Map<K, C[]> {
  const groups = new Map<K, C[]>()
  for (const c of inChangedOrder(changes)) {
    const key = keyOf(c)
    const group = groups.get(key)
    if (group) group.push(c)
    else groups.set(key, [c])
  }
  return groups
}

/** In the order they were made: by time, then by record id for those written in the same 暫存. */
export function inChangedOrder<C extends AnswerChange>(changes: readonly C[]): C[] {
  return [...changes].sort((x, y) => x.changed_at.localeCompare(y.changed_at) || x.id - y.id)
}

/**
 * The changes made at each sign-off's 關卡 before it, by 簽核記錄編號: a change belongs to the first sign-off of the
 * same 關卡 (by id, as sign-offs are matched, so 加簽 renumbering does not move it) at or after it. A change whose
 * 關卡 has not signed since is left out; so is one not made through a 關卡.
 */
export function changesBySignoff(changes: readonly AnswerChange[], signoffs: readonly Signoff[]): Map<number, AnswerChange[]> {
  const signed = inSignedOrder([...signoffs])
  const bySignoff = groupInOrder(changes, (c) => signed.find((s) => s.step_id === c.step_id && s.signed_at >= c.changed_at)?.serial_no)
  bySignoff.delete(undefined)
  return bySignoff as Map<number, AnswerChange[]>
}

/**
 * The label key of a changed column: 要素類 calls the free text 補充說明 and its 是／否 group 評估結果 (as the answer
 * sheet does); 控制活動類 calls them 改善措施 and 執行情形. A card's 整組不適用 (Q157) changes its tick or its 不適用說明.
 */
export function fieldLabelKey(
  field: AnswerField | SectionNaField,
  isControlActivity: boolean,
): 'design' | 'execution' | 'assessmentResult' | 'satisfaction' | 'improvement' | 'remark' | 'sectionNa.field' | 'sectionNa.note' {
  if (field === 'not_applicable') return 'sectionNa.field'
  if (field === 'note') return 'sectionNa.note'
  if (field === 'improvement') return isControlActivity ? 'improvement' : 'remark'
  if (field === 'execution') return isControlActivity ? 'execution' : 'assessmentResult'
  return field
}
