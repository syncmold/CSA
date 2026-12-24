// 資料 API 接縫: 自評表發起讀自評範本（Q165）。發起名單 `tpl_launch_candidates`、發起 `tpl_launch_cycle`，以及發起檢查看
// 「這個廠區實際會用的自評單位」。都以稽核主管的 CSA session 走 PostgREST；service_role 只用來準備與清理。
// 年度用 33000 區間（helpers.ts 的表）；每次執行建立自己的範本、廠區、單位與流程，結束時全部清掉。
// 名單是「每個廠區 × 每個評估類別」，會帶到別的測試檔與種子的廠區；斷言只看自己建的廠區，發起一律指定組合。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { LaunchCandidate } from '../../src/api/launch'
import {
  admin, directDb, insertRow, listPeople, loginAs, makeTplRoute, makeTplTemplate, noUnitId, ok, promoteToAuditAdmin, requirePostgrest, tplCategoryId as category, unlistPeople, withCoordinators,
  type TplSection,
} from './helpers'

const RUN = `G${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { chief: `${RUN}A`, first: `${RUN}B`, manager: `${RUN}C`, outsider: `${RUN}D` }
const FACTORY = { ready: `${RUN}P1`, bare: `${RUN}P2` }
// 1000 區間：要比 template_versions 的 32000 小——那一檔測「最新一個有選用的年度」，全庫最大的選用年度得是它的；
// 也比真實年度小，這裡讀到的範本選用就只有自己寫的。
const YEAR = 1000 + Math.floor(Math.random() * 900) // 會用到 YEAR、YEAR + 1
const PLANT_DUE = '2099-11-30'
const DUE = '2099-12-31'
const UNIT = { a: `${RUN}資材`, b: `${RUN}品保`, c: `${RUN}倉管` }
const ID: Record<string, string> = {}

let chief: SupabaseClient

const code = (s: string) => `${RUN}${s}`

interface Version { id: string; no: number; updated_at: string }

async function versions(templateId: string): Promise<Version[]> {
  return ok(await admin.from('tpl_version').select('id,no,updated_at').eq('template_id', templateId).order('no')) as Version[]
}

/** A 自評範本 in `categoryId` whose 第 1 版 holds `sections`; 生效 unless `effective` is false. */
function template(c: string, categoryId: string, sections: TplSection[], options: { elementUnit?: string | null; effective?: boolean } = {}): Promise<string> {
  return makeTplTemplate(chief, code(c), categoryId, sections, { name: `${c} 範本`, ...options })
}

const select = (year: number, plant: string, cat: string, tpl: string | null, notApplicable = false) =>
  chief.rpc('tpl_set_selection', { p_year: year, p_plant_id: ID[plant], p_category_id: ID[cat], p_template_id: tpl ? ID[tpl] : null, p_not_applicable: notApplicable })

/** 這次自己建的兩個廠區的列，`評估類別 key@廠區 key` → 那一列（只列有名字的評估類別）。 */
async function own(client: SupabaseClient, year = YEAR): Promise<Record<string, LaunchCandidate>> {
  const rows = ok(await client.rpc('tpl_launch_candidates', { p_year: year })) as LaunchCandidate[]
  const cat = Object.fromEntries(['purchase', 'sales', 'production', 'environment', 'risk'].map((k) => [ID[k], k]))
  const plant = { [ID.ready!]: 'ready', [ID.bare!]: 'bare' }
  return Object.fromEntries(rows.flatMap((r) => (plant[r.plant_id] && cat[r.category_id] ? [[`${cat[r.category_id]}@${plant[r.plant_id]}`, r]] : [])))
}

const combo = (tpl: string, plant: string) => ({ template_id: ID[tpl]!, plant_id: ID[plant]! })

/** 某個控制要點在自評範本裡跨版本不變的 key（廠區指定單位用它認題目）。 */
async function pointKey(templateId: string, text: string): Promise<string> {
  const [v] = (await versions(templateId)).slice(-1)
  const rows = ok(await admin.from('tpl_control_point').select('key,text,tpl_section!inner(version_id)').eq('tpl_section.version_id', v!.id)) as { key: string; text: string }[]
  return rows.find((r) => r.text === text)!.key
}

const plantUnits = (tpl: string, key: string, units: string[]) =>
  chief.rpc('tpl_set_plant_units', { p_plant_id: ID.ready, p_template_id: ID[tpl], p_point_key: key, p_unit_ids: units.map((u) => ID[u]) })

interface Tree {
  id: string
  template_id: string | null
  tpl_template_id: string | null
  tpl_version_no: number | null
  template_code: string
  template_name: string
  template_layout: string
  assessment_section: { position: number; name: string; level: number; assessment_control_point: { position: number; text: string; is_reverse: boolean; assessment_control_point_unit: { position: number; assessing_unit_name: string }[] }[] }[]
  assessment_step: { position: number; name: string; state: string; signer_emp_id: string; editable_unit_name: string | null }[]
}

const TREE =
  'id,template_id,tpl_template_id,tpl_version_no,template_code,template_name,template_layout,' +
  'assessment_section(position,name,level,assessment_control_point(position,text,is_reverse,assessment_control_point_unit(position,assessing_unit_name))),' +
  'assessment_step(position,name,state,signer_emp_id,editable_unit_name)'

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position)

async function issued(year: number, tpl: string, plant: string): Promise<Tree> {
  const cycle = ok(await admin.from('annual_cycle').select('id').eq('year', year).single<{ id: string }>())
  return ok(await admin.from('assessment').select(TREE).eq('cycle_id', cycle.id).eq('tpl_template_id', ID[tpl]).eq('plant_id', ID[plant]).single<Tree>())
}

/** 自評表的內容，照紙本順序：[章名, 層級, [[控制要點, 反向題, [自評單位]]]]。 */
const content = (a: Tree) =>
  byPosition(a.assessment_section).map((s) => [
    s.name, s.level,
    byPosition(s.assessment_control_point).map((p) => [p.text, p.is_reverse, byPosition(p.assessment_control_point_unit).map((u) => u.assessing_unit_name)]),
  ])

const launch = (year: number, combos: unknown, departed: string[] = []) =>
  chief.rpc('tpl_launch_cycle', { p_year: year, p_plant_due_date: PLANT_DUE, p_due_date: DUE, p_combos: combos, p_departed: departed })

beforeAll(async () => {
  await requirePostgrest()
  for (const [who, name] of [[EMP.chief, '丙'], [EMP.first, '甲'], [EMP.manager, '乙'], [EMP.outsider, '丁']] as const) await loginAs(who, name)
  await promoteToAuditAdmin(EMP.chief)
  await listPeople(EMP.chief, EMP.manager)
  chief = await loginAs(EMP.chief, '丙')

  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.ready = (await insertRow('plant', { factory_code: FACTORY.ready, name: `${RUN}廠`, company_id: ID.company })).id
  ID.bare = (await insertRow('plant', { factory_code: FACTORY.bare, name: `${RUN}空廠`, company_id: ID.company })).id
  for (const [key, name] of Object.entries(UNIT)) ID[key] = (await insertRow('assessing_unit', { name })).id
  ID.purchase = await category('control_activities', '採購及付款循環')
  ID.sales = await category('control_activities', '銷售及收款循環')
  ID.production = await category('control_activities', '生產循環')
  ID.environment = await category('control_environment', null)
  ID.risk = await category('risk_assessment', null)

  // 控制作業：三題，用到資材、品保兩個單位；要素類：整份一個單位（資材）；還有一份只有編修中的版本。
  ID.cyc = await template('cyc', ID.purchase, [
    { name: '一、請購', points: [{ text: '要點一', unit_ids: [ID.a] }, { text: '要點二', unit_ids: [ID.a, ID.b], is_reverse: true }] },
    { name: '（一）驗收', level: 2, points: [{ text: '要點三', unit_ids: [ID.b] }] },
  ])
  ID.env = await template('env', ID.environment, [{ name: '誠信', points: [{ text: '環境一' }, { text: '環境二' }] }], { elementUnit: ID.a! })
  ID.draft = await template('draft', ID.sales, [{ name: '一、接單', points: [{ text: '草稿題', unit_ids: [ID.a] }] }], { effective: false })

  // ready 廠：採購選 cyc、控制環境選 env、銷售選還沒生效的那一份、生產標成本廠沒有、風險評估還沒選；bare 廠只選了 cyc。
  ok(await select(YEAR, 'ready', 'purchase', 'cyc'))
  ok(await select(YEAR, 'ready', 'environment', 'env'))
  ok(await select(YEAR, 'ready', 'sales', 'draft'))
  ok(await select(YEAR, 'ready', 'production', null, true))
  ok(await select(YEAR, 'bare', 'purchase', 'cyc'))

  const audit = [
    { name: '台北稽核人員', group: 'audit_review' as const, signer: EMP.chief, unitId: null },
    { name: '稽核主管', group: 'audit_review' as const, signer: EMP.chief, unitId: null },
  ]
  ID.cycRoute = await makeTplRoute(ID.cyc, ID.ready, [
    { name: '自行檢查人員－資材', group: 'plant', signer: EMP.first, unitId: ID.a! },
    { name: '自行檢查人員－品保', group: 'plant', signer: EMP.manager, unitId: ID.b! },
    ...audit,
  ])
  ID.envRoute = await makeTplRoute(ID.env, ID.ready, [{ name: '自行檢查人員－資材', group: 'plant', signer: EMP.first, unitId: ID.a! }, ...audit])
  await insertRow('plant_coordinator', { plant_id: ID.ready, emp_id: EMP.manager })
})

afterAll(async () => {
  await admin.from('annual_cycle').delete().gte('year', YEAR).lte('year', YEAR + 1)
  await admin.from('tpl_launch').delete().gte('year', YEAR).lte('year', YEAR + 1)
  await admin.from('tpl_selection').delete().in('plant_id', [ID.ready, ID.bare].filter(Boolean))
  await admin.from('tpl_selection_year').delete().gte('year', YEAR).lte('year', YEAR + 1)
  await admin.from('plant_coordinator').delete().in('plant_id', [ID.ready, ID.bare].filter(Boolean))
  await admin.from('approval_route').delete().in('plant_id', [ID.ready, ID.bare].filter(Boolean))
  await admin.from('tpl_template').delete().like('code', `${RUN}%`)
  await unlistPeople(RUN)
  await admin.from('plant').delete().in('factory_code', Object.values(FACTORY))
  await admin.from('assessing_unit').delete().in('name', Object.values(UNIT))
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
})

describe('發起名單 tpl_launch_candidates', () => {
  it('一個廠區 × 評估類別一列：選用的範本、會發出的版本、流程能不能發起', async () => {
    const rows = await own(chief)
    expect(rows['purchase@ready']).toMatchObject({
      component: 'control_activities', cycle: '採購及付款循環',
      template_id: ID.cyc, template_code: code('cyc'), template_name: 'cyc 範本', version_no: 1,
      factory_code: FACTORY.ready, route_id: ID.cycRoute, step_count: 4, problem: null, launched_years: [],
      launch_check: { ready: true },
    })
    expect(rows['environment@ready']).toMatchObject({ component: 'control_environment', cycle: null, template_id: ID.env, version_no: 1, problem: null })
    expect(rows['purchase@bare']).toMatchObject({ template_id: ID.cyc, route_id: null, step_count: 0, problem: 'no_route', launch_check: null })
  })

  it('還沒選範本的列沒有範本；選了沒有生效版本的範本說 no_effective；標成本廠沒有的不列', async () => {
    const rows = await own(chief)
    expect(rows['risk@ready']).toMatchObject({ template_id: null, template_code: null, version_no: null, route_id: null, problem: 'unset' })
    expect(rows['sales@ready']).toMatchObject({ template_id: ID.draft, version_no: null, problem: 'no_effective' })
    expect(rows).not.toHaveProperty('production@ready')
  })

  it('只有稽核端有列：一般使用者與廠區管理員都拿不到', async () => {
    expect(await own(await loginAs(EMP.outsider, '丁'))).toEqual({})
    expect(await own(await loginAs(EMP.manager, '乙'))).toEqual({})
  })
})

describe('發起檢查看這個廠區實際會用的自評單位', () => {
  it('廠區把題目改給流程沒有分流的單位，就缺那個單位；流程有分流卻沒有題目用到，就是多的', async () => {
    const [k1, k2, k3] = await Promise.all(['要點一', '要點二', '要點三'].map((text) => pointKey(ID.cyc!, text)))
    try {
      ok(await plantUnits('cyc', k1!, ['c']))
      expect((await own(chief))['purchase@ready']).toMatchObject({ problem: 'not_ready', launch_check: { ready: false, missing_units: [{ name: UNIT.c }], unused_units: [] } })

      ok(await plantUnits('cyc', k1!, []))
      ok(await plantUnits('cyc', k2!, ['a']))
      ok(await plantUnits('cyc', k3!, ['a']))
      expect((await own(chief))['purchase@ready']).toMatchObject({ problem: 'not_ready', launch_check: { ready: false, missing_units: [], unused_units: [{ name: UNIT.b }] } })
    } finally {
      for (const k of [k1!, k2!, k3!]) ok(await plantUnits('cyc', k, []))
    }
    expect((await own(chief))['purchase@ready']).toMatchObject({ problem: null })
    // 別的廠區不受影響：只看自己的指定
    expect((await own(chief))['purchase@bare']).toMatchObject({ problem: 'no_route' })
  })
})

describe('發起 tpl_launch_cycle', () => {
  it('只有稽核主管能發起', async () => {
    const outsider = await loginAs(EMP.outsider, '丁')
    expect((await outsider.rpc('tpl_launch_cycle', { p_year: YEAR, p_plant_due_date: PLANT_DUE, p_due_date: DUE, p_combos: [combo('cyc', 'ready')] })).error?.code).toBe('42501')
    expect((await outsider.rpc('tpl_launch_signers', { p_combos: [combo('cyc', 'ready')] })).error?.code).toBe('42501')
  })

  it('有一格還不能發起就整批拒絕，什麼都不建立', async () => {
    const result = ok(await launch(YEAR, [combo('cyc', 'ready'), combo('cyc', 'bare'), combo('draft', 'ready')]))
    expect(result).toMatchObject({ ok: false, error: 'missing_route' })
    // 可以發起的那一格不列；其餘照廠區、評估類別的順序
    expect((result as unknown as { missing: LaunchCandidate[] }).missing.map((m) => [m.template_code, m.factory_code, m.problem])).toEqual([
      [code('draft'), FACTORY.ready, 'no_effective'],
      [code('cyc'), FACTORY.bare, 'no_route'],
    ])
    expect(ok(await admin.from('annual_cycle').select('id').eq('year', YEAR))).toEqual([])
  })

  it('這個年度這個廠區沒選的範本不能發', async () => {
    expect(ok(await launch(YEAR, [combo('env', 'bare')]))).toMatchObject({ ok: false, error: 'invalid_combo', invalid: [combo('env', 'bare')] })
    expect(ok(await launch(YEAR, [{ template_id: 'x', plant_id: ID.ready }]))).toMatchObject({ ok: false, error: 'invalid_combo' })
  })

  it('流程上有人已離職就拒絕，列出是誰', async () => {
    expect(ok(await chief.rpc('tpl_launch_signers', { p_combos: [combo('cyc', 'ready')] }))).toEqual(expect.arrayContaining([EMP.first, EMP.manager]))
    const result = ok(await launch(YEAR, [combo('cyc', 'ready')], [EMP.manager.toLowerCase()]))
    expect(result).toMatchObject({
      ok: false, error: 'departed_signers',
      departed: [{ template_code: code('cyc'), factory_code: FACTORY.ready, step: '自行檢查人員－品保', branch_unit_name: UNIT.b, emp_id: EMP.manager }],
    })
  })

  it('第一次發起兩個截止日都要給，稽核截止日不能早於廠區截止日（Q195）；不合就不建立年度作業', async () => {
    const dues = (plant: string | null, audit: string | null) =>
      chief.rpc('tpl_launch_cycle', { p_year: YEAR, p_plant_due_date: plant, p_due_date: audit, p_combos: [combo('cyc', 'ready')] })
    for (const [plant, audit] of [[null, DUE], [PLANT_DUE, null], [DUE, PLANT_DUE]] as const) expect((await dues(plant, audit)).error?.code).toBe('22023')
    expect(ok(await admin.from('annual_cycle').select('id').eq('year', YEAR))).toEqual([])
  })

  it('發出生效版本的內容與這個廠區的自評單位，凍結進自評表，並鎖住那一格的選用', async () => {
    const k3 = await pointKey(ID.cyc!, '要點三')
    ok(await plantUnits('cyc', k3, ['b', 'a'])) // 這個廠區的要點三由品保、資材兩個單位作答
    const result = ok(await launch(YEAR, [combo('cyc', 'ready'), combo('env', 'ready')]))
    expect(result).toMatchObject({ ok: true, top_up: false, plant_due_date: PLANT_DUE, due_date: DUE, assessments: 2 })

    const cyc = await issued(YEAR, 'cyc', 'ready')
    expect(cyc).toMatchObject({ template_id: null, tpl_template_id: ID.cyc, tpl_version_no: 1, template_code: code('cyc'), template_name: 'cyc 範本', template_layout: 'control_activity' })
    expect(content(cyc)).toEqual([
      ['一、請購', 1, [['要點一', false, [UNIT.a]], ['要點二', true, [UNIT.a, UNIT.b]]]],
      ['（一）驗收', 2, [['要點三', false, [UNIT.b, UNIT.a]]]],
    ])
    // 流程上的人照抄；兩條分流同時開始
    expect(byPosition(cyc.assessment_step).map((s) => [s.name, s.signer_emp_id, s.editable_unit_name, s.state])).toEqual([
      ['自行檢查人員－資材', EMP.first, UNIT.a, 'current'],
      ['自行檢查人員－品保', EMP.manager, UNIT.b, 'current'],
      ['台北稽核人員', expect.any(String), null, 'pending'],
      ['稽核主管', expect.any(String), null, 'pending'],
    ])

    const env = await issued(YEAR, 'env', 'ready')
    expect(env).toMatchObject({ template_layout: 'element', tpl_version_no: 1 })
    expect(content(env)).toEqual([['誠信', 1, [['環境一', false, [UNIT.a]], ['環境二', false, [UNIT.a]]]]])

    // 第 1 關的人在我的待簽看得到
    const first = await loginAs(EMP.first, '甲')
    const pending = ok(await first.from('my_pending_assessment').select('assessment_id').eq('year', YEAR)) as { assessment_id: string }[]
    expect(pending.map((p) => p.assessment_id).sort()).toEqual([cyc.id, env.id].sort())

    // 鎖格：名單說已發起，選用不能再換
    expect(ok(await admin.from('tpl_launch').select('category_id,template_id,version_no').eq('year', YEAR).eq('plant_id', ID.ready).order('version_no')))
      .toEqual(expect.arrayContaining([{ category_id: ID.purchase, template_id: ID.cyc, version_no: 1 }, { category_id: ID.environment, template_id: ID.env, version_no: 1 }]))
    expect((await own(chief))['purchase@ready']).toMatchObject({ problem: null, launched_years: [YEAR], version_no: 1 })
    expect((await select(YEAR, 'ready', 'purchase', null)).error).toMatchObject({ hint: 'launched' })
  })

  it('同一年同一格不發第二次；同年度再發別的廠區是追加，沿用兩個截止日', async () => {
    expect(ok(await launch(YEAR, [combo('cyc', 'ready')]))).toMatchObject({ ok: false, error: 'already_launched', launched: [{ template_code: code('cyc'), factory_code: FACTORY.ready }] })

    await makeTplRoute(ID.cyc!, ID.bare!, [
      { name: '自行檢查人員－資材', group: 'plant', signer: EMP.first, unitId: ID.a! },
      { name: '自行檢查人員－品保', group: 'plant', signer: EMP.manager, unitId: ID.b! },
      { name: '台北稽核人員', group: 'audit_review', signer: EMP.chief, unitId: null },
      { name: '稽核主管', group: 'audit_review', signer: EMP.chief, unitId: null },
    ])
    const topUp = ok(await withCoordinators([ID.bare!], () => chief.rpc('tpl_launch_cycle', { p_year: YEAR, p_plant_due_date: '2100-01-01', p_due_date: '2100-02-01', p_combos: [combo('cyc', 'bare')] })))
    expect(topUp).toMatchObject({ ok: true, top_up: true, plant_due_date: PLANT_DUE, due_date: DUE, assessments: 1 })
    // bare 廠沒有另外指定單位：要點三照版本的預設單位
    expect(content(await issued(YEAR, 'cyc', 'bare'))[1]).toEqual(['（一）驗收', 2, [['要點三', false, [UNIT.b]]]])
  })

  it('之後核定新版本，已發出的自評表不變；下一年發的是新版本，這一年的那一列仍是當時的版本', async () => {
    const [v1] = await versions(ID.cyc!)
    ok(await chief.rpc('tpl_copy_version', { p_version_id: v1!.id, p_note: '改題目' }))
    const v2 = (await versions(ID.cyc!))[1]!
    ok(await chief.rpc('tpl_save_version', { p_version_id: v2.id, p_expected: v2.updated_at, p_element_unit_id: null, p_sections: [{ name: '一、請購（新）', points: [{ text: '新要點', unit_ids: [ID.a, ID.b] }] }] }))
    ok(await chief.rpc('tpl_submit_version', { p_version_id: v2.id }))
    ok(await chief.rpc('tpl_approve_version', { p_version_id: v2.id }))

    expect(content(await issued(YEAR, 'cyc', 'ready'))[0]![0]).toBe('一、請購')
    expect((await own(chief))['purchase@ready']).toMatchObject({ version_no: 1, launched_years: [YEAR] })
    // 下一年沿用這一年的選用，還沒發過
    expect((await own(chief, YEAR + 1))['purchase@ready']).toMatchObject({ template_id: ID.cyc, version_no: 2, problem: null, launched_years: [YEAR] })

    const next = ok(await launch(YEAR + 1, [combo('cyc', 'ready')]))
    expect(next).toMatchObject({ ok: true, top_up: false, assessments: 1 })
    const form = await issued(YEAR + 1, 'cyc', 'ready')
    expect(form.tpl_version_no).toBe(2)
    expect(content(form)).toEqual([['一、請購（新）', 1, [['新要點', false, [UNIT.a, UNIT.b]]]]])
  })
})

describe('新舊自評表並列', () => {
  it('歷年自評表與進度追蹤把自評範本發出的表列出來，帶版本與組成要素', async () => {
    const rows = ok(await chief.from('issued_template').select('year,template_id,factory_code,layout,component,control_point_count,tpl_version_no').eq('code', code('cyc')).order('year').order('factory_code'))
    expect(rows).toEqual([
      { year: YEAR, template_id: ID.cyc, factory_code: FACTORY.ready, layout: 'control_activity', component: 'control_activities', control_point_count: 3, tpl_version_no: 1 },
      { year: YEAR, template_id: ID.cyc, factory_code: FACTORY.bare, layout: 'control_activity', component: 'control_activities', control_point_count: 3, tpl_version_no: 1 },
      { year: YEAR + 1, template_id: ID.cyc, factory_code: FACTORY.ready, layout: 'control_activity', component: 'control_activities', control_point_count: 1, tpl_version_no: 2 },
    ])
    const tracked = ok(await chief.from('tracking_assessment').select('template_id,template_code,factory_code,year').eq('template_code', code('cyc')).eq('year', YEAR)) as Record<string, unknown>[]
    expect(tracked.map((r) => [r.template_id, r.factory_code]).sort()).toEqual([[ID.cyc, FACTORY.bare], [ID.cyc, FACTORY.ready]].sort())
  })

  it('已發出的自評表上換人，寫回這個廠區這份自評範本的流程（明年沿用）', async () => {
    const form = await issued(YEAR, 'cyc', 'ready')
    const step = ok(await admin.from('assessment_step').select('id').eq('assessment_id', form.id).eq('name', '自行檢查人員－品保').single<{ id: string }>())
    ok(await chief.rpc('assign_step_signer', { p_step_id: step.id, p_emp_id: EMP.chief, p_emp_name: '丙' }))
    const onRoute = ok(await admin.from('route_step').select('name,signer_emp_id').eq('route_id', ID.cycRoute).is('link', null).order('position')) as { name: string; signer_emp_id: string }[]
    expect(onRoute.map((s) => [s.name, s.signer_emp_id])).toEqual([['自行檢查人員－資材', EMP.first], ['自行檢查人員－品保', EMP.chief]])
  })

  it('流程刪除時要打的是自評範本的編號', async () => {
    expect((await chief.rpc('delete_route', { p_route_id: ID.envRoute, p_code: 'wrong' })).error).not.toBeNull()
    ok(await chief.rpc('delete_route', { p_route_id: ID.envRoute, p_code: code('env') }))
    expect(ok(await admin.from('approval_route').select('id').eq('id', ID.envRoute))).toEqual([])
  })
})

describe('無自評單位（Q166）', () => {
  it('不產生分流、發起檢查不要求它的關卡；發出後照樣凍結它的列，沒有關卡寫它', async () => {
    const none = await noUnitId()
    ID.wage = await category('control_activities', '薪工循環')
    ID.nu = await template('nu', ID.wage, [{ name: '一、計薪', points: [{ text: '計薪一', unit_ids: [ID.a] }, { text: '計薪二', unit_ids: [none] }] }])
    ok(await select(YEAR, 'ready', 'wage', 'nu'))
    const route = await makeTplRoute(ID.nu, ID.ready!, [
      { name: '自行檢查人員－資材', group: 'plant', signer: EMP.first, unitId: ID.a! },
      { name: '台北稽核人員', group: 'audit_review', signer: EMP.chief, unitId: null },
      { name: '稽核主管', group: 'audit_review', signer: EMP.chief, unitId: null },
    ])
    const r = ok(await chief.from('approval_route').select('branch_units,launch_check').eq('id', route).single()) as {
      branch_units: { name: string }[]; launch_check: Record<string, unknown>
    }
    expect(r.branch_units.map((u) => u.name)).toEqual([UNIT.a])
    expect(r.launch_check).toMatchObject({ ready: true, missing_units: [], unused_units: [], pending_unit_points: 0 })

    expect(ok(await launch(YEAR, [combo('nu', 'ready')]))).toMatchObject({ ok: true, assessments: 1 })
    const form = await issued(YEAR, 'nu', 'ready')
    expect(content(form)).toEqual([['一、計薪', 1, [['計薪一', false, [UNIT.a]], ['計薪二', false, ['無自評單位']]]]])
    expect(form.assessment_step.map((s) => s.editable_unit_name)).not.toContain('無自評單位')
  })
})

describe('一次發起全部（Q191）', () => {
  // Supabase 給 authenticated 的 statement_timeout 是 8 秒，發起約 300 張會超過；之後重建這兩支函式時不能漏掉這個設定。
  it('發起用的兩支函式自帶較長的時間上限', async (ctx) => {
    const db = await directDb()
    if (!db) return ctx.skip()
    try {
      const { rows } = await db.query(
        "select proname, proconfig from pg_proc where pronamespace = 'public'::regnamespace and proname in ('tpl_launch_cycle', 'tpl_launch_signers') order by proname",
      )
      expect(rows.map((r) => [r.proname, r.proconfig.includes('statement_timeout=120s')])).toEqual([['tpl_launch_cycle', true], ['tpl_launch_signers', true]])
    } finally {
      await db.end()
    }
  })
})
