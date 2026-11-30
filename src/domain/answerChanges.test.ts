import { describe, expect, it } from 'vitest'
import type { AnswerChange } from '../api/answerModel'
import type { Signoff } from '../api/signoffModel'
import { changesByPoint, changesByRow, changesBySectionNa, changesBySignoff, fieldLabelKey, inChangedOrder, saveCount } from './answerChanges'
import { answerKey, sectionNaKey } from './answering'

let nextId = 1
const change = (over: Partial<AnswerChange>): AnswerChange =>
  ({
    id: nextId++, control_point_id: 'p1', section_id: null, assessing_unit_name: '資材', field: 'execution', old_value: 'yes', new_value: 'no',
    changed_by_emp_id: 'C', changed_by_name: '林志明', step_id: 'step-2', step_position: 2, step_name: '部門主管', branch_unit_name: '資材',
    changed_at: '2026-12-03T10:21:00+00:00', ...over,
  }) as AnswerChange
const signoff = (serial_no: number, step_id: string, signed_at: string, action: Signoff['action'] = 'approve'): Signoff => ({
  serial_no, step_id, step_position: Number(step_id.slice(5)), step_name: '關卡', action, signer_emp_id: 'C', signer_name: null,
  comment: null, return_to_position: null, signature_method: 'system_record', signed_at, voided_at: null,
})

describe('答案修改紀錄', () => {
  it('groups the changes by answer row, oldest first', () => {
    const later = change({ changed_at: '2026-12-04T09:00:00+00:00', field: 'improvement' })
    const earlier = change({ changed_at: '2026-12-03T10:21:00+00:00' })
    const other = change({ control_point_id: 'p2' })
    const rows = changesByRow([later, other, earlier])
    expect(rows.get(answerKey('p1', '資材'))).toEqual([earlier, later])
    expect(rows.get(answerKey('p2', '資材'))).toEqual([other])
  })

  it('groups them by control point, all its 自評單位 together', () => {
    const mine = change({ assessing_unit_name: '資材' })
    const theirs = change({ assessing_unit_name: '品保' })
    expect(changesByPoint([mine, theirs]).get('p1')).toEqual([mine, theirs])
  })

  it('counts one 暫存 that changed several columns as one change', () => {
    const at = '2026-12-03T10:21:00+00:00'
    expect(saveCount([change({ changed_at: at }), change({ changed_at: at, field: 'improvement' }), change({ changed_at: '2026-12-04T09:00:00+00:00' })])).toBe(2)
  })

  it('keeps the order of one 暫存’s changes, which share a time', () => {
    const a = change({ field: 'execution' })
    const b = change({ field: 'satisfaction' })
    expect(inChangedOrder([b, a])).toEqual([a, b])
  })

  it('puts each change under the next sign-off of the 關卡 it was made at', () => {
    const beforeReturn = change({ changed_at: '2026-12-03T10:21:00+00:00' })
    const byChecker = change({ step_id: 'step-1', changed_at: '2026-12-04T13:58:00+00:00', field: 'improvement' })
    const beforeApprove = change({ changed_at: '2026-12-05T08:45:00+00:00', control_point_id: 'p2' })
    const notSignedYet = change({ changed_at: '2026-12-06T08:00:00+00:00' })
    const notThroughAStep = change({ step_id: null, changed_at: '2026-12-03T00:00:00+00:00' })
    const signoffs = [
      signoff(1021, 'step-1', '2026-12-01T09:12:00+00:00', 'submit'),
      signoff(1034, 'step-2', '2026-12-03T10:30:00+00:00', 'return'),
      signoff(1040, 'step-1', '2026-12-04T14:05:00+00:00', 'submit'),
      signoff(1046, 'step-2', '2026-12-05T08:47:00+00:00'),
    ]
    const bySignoff = changesBySignoff([notSignedYet, beforeApprove, byChecker, beforeReturn, notThroughAStep], signoffs)
    expect(Object.fromEntries(bySignoff)).toEqual({ 1034: [beforeReturn], 1040: [byChecker], 1046: [beforeApprove] })
  })

  it('names the columns as each 版型 does', () => {
    expect(fieldLabelKey('improvement', true)).toBe('improvement')
    expect(fieldLabelKey('improvement', false)).toBe('remark')
    expect(fieldLabelKey('execution', true)).toBe('execution')
    expect(fieldLabelKey('execution', false)).toBe('assessmentResult')
    expect(fieldLabelKey('satisfaction', false)).toBe('satisfaction')
  })
})

describe('整組不適用的修改紀錄（Q157）', () => {
  const onCard = change({ control_point_id: null, section_id: 's1', field: 'not_applicable', old_value: 'false', new_value: 'true' } as Partial<AnswerChange>)
  const onPoint = change({})

  it('keeps a card’s changes apart from the answers’', () => {
    expect([...changesByRow([onCard, onPoint]).values()].flat()).toEqual([onPoint])
    expect([...changesByPoint([onCard, onPoint]).values()].flat()).toEqual([onPoint])
    expect(Object.fromEntries(changesBySectionNa([onCard, onPoint]))).toEqual({ [sectionNaKey('s1', '資材')]: [onCard] })
  })

  it('names the tick and the 說明', () => {
    expect(fieldLabelKey('not_applicable', true)).toBe('sectionNa.field')
    expect(fieldLabelKey('note', false)).toBe('sectionNa.note')
  })
})
