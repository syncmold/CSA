// 兩段截止日（Q195）：台北稽核人員那一關以前看廠區截止日，台北稽核人員起到結案看稽核截止日；進過第二段的自評表被退回後，
// 每一關都看稽核截止日。這裡看三個讀的地方：我的待辦（my_assessment）、自評表頁的計算欄位（assessment_due_date）、
// 進度追蹤（tracking_assessment）。截止日提醒在 mail_notifications，兩個日期怎麼收在 tpl_launch。
// 測試依序執行，共用同一張自評表，從發起簽到結案；年度用 35000 區間，結束時全部清掉。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, directDb, insertRow, launchAssigned, linkedAuditSteps, loginAs, makeRoute, makeTemplate, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople,
} from './helpers'

const RUN = `W${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { boss: `${RUN}A`, self: `${RUN}B`, mgr: `${RUN}C`, plantMgr: `${RUN}D`, window: `${RUN}E`, taipei: `${RUN}F`, onlooker: `${RUN}G` }
const YEAR = 35000 + Math.floor(Math.random() * 1000)
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
const PLANT_DUE = '2098-01-31'
const AUDIT_DUE = '2098-02-28'
const COMPLETE = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }
const ID: Record<string, string> = {}

let boss: SupabaseClient
/** 照平常的流程；台北稽核人員前面那一關的名稱是稽核室自己取的。 */
let form = ''
/** 流程沒有台北稽核人員，只有稽核主管。 */
let noTaipei = ''

const as = (who: string) => loginAs(who, who.slice(-1))
const act = async (who: string, fn: string, args: object = {}) => {
  const result = ok(await (await as(who)).rpc(fn, { p_assessment_id: form, ...args })) as { ok?: boolean }
  expect(result).toMatchObject({ ok: true })
}

/** 我的待辦上這張表的截止日，與自評表頁讀的計算欄位（還打不開的人讀不到，是 null）。 */
async function seenBy(who: string, id = form): Promise<{ list: string; page: string | null }> {
  const client = await as(who)
  const row = ok(await client.from('my_assessment').select('due_date').eq('assessment_id', id).single()) as { due_date: string }
  const page = ok(await client.from('assessment').select('due_date:assessment_due_date').eq('id', id)) as unknown as { due_date: string }[]
  return { list: row.due_date, page: page[0]?.due_date ?? null }
}

/** 流程上每個人在我的待辦看到的截止日，依流程順序：自檢、部門主管、廠區經理人、子公司窗口、台北稽核人員、稽核主管。 */
const everyone = () => Promise.all([EMP.self, EMP.mgr, EMP.plantMgr, EMP.window, EMP.taipei, EMP.boss].map(async (who) => (await seenBy(who)).list))

const tracked = async (id = form) =>
  ok(await boss.from('tracking_assessment').select('due_date,plant_due_date,audit_due_date,current_step_name').eq('assessment_id', id).single())

const P = PLANT_DUE
const A = AUDIT_DUE

beforeAll(async () => {
  await requirePostgrest()
  for (const who of Object.values(EMP)) await as(who)
  await promoteToAuditAdmin(EMP.boss)
  boss = await as(EMP.boss)
  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: FACTORY, name: `${RUN}廠`, company_id: ID.company })).id
  ID.unit = (await insertRow('assessing_unit', { name: UNIT })).id
  for (const key of ['main', 'short']) ID[key] = await makeTemplate(`${RUN}${key}`, 'control_activity', FACTORY, [['第一章', [['要點一', ID.unit!]]]])
  const plantSteps = [
    { name: '自行檢查人員', group: 'plant' as const, signer: EMP.self, unitId: ID.unit!, branchUnitId: ID.unit! },
    { name: '部門主管', group: 'plant' as const, signer: EMP.mgr, unitId: null, branchUnitId: ID.unit! },
  ]
  const [, chief] = linkedAuditSteps(EMP.boss)
  await makeRoute(ID.main!, ID.plant!, [
    ...plantSteps,
    { name: '廠區經理人', group: 'plant', signer: EMP.plantMgr, unitId: null, branchUnitId: null },
    { name: '子公司稽核(指定窗口)', group: 'audit_review', signer: EMP.window, unitId: null },
    linkedAuditSteps(EMP.taipei)[0]!,
    chief!,
  ])
  await makeRoute(ID.short!, ID.plant!, [...plantSteps, chief!])
  const launched = await launchAssigned(boss, {
    p_year: YEAR, p_due_date: AUDIT_DUE, p_combos: [{ template_id: ID.main, plant_id: ID.plant }, { template_id: ID.short, plant_id: ID.plant }],
  })
  if (launched.error || !(launched.data as { ok?: boolean })?.ok) throw new Error(`launch: ${JSON.stringify(launched)}`)
  ID.cycle = (launched.data as { cycle_id: string }).cycle_id
  const of = async (key: string) => (ok(await admin.from('assessment').select('id').eq('cycle_id', ID.cycle).eq('template_id', ID[key]).single()) as { id: string }).id
  form = await of('main')
  noTaipei = await of('short')
  ID.point = (ok(await admin.from('assessment_control_point').select('id').eq('assessment_id', form).single()) as { id: string }).id
})

afterAll(async () => {
  await unlistPeople(RUN)
  await admin.from('annual_cycle').delete().eq('year', YEAR)
  await admin.from('approval_route').delete().eq('plant_id', ID.plant ?? '')
  await admin.from('questionnaire_template').delete().in('id', [ID.main, ID.short].filter(Boolean))
  await admin.from('plant').delete().eq('factory_code', FACTORY)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
  await admin.from('assessing_unit').delete().eq('name', UNIT)
})

describe('兩個截止日（annual_cycle）', () => {
  it('只給一個截止日的發起（題庫、腳本）：兩段同一天', async () => {
    expect(ok(await admin.from('annual_cycle').select('plant_due_date,due_date').eq('id', ID.cycle).single())).toEqual({ plant_due_date: A, due_date: A })
    expect(await everyone()).toEqual([A, A, A, A, A, A])
  })

  it('稽核截止日不能早於廠區截止日；同一天可以', async () => {
    expect((await admin.from('annual_cycle').update({ plant_due_date: '2098-03-01' }).eq('id', ID.cycle)).error?.code).toBe('23514')
    ok(await admin.from('annual_cycle').update({ plant_due_date: PLANT_DUE }).eq('id', ID.cycle))
  })
})

describe('每個人看自己那一段的截止日', () => {
  it('第一段：台北稽核人員前面的關卡不管叫什麼都看廠區截止日，還沒輪到的台北稽核人員與稽核主管看稽核截止日', async () => {
    expect(await everyone()).toEqual([P, P, P, P, A, A])
    expect(await tracked()).toEqual({ due_date: P, plant_due_date: P, audit_due_date: A, current_step_name: '自行檢查人員' })
    // 自評表頁：輪到的人與我的待辦同一天；還沒輪到的人打不開。
    expect(await seenBy(EMP.self)).toEqual({ list: P, page: P })
    expect(await seenBy(EMP.taipei)).toEqual({ list: A, page: null })
  })

  it('第一段裡的退回不換截止日', async () => {
    ok(await (await as(EMP.self)).rpc('save_assessment_answers', {
      p_assessment_id: form, p_answers: [{ control_point_id: ID.point, assessing_unit_name: UNIT, ...COMPLETE }],
      p_conclusions: [{ assessing_unit_name: UNIT, conclusion: 'satisfied' }],
    }))
    await act(EMP.self, 'submit_assessment_step')
    await act(EMP.mgr, 'return_assessment', { p_to_position: 1, p_reason: '請補充說明' })
    expect(await everyone()).toEqual([P, P, P, P, A, A])
    await act(EMP.self, 'submit_assessment_step')
    await act(EMP.mgr, 'approve_assessment_step')
    await act(EMP.plantMgr, 'approve_assessment_step')
    // 子公司窗口雖然是稽核室覆核的關卡，還在台北稽核人員前面。
    expect(await tracked()).toMatchObject({ due_date: P, current_step_name: '子公司稽核(指定窗口)' })
    await act(EMP.window, 'return_assessment', { p_to_position: 3, p_reason: '請再確認' })
    expect(await everyone()).toEqual([P, P, P, P, A, A])
    await act(EMP.plantMgr, 'approve_assessment_step')
    await act(EMP.window, 'approve_assessment_step')
  })

  it('第二段：輪到台北稽核人員，追蹤看稽核截止日；廠區的人已經簽完，仍是自己那一段的', async () => {
    expect(await tracked()).toMatchObject({ due_date: A, current_step_name: '台北稽核人員' })
    expect(await everyone()).toEqual([P, P, P, P, A, A])
    expect(await seenBy(EMP.taipei)).toEqual({ list: A, page: A })
  })

  it('台北稽核人員退回廠區：進過第二段了，每一關都看稽核截止日', async () => {
    await act(EMP.taipei, 'return_assessment', { p_to_position: 1, p_reason: '附件不足' })
    expect(await everyone()).toEqual([A, A, A, A, A, A])
    expect(await seenBy(EMP.self)).toEqual({ list: A, page: A })
    expect(await tracked()).toEqual({ due_date: A, plant_due_date: P, audit_due_date: A, current_step_name: '自行檢查人員' })
  })

  it('重新送出後照舊看稽核截止日，直到結案', async () => {
    await act(EMP.self, 'submit_assessment_step')
    expect(await tracked()).toMatchObject({ due_date: A, current_step_name: '部門主管' })
    for (const who of [EMP.mgr, EMP.plantMgr, EMP.window, EMP.taipei, EMP.boss]) await act(who, 'approve_assessment_step')
    expect(ok(await admin.from('assessment').select('status').eq('id', form).single())).toEqual({ status: 'closed' })
    expect(await everyone()).toEqual([A, A, A, A, A, A])
    expect(await tracked()).toMatchObject({ due_date: A })
  })
})

describe('其他情況', () => {
  it('流程沒有台北稽核人員：第二段從稽核主管開始', async () => {
    expect(await Promise.all([EMP.self, EMP.mgr, EMP.boss].map(async (who) => (await seenBy(who, noTaipei)).list))).toEqual([P, P, A])
  })

  it('不在流程上、只有檢視廠區的人：自評表頁看目前那一關的截止日', async () => {
    ok(await admin.from('employee_ref').update({ viewer_plant_ids: [ID.plant] }).eq('emp_id', EMP.onlooker))
    const onlooker = await as(EMP.onlooker)
    expect(ok(await onlooker.from('assessment').select('due_date:assessment_due_date').eq('id', noTaipei))).toEqual([{ due_date: P }])
  })

  it('連動標記比名稱算數：台北稽核人員前面的關卡改名不影響，插進來的關卡也算第一段', async ({ skip }) => {
    const sql = await directDb()
    if (!sql) return skip()
    try {
      await sql.query('begin')
      const at = async (position: number) =>
        (await sql.query('select public.step_due_date(a, $2)::text as due from public.assessment a where id = $1', [noTaipei, position])).rows[0].due
      expect([await at(1), await at(2), await at(3)]).toEqual([P, P, A])
      // 稽核主管往後挪一位，前面多一關：多出來的那一關還是第一段。
      await sql.query("update public.assessment_step set position = 4 where assessment_id = $1 and link = 'audit_chief'", [noTaipei])
      await sql.query(
        "insert into public.assessment_step (assessment_id, position, name, step_group, signer_emp_id) values ($1, 3, '台北稽核人員（假）', 'audit_review', $2)", [noTaipei, EMP.window])
      expect([await at(2), await at(3), await at(4)]).toEqual([P, P, A])
    } finally {
      await sql.query('rollback')
      await sql.end()
    }
  })
})
