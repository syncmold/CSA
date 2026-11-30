// 主管修改與答案修改紀錄（Q155，#242）：分流裡自行檢查人員之後的關卡輪到時可以改本單位的答案與說明、不能改整體結論；
// 核准前檢查必填；自行檢查人員第一次送出後的每一次修改都記進 assessment_answer_change。
// 每次執行建立自己的公司、廠區、兩個自評單位、範本與簽核流程並發起自己的年度作業（32000 區間），結束時全部清掉。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admin, insertRow, launchAssigned, linkedAuditSteps, loginAs, makeRoute, makeTemplate, promoteToAuditAdmin, requirePostgrest, unlistPeople } from './helpers'

const RUN = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const EMP = {
  auditAdmin: `${RUN}A`,
  checker: `${RUN}B`,
  manager: `${RUN}C`,
  extra: `${RUN}D`,
  otherChecker: `${RUN}E`,
  otherManager: `${RUN}F`,
  plantManager: `${RUN}G`,
  outsider: `${RUN}H`,
}
const YEAR = 32000 + Math.floor(Math.random() * 1000)
const FACTORY = `${RUN}P`.toUpperCase()
const UNIT = `${RUN}資材`
const OTHER = `${RUN}品保`

const ID: Record<string, string> = {}
/** 控制要點文字 → 自評表快照上的 id */
const CP: Record<string, string> = {}
let assessment = ''

type Change = {
  control_point_id: string
  assessing_unit_name: string
  field: string
  old_value: string | null
  new_value: string | null
  changed_by_emp_id: string | null
  changed_by_name: string | null
  step_position: number | null
  step_name: string | null
  branch_unit_name: string | null
}
const as = (who: string) => loginAs(who, `${who}名`)
const COMPLETE = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }

function save(client: SupabaseClient, unit: string, text: string, fields: object) {
  return client.rpc('save_assessment_answers', {
    p_assessment_id: assessment,
    p_answers: [{ control_point_id: CP[text], assessing_unit_name: unit, ...COMPLETE, ...fields }],
    p_conclusions: [],
  })
}

function saveConclusion(client: SupabaseClient, unit: string) {
  return client.rpc('save_assessment_answers', {
    p_assessment_id: assessment,
    p_answers: [],
    p_conclusions: [{ assessing_unit_name: unit, conclusion: 'satisfied', exceptions: null }],
  })
}

async function changes(): Promise<Change[]> {
  const { data, error } = await admin
    .from('assessment_answer_change')
    .select('control_point_id,assessing_unit_name,field,old_value,new_value,changed_by_emp_id,changed_by_name,step_position,step_name,branch_unit_name')
    .eq('assessment_id', assessment)
    .order('id')
  if (error) throw error
  return data as Change[]
}

async function myStep(client: SupabaseClient) {
  const { data } = await client.from('assessment').select('my_current_steps').eq('id', assessment).single()
  return (data as { my_current_steps: { position: number; editable_unit_name: string | null; revisable_unit_name: string | null }[] }).my_current_steps
}

async function answerOf(text: string) {
  const { data } = await admin.from('assessment_answer').select('execution,satisfaction,improvement').eq('control_point_id', CP[text]).single()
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

  ID.template = await makeTemplate(`${RUN}c`, 'control_activity', FACTORY, [['第一章', [['p1', ID.unit], ['p2', ID.unit], ['q1', ID.other]]]])
  // 資材：自行檢查人員 → 部門主管 → 課長（稽核部多加的一關）；品保：自行檢查人員 → 部門主管；匯流後：廠區經理人 → 稽核室
  await makeRoute(ID.template, ID.plant, [
    { name: '自行檢查人員', group: 'plant', signer: EMP.checker, unitId: ID.unit },
    { name: '部門主管', group: 'plant', signer: EMP.manager, unitId: null, branchUnitId: ID.unit },
    { name: '課長', group: 'plant', signer: EMP.extra, unitId: null, branchUnitId: ID.unit },
    { name: '自行檢查人員', group: 'plant', signer: EMP.otherChecker, unitId: ID.other },
    { name: '部門主管', group: 'plant', signer: EMP.otherManager, unitId: null, branchUnitId: ID.other },
    { name: '廠區經理人', group: 'plant', signer: EMP.plantManager, unitId: null },
    ...linkedAuditSteps(EMP.auditAdmin),
  ])

  const boss = await as(EMP.auditAdmin)
  const launched = await launchAssigned(boss, {
    p_year: YEAR,
    p_due_date: '2099-12-31',
    p_combos: [{ template_id: ID.template, plant_id: ID.plant }],
  })
  if (launched.error || !(launched.data as { ok: boolean })?.ok) throw new Error(`launch: ${JSON.stringify(launched)}`)
  const { data: rows } = await admin.from('assessment').select('id').eq('cycle_id', (launched.data as { cycle_id: string }).cycle_id)
  assessment = rows![0]!.id
  const { data: points } = await admin.from('assessment_control_point').select('id,text').eq('assessment_id', assessment)
  for (const p of points!) CP[p.text] = p.id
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

describe('主管修改與答案修改紀錄（Q155）', () => {
  it('does not record the 自行檢查人員’s 暫存 before the first 送出', async () => {
    const me = await as(EMP.checker)
    expect((await save(me, UNIT, 'p1', { execution: 'no', improvement: '先填' })).error).toBeNull()
    expect((await save(me, UNIT, 'p1', {})).error).toBeNull()
    expect((await save(me, UNIT, 'p2', {})).error).toBeNull()
    expect((await saveConclusion(me, UNIT)).error).toBeNull()
    expect(await changes()).toEqual([])
  })

  it('does not let the 部門主管 write before it is their turn', async () => {
    const manager = await as(EMP.manager)
    expect((await save(manager, UNIT, 'p1', { execution: 'no' })).error).not.toBeNull()
    expect(await answerOf('p1')).toMatchObject({ execution: 'yes' })
  })

  it('lets the 部門主管 change the unit’s answers once the unit is submitted, and records who changed what where', async () => {
    const checker = await as(EMP.checker)
    expect((await checker.rpc('submit_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })

    const manager = await as(EMP.manager)
    expect(await myStep(manager)).toEqual([expect.objectContaining({ position: 2, editable_unit_name: null, revisable_unit_name: UNIT })])
    expect((await save(manager, UNIT, 'p1', { execution: 'no' })).error).toBeNull()
    expect(await answerOf('p1')).toMatchObject({ execution: 'no' })
    expect(await changes()).toEqual([
      {
        control_point_id: CP.p1, assessing_unit_name: UNIT, field: 'execution', old_value: 'yes', new_value: 'no',
        changed_by_emp_id: EMP.manager, changed_by_name: `${EMP.manager}名`, step_position: 2, step_name: '部門主管', branch_unit_name: UNIT,
      },
    ])
  })

  it('does not record a save that changes nothing, or only spaces around the text', async () => {
    const manager = await as(EMP.manager)
    expect((await save(manager, UNIT, 'p1', { execution: 'no' })).error).toBeNull()
    expect((await save(manager, UNIT, 'p2', { improvement: '  ' })).error).toBeNull()
    expect(await changes()).toHaveLength(1)
  })

  it('refuses the 核准 while a changed answer breaks the rules, and lists it', async () => {
    const manager = await as(EMP.manager)
    const { data, error } = await manager.rpc('approve_assessment_step', { p_assessment_id: assessment })
    expect(error).toBeNull()
    expect(data).toMatchObject({ ok: false, error: 'incomplete', violations: [{ kind: 'control_point', control_point_id: CP.p1, rule: 'improvement_required' }] })
    expect(await myStep(manager)).toEqual([expect.objectContaining({ position: 2 })])
  })

  it('does not let the 部門主管 change the 整體結論', async () => {
    const manager = await as(EMP.manager)
    expect((await saveConclusion(manager, UNIT)).error).not.toBeNull()
  })

  it('does not let anyone else change this unit’s answers', async () => {
    for (const who of [EMP.otherChecker, EMP.otherManager, EMP.plantManager, EMP.outsider, EMP.checker]) {
      expect((await save(await as(who), UNIT, 'p2', { satisfaction: 'adequate' })).error, who).not.toBeNull()
    }
    expect(await answerOf('p2')).toMatchObject({ satisfaction: 'satisfied' })
  })

  it('keeps the 部門主管’s answers on 退回, and records the 自行檢查人員’s changes after it', async () => {
    const manager = await as(EMP.manager)
    expect((await save(manager, UNIT, 'p1', { execution: 'no', improvement: '沒有留下會議紀錄' })).error).toBeNull()
    const returned = await manager.rpc('return_assessment', { p_assessment_id: assessment, p_to_position: 1, p_reason: '第 1 題改為否' })
    expect(returned.data).toMatchObject({ ok: true })
    expect(await answerOf('p1')).toMatchObject({ execution: 'no', improvement: '沒有留下會議紀錄' })

    const checker = await as(EMP.checker)
    expect((await save(checker, UNIT, 'p1', { execution: 'no', improvement: '沒有留下會議紀錄；下個月起改善' })).error).toBeNull()
    expect((await checker.rpc('submit_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })

    const after = (await changes()).slice(1).map((c) => [c.field, c.old_value, c.new_value, c.changed_by_emp_id, c.step_name])
    expect(after).toEqual([
      ['improvement', null, '沒有留下會議紀錄', EMP.manager, '部門主管'],
      ['improvement', '沒有留下會議紀錄', '沒有留下會議紀錄；下個月起改善', EMP.checker, '自行檢查人員'],
    ])
  })

  it('lets each 關卡 after the 自行檢查人員 in the 分流 change the answers in turn, and approves valid ones', async () => {
    const manager = await as(EMP.manager)
    expect((await manager.rpc('approve_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })

    const extra = await as(EMP.extra)
    expect(await myStep(extra)).toEqual([expect.objectContaining({ position: 3, revisable_unit_name: UNIT })])
    expect((await save(extra, UNIT, 'p2', { satisfaction: 'adequate' })).error).toBeNull()
    expect((await extra.rpc('approve_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })
    expect((await changes()).at(-1)).toMatchObject({ field: 'satisfaction', old_value: 'satisfied', new_value: 'adequate', changed_by_emp_id: EMP.extra, step_position: 3, step_name: '課長' })

    // 這個單位的分流走完了，課長不能再改
    expect((await save(extra, UNIT, 'p2', { satisfaction: 'satisfied' })).error).not.toBeNull()
  })

  it('shows the changes to whoever sees the unit’s answers, and to nobody else', async () => {
    const count = async (who: string) => {
      const { data, error } = await (await as(who)).from('assessment_answer_change').select('id').eq('assessment_id', assessment)
      expect(error).toBeNull()
      return data!.length
    }
    const all = (await changes()).length
    expect(await count(EMP.manager)).toBe(all)
    expect(await count(EMP.checker)).toBe(all)
    expect(await count(EMP.auditAdmin)).toBe(all)
    // 品保還沒送出：品保的人看不到資材的答案，也看不到它的修改紀錄（Q116 (9)）
    expect(await count(EMP.otherChecker)).toBe(0)
    expect(await count(EMP.outsider)).toBe(0)
  })

  it('lets nobody write, change or delete a change record', async () => {
    const before = await changes()
    const manager = await as(EMP.manager)
    const insert = await manager.from('assessment_answer_change').insert({
      assessment_id: assessment, control_point_id: CP.p1, assessing_unit_name: UNIT, field: 'execution', old_value: 'no', new_value: 'yes',
    })
    expect(insert.error).not.toBeNull()
    expect((await manager.from('assessment_answer_change').update({ new_value: 'yes' }).eq('assessment_id', assessment).select()).data ?? []).toEqual([])
    expect((await manager.from('assessment_answer_change').delete().eq('assessment_id', assessment).select()).data ?? []).toEqual([])
    expect(await changes()).toEqual(before)
  })

  it('leaves the 廠區經理人 and 稽核室 read-only', async () => {
    const otherChecker = await as(EMP.otherChecker)
    expect((await save(otherChecker, OTHER, 'q1', {})).error).toBeNull()
    expect((await saveConclusion(otherChecker, OTHER)).error).toBeNull()
    expect((await otherChecker.rpc('submit_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })
    expect((await (await as(EMP.otherManager)).rpc('approve_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })

    const plantManager = await as(EMP.plantManager)
    expect(await myStep(plantManager)).toEqual([expect.objectContaining({ revisable_unit_name: null })])
    expect((await save(plantManager, UNIT, 'p2', { satisfaction: 'satisfied' })).error).not.toBeNull()
    expect((await plantManager.rpc('approve_assessment_step', { p_assessment_id: assessment })).data).toMatchObject({ ok: true })

    const auditor = await as(EMP.auditAdmin)
    expect(await myStep(auditor)).toEqual([expect.objectContaining({ revisable_unit_name: null })])
    expect((await save(auditor, UNIT, 'p2', { satisfaction: 'satisfied' })).error).not.toBeNull()
  })
})
