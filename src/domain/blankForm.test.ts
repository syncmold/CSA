import { describe, expect, it } from 'vitest'
import type { PointRow, SectionRow } from '../api/templateVersions'
import { blankAssessment, blankFormFileName, formUnitIds } from './blankForm'

const point = (id: string, position: number, unitIds: string[]): PointRow => ({
  id,
  key: `key-${id}`,
  position,
  text: `題目 ${id}`,
  code: null,
  is_reverse: false,
  // Stored out of order on purpose: the data API returns embedded rows in no particular order.
  tpl_control_point_unit: unitIds.map((u, i) => ({ position: i + 1, assessing_unit_id: u })).reverse(),
})

const CONTENT: SectionRow[] = [
  { id: 's1', key: 'ks1', position: 1, name: '模具管理', level: 1, code: null, tpl_control_point: [point('p1', 1, ['資材']), point('p2', 2, ['資材', '品保'])] },
  { id: 's2', key: 'ks2', position: 2, name: '治具', level: 2, code: '1.1', tpl_control_point: [point('p3', 1, ['資材'])] },
]

const base = { content: CONTENT, perPoint: true, elementUnitId: null, plantId: 'KS', plantUnits: [], plantElementUnits: [], plantPerPoint: [] }

describe('formUnitIds（各廠的自評單位，同 tpl_form_units）', () => {
  it('uses the version’s 預設單位, in order, for a plant that set none', () => {
    expect(formUnitIds(base)).toEqual(new Map([['p1', ['資材']], ['p2', ['資材', '品保']], ['p3', ['資材']]]))
  })

  it('uses what this plant set for a 控制要點 instead, in its order, and ignores other plants’', () => {
    const plantUnits = [
      { plant_id: 'KS', point_key: 'key-p2', position: 2, assessing_unit_id: '品保' },
      { plant_id: 'KS', point_key: 'key-p2', position: 1, assessing_unit_id: '生管' },
      { plant_id: 'FQ', point_key: 'key-p1', position: 1, assessing_unit_id: '無自評單位' },
    ]
    expect(formUnitIds({ ...base, plantUnits })).toEqual(new Map([['p1', ['資材']], ['p2', ['生管', '品保']], ['p3', ['資材']]]))
    expect(formUnitIds({ ...base, plantId: 'FQ', plantUnits }).get('p1')).toEqual(['無自評單位'])
  })

  it('gives every 控制要點 of a 要素類 template its one unit: the plant’s if it set one, else the version’s', () => {
    const element = { ...base, perPoint: false, elementUnitId: '管理' }
    expect([...formUnitIds(element).values()]).toEqual([['管理'], ['管理'], ['管理']])
    const own = formUnitIds({ ...element, plantElementUnits: [{ plant_id: 'KS', assessing_unit_id: '稽核' }, { plant_id: 'FQ', assessing_unit_id: '財務' }] })
    expect([...own.values()]).toEqual([['稽核'], ['稽核'], ['稽核']])
    expect([...formUnitIds({ ...element, elementUnitId: null }).values()]).toEqual([[], [], []])
  })

  it('on 逐題指定 (Q170), a 要素類 plant’s own 控制要點 replace the one unit, and only for that plant', () => {
    const element = {
      ...base, perPoint: false, elementUnitId: '管理',
      plantElementUnits: [{ plant_id: 'KS', assessing_unit_id: '稽核' }],
      plantUnits: [
        { plant_id: 'KS', point_key: 'key-p2', position: 1, assessing_unit_id: '財會' },
        { plant_id: 'KS', point_key: 'key-p2', position: 2, assessing_unit_id: '人事' },
      ],
    }
    // Not switched on: the rows do not count.
    expect([...formUnitIds(element).values()]).toEqual([['稽核'], ['稽核'], ['稽核']])
    const on = { ...element, plantPerPoint: [{ plant_id: 'KS' }] }
    expect([...formUnitIds(on).values()]).toEqual([['稽核'], ['財會', '人事'], ['稽核']])
    expect([...formUnitIds({ ...on, plantId: 'FQ' }).values()]).toEqual([['管理'], ['管理'], ['管理']])
  })
})

describe('blankAssessment', () => {
  it('is the version’s content with the plant’s unit names, nothing answered, no 關卡 or 整體結論', () => {
    const a = blankAssessment({
      templateName: '研發循環',
      layout: 'control_activity',
      year: 2027,
      content: CONTENT,
      unitIds: formUnitIds(base),
      unitName: (id) => `${id}單位`,
    })
    expect(a.template_name).toBe('研發循環')
    expect(a.annual_cycle.year).toBe(2027)
    expect(a.assessment_step).toEqual([])
    expect(a.assessment_conclusion).toEqual([])
    expect(a.assessment_section.map((s) => [s.name, s.level, s.code])).toEqual([['模具管理', 1, null], ['治具', 2, '1.1']])
    expect(a.assessment_section[0]!.assessment_control_point[1]!.assessment_control_point_unit).toEqual([
      { position: 1, assessing_unit_name: '資材單位', assessment_answer: null },
      { position: 2, assessing_unit_name: '品保單位', assessment_answer: null },
    ])
  })
})

describe('blankFormFileName', () => {
  it('names the year, the plant and the template, without characters a file name cannot have', () => {
    expect(blankFormFileName(2027, { factory_code: 'ZS', name: '中山富鴻齊' }, { code: 'CF_10', name: '研發循環' })).toBe('2027_ZS 中山富鴻齊_CF_10_研發循環_空白表單.pdf')
    expect(blankFormFileName(2027, { factory_code: 'SY', name: '台北/總公司' }, { code: 'A', name: '控制:環境' })).toBe('2027_SY 台北_總公司_A_控制_環境_空白表單.pdf')
  })
})
