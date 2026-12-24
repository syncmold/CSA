import dayjs from 'dayjs'
import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import type { LaunchCandidate } from '../api/launch'
import {
  candidateKey,
  candidateProblem,
  canPick,
  departedFix,
  departedLabel,
  dueDisabled,
  filterScope,
  isYearFull,
  launchRefusal,
  launchScope,
  launchSelection,
  launchStatus,
  NO_DUES,
  pickDue,
  pickedDues,
  byPlantOrder,
  plantOptions,
  templateOptions,
  toCombos,
  uncheckAfter,
} from './launch'

const t = ((key: string, options?: Record<string, unknown>) =>
  options ? `${key}(${Object.values(options).join('|')})` : key) as unknown as TFunction

const ready = { ready: true, no_steps: false, no_merge_steps: false, missing_units: [], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [] }

const POSITION: Record<string, number> = { '01.1': 1, '02': 2, A: 3 }

// One 廠區 × 評估類別: the category is named after the template the plant chose for it. `unset` has no template yet;
// `no_effective` has one without a 生效 version; neither has a route to speak of.
function candidate(template: string, plant: string, problem: LaunchCandidate['problem'] = null, launchedYears: number[] = []): LaunchCandidate {
  const chosen = problem !== 'unset'
  const routed = chosen && problem !== 'no_route' && problem !== 'no_effective'
  return {
    category_id: `c-${template}`, component: 'control_activities', cycle: `${template} 循環`, category_position: POSITION[template] ?? 9,
    template_id: chosen ? `t-${template}` : null, template_code: chosen ? template : null, template_name: chosen ? `${template} 範本` : null,
    version_no: chosen && problem !== 'no_effective' ? 1 : null,
    plant_id: `p-${plant}`, factory_code: plant, plant_name: `${plant} 廠`,
    route_id: routed ? `r-${template}-${plant}` : null,
    step_count: routed ? 3 : 0,
    problem,
    launch_check: !routed ? null : problem === 'not_ready' ? { ...ready, ready: false, missing_units: [{ id: 'u', name: '品保單位' }] } : ready,
    launched_years: launchedYears,
  }
}

const codes = (cs: LaunchCandidate[]) => cs.map((c) => `${c.template_code}@${c.factory_code}`)

describe('isYearFull', () => {
  it('is full once every combination has been launched that year, not before', () => {
    const rows = [candidate('02', 'FQ', null, [2027]), candidate('02', 'GT', 'no_route')]
    expect(isYearFull(rows, 2027)).toBe(false)
    expect(isYearFull([rows[0]!], 2027)).toBe(true)
    expect(isYearFull([], 2027)).toBe(false)
  })

  it('does not wait for the 評估類別 a plant has not chosen a 自評範本 for', () => {
    expect(isYearFull([candidate('02', 'FQ', null, [2027]), candidate('A', 'FQ', 'unset')], 2027)).toBe(true)
    expect(isYearFull([candidate('A', 'FQ', 'unset')], 2027)).toBe(false)
  })
})

describe('rows a launch cannot take yet (Q165)', () => {
  const rows = [candidate('02', 'FQ'), candidate('A', 'FQ', 'unset'), candidate('01.1', 'FQ', 'no_effective'), candidate('A', 'GT', 'no_route')]
  const none = { plants: [], unchecked: new Set<string>(), year: 2030 }

  it('cannot tick a row without a 自評範本 or without a 生效 version; a missing route can still be ticked', () => {
    expect(rows.map(canPick)).toEqual([true, false, false, true])
  })

  it('shows them, counts them under 還不能發起, and never sends or is blocked by them', () => {
    const s = launchSelection(rows, none)
    expect(s.visible).toHaveLength(4)
    expect(s.counts).toEqual({ all: 4, ready: 1, problem: 3, launched: 0 })
    expect(codes(s.selectable)).toEqual(['02@FQ', 'A@GT'])
    expect(codes(s.blocked)).toEqual(['A@GT'])
  })

  it('tells two unset rows of one 廠區 apart by 評估類別', () => {
    expect(candidateKey(candidate('A', 'FQ', 'unset'))).not.toBe(candidateKey(candidate('02', 'FQ', 'unset')))
  })
})

describe('the 自評範本 filter (Q165)', () => {
  const rows = [candidate('A', 'FQ'), candidate('02', 'FQ'), candidate('02', 'GT', 'no_route'), candidate('01.1', 'GT', 'unset'), candidate('01.1', 'TC')]
  const none = { plants: [], unchecked: new Set<string>(), year: 2030 }

  it('lists each chosen 自評範本 once, in 評估類別 order', () => {
    expect(templateOptions(rows).map((o) => o.template_code)).toEqual(['01.1', '02', 'A'])
  })

  it('shows, counts and launches only the chosen 範本; rows without a 範本 drop out', () => {
    const s = launchSelection(rows, { ...none, templates: ['t-02', 't-01.1'] })
    expect(codes(s.visible)).toEqual(['02@FQ', '02@GT', '01.1@TC'])
    expect(s.counts).toEqual({ all: 3, ready: 2, problem: 1, launched: 0 })
    expect(codes(s.picked)).toEqual(['02@FQ', '02@GT', '01.1@TC'])
  })

  it('narrows the 廠區 filter and is named after it', () => {
    expect(codes(launchSelection(rows, { ...none, plants: ['p-FQ'], templates: ['t-02'] }).visible)).toEqual(['02@FQ'])
    expect(filterScope(t, rows, ['p-FQ'], 'all', [], ['t-02', 't-A'])).toBe('launch:scopeTemplates(FQ FQ 廠|02launch:listSeparatorA)')
    expect(filterScope(t, rows, [], 'ready', [], ['t-02'])).toBe('launch:scopeStatus(launch:scopeTemplates(launch:allPlants|02)|launch:status.ready)')
  })
})

describe('launchSelection', () => {
  const rows = [
    candidate('02', 'FQ', null, [2027]),
    candidate('A', 'FQ', 'no_route'),
    candidate('01.1', 'FQ', 'not_ready'),
    candidate('02', 'GT'),
    candidate('A', 'GT', 'no_route'),
    candidate('02', 'TC'),
  ]
  const none = { plants: [], unchecked: new Set<string>(), year: 2027 }

  it('launches every combination that has not been unchecked or launched this year', () => {
    const unchecked = new Set([candidateKey(rows[1]!)])
    const s = launchSelection(rows, { ...none, unchecked })
    expect(codes(s.selectable)).toEqual(['A@FQ', '01.1@FQ', '02@GT', 'A@GT', '02@TC'])
    expect(toCombos(s.picked)).toEqual([
      { template_id: 't-01.1', plant_id: 'p-FQ' },
      { template_id: 't-02', plant_id: 'p-GT' },
      { template_id: 't-A', plant_id: 'p-GT' },
      { template_id: 't-02', plant_id: 'p-TC' },
    ])
  })

  it('counts a combination launched in another year as not launched', () => {
    expect(codes(launchSelection(rows, { ...none, year: 2028 }).selectable)).toContain('02@FQ')
  })

  it('shows, counts and launches only the chosen 廠區; the filtered-out ones are never sent', () => {
    const s = launchSelection(rows, { ...none, plants: ['p-GT'] })
    expect(codes(s.visible)).toEqual(['02@GT', 'A@GT'])
    expect(codes(s.picked)).toEqual(['02@GT', 'A@GT'])
    expect(codes(s.blocked)).toEqual(['A@GT']) // FQ's combinations without a route do not block a GT launch
  })

  it('shows the launched combinations of the chosen 廠區 without making them selectable', () => {
    const s = launchSelection(rows, { ...none, plants: ['p-FQ'] })
    expect(codes(s.visible)).toEqual(['02@FQ', 'A@FQ', '01.1@FQ'])
    expect(codes(s.selectable)).toEqual(['A@FQ', '01.1@FQ'])
  })

  it('is blocked by the checked combinations whose route cannot be launched, and only those', () => {
    expect(codes(launchSelection(rows, none).blocked)).toEqual(['A@FQ', '01.1@FQ', 'A@GT'])
    const unchecked = new Set([rows[1]!, rows[2]!, rows[4]!].map(candidateKey))
    expect(launchSelection(rows, { ...none, unchecked }).blocked).toEqual([])
  })

  it('keeps what the hidden rows had when 全選 is toggled for the filtered ones', () => {
    const hidden = new Set([candidateKey(rows[5]!)]) // 02@TC unchecked before filtering on GT
    const gt = launchSelection(rows, { ...none, plants: ['p-GT'], unchecked: hidden })
    const cleared = uncheckAfter(hidden, gt.selectable, [])
    expect([...cleared].sort()).toEqual([rows[3]!, rows[4]!, rows[5]!].map(candidateKey).sort())
    expect([...uncheckAfter(cleared, gt.selectable, gt.selectable.map(candidateKey))]).toEqual([candidateKey(rows[5]!)])
  })
})

describe('the 狀態 filter (#125)', () => {
  const rows = [
    candidate('02', 'FQ', null, [2027]),
    candidate('A', 'FQ', 'no_route'),
    candidate('01.1', 'FQ', 'not_ready'),
    candidate('02', 'GT'),
    candidate('A', 'GT', 'no_coordinator', [2027]),
    candidate('02', 'TC'),
  ]
  const none = { plants: [], unchecked: new Set<string>(), year: 2027 }

  it('puts a combination launched this year under 已發起 whatever its route, the rest under 可發起 or 流程有問題', () => {
    expect(rows.map((c) => launchStatus(c, 2027))).toEqual(['launched', 'problem', 'problem', 'ready', 'launched', 'ready'])
    expect(launchStatus(rows[0]!, 2028)).toBe('ready')
  })

  it('counts each 狀態 within the chosen 廠區', () => {
    expect(launchSelection(rows, none).counts).toEqual({ all: 6, ready: 2, problem: 2, launched: 2 })
    expect(launchSelection(rows, { ...none, plants: ['p-FQ'], status: 'ready' }).counts).toEqual({ all: 3, ready: 0, problem: 2, launched: 1 })
  })

  it('shows and launches only the 可發起 ones when 可發起 is chosen, so a missing route no longer blocks', () => {
    const s = launchSelection(rows, { ...none, status: 'ready' })
    expect(codes(s.visible)).toEqual(['02@GT', '02@TC'])
    expect(codes(s.picked)).toEqual(['02@GT', '02@TC'])
    expect(s.blocked).toEqual([])
  })

  it('narrows the 廠區 filter rather than replacing it', () => {
    expect(codes(launchSelection(rows, { ...none, plants: ['p-FQ'], status: 'problem' }).visible)).toEqual(['A@FQ', '01.1@FQ'])
    expect(codes(launchSelection(rows, { ...none, plants: ['p-GT'], status: 'launched' }).selectable)).toEqual([])
  })

  it('names the chosen 狀態 after the 廠區, and nothing for 全部', () => {
    expect(filterScope(t, rows, [])).toBe('launch:allPlants')
    expect(filterScope(t, rows, ['p-GT'], 'ready')).toBe('launch:scopeStatus(GT GT 廠|launch:status.ready)')
  })
})

describe('plantOptions and launchScope', () => {
  const rows = [candidate('02', 'GT'), candidate('02', 'FQ'), candidate('A', 'FQ'), candidate('02', 'TC')]

  it('lists each 廠區 once, by 廠區代碼 when no order is given', () => {
    expect(plantOptions(rows).map((p) => p.factory_code)).toEqual(['FQ', 'GT', 'TC'])
  })

  it('orders the table by the 廠區 menu, each 廠區 keeping its 範本 order', () => {
    expect(byPlantOrder(rows, ['p-TC', 'p-FQ']).map((r) => `${r.factory_code} ${r.template_code}`)).toEqual(['TC 02', 'FQ 02', 'FQ A', 'GT 02'])
  })

  it('follows the 廠區主檔 order like the other pages, 廠區 it does not list last by 廠區代碼', () => {
    expect(plantOptions(rows, ['p-TC', 'p-GT']).map((p) => p.factory_code)).toEqual(['TC', 'GT', 'FQ'])
    expect(launchScope(t, rows.slice(0, 3), ['p-GT', 'p-FQ'])).toBe('launch:scopeItem(GT GT 廠|1)launch:listSeparatorlaunch:scopeItem(FQ FQ 廠|2)')
  })

  it('says how many 自評表 each 廠區 gets', () => {
    expect(launchScope(t, rows.slice(0, 3))).toBe('launch:scopeItem(FQ FQ 廠|2)launch:listSeparatorlaunch:scopeItem(GT GT 廠|1)')
  })
})

describe('launchRefusal', () => {
  it('words each refusal of tpl_launch_cycle', () => {
    expect(launchRefusal(t, 2027, { ok: false, error: 'already_launched', launched: [candidate('02', 'FQ', null, [2027])] })).toBe(
      'launch:refused.alreadyLaunched(2027|02 02 範本 × FQ FQ 廠)',
    )
    expect(launchRefusal(t, 2027, { ok: false, error: 'no_combos' })).toBe('launch:refused.noCombos')
    expect(launchRefusal(t, 2027, { ok: false, error: 'invalid_combo', invalid: [] })).toBe('launch:refused.stale')
    expect(
      launchRefusal(t, 2027, { ok: false, error: 'missing_route', missing: [candidate('A', 'FQ', 'no_route'), candidate('01.1', 'FQ', 'not_ready')] }),
    ).toBe('launch:refused.missingRoute(A A 範本 × FQ FQ 廠launch:listSeparator01.1 01.1 範本 × FQ FQ 廠)')
    expect(launchRefusal(t, 2027, { ok: false, error: 'missing_route', missing: [candidate('A', 'FQ', 'no_route')] }, (text) => `vi:${text}`)).toBe(
      'launch:refused.missingRoute(A vi:A 範本 × FQ FQ 廠)',
    )
  })

  it('counts who on the routes has left; the page lists them, each with where to replace them (Q147 (4))', () => {
    const at = { template_id: 't', template_code: 'FQ-02', template_name: '銷售', plant_id: 'p', factory_code: 'KH-HW', plant_name: '高雄', step_id: 's' }
    const departed = [
      { ...at, step: '部門主管', branch_unit_name: '財務部', link: null, emp_id: 'FQ1021', name: '許文彬' },
      { ...at, step: '廠區經理人', branch_unit_name: null, link: null, emp_id: 'FQ9001', name: null },
      { ...at, step: '台北稽核人員', branch_unit_name: null, link: 'taipei_auditor', emp_id: 'SS1', name: '王' },
    ]
    expect(launchRefusal(t, 2027, { ok: false, error: 'departed_signers', departed })).toBe('launch:refused.departedSigners(3)')
    expect(departed.map((d) => departedLabel(t, d))).toEqual([
      'launch:departedItem(FQ-02|KH-HW 高雄|財務部・部門主管|許文彬（FQ1021）)',
      'launch:departedItem(FQ-02|KH-HW 高雄|廠區經理人|FQ9001)',
      'launch:departedLinkedItem(FQ-02|KH-HW 高雄|台北稽核人員|王（SS1）)',
    ])
    // 越南文、泰文介面：單位與關卡名稱換成譯文
    expect(departedLabel(t, departed[0]!, (text) => `vi:${text}`)).toBe('launch:departedItem(FQ-02|KH-HW 高雄|vi:財務部・vi:部門主管|許文彬（FQ1021）)')
    // 指派 on that 題庫's route, on 下次發出; a 連動關卡 follows 人員管理.
    expect(departed.map(departedFix)).toEqual([
      { to: '/admin/signoff-settings?plant=KH-HW&template=t', label: 'toAssignReplace' },
      { to: '/admin/signoff-settings?plant=KH-HW&template=t', label: 'toAssignReplace' },
      { to: '/admin/access', label: 'toAccessReplace' },
    ])
  })
})

describe('candidateProblem', () => {
  const unassigned = [{ id: 's', name: '部門主管', branch_unit_id: 'u', branch_unit_name: '品保單位' }]
  it('reads a route whose only fault is 關卡 nobody is 分派 to as 還沒分派 (Q147)', () => {
    const c = { ...candidate('02', 'FQ', 'not_ready'), launch_check: { ...ready, ready: false, unassigned_steps: unassigned } }
    expect(candidateProblem(c)).toBe('unassigned')
  })
  it('keeps a route with other faults 流程未通過, and every other answer as the database gave it', () => {
    const c = candidate('02', 'FQ', 'not_ready')
    expect(candidateProblem({ ...c, launch_check: { ...c.launch_check!, unassigned_steps: unassigned } })).toBe('not_ready')
    expect(candidateProblem(c)).toBe('not_ready')
    expect(candidateProblem(candidate('02', 'FQ', 'no_route'))).toBe('no_route')
    expect(candidateProblem(candidate('02', 'FQ', 'no_coordinator'))).toBe('no_coordinator')
    expect(candidateProblem(candidate('02', 'FQ'))).toBeNull()
  })
})

describe('兩個截止日 (Q195)', () => {
  const day = (offset: number) => dayjs().startOf('day').add(offset, 'day')

  it('廠區截止日從今天起；稽核截止日從廠區截止日起，同一天可以', () => {
    expect([-1, 0, 1].map((n) => dueDisabled(NO_DUES, 'plant')(day(n)))).toEqual([true, false, false])
    expect([-1, 0].map((n) => dueDisabled(NO_DUES, 'audit')(day(n)))).toEqual([true, false])
    const picked = pickDue(NO_DUES, 'plant', day(10))
    expect([9, 10, 11].map((n) => dueDisabled(picked, 'audit')(day(n)))).toEqual([true, false, false])
    // 改廠區截止日不受已選的稽核截止日限制
    expect(dueDisabled(pickDue(picked, 'audit', day(20)), 'plant')(day(30))).toBe(false)
  })

  it('兩個都選了才能發起；廠區截止日改到稽核截止日之後，稽核截止日要重選', () => {
    const plant = pickDue(NO_DUES, 'plant', dayjs('2099-01-31'))
    expect(pickedDues(plant)).toBeNull()
    const both = pickDue(plant, 'audit', dayjs('2099-02-28'))
    expect(pickedDues(both)).toEqual({ plant: '2099-01-31', audit: '2099-02-28' })
    expect(pickedDues(pickDue(both, 'plant', dayjs('2099-02-28')))).toEqual({ plant: '2099-02-28', audit: '2099-02-28' })
    expect(pickDue(both, 'plant', dayjs('2099-03-01')).audit).toBeNull()
    expect(pickedDues(pickDue(both, 'plant', null))).toBeNull()
  })
})
