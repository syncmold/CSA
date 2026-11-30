// 答案修改紀錄 on the PDF with 簽核時間 (Q155): under each changed control point, under each sign-off of the 簽核歷程,
// and as the last page. The PDF is printed in 繁中 only (Q20), so the labels are written here as on the paper.
import type { Content, TableCell } from 'pdfmake/interfaces'
import type { AnswerChange, AnswerField, SectionNaField } from '../api/answerModel'
import type { TemplateLayout } from '../api/templates'
import { inChangedOrder } from '../domain/answerChanges'
import { formatSigner, stepLabel } from '../domain/signoff'
import { formatSignedAt, HEADER_FONT_SIZE, TABLE_FONT_SIZE, THIN_RULES } from './print'

/** The paper's words for the stored enum values. */
const VALUE_TEXT: Record<string, string> = {
  has_rule: '有內控規範',
  no_rule: '無內控規範',
  yes: '是',
  no: '否',
  not_applicable: '不適用',
  no_case: '無此情形',
  very_satisfied: '非常滿意',
  satisfied: '滿意',
  adequate: '剛好',
  needs_improvement: '需要加強',
  dissatisfied: '不滿意',
}

/** The changed column as each 版型's paper heads it; a card's 整組不適用 (Q157) changes its tick or its 說明. */
export function fieldText(field: AnswerField | SectionNaField, layout: TemplateLayout): string {
  const isControlActivity = layout === 'control_activity'
  return {
    design: '內部控制制度設計',
    execution: isControlActivity ? '內部控制制度執行情形' : '評估結果',
    satisfaction: '滿意度',
    improvement: isControlActivity ? '改善措施' : '補充說明',
    not_applicable: '本題組不適用',
    note: '不適用說明',
  }[field]
}

/** A value before or after: the paper's word for a choice, the text as typed, 勾選／未勾選 for 整組不適用, or 「（空白）」. */
export function valueText(c: AnswerChange, value: string | null): string {
  if (value === null) return '（空白）'
  if (c.field === 'not_applicable') return value === 'true' ? '勾選' : '未勾選'
  return c.field === 'improvement' || c.field === 'note' ? value : (VALUE_TEXT[value] ?? value)
}

/** Who changed it: 「林志明（A1234）」, or 「系統」 for a write that no signed-in employee made. */
const changer = (c: AnswerChange) => (c.changed_by_emp_id ? formatSigner(c.changed_by_name, c.changed_by_emp_id) : '系統')

/** The 關卡 it was changed at, as the 簽核歷程 names it; empty when it was not changed through one. */
const changedAt = (c: AnswerChange) => (c.step_name ? stepLabel({ name: c.step_name, branch_unit_name: c.branch_unit_name }) : '')

/** Who changed it, at which 關卡: 「林志明（A1234）・資材單位・部門主管」. */
export function changedBy(c: AnswerChange): string {
  return [changer(c), changedAt(c)].filter(Boolean).join('・')
}

/** 「評估結果：是 → 否」 */
export function whatChanged(c: AnswerChange, layout: TemplateLayout): string {
  return `${fieldText(c.field, layout)}：${valueText(c, c.old_value)} → ${valueText(c, c.new_value)}`
}

/**
 * The 答案修改紀錄 page: every change in the order made. `label` names what changed as the table numbers it: a control
 * point (「1-4」, or its 原檔題號) or a card's 整組不適用 (Q157); the 自評單位 column is there only when the table has one.
 */
export function changeRecordPage(
  changes: readonly AnswerChange[],
  layout: TemplateLayout,
  label: (change: AnswerChange) => string,
  withUnits: boolean,
  timeZone: string,
): Content[] {
  const head = ['時間', '題號', ...(withUnits ? ['自評單位'] : []), '項目', '修改前', '修改後', '修改人', '關卡'].map(
    (text): TableCell => ({ text, fillColor: '#eeeeee', alignment: 'center' }),
  )
  const body: TableCell[][] = [
    head,
    ...inChangedOrder(changes).map((c): TableCell[] => [
      { text: formatSignedAt(c.changed_at, timeZone) },
      { text: label(c), alignment: 'center' },
      ...(withUnits ? [{ text: c.assessing_unit_name }] : []),
      { text: fieldText(c.field, layout) },
      { text: valueText(c, c.old_value) },
      { text: valueText(c, c.new_value) },
      { text: changer(c) },
      { text: changedAt(c) },
    ]),
  ]
  const widths = [84, 44, ...(withUnits ? [56] : []), 100, '*', '*', 96, 110]
  return [
    { text: '答案修改紀錄', fontSize: HEADER_FONT_SIZE, margin: [0, 0, 0, 4] },
    {
      text: '自行檢查人員第一次送出後，每一次修改答案或說明都列在這裡，依時間排序；送出前的暫存不列。修改人與關卡是修改當時的紀錄。',
      fontSize: TABLE_FONT_SIZE,
      margin: [0, 0, 0, 6],
    },
    // Rows may break across pages, so a long 改善措施 is never cut off; the header row repeats.
    { table: { headerRows: 1, widths, body }, layout: THIN_RULES },
  ]
}
