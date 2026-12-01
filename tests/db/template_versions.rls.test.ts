// 資料 API 接縫: 自評範本管理（Q154、Q158）。新資料表 tpl_*，和題庫管理的 questionnaire_template 完全分開。
// 範本版本四種狀態（編修中 → 待核定 → 生效 → 停用）、誰能改與核定、年度選用的沿用、發起預覽只讀不寫。
// 年度用 32000 區間（helpers.ts 的表）；每次執行建立自己的範本、廠區與年度，結束時全部清掉。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admin, insertRow, loginAs, loginAsMaintainer, ok, promoteToAuditAdmin, requirePostgrest } from './helpers'

const RUN = `V${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { chief: `${RUN}A`, staff: `${RUN}B`, signer: `${RUN}C` }
const MAINT = `${RUN}MT`
const FACTORY = { mine: `${RUN}P1`, other: `${RUN}P2` }
const YEAR = { first: 32001, carried: 32002, own: 32003, scope: 32010 }
const ID: Record<string, string> = {}

let chief: SupabaseClient
let maint: SupabaseClient
let staff: SupabaseClient
let signer: SupabaseClient

const code = (s: string) => `${RUN}${s}`

interface Version {
  id: string
  no: number
  status: string
  from_no: number | null
  note: string
  element_unit_id: string | null
  updated_at: string
}

async function category(component: string, cycle: string | null): Promise<string> {
  const q = admin.from('tpl_category').select('id').eq('component', component)
  const row = ok(await (cycle ? q.eq('cycle', cycle) : q.is('cycle', null)).single<{ id: string }>())
  return row.id
}

async function versions(templateId: string): Promise<Version[]> {
  return ok(await admin.from('tpl_version').select('id,no,status,from_no,note,element_unit_id,updated_at').eq('template_id', templateId).order('no')) as Version[]
}

async function create(client: SupabaseClient, c: string, categoryId: string) {
  return client.rpc('tpl_create_template', { p_category_id: categoryId, p_code: code(c), p_name: `${c} 範本` })
}

const cyclePoint = (text: string, unitIds: string[], key?: string) => ({ key, text, unit_ids: unitIds })

async function save(client: SupabaseClient, v: Version, sections: unknown[], elementUnit: string | null = null) {
  return client.rpc('tpl_save_version', { p_version_id: v.id, p_expected: v.updated_at, p_element_unit_id: elementUnit, p_sections: sections })
}

/** A 控制作業 template with one effective version, by the 稽核主管. */
async function effectiveCycleTemplate(c: string): Promise<string> {
  const id = ok(await create(chief, c, ID.purchase!)) as string
  const [v1] = await versions(id)
  ok(await save(chief, v1!, [{ name: '一、請購', points: [cyclePoint('請購單是否核准？', [ID.unitA!])] }]))
  ok(await chief.rpc('tpl_submit_version', { p_version_id: v1!.id }))
  ok(await chief.rpc('tpl_approve_version', { p_version_id: v1!.id }))
  return id
}

beforeAll(async () => {
  await requirePostgrest()
  await loginAs(EMP.chief, '甲')
  await promoteToAuditAdmin(EMP.chief)
  ok(await admin.from('access_allowlist').insert({ emp_id: EMP.chief }))
  chief = await loginAs(EMP.chief, '甲')
  maint = await loginAsMaintainer(MAINT, '維護員')
  ok(await maint.rpc('add_access_members', { p_people: [{ emp_id: EMP.staff, name: '稽核' }], p_role: 'audit_staff', p_viewer_plant_ids: [], p_note: null }))
  ok(await maint.rpc('add_access_members', { p_people: [{ emp_id: EMP.signer, name: '一般' }], p_role: 'signer', p_viewer_plant_ids: [], p_note: null }))

  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  for (const [key, c] of Object.entries(FACTORY)) {
    ID[key] = (await insertRow('plant', { factory_code: c, name: `${RUN}${key}`, company_id: ID.company })).id
  }
  ID.unitA = (await insertRow('assessing_unit', { name: `${RUN}資材` })).id
  ID.unitB = (await insertRow('assessing_unit', { name: `${RUN}品保` })).id
  ID.purchase = await category('control_activities', '採購及付款循環')
  ID.sales = await category('control_activities', '銷售及收款循環')
  ID.environment = await category('control_environment', null)

  ok(await chief.rpc('set_plant_coordinator', { p_plant_id: ID.mine, p_emp_id: EMP.staff }))
  staff = await loginAs(EMP.staff, '稽核')
  signer = await loginAs(EMP.signer, '一般')
})

afterAll(async () => {
  await admin.from('tpl_launch').delete().gte('year', 32000).lt('year', 33000)
  await admin.from('tpl_selection_year').delete().gte('year', 32000).lt('year', 33000)
  await admin.from('tpl_template').delete().like('code', `${RUN}%`)
  await admin.from('plant_coordinator').delete().in('plant_id', [ID.mine, ID.other].filter(Boolean))
  const listed = ok(await admin.from('access_allowlist').select('emp_id').like('emp_id', `${RUN}%`)) as { emp_id: string }[]
  for (const { emp_id } of listed) await admin.from('access_allowlist').delete().eq('emp_id', emp_id)
  await admin.from('plant').delete().in('factory_code', Object.values(FACTORY))
  await admin.from('assessing_unit').delete().like('name', `${RUN}%`)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
})

describe('新增自評範本', () => {
  it('建立範本與第 1 版（編修中、空白），記進歷程', async () => {
    const id = ok(await create(chief, 'new', ID.purchase!)) as string
    const [v1, ...rest] = await versions(id)
    expect(rest).toHaveLength(0)
    expect(v1).toMatchObject({ no: 1, status: 'editing', from_no: null })
    const events = ok(await chief.from('tpl_event').select('kind,version_no,by,by_name').eq('template_id', id)) as unknown[]
    expect(events).toEqual([{ kind: 'created', version_no: 1, by: EMP.chief, by_name: '甲' }])
  })

  it('評估類別必選，編號不能重複', async () => {
    expect((await chief.rpc('tpl_create_template', { p_category_id: null, p_code: code('nocat'), p_name: 'x' })).error).toMatchObject({ code: '23514', hint: 'category_required' })
    expect((await create(chief, 'new', ID.purchase!)).error).toMatchObject({ hint: 'code_taken' })
  })

  it('一般使用者不能新增，也讀不到任何資料', async () => {
    expect((await create(signer, 'signer', ID.purchase!)).error?.code).toBe('42501')
    expect(ok(await signer.from('tpl_category').select('id'))).toEqual([])
    expect(ok(await signer.from('tpl_template').select('id'))).toEqual([])
  })
})

describe('存內容', () => {
  it('依陣列順序存章節與控制要點，控制作業存單位（去重、照順序）', async () => {
    const id = ok(await create(chief, 'content', ID.purchase!)) as string
    const [v1] = await versions(id)
    const stamp = ok(await save(chief, v1!, [
      { name: '一、請購', points: [cyclePoint('甲？', [ID.unitB!, ID.unitA!, ID.unitB!]), { text: '乙？', unit_ids: [ID.unitA], is_reverse: true }] },
      { name: '二、驗收', level: 1, points: [] },
    ], ID.unitA!))
    expect(typeof stamp).toBe('string')
    const tree = ok(await chief.from('tpl_section')
      .select('position,name,tpl_control_point(position,text,is_reverse,tpl_control_point_unit(position,assessing_unit_id))')
      .eq('version_id', v1!.id).order('position')) as {
        name: string; tpl_control_point: { position: number; text: string; is_reverse: boolean; tpl_control_point_unit: { position: number; assessing_unit_id: string }[] }[]
      }[]
    expect(tree.map((s) => s.name)).toEqual(['一、請購', '二、驗收'])
    const points = tree[0]!.tpl_control_point.sort((a, b) => a.position - b.position)
    expect(points.map((p) => [p.text, p.is_reverse])).toEqual([['甲？', false], ['乙？', true]])
    expect(points[0]!.tpl_control_point_unit.sort((a, b) => a.position - b.position).map((u) => u.assessing_unit_id)).toEqual([ID.unitB, ID.unitA])
    // 控制作業不存整份單位
    expect((await versions(id))[0]!.element_unit_id).toBeNull()
  })

  it('畫面過期（updated_at 不同）就拒絕', async () => {
    const id = ok(await create(chief, 'stale', ID.purchase!)) as string
    const [v1] = await versions(id)
    ok(await save(chief, v1!, []))
    expect((await save(chief, v1!, [])).error).toMatchObject({ code: '22023', hint: 'stale' })
  })

  it('要素類存整份的自評單位，不存控制要點單位', async () => {
    const id = ok(await create(chief, 'element', ID.environment!)) as string
    const [v1] = await versions(id)
    ok(await save(chief, v1!, [{ name: '一、組織', points: [cyclePoint('有組織圖？', [ID.unitA!])] }], ID.unitB!))
    expect((await versions(id))[0]!.element_unit_id).toBe(ID.unitB)
    const units = ok(await admin.from('tpl_control_point_unit').select('control_point_id, tpl_control_point!inner(tpl_section!inner(version_id))').eq('tpl_control_point.tpl_section.version_id', v1!.id)) as unknown[]
    expect(units).toEqual([])
  })
})

describe('版本的四種狀態（Q158 (1)(2)）', () => {
  let id: string

  it('送核定前檢查內容：沒有控制要點、空白、沒指定單位', async () => {
    id = ok(await create(chief, 'flow', ID.purchase!)) as string
    let [v1] = await versions(id)
    expect((await chief.rpc('tpl_submit_version', { p_version_id: v1!.id })).error).toMatchObject({ code: '23514', hint: 'no_points' })
    ok(await save(chief, v1!, [{ name: '一、請購', points: [cyclePoint(' ', [ID.unitA!])] }]))
    ;[v1] = await versions(id)
    expect((await chief.rpc('tpl_submit_version', { p_version_id: v1!.id })).error?.hint).toBe('blank_point')
    ok(await save(chief, v1!, [{ name: ' ', points: [cyclePoint('甲？', [ID.unitA!])] }]))
    ;[v1] = await versions(id)
    expect((await chief.rpc('tpl_submit_version', { p_version_id: v1!.id })).error?.hint).toBe('blank_section')
    ok(await save(chief, v1!, [{ name: '一、請購', points: [cyclePoint('甲？', [])] }]))
    ;[v1] = await versions(id)
    expect((await chief.rpc('tpl_submit_version', { p_version_id: v1!.id })).error?.hint).toBe('unit_missing')
    ok(await save(chief, v1!, [{ name: '一、請購', points: [cyclePoint('甲？', [ID.unitA!])] }]))
  })

  it('要素類沒指定整份單位不能送', async () => {
    const e = ok(await create(chief, 'element2', ID.environment!)) as string
    const [v1] = await versions(e)
    ok(await save(chief, v1!, [{ name: '一、組織', points: [{ text: '有組織圖？' }] }], null))
    expect((await chief.rpc('tpl_submit_version', { p_version_id: v1!.id })).error?.hint).toBe('element_unit_missing')
  })

  it('稽核主管自己改的也要送核定；送了就鎖住，不能存、不能刪', async () => {
    const [v1] = await versions(id)
    ok(await chief.rpc('tpl_submit_version', { p_version_id: v1!.id }))
    const [locked] = await versions(id)
    expect(locked!.status).toBe('pending')
    expect((await save(chief, locked!, [])).error?.hint).toBe('not_editing')
    expect((await chief.rpc('tpl_delete_version', { p_version_id: v1!.id })).error?.hint).toBe('not_editing')
  })

  it('退回要寫原因，回到編修中；稽核人員不能核定或退回', async () => {
    const [v1] = await versions(id)
    expect((await staff.rpc('tpl_reject_version', { p_version_id: v1!.id, p_reason: '不行' })).error?.code).toBe('42501')
    expect((await staff.rpc('tpl_approve_version', { p_version_id: v1!.id })).error?.code).toBe('42501')
    expect((await chief.rpc('tpl_reject_version', { p_version_id: v1!.id, p_reason: '  ' })).error?.hint).toBe('reason_required')
    ok(await chief.rpc('tpl_reject_version', { p_version_id: v1!.id, p_reason: '請補辦法條號' }))
    expect((await versions(id))[0]!.status).toBe('editing')
    const reject = ok(await chief.from('tpl_event').select('reason').eq('template_id', id).eq('kind', 'rejected').single<{ reason: string }>())
    expect(reject.reason).toBe('請補辦法條號')
  })

  it('核定生效；生效的只能複製，改版說明必填', async () => {
    const [v1] = await versions(id)
    ok(await chief.rpc('tpl_submit_version', { p_version_id: v1!.id }))
    ok(await maint.rpc('tpl_approve_version', { p_version_id: v1!.id }))
    expect((await versions(id))[0]!.status).toBe('effective')
    // 送核定與核定的人記工號與姓名快照
    expect(ok(await admin.from('tpl_version').select('submitted_by,submitted_by_name,approved_by,approved_by_name').eq('id', v1!.id).single()))
      .toEqual({ submitted_by: EMP.chief, submitted_by_name: '甲', approved_by: MAINT, approved_by_name: '維護員' })
    expect((await chief.rpc('tpl_copy_version', { p_version_id: v1!.id, p_note: ' ' })).error?.hint).toBe('note_required')
    expect(ok(await chief.rpc('tpl_copy_version', { p_version_id: v1!.id, p_note: '配合辦法修訂' }))).toBe(2)
    expect((await chief.rpc('tpl_copy_version', { p_version_id: v1!.id, p_note: '再一版' })).error?.hint).toBe('open_version_exists')
  })

  it('下一版沿用章節與控制要點的 key、內容與單位', async () => {
    const [v1, v2] = await versions(id)
    expect(v2).toMatchObject({ status: 'editing', from_no: 1, note: '配合辦法修訂' })
    const keysOf = async (versionId: string) =>
      (ok(await admin.from('tpl_section').select('key,name,tpl_control_point(key,text,tpl_control_point_unit(assessing_unit_id))').eq('version_id', versionId)) as unknown[])
    expect(await keysOf(v2!.id)).toEqual(await keysOf(v1!.id))
  })

  it('第 2 版生效時第 1 版自動停用；停用的也能再複製', async () => {
    const [, v2] = await versions(id)
    ok(await save(chief, v2!, [{ name: '一、請購', points: [cyclePoint('甲改？', [ID.unitA!])] }]))
    ok(await chief.rpc('tpl_submit_version', { p_version_id: v2!.id }))
    ok(await chief.rpc('tpl_approve_version', { p_version_id: v2!.id }))
    expect((await versions(id)).map((v) => v.status)).toEqual(['retired', 'effective'])
    const [v1] = await versions(id)
    expect(ok(await chief.rpc('tpl_copy_version', { p_version_id: v1!.id, p_note: '從第 1 版重來' }))).toBe(3)
    const kinds = ok(await chief.from('tpl_event').select('kind,version_no').eq('template_id', id).order('id')) as { kind: string; version_no: number }[]
    expect(kinds.map((k) => `${k.kind}${k.version_no}`)).toEqual([
      'created1', 'submitted1', 'rejected1', 'submitted1', 'approved1', 'copied2', 'submitted2', 'approved2', 'retired1', 'copied3',
    ])
  })

  it('刪除編修中的版本；範本唯一的版本被刪就連範本一起刪', async () => {
    const [, , v3] = await versions(id)
    expect(ok(await chief.rpc('tpl_delete_version', { p_version_id: v3!.id }))).toBe(false)
    expect(await versions(id)).toHaveLength(2)
    const lone = ok(await create(chief, 'lone', ID.purchase!)) as string
    const [only] = await versions(lone)
    expect(ok(await chief.rpc('tpl_delete_version', { p_version_id: only!.id }))).toBe(true)
    expect(ok(await admin.from('tpl_template').select('id').eq('id', lone))).toEqual([])
  })
})

describe('範本選用分年度（Q158 (4)）', () => {
  it('沒有自己選用的年度沿用前一個有選用的年度；第一次改時整份複製過來，之後各年獨立', async () => {
    const t = await effectiveCycleTemplate('sel')
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.first, p_plant_id: ID.mine, p_category_id: ID.purchase, p_template_id: t }))
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.first, p_plant_id: ID.other, p_category_id: ID.purchase, p_template_id: t }))
    const carried = ok(await chief.rpc('tpl_selection_for', { p_year: YEAR.carried })) as { plant_id: string; source_year: number }[]
    expect(carried.filter((r) => [ID.mine, ID.other].includes(r.plant_id)).map((r) => r.source_year)).toEqual([YEAR.first, YEAR.first])
    // 第一次改 own：先複製 first 的兩格，再把 other 改成未選用
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.own, p_plant_id: ID.other, p_category_id: ID.purchase, p_template_id: null }))
    const own = ok(await chief.rpc('tpl_selection_for', { p_year: YEAR.own })) as { plant_id: string; source_year: number }[]
    expect(own.filter((r) => [ID.mine, ID.other].includes(r.plant_id))).toEqual([expect.objectContaining({ plant_id: ID.mine, source_year: YEAR.own })])
    // first 不受影響
    const first = ok(await chief.rpc('tpl_selection_for', { p_year: YEAR.first })) as { plant_id: string }[]
    expect(first.filter((r) => [ID.mine, ID.other].includes(r.plant_id))).toHaveLength(2)
  })

  it('範本要屬於那個評估類別；稽核人員只能改自己負責的廠區', async () => {
    const t = await effectiveCycleTemplate('sel2')
    expect((await chief.rpc('tpl_set_selection', { p_year: YEAR.own, p_plant_id: ID.mine, p_category_id: ID.sales, p_template_id: t })).error?.hint).toBe('wrong_category')
    ok(await staff.rpc('tpl_set_selection', { p_year: YEAR.own, p_plant_id: ID.mine, p_category_id: ID.purchase, p_template_id: t }))
    expect((await staff.rpc('tpl_set_selection', { p_year: YEAR.own, p_plant_id: ID.other, p_category_id: ID.purchase, p_template_id: t })).error?.code).toBe('42501')
  })
})

describe('本廠沒有這份自評項目（使用者 2026-12-01）', () => {
  it('標成本廠沒有：選用存成 not_applicable、帶到新年度（沿用與複製）、發起預覽不列；再選範本就取代它', async () => {
    const naYear = 32005 // 在 YEAR.scope 之前：稽核人員能改的範本看最新選用年度
    ok(await chief.rpc('tpl_set_selection', { p_year: naYear, p_plant_id: ID.other, p_category_id: ID.sales, p_template_id: null, p_not_applicable: true }))
    const own = ok(await chief.rpc('tpl_selection_for', { p_year: naYear })) as { plant_id: string; category_id: string; template_id: string | null; not_applicable: boolean }[]
    expect(own.find((r) => r.plant_id === ID.other && r.category_id === ID.sales)).toMatchObject({ template_id: null, not_applicable: true })
    const carried = ok(await chief.rpc('tpl_selection_for', { p_year: naYear + 1 })) as { plant_id: string; category_id: string; not_applicable: boolean }[]
    expect(carried.find((r) => r.plant_id === ID.other && r.category_id === ID.sales)?.not_applicable).toBe(true)
    const preview = ok(await chief.rpc('tpl_launch_preview', { p_year: naYear })) as { plant_id: string; category_id: string }[]
    expect(preview.find((r) => r.plant_id === ID.other && r.category_id === ID.sales)).toBeUndefined()
    expect(preview.find((r) => r.plant_id === ID.mine && r.category_id === ID.sales)).toBeDefined()
    // 第一次寫新年度時整份複製過來，「無」也跟著
    ok(await chief.rpc('tpl_set_selection', { p_year: naYear + 1, p_plant_id: ID.mine, p_category_id: ID.sales, p_template_id: null }))
    const copied = ok(await admin.from('tpl_selection').select('not_applicable').eq('year', naYear + 1).eq('plant_id', ID.other).eq('category_id', ID.sales).single<{ not_applicable: boolean }>())
    expect(copied.not_applicable).toBe(true)
    // 範本和「無」不能同時給；選一份範本就取代「無」
    const t = ok(await create(chief, 'naSales', ID.sales!)) as string
    expect((await chief.rpc('tpl_set_selection', { p_year: naYear, p_plant_id: ID.other, p_category_id: ID.sales, p_template_id: t, p_not_applicable: true })).error?.code).toBe('22023')
    ok(await chief.rpc('tpl_set_selection', { p_year: naYear, p_plant_id: ID.other, p_category_id: ID.sales, p_template_id: t }))
    const picked = ok(await chief.rpc('tpl_selection_for', { p_year: naYear })) as { plant_id: string; category_id: string; template_id: string | null; not_applicable: boolean }[]
    expect(picked.find((r) => r.plant_id === ID.other && r.category_id === ID.sales)).toMatchObject({ template_id: t, not_applicable: false })
    // 改回未選用就沒有這一列
    ok(await chief.rpc('tpl_set_selection', { p_year: naYear, p_plant_id: ID.other, p_category_id: ID.sales, p_template_id: null }))
    const unset = ok(await chief.rpc('tpl_selection_for', { p_year: naYear })) as { plant_id: string; category_id: string }[]
    expect(unset.find((r) => r.plant_id === ID.other && r.category_id === ID.sales)).toBeUndefined()
  })
})

describe('稽核人員能改哪些範本（Q158 (3)）', () => {
  it('最新選用年度裡選用廠區有他負責的、或沒有廠區選用的能改；只給別廠用的不能改', async () => {
    const mineT = await effectiveCycleTemplate('scopeMine')
    const otherT = await effectiveCycleTemplate('scopeOther')
    const freeT = await effectiveCycleTemplate('scopeFree')
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.mine, p_category_id: ID.purchase, p_template_id: mineT }))
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.other, p_category_id: ID.purchase, p_template_id: otherT }))
    const editable = ok(await staff.from('tpl_template').select('code,editable').in('id', [mineT, otherT, freeT]).order('code')) as { code: string; editable: boolean }[]
    expect(Object.fromEntries(editable.map((r) => [r.code, r.editable]))).toEqual({ [code('scopeFree')]: true, [code('scopeMine')]: true, [code('scopeOther')]: false })
    const [mv1] = await versions(mineT)
    const [ov1] = await versions(otherT)
    ok(await staff.rpc('tpl_copy_version', { p_version_id: mv1!.id, p_note: '稽核人員改版' }))
    expect((await staff.rpc('tpl_copy_version', { p_version_id: ov1!.id, p_note: '不行' })).error).toMatchObject({ code: '42501', hint: 'not_template_editor' })
  })
})

describe('發起預覽（Q158 (9)）', () => {
  it('列出每個廠區 × 評估類別用哪份範本第幾版，或未選用、沒有生效版本；不寫自評表', async () => {
    const draftOnly = ok(await create(chief, 'noEff', ID.sales!)) as string
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.other, p_category_id: ID.sales, p_template_id: draftOnly }))
    // 只看這個測試自己的廠區：其他測試檔同時在發自評表。
    const mineOnly = () => admin.from('assessment').select('id', { count: 'exact', head: true }).in('plant_id', [ID.mine!, ID.other!])
    const { count: before } = await mineOnly()
    const rows = ok(await chief.rpc('tpl_launch_preview', { p_year: YEAR.scope })) as { plant_id: string; category_id: string; version_no: number | null; problem: string | null }[]
    const cell = (plant: string, cat: string) => rows.find((r) => r.plant_id === plant && r.category_id === cat)
    expect(cell(ID.mine!, ID.purchase!)).toMatchObject({ version_no: 1, problem: null })
    expect(cell(ID.other!, ID.sales!)).toMatchObject({ version_no: null, problem: 'no_effective' })
    expect(cell(ID.mine!, ID.environment!)).toMatchObject({ problem: 'unset' })
    expect((await mineOnly()).count).toBe(before)
  })

  it('已發起的格子鎖住：預覽標 launched、用發起當時的版本，選用不能再改', async () => {
    const t = await effectiveCycleTemplate('launched')
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.mine, p_category_id: ID.purchase, p_template_id: t }))
    // 切換後由發起函式寫；試用期間以服務角色代表
    ok(await admin.from('tpl_launch').insert({ year: YEAR.scope, plant_id: ID.mine, category_id: ID.purchase, template_id: t, version_no: 1 }))
    const rows = ok(await chief.rpc('tpl_launch_preview', { p_year: YEAR.scope })) as { plant_id: string; category_id: string; version_no: number; problem: string | null }[]
    expect(rows.find((r) => r.plant_id === ID.mine && r.category_id === ID.purchase)).toMatchObject({ version_no: 1, problem: 'launched' })
    expect((await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.mine, p_category_id: ID.purchase, p_template_id: null })).error)
      .toMatchObject({ code: '23514', hint: 'launched' })
    // 同一年別的格子照樣可以改
    ok(await chief.rpc('tpl_set_selection', { p_year: YEAR.scope, p_plant_id: ID.other, p_category_id: ID.purchase, p_template_id: t }))
    expect((await signer.from('tpl_launch').select('year'))).toMatchObject({ data: [] })
  })
})
