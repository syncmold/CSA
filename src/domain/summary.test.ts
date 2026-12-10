import { describe, expect, it } from 'vitest'
import type { SummaryForm, SummarySignoff } from '../api/summaryModel'
import { groupForms, overviewState, pendingReturn, standingSignoffs, summaryCounts, summaryFileName, waitingSummaries } from './summary'

const form = (code: string, layout: SummaryForm['layout'], units: [string, 'satisfied' | 'satisfied_except'][]): SummaryForm => ({
  assessment_id: code, code, name: code, layout, status: 'closed', closed_at: '2026-12-01T00:00:00Z',
  units: units.map(([unit, conclusion]) => ({ unit, conclusion, exceptions: conclusion === 'satisfied_except' ? '說明' : null })),
})
const FORMS = [
  form('A', 'element', [['管理單位', 'satisfied']]),
  form('01', 'control_activity', [['業務單位', 'satisfied'], ['財會單位', 'satisfied_except']]),
  form('02', 'control_activity', [['採購單位', 'satisfied']]),
]
const signoff = (serial_no: number, action: SummarySignoff['action']): SummarySignoff => ({
  serial_no, action, signer_emp_id: 'E', signer_name: null, comment: action === 'return' ? '原因' : null, signed_at: '2026-12-01T00:00:00Z',
})

describe('自評彙整', () => {
  it('清單的狀態：沒全部結案、可以發出，發出後照彙整自己的狀態', () => {
    expect(overviewState({ total: 3, closed: 2, status: null, waiting: 0 })).toBe('open')
    expect(overviewState({ total: 3, closed: 3, status: null, waiting: 0 })).toBe('ready')
    // 全廠區: every 自評表 結案 but two plants' 彙整 not issued yet.
    expect(overviewState({ total: 3, closed: 3, status: null, waiting: 2 })).toBe('waiting')
    expect(overviewState({ total: 3, closed: 3, status: 'signing', waiting: 0 })).toBe('signing')
    expect(overviewState({ total: 0, closed: 0, status: null, waiting: 0 })).toBe('open')
  })

  it('統計：自評表、自評單位結論、尚屬滿意、除下列事項外', () => {
    expect(summaryCounts(FORMS)).toEqual({ forms: 3, units: 4, satisfied: 3, exceptions: 1 })
  })

  it('分組：要素類在前；只看除下列事項外時，沒有的自評表與類別都不列', () => {
    expect(groupForms(FORMS).map((g) => [g.layout, g.forms.map((f) => f.code)])).toEqual([['element', ['A']], ['control_activity', ['01', '02']]])
    const only = groupForms(FORMS, true)
    expect(only.map((g) => [g.layout, g.forms.map((f) => [f.code, f.units.map((u) => u.unit)])])).toEqual([['control_activity', [['01', ['財會單位']]]]])
  })

  it('有效的簽核：最後一次發出，與它之後的核准', () => {
    expect(standingSignoffs([signoff(1, 'issue'), signoff(2, 'return'), signoff(3, 'issue')])).toMatchObject({ issue: { serial_no: 3 }, approve: null })
    expect(standingSignoffs([signoff(1, 'issue'), signoff(2, 'approve')])).toMatchObject({ issue: { serial_no: 1 }, approve: { serial_no: 2 } })
    expect(standingSignoffs([])).toEqual({ issue: null, approve: null })
  })

  it('待回應的退回：只有退回狀態', () => {
    const signoffs = [signoff(1, 'issue'), signoff(2, 'return')]
    expect(pendingReturn({ status: 'returned', signoffs })?.serial_no).toBe(2)
    expect(pendingReturn({ status: 'signing', signoffs: [...signoffs, signoff(3, 'issue')] })).toBeNull()
  })

  it('董事長的待簽核只算簽核中的；檔名去掉不能用的字元', () => {
    const mine = (status: 'signing' | 'approved') => ({ summary_id: status, year: 2026, factory_code: 'FQ', plant_name: '福清', status, issued_at: null })
    expect(waitingSummaries([mine('signing'), mine('approved')]).map((r) => r.summary_id)).toEqual(['signing'])
    expect(summaryFileName({ year: 2026, plant: { id: '', factory_code: 'GT', name: '敬得/觀音' } })).toBe('2026_敬得_觀音_自評彙整.pdf')
  })
})
