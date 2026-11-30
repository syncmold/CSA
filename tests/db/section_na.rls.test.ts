// 整組不適用（Q157，#244）：答題頁一張卡片（第 1 層章節，含底下的分段）勾「本單位整組不適用」並填一段說明，那個
// 自評單位在這張卡片裡的控制要點都算已答，逐題規則略過；取消勾選後各題答案原樣回來。寫入範圍同答案（含 Q155 的
// 主管修改），送出後的修改記進答案修改紀錄。
// 每次執行建立自己的公司、廠區、兩個自評單位、範本與簽核流程並發起自己的年度作業（33000 區間），結束時全部清掉。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { selectEveryAssessmentOfMine } from '../../src/api/myAssessmentsQuery'
import { admin, insertRow, launchAssigned, linkedAuditSteps, loginAs, makeRoute, makeTemplate, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople } from './helpers'

const RUN = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const EMP = {
  auditAdmin: `${RUN}A`,
  checker: `${RUN}B`,
  manager: `${RUN}C`,
  otherChecker: `${RUN}E`,
  otherManager: `${RUN}F`,
  plantManager: `${RUN}G`,
  outsider: `${RUN}H`,
}
const YEAR = 33000 + Math.floor(Math.random() * 1000)
const FACTORY = `${RUN}P`.toUpperCase()
const UNIT = `${RUN}資材`
const OTHER = `${RUN}品保`

const ID: Record<string, string> = {}
/** 控制要點文字 → 自評表快照上的 id */
const CP: Record<string, string> = {}
/** 章節名稱 → 自評表快照上的 id */
const SEC: Record<string, string> = {}
let assessment = ''

const as = (who: string) => loginAs(who, `${who}名`)
const COMPLETE = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }

function save(client: SupabaseClient, text: string, fields: object = {}) {
  return client.rpc('save_assessment_answers', {
    p_assessment_id: assessment,
    p_answers: [{ control_point_id: CP[text], assessing_unit_name: UNIT, ...COMPLETE, ...fields }],
  })
}

function markSection(client: SupabaseClient, section: string, notApplicable: boolean, note: string | null, unit = UNIT) {
  return client.rpc('save_assessment_answers', {
    p_assessment_id: assessment,
    p_section_na: [{ section_id: SEC[section], assessing_unit_name: unit, not_applicable: notApplicable, note }],
  })
}

function saveConclusion(client: SupabaseClient) {
  return client.rpc('save_assessment_answers', {
    p_assessment_id: assessment,
    p_conclusions: [{ assessing_unit_name: UNIT, conclusion: 'satisfied', exceptions: null }],
  })
}

async function progress(who: string) {
  const row = ok(await selectEveryAssessmentOfMine(await as(who))).find((r) => r.assessment_id === assessment)
  return row && { answered: row.my_answered, total: row.my_question_count }
}

async function sectionChanges() {
  const { data, error } = await admin
    .from('assessment_answer_change')
    .select('section_id,control_point_id,assessing_unit_name,field,old_value,new_value,changed_by_emp_id,step_name')
    .eq('assessment_id', assessment)
    .not('section_id', 'is', null)
    .order('id')
  if (error) throw error
  return data
}

beforeAll(async () => {
  await requirePostgrest()
  for (const who of Object.values(EMP)) await as(who)
  await promoteToAuditAdmin(EMP.auditAdmin)

  ID.company = (await insertRow('company', { name: `${RUN}測試公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: FACTORY, name: `${RUN}廠`, company_id: ID.company })).id
  ID.unit = (await insertRow('assessing_unit', { name: UNIT })).id
  ID.other = (await insertRow('assessing_unit', { name: OTHER })).id

  // A 卡：p1（資材）、q1（品保），底下分段「A 分段」：p2（資材）；B 卡：p3（資材）
  ID.template = await makeTemplate(`${RUN}c`, 'control_activity', FACTORY, [
    ['A 卡', [['p1', ID.unit], ['q1', ID.other]]],
    ['A 分段', [['p2', ID.unit]]],
    ['B 卡', [['p3', ID.unit]]],
  ])
  ok(await admin.from('template_section').update({ level: 2 }).eq('template_id', ID.template).eq('name', 'A 分段').select())
  await makeRoute(ID.template, ID.plant, [
    { name: '自行檢查人員', group: 'plant', signer: EMP.checker, unitId: ID.unit },
    { name: '部門主管', group: 'plant', signer: EMP.manager, unitId: null, branchUnitId: ID.unit },
    { name: '自行檢查人員', group: 'plant', signer: EMP.otherChecker, unitId: ID.other },
    { name: '部門主管', group: 'plant', signer: EMP.otherManager, unitId: null, branchUnitId: ID.other },
    { name: '廠區經理人', group: 'plant', signer: EMP.plantManager, unitId: null },
    ...linkedAuditSteps(EMP.auditAdmin),
  ])

  const launched = await launchAssigned(await as(EMP.auditAdmin), {
    p_year: YEAR,
    p_due_date: '2099-12-31',
    p_combos: [{ template_id: ID.template, plant_id: ID.plant }],
  })
  if (launched.error || !(launched.data as { ok: boolean })?.ok) throw new Error(`launch: ${JSON.stringify(launched)}`)
  const { data: rows } = await admin.from('assessment').select('id').eq('cycle_id', (launched.data as { cycle_id: string }).cycle_id)
  assessment = rows![0]!.id
  for (const p of ok(await admin.from('assessment_control_point').select('id,text').eq('assessment_id', assessment))) CP[p.text] = p.id
  for (const s of ok(await admin.from('assessment_section').select('id,name').eq('assessment_id', assessment))) SEC[s.name] = s.id
})

afterAll(async () => {
  await unlistPeople(RUN)
  await admin.from('annual_cycle').delete().eq('year', YEAR)
  await admin.from('approval_route').delete().eq('plant_id', ID.plant)
  if (ID.template) await admin.from('questionnaire_template').delete().eq('id', ID.template)
  await admin.from('plant').delete().eq('factory_code', FACTORY)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
  await admin.from('assessing_unit').delete().in('name', [UNIT, OTHER])
})

describe('整組不適用（Q157）', () => {
  it('only goes on a card, not on a 分段 inside one', async () => {
    const checker = await as(EMP.checker)
    expect((await markSection(checker, 'A 分段', true, '不適用')).error).not.toBeNull()
  })

  it('only goes on a card where the unit has control points', async () => {
    // 品保在 B 卡沒有題目：勾了，送出時會要一段畫面上沒地方填的說明
    expect((await markSection(await as(EMP.otherChecker), 'B 卡', true, '不適用', OTHER)).error).not.toBeNull()
    expect((await markSection(await as(EMP.otherChecker), 'A 卡', true, null, OTHER)).error).toBeNull()
    expect((await markSection(await as(EMP.otherChecker), 'A 卡', false, null, OTHER)).error).toBeNull()
    await admin.from('assessment_section_na').delete().eq('assessment_id', assessment).eq('assessing_unit_name', OTHER)
  })

  it('lets only whoever answers the unit now tick it', async () => {
    for (const who of [EMP.manager, EMP.otherChecker, EMP.outsider]) {
      expect((await markSection(await as(who), 'A 卡', true, '不適用')).error, who).not.toBeNull()
    }
    // 自行檢查人員也不能替別的單位勾
    expect((await markSection(await as(EMP.checker), 'A 卡', true, '不適用', OTHER)).error).not.toBeNull()
    expect(ok(await admin.from('assessment_section_na').select('section_id').eq('assessment_id', assessment))).toEqual([])
  })

  it('counts the unit’s control points of the card, its 分段 included, as answered', async () => {
    const checker = await as(EMP.checker)
    expect(await progress(EMP.checker)).toEqual({ answered: 0, total: 3 })
    expect((await save(checker, 'p1', { execution: 'no', improvement: '先填的' })).error).toBeNull()
    expect((await markSection(checker, 'A 卡', true, null)).error).toBeNull()
    expect(await progress(EMP.checker)).toEqual({ answered: 2, total: 3 })
  })

  it('asks for the note on 送出, and skips the rows of the card', async () => {
    const checker = await as(EMP.checker)
    const { data } = await checker.rpc('submit_assessment_step', { p_assessment_id: assessment })
    expect(data).toEqual({
      ok: false,
      error: 'incomplete',
      violations: [
        { kind: 'section', section_id: SEC['A 卡'], section_position: 1, assessing_unit_name: UNIT, rule: 'note_required' },
        { kind: 'control_point', control_point_id: CP.p3, section_position: 3, position: 1, rule: 'unanswered' },
        { kind: 'conclusion', assessing_unit_name: UNIT, rule: 'unanswered' },
      ],
    })
  })

  it('brings the answers back untouched when it is unticked', async () => {
    const checker = await as(EMP.checker)
    expect((await markSection(checker, 'A 卡', false, '本廠沒有這類往來')).error).toBeNull()
    expect(await progress(EMP.checker)).toEqual({ answered: 1, total: 3 })
    expect(ok(await admin.from('assessment_answer').select('execution,improvement').eq('control_point_id', CP.p1).single())).toEqual({
      execution: 'no',
      improvement: '先填的',
    })
    const { data } = await checker.rpc('submit_assessment_step', { p_assessment_id: assessment })
    expect((data as { violations: { kind: string; control_point_id?: string }[] }).violations.map((v) => v.control_point_id ?? v.kind)).toEqual([
      CP.p2,
      CP.p3,
      'conclusion',
    ])
  })

  it('keeps the note when ticked again, and lets the unit 送出 without a change record', async () => {
    const checker = await as(EMP.checker)
    expect((await markSection(checker, 'A 卡', true, '本廠沒有這類往來')).error).toBeNull()
    expect((await save(checker, 'p3')).error).toBeNull()
    expect((await saveConclusion(checker)).error).toBeNull()
    expect((await checker.rpc('submit_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })
    expect(await sectionChanges()).toEqual([])
  })

  it('shows the tick to whoever sees the unit’s answers, and to nobody else', async () => {
    const rows = async (who: string) => ok(await (await as(who)).from('assessment_section_na').select('not_applicable,note').eq('assessment_id', assessment))
    expect(await rows(EMP.manager)).toEqual([{ not_applicable: true, note: '本廠沒有這類往來' }])
    expect(await rows(EMP.auditAdmin)).toHaveLength(1)
    // 品保還沒送出：品保的人看不到資材的答案（Q116 (9)）
    expect(await rows(EMP.otherChecker)).toEqual([])
    expect(await rows(EMP.outsider)).toEqual([])
  })

  it('lets the 部門主管 change it, records each change, and checks the rows again on 核准 when unticked', async () => {
    const manager = await as(EMP.manager)
    expect((await markSection(manager, 'A 卡', true, '本廠無對外投資人往來')).error).toBeNull()
    expect((await markSection(manager, 'A 卡', false, '本廠無對外投資人往來')).error).toBeNull()
    expect(await sectionChanges()).toEqual([
      { section_id: SEC['A 卡'], control_point_id: null, assessing_unit_name: UNIT, field: 'note', old_value: '本廠沒有這類往來', new_value: '本廠無對外投資人往來', changed_by_emp_id: EMP.manager, step_name: '部門主管' },
      { section_id: SEC['A 卡'], control_point_id: null, assessing_unit_name: UNIT, field: 'not_applicable', old_value: 'true', new_value: 'false', changed_by_emp_id: EMP.manager, step_name: '部門主管' },
    ])

    const refused = await manager.rpc('approve_assessment_step', { p_assessment_id: assessment })
    // p1 勾整組前已經答好；分段裡的 p2 從沒答過
    expect(refused.data).toEqual({ ok: false, error: 'incomplete', violations: [{ kind: 'control_point', control_point_id: CP.p2, section_position: 2, position: 1, rule: 'unanswered' }] })

    expect((await markSection(manager, 'A 卡', true, '本廠無對外投資人往來')).error).toBeNull()
    expect((await manager.rpc('approve_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })
    // 這個單位的分流走完了，不能再改
    expect((await markSection(manager, 'A 卡', false, null)).error).not.toBeNull()
  })

  it('lets nobody delete it', async () => {
    const checker = await as(EMP.checker)
    const deleted = await checker.from('assessment_section_na').delete().eq('assessment_id', assessment).select()
    expect(deleted.data ?? []).toEqual([])
    expect(ok(await admin.from('assessment_section_na').select('not_applicable').eq('assessment_id', assessment))).toEqual([{ not_applicable: true }])
  })
})
