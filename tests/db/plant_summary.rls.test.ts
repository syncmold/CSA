// 自評彙整（Q174）：該廠當年的自評表全部結案後，稽核主管發出給指定的董事長，董事長核准或退回；內容在發出時存成快照。
// 三張表不開放直接讀寫；董事長只讀得到發給他的那幾份。
// 每次執行建立自己的公司、廠區、自評單位、範本與流程，發起自己的年度作業（36000 區間），結束時全部清掉。
// 測試依序執行，共用同一份彙整，從還沒結案一路走到董事長核准。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, insertRow, launchAssigned, linkedAuditSteps, listPeople, loginAs, makeRoute, makeTemplate, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople,
} from './helpers'

const RUN = `S${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { boss: `${RUN}A`, self: `${RUN}B`, chair: `${RUN}C`, other: `${RUN}D`, unlisted: `${RUN}E` }
const YEAR = 36000 + Math.floor(Math.random() * 1000)
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
const ID: Record<string, string> = {}
const COMPLETE = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }

let boss: SupabaseClient
let chair: SupabaseClient
let other: SupabaseClient
let forms: string[] = []
/** summary_setting 是全系統一列：這個檔改過要還原。 */
let chairBefore: { chair_emp_id: string } | null = null

interface Summary {
  status: string | null
  summary_id: string | null
  total: number
  closed: number
  chair: { emp_id: string; name: string | null } | null
  forms: { code: string; status: string; units: { unit: string; conclusion: string; exceptions: string | null }[] }[]
  signoffs: { action: string; signer_emp_id: string; comment: string | null }[]
  can_issue: boolean
  can_sign: boolean
}

const as = (who: string) => loginAs(who, who.slice(-1))
const get = async (client: SupabaseClient, factory = FACTORY) => (await client.rpc('summary_get', { p_year: YEAR, p_factory_code: factory })).data as Summary | null
const issue = (client: SupabaseClient, comment: string | null = null, factory = FACTORY, conclusion: string | null = 'satisfied') =>
  client.rpc('summary_issue', { p_year: YEAR, p_factory_code: factory, p_comment: comment, p_conclusion: conclusion })
const hint = (r: { error: { hint?: string; code?: string } | null }) => r.error?.hint ?? r.error?.code

/** 把一張自評表從填答一路簽到結案。 */
async function close(form: string, conclusion: object): Promise<void> {
  const self = await as(EMP.self)
  const point = (ok(await admin.from('assessment_control_point').select('id').eq('assessment_id', form).single()) as { id: string }).id
  ok(await self.rpc('save_assessment_answers', {
    p_assessment_id: form, p_answers: [{ control_point_id: point, assessing_unit_name: UNIT, ...COMPLETE }],
    p_conclusions: [{ assessing_unit_name: UNIT, ...conclusion }],
  }))
  ok(await self.rpc('submit_assessment_step', { p_assessment_id: form }))
  for (let i = 0; i < 6; i++) {
    const { status } = ok(await admin.from('assessment').select('status').eq('id', form).single()) as { status: string }
    if (status === 'closed') return
    ok(await boss.rpc('approve_assessment_step', { p_assessment_id: form }))
  }
  throw new Error('自評表沒有結案')
}

beforeAll(async () => {
  await requirePostgrest()
  for (const who of [EMP.boss, EMP.self, EMP.chair, EMP.other]) await as(who)
  await promoteToAuditAdmin(EMP.boss)
  await listPeople(EMP.chair, EMP.other)
  boss = await as(EMP.boss)
  chair = await as(EMP.chair)
  other = await as(EMP.other)
  chairBefore = (await admin.from('summary_setting').select('chair_emp_id').maybeSingle()).data
  await admin.from('summary_setting').delete().eq('id', 1)
  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: FACTORY, name: `${RUN}廠`, company_id: ID.company })).id
  ID.unit = (await insertRow('assessing_unit', { name: UNIT })).id
  const combos = []
  for (const code of [`${RUN}T1`, `${RUN}T2`]) {
    const template = await makeTemplate(code, 'control_activity', FACTORY, [['第一章', [['要點一', ID.unit]]]])
    await makeRoute(template, ID.plant, [
      { name: '自行檢查人員', group: 'plant', signer: EMP.self, unitId: ID.unit, branchUnitId: ID.unit },
      ...linkedAuditSteps(EMP.boss),
    ])
    combos.push({ template_id: template, plant_id: ID.plant })
  }
  const launched = await launchAssigned(boss, { p_year: YEAR, p_due_date: '2099-12-31', p_combos: combos })
  if (launched.error || !(launched.data as { ok?: boolean })?.ok) throw new Error(`launch: ${JSON.stringify(launched)}`)
  const rows = ok(await admin.from('assessment').select('id,template_code').eq('cycle_id', (launched.data as { cycle_id: string }).cycle_id).order('template_code')) as { id: string }[]
  forms = rows.map((r) => r.id)
})

afterAll(async () => {
  await admin.from('annual_cycle').delete().gte('year', YEAR).lt('year', YEAR + 1)
  await admin.from('summary_setting').delete().eq('id', 1)
  if (chairBefore) await admin.from('summary_setting').insert({ id: 1, chair_emp_id: chairBefore.chair_emp_id })
  await unlistPeople(RUN)
})

describe('自評彙整', () => {
  it('三張表不開放直接讀寫', async () => {
    for (const client of [boss, chair]) {
      for (const table of ['plant_summary', 'plant_summary_signoff', 'summary_setting']) {
        expect((await client.from(table).select('*')).error).toBeTruthy()
      }
    }
  })

  it('指定董事長：只有稽核主管，而且要在人員管理的名單上', async () => {
    expect((await other.rpc('summary_set_chair', { p_emp_id: EMP.chair })).error?.code).toBe('42501')
    expect(hint(await boss.rpc('summary_set_chair', { p_emp_id: EMP.unlisted }))).toBe('chair_not_listed')
    expect((await boss.rpc('summary_chair')).data).toBeNull()
    expect(hint(await issue(boss))).toBe('not_all_closed')
    ok(await boss.rpc('summary_set_chair', { p_emp_id: EMP.chair.toLowerCase() }))
    expect((await boss.rpc('summary_chair')).data).toMatchObject({ emp_id: EMP.chair })
    expect((await other.rpc('summary_chair')).data).toBeNull()
  })

  it('還有自評表沒結案：稽核主管看得到預覽但不能發出，其他人看不到', async () => {
    await close(forms[0]!, { conclusion: 'satisfied' })
    const preview = await get(boss)
    expect(preview).toMatchObject({ status: null, total: 2, closed: 1, can_issue: false, can_sign: false })
    expect(preview!.forms.map((f) => [f.status, f.units.length])).toEqual([['closed', 1], ['in_progress', 0]])
    expect(hint(await issue(boss))).toBe('not_all_closed')
    expect(await get(chair)).toBeNull()
    expect(await get(other)).toBeNull()
    const rows = (await boss.rpc('summary_overview', { p_year: YEAR })).data as { factory_code: string; plant_id: string | null; total: number; closed: number; status: string | null }[]
    // 最後一列是全廠區：當年所有廠區的自評表算在一起。
    expect(rows).toEqual([
      expect.objectContaining({ factory_code: FACTORY, total: 2, closed: 1, status: null }),
      expect.objectContaining({ factory_code: 'ALL', plant_id: null, total: 2, closed: 1, status: null, waiting: 1 }),
    ])
    expect(await get(boss, 'ALL')).toMatchObject({ status: null, total: 2, closed: 1, can_issue: false, plant: { factory_code: 'ALL' } })
    expect(hint(await issue(boss, null, 'ALL'))).toBe('not_all_closed')
    expect((await chair.rpc('summary_overview', { p_year: YEAR })).data).toEqual([])
  })

  it('全部結案後發出：只有稽核主管；董事長看得到並輪到他', async () => {
    await close(forms[1]!, { conclusion: 'satisfied_except', exceptions: '盤點差異追蹤中' })
    expect(await get(boss)).toMatchObject({ can_issue: true })
    expect((await issue(other)).error?.code).toBe('42501')
    expect((await issue(chair)).error?.code).toBe('42501')
    // 要選整體結論；「除下列事項外」要寫說明。
    expect(hint(await issue(boss, null, FACTORY, null))).toBe('conclusion_required')
    expect(hint(await issue(boss, '  ', FACTORY, 'satisfied_except'))).toBe('exceptions_required')
    // 這個廠區的彙整還沒發出：全廠區不能發出。
    expect(await get(boss, 'ALL')).toMatchObject({ can_issue: false, plants_waiting: 1, plants: [{ factory_code: FACTORY, conclusion: null }] })
    expect(hint(await issue(boss, null, 'ALL'))).toBe('plants_not_issued')
    ok(await issue(boss, '  例外事項已列入追蹤  ', FACTORY, 'satisfied_except'))
    expect(await get(boss)).toMatchObject({ conclusion: 'satisfied_except' })
    expect(hint(await issue(boss))).toBe('already_issued')
    const sent = await get(chair)
    expect(sent).toMatchObject({ status: 'signing', can_sign: true, can_issue: false, chair: { emp_id: EMP.chair } })
    expect(sent!.forms[1]!.units).toEqual([{ unit: UNIT, conclusion: 'satisfied_except', exceptions: '盤點差異追蹤中' }])
    expect(sent!.signoffs).toEqual([expect.objectContaining({ action: 'issue', signer_emp_id: EMP.boss, comment: '例外事項已列入追蹤' })])
    expect(await get(boss)).toMatchObject({ status: 'signing', can_sign: false })
    expect(await get(other)).toBeNull()
    expect((await chair.rpc('summary_mine')).data).toEqual([expect.objectContaining({ year: YEAR, factory_code: FACTORY, status: 'signing' })])
    expect((await other.rpc('summary_mine')).data).toEqual([])
  })

  it('只有董事長能簽；退回要寫原因，退回後稽核主管可以重新發出', async () => {
    const id = (await get(boss))!.summary_id
    expect((await boss.rpc('summary_sign', { p_summary_id: id, p_approve: true })).error?.code).toBe('42501')
    expect((await other.rpc('summary_sign', { p_summary_id: id, p_approve: true })).error?.code).toBe('42501')
    expect(hint(await chair.rpc('summary_sign', { p_summary_id: id, p_approve: false, p_comment: '  ' }))).toBe('comment_required')
    ok(await chair.rpc('summary_sign', { p_summary_id: id, p_approve: false, p_comment: '請補充說明' }))
    expect(await get(boss)).toMatchObject({ status: 'returned', can_issue: true })
    expect(await get(chair)).toMatchObject({ status: 'returned', can_sign: false })
    // 被退回的那一份，董事長看到的仍是當初發給他的內容與人，不是現況的預覽。
    ok(await boss.rpc('summary_set_chair', { p_emp_id: EMP.other }))
    expect(await get(chair)).toMatchObject({ chair: { emp_id: EMP.chair } })
    expect(await get(boss)).toMatchObject({ chair: { emp_id: EMP.other } })
    ok(await boss.rpc('summary_set_chair', { p_emp_id: EMP.chair }))
    expect((await chair.rpc('summary_sign', { p_summary_id: id, p_approve: true })).error?.code).toBe('42501')
    ok(await issue(boss))
    expect((await get(boss))!.signoffs.map((g) => g.action)).toEqual(['issue', 'return', 'issue'])
  })

  it('核准後定案：不能再簽、不能再發出；之後變更董事長不影響這一份', async () => {
    const id = (await get(boss))!.summary_id
    ok(await chair.rpc('summary_sign', { p_summary_id: id, p_approve: true, p_comment: null }))
    expect(await get(chair)).toMatchObject({ status: 'approved', can_sign: false, can_issue: false })
    expect((await chair.rpc('summary_sign', { p_summary_id: id, p_approve: true })).error?.code).toBe('42501')
    expect(hint(await issue(boss))).toBe('already_issued')
    ok(await boss.rpc('summary_set_chair', { p_emp_id: EMP.other }))
    expect(await get(boss)).toMatchObject({ status: 'approved', chair: { emp_id: EMP.chair } })
    expect(await get(other)).toBeNull()
    const rows = (await boss.rpc('summary_overview', { p_year: YEAR })).data as { status: string; issued_at: string | null; signed_at: string | null }[]
    expect(rows[0]).toMatchObject({ status: 'approved' })
    expect(rows[0]!.issued_at && rows[0]!.signed_at).toBeTruthy()
  })

  it('全廠區那一份：每個廠區一列稽核主管選的整體結論與說明；自己發出、自己簽核', async () => {
    ok(await boss.rpc('summary_set_chair', { p_emp_id: EMP.chair }))
    const preview = await get(boss, 'ALL')
    expect(preview).toMatchObject({ status: null, can_issue: true, plants_waiting: 0, forms: [], conclusion: null })
    // 這個廠區退回後重新發出時選的是「尚屬滿意」，沒寫意見。
    expect((preview as unknown as { plants: object[] }).plants).toEqual([
      { factory_code: FACTORY, plant_name: `${RUN}廠`, status: 'approved', conclusion: 'satisfied', exceptions: null },
    ])
    expect(await get(chair, 'ALL')).toBeNull()
    expect((await issue(other, null, 'ALL')).error?.code).toBe('42501')
    // 全廠區不選結論：集團整體自評結論直接寫說明，沒寫不能發出。
    expect(hint(await issue(boss, '  ', 'ALL', 'satisfied'))).toBe('statement_required')
    ok(await issue(boss, '集團內部控制制度之設計及執行均屬有效', 'ALL', null))
    expect(hint(await issue(boss, '再發一次', 'ALL'))).toBe('already_issued')
    const sent = await get(chair, 'ALL')
    expect(sent).toMatchObject({ status: 'signing', can_sign: true, conclusion: null, plant: { id: null, factory_code: 'ALL' }, plants: [{ factory_code: FACTORY, conclusion: 'satisfied' }] })
    expect(((await chair.rpc('summary_mine')).data as { factory_code: string; status: string }[]).map((r) => [r.factory_code, r.status]).sort())
      .toEqual([['ALL', 'signing'], [FACTORY, 'approved']].sort())
    ok(await chair.rpc('summary_sign', { p_summary_id: sent!.summary_id, p_approve: true, p_comment: null }))
    const rows = (await boss.rpc('summary_overview', { p_year: YEAR })).data as { factory_code: string; status: string }[]
    expect(rows.map((r) => [r.factory_code, r.status])).toEqual([[FACTORY, 'approved'], ['ALL', 'approved']])
  })
})
