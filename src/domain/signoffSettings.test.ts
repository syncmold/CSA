import { describe, expect, it } from 'vitest'
import type { LaunchCheck, RouteSummary } from '../api/approvalRoutes'
import type { PlantTemplate } from '../api/templateVersions'
import { countStates, routeBroken, routeProblemPlaces, settingsGroups, settingsRows, settingsState, signoffPath } from './signoffSettings'

const PASSES: LaunchCheck = {
  ready: true, no_steps: false, no_merge_steps: false, missing_units: [], unused_units: [], branch_first_step_not_editable: [], missing_links: [],
  audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [],
}
const UNASSIGNED = [
  { id: 's1', name: '自行檢查人員', branch_unit_id: 'u1', branch_unit_name: '財會單位' },
  { id: 's2', name: '廠區經理人', branch_unit_id: null, branch_unit_name: null },
]

function template(id: string, code: string, component: PlantTemplate['component'] = 'control_activities'): PlantTemplate {
  return { id, code, name: `${code} 循環`, component, cycle: component === 'control_activities' ? code : null, category_position: 0 }
}

function route(templateId: string, plantId: string, check: Partial<LaunchCheck> = {}): RouteSummary {
  return {
    id: `r-${templateId}-${plantId}`, template: { id: templateId, code: '', name: '', component: 'control_activities' }, plant: { id: plantId, factory_code: '', name: '' },
    launch_check: { ...PASSES, ...check }, step_count: 5, updated_at: '2026-11-20T08:00:00Z', updated_by: null, updated_by_name: null,
  } as RouteSummary
}

describe('settingsState', () => {
  it('is 流程異常 without a route', () => {
    expect(settingsState(undefined)).toEqual({ kind: 'broken', noRoute: true })
  })

  it('is 已就緒 when the 發起檢查 passes', () => {
    expect(settingsState(route('t', 'p'))).toEqual({ kind: 'ready' })
  })

  it('is 待指派 with how many 關卡 lack a 簽核人 when that is all that holds it back', () => {
    expect(settingsState(route('t', 'p', { ready: false, unassigned_steps: UNASSIGNED }))).toEqual({ kind: 'assign', missing: 2 })
  })

  it('is 流程異常 when the check fails for a reason this page does not list', () => {
    expect(settingsState(route('t', 'p', { ready: false }))).toEqual({ kind: 'broken', noRoute: false })
  })

  it('is 流程異常 when the route itself has something to fix, even with 關卡 to assign too', () => {
    const check = { ready: false, missing_units: [{ id: 'u2', name: '品保單位' }], unassigned_steps: UNASSIGNED }
    expect(settingsState(route('t', 'p', check))).toEqual({ kind: 'broken', noRoute: false })
  })
})

describe('routeBroken', () => {
  it('counts every problem of the route, and not the 關卡 without anyone', () => {
    const broken: Partial<LaunchCheck>[] = [
      { no_steps: true }, { no_merge_steps: true }, { audit_chief_not_last: true }, { pending_unit_points: 1 },
      { missing_units: [{ id: 'u', name: 'x' }] }, { unused_units: [{ id: 'u', name: 'x' }] },
      { branch_first_step_not_editable: [{ id: 'u', name: 'x' }] }, { missing_links: ['audit_chief'] },
    ]
    for (const over of broken) expect(routeBroken({ ...PASSES, ready: false, ...over })).toBe(true)
    expect(routeBroken({ ...PASSES, ready: false, unassigned_steps: UNASSIGNED })).toBe(false)
  })
})

describe('routeProblemPlaces', () => {
  it('puts each problem in the part of the route, or the 題庫, where it is fixed', () => {
    const at = (over: Partial<LaunchCheck>) => routeProblemPlaces({ ...PASSES, ready: false, ...over })
    expect(at({ missing_units: [{ id: 'u', name: 'x' }] })).toEqual({ branches: true, merged: false, template: false })
    expect(at({ branch_first_step_not_editable: [{ id: 'u', name: 'x' }] })).toEqual({ branches: true, merged: false, template: false })
    expect(at({ missing_links: ['taipei_auditor'] })).toEqual({ branches: false, merged: true, template: false })
    expect(at({ audit_chief_not_last: true })).toEqual({ branches: false, merged: true, template: false })
    expect(at({ pending_unit_points: 2 })).toEqual({ branches: false, merged: false, template: true })
    expect(at({ unassigned_steps: UNASSIGNED })).toEqual({ branches: false, merged: false, template: false })
  })
})

describe('settingsRows', () => {
  const plant = 'p-SY'

  it("lists the plant's 自評範本 in the order they came, each with its route on that plant if any", () => {
    const templates = [template('env', 'ECE_A00', 'control_environment'), template('sa', 'ESA_B00'), template('pu', 'EPU_B00')]
    const routes = [route('sa', 'p-SY'), route('pu', 'p-FQ')]
    const rows = settingsRows(templates, routes, plant)
    expect(rows.map((r) => r.template.code)).toEqual(['ECE_A00', 'ESA_B00', 'EPU_B00'])
    expect(rows.map((r) => r.route?.id ?? null)).toEqual([null, 'r-sa-p-SY', null])
    expect(rows.map((r) => r.state.kind)).toEqual(['broken', 'ready', 'broken'])
  })

  it('counts the states and keeps only the groups with rows, in the 組成要素 order', () => {
    const rows = settingsRows(
      [
        template('d', 'EMO_A00', 'monitoring'),
        template('a', 'ECE_A00', 'control_environment'),
        template('x', 'ESA_B00'),
        template('y', 'EPU_B00'),
      ],
      [route('x', 'p-SY'), route('y', 'p-SY', { ready: false, unassigned_steps: UNASSIGNED })],
      plant,
    )
    expect(countStates(rows)).toEqual({ ready: 1, assign: 1, broken: 2 })
    expect(settingsGroups(rows).map((g) => [g.component, g.rows.length])).toEqual([
      ['control_environment', 1],
      ['control_activities', 2],
      ['monitoring', 1],
    ])
  })
})

describe('signoffPath', () => {
  it('opens 簽核設定 on a plant, on 下次發出 unless an issued 年度 is named, and on a 自評範本 when one is', () => {
    expect(signoffPath('KH-HW')).toBe('/admin/signoff-settings?plant=KH-HW')
    expect(signoffPath('FQ', { year: 'next' })).toBe('/admin/signoff-settings?plant=FQ')
    expect(signoffPath('FQ', { year: 2026 })).toBe('/admin/signoff-settings?plant=FQ&year=2026')
    expect(signoffPath('SY', { template: 't-1' })).toBe('/admin/signoff-settings?plant=SY&template=t-1')
  })
})
