// Email 通知的排信（Q168，#254）：關卡變成輪到、被退回、換人時排一封信；停留滿 5 天補一封催辦，每次抵達只催一次；
// 寄出前 mail_claim 的 still_waiting 說那一關還在不在等同一個人。待寄信件與授權只給 service_role。
// 自動寄信的開關（Q173）：只有系統維護員能讀能改，關閉期間的信記成不寄、重新開啟後不補寄。
// 自評彙整、範本核定、截止日提醒與監控（Q176）：三種對象共用同一張待寄清單；狀態、寄送紀錄與重寄只給系統維護員。
// 每次執行建立自己的公司、廠區、自評單位、範本與流程，發起自己的年度作業（34000 區間），結束時全部清掉。
// 測試依序執行，共用同一張自評表，從發起一路簽到結案。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, directDb, insertRow, launchAssigned, linkedAuditSteps, listPeople, loginAs, loginAsMaintainer, makeRoute, makeTemplate, makeTplTemplate, ok, promoteToAuditAdmin,
  requirePostgrest, REST_URL, restClient, stillWaiting, tplCategoryId, unlistPeople,
} from './helpers'
import { DEV_DEFAULT_JWT_SECRET } from '../../exchange/deps'
import { readMailEnv, restMailStore } from '../../mailer/deps'

const RUN = `M${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { boss: `${RUN}A`, self: `${RUN}B`, mgr: `${RUN}C`, plantMgr: `${RUN}D`, replacement: `${RUN}E`, maint: `${RUN}F` }
const YEAR = 34000 + Math.floor(Math.random() * 1000)
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
const ID: Record<string, string> = {}
const COMPLETE = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }

let boss: SupabaseClient
let maint: SupabaseClient
let form = ''
let point = ''

interface Mail {
  kind: string
  step_position: number
  recipient_emp_id: string
  return_comment: string | null
  status: string
}

/** 這張自評表排過的信，依排入順序：[種類, 關卡順序, 收件人]。 */
async function mails(): Promise<Mail[]> {
  const rows = ok(await admin.from('mail_outbox').select('kind,recipient_emp_id,return_comment,status,created_at,assessment_step(position)')
    .eq('assessment_id', form).order('created_at').order('kind')) as unknown as (Omit<Mail, 'step_position'> & { assessment_step: { position: number } })[]
  return rows.map(({ assessment_step, ...m }) => ({ ...m, step_position: assessment_step.position }))
}
const brief = async () => (await mails()).map((m) => [m.kind, m.step_position, m.recipient_emp_id])

const as = (who: string) => loginAs(who, who.slice(-1))

/** 台北時間今天起算第幾天的日期（YYYY-MM-DD）。 */
const taipeiDay = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(Date.now() + offset * 86_400_000))

/** 把這張自評表排過的輪到／退回信（依排入順序）的抵達時間改成幾天以前，模擬停留。 */
async function moveArrivals(...daysAgo: number[]): Promise<void> {
  const rows = ok(await admin.from('mail_outbox').select('id').eq('assessment_id', form).neq('kind', 'reminder').order('created_at').order('kind')) as { id: string }[]
  expect(rows).toHaveLength(daysAgo.length)
  for (const [i, row] of rows.entries()) {
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - daysAgo[i]! * 86_400_000).toISOString() }).eq('id', row.id))
  }
}

beforeAll(async () => {
  await requirePostgrest()
  for (const who of Object.values(EMP)) await as(who)
  await promoteToAuditAdmin(EMP.boss)
  maint = await loginAsMaintainer(EMP.maint, 'F')
  await listPeople(EMP.replacement)
  boss = await as(EMP.boss)
  // 授權之前不排信（上線，Q168 (6)）；這個檔自己準備授權那一列。
  await admin.from('mail_auth').upsert({ id: 1, refresh_token: 'rt-test' })
  await admin.from('mail_switch').delete().eq('id', 1)
  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: FACTORY, name: `${RUN}廠`, company_id: ID.company })).id
  ID.unit = (await insertRow('assessing_unit', { name: UNIT })).id
  ID.template = await makeTemplate(`${RUN}T`, 'control_activity', FACTORY, [['第一章', [['要點一', ID.unit]]]])
  await makeRoute(ID.template, ID.plant, [
    { name: '自行檢查人員', group: 'plant', signer: EMP.self, unitId: ID.unit, branchUnitId: ID.unit },
    { name: '部門主管', group: 'plant', signer: EMP.mgr, unitId: null, branchUnitId: ID.unit },
    { name: '廠區經理人', group: 'plant', signer: EMP.plantMgr, unitId: null, branchUnitId: null },
    ...linkedAuditSteps(EMP.boss),
  ])
  const launched = await launchAssigned(boss, { p_year: YEAR, p_due_date: '2099-12-31', p_combos: [{ template_id: ID.template, plant_id: ID.plant }] })
  if (launched.error || !(launched.data as { ok?: boolean })?.ok) throw new Error(`launch: ${JSON.stringify(launched)}`)
  form = (ok(await admin.from('assessment').select('id').eq('cycle_id', (launched.data as { cycle_id: string }).cycle_id).single()) as { id: string }).id
  point = (ok(await admin.from('assessment_control_point').select('id').eq('assessment_id', form).single()) as { id: string }).id
})

afterAll(async () => {
  await unlistPeople(RUN)
  await admin.from('mail_auth').delete().eq('id', 1)
  await admin.from('mail_switch').delete().eq('id', 1)
  await admin.from('mail_health').delete().eq('id', 1)
  await admin.from('tpl_template').delete().eq('code', `${RUN}V`)
  await admin.from('employee_ref').update({ audit_role: 'signer' }).eq('emp_id', EMP.plantMgr)
  await admin.from('annual_cycle').delete().gte('year', YEAR).lt('year', YEAR + 1)
  await admin.from('approval_route').delete().eq('plant_id', ID.plant ?? '')
  if (ID.template) await admin.from('questionnaire_template').delete().eq('id', ID.template)
  await admin.from('plant').delete().eq('factory_code', FACTORY)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
  await admin.from('assessing_unit').delete().eq('name', UNIT)
})

describe('權限：只給 service_role', () => {
  it('登入的人與 anon 讀不到待寄信件與授權，也不能呼叫排信的函式', async () => {
    const someone = await as(EMP.boss)
    const anon = restClient(async () => null)
    for (const client of [someone, anon]) {
      for (const table of ['mail_outbox', 'mail_auth', 'mail_switch', 'mail_health']) expect((await client.from(table).select('id').limit(1)).error).toBeTruthy()
      expect((await client.rpc('mail_claim')).error).toBeTruthy()
      expect((await client.rpc('mail_enqueue_reminders')).error).toBeTruthy()
      expect((await client.rpc('mail_enqueue_reminders', { p_days: 0 })).error).toBeTruthy()
      expect((await client.rpc('mail_is_on')).error).toBeTruthy()
      expect((await client.rpc('mail_claim', { p_all: true })).error).toBeTruthy()
      expect((await client.rpc('mail_enqueue_deadlines')).error).toBeTruthy()
      expect((await client.rpc('mail_ran', { p_problem: null })).error).toBeTruthy()
      expect((await client.rpc('mail_still_waiting', { p_step_id: ID.company, p_emp_id: 'x' })).error).toBeTruthy()
    }
  })
})

describe('排信', () => {
  it('發起：第 1 關輪到，排一封給自行檢查人員', async () => {
    expect(await brief()).toEqual([['turn', 1, EMP.self]])
  })

  it('送出：下一關輪到，排一封給部門主管', async () => {
    const self = await as(EMP.self)
    ok(await self.rpc('save_assessment_answers', {
      p_assessment_id: form, p_answers: [{ control_point_id: point, assessing_unit_name: UNIT, ...COMPLETE }],
      p_conclusions: [{ assessing_unit_name: UNIT, conclusion: 'satisfied' }],
    }))
    ok(await self.rpc('submit_assessment_step', { p_assessment_id: form }))
    expect(await brief()).toEqual([['turn', 1, EMP.self], ['turn', 2, EMP.mgr]])
  })

  it('退回：排一封退回信給退回到的那一關，附退回原因', async () => {
    ok(await (await as(EMP.mgr)).rpc('return_assessment', { p_assessment_id: form, p_to_position: 1, p_reason: '請補充說明' }))
    const all = await mails()
    expect(all.map((m) => [m.kind, m.step_position, m.recipient_emp_id])).toEqual([['turn', 1, EMP.self], ['turn', 2, EMP.mgr], ['returned', 1, EMP.self]])
    expect(all[2]).toMatchObject({ return_comment: '請補充說明', status: 'pending' })
  })

  it('寄出前：認領時已經不在等那個人的信 still_waiting 是 false', async () => {
    const pending = (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds' })) as { kind: string; recipient_emp_id: string; still_waiting: boolean; assessment_id: string; year: number; factory_code: string; step_name: string; recipient_name: string }[])
      .filter((m) => m.assessment_id === form)
    expect(pending.map((m) => [m.kind, m.recipient_emp_id, m.still_waiting])).toEqual([
      ['turn', EMP.self, true], // 第 1 關又在等他（退回後）
      ['turn', EMP.mgr, false],
      ['returned', EMP.self, true],
    ])
    expect(pending[2]).toMatchObject({ year: YEAR, factory_code: FACTORY, step_name: '自行檢查人員', recipient_name: 'B' })
  })

  it('認領過的信，認領期間內另一次執行拿不到', async () => {
    const claim = async () => (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '1 hour' })) as { assessment_id: string }[]).filter((m) => m.assessment_id === form)
    expect(await claim()).toEqual([]) // 上一項剛認領過
    ok(await admin.from('mail_outbox').update({ claimed_at: null }).eq('assessment_id', form))
    expect(await claim()).toHaveLength(3)
    expect(await claim()).toEqual([])
  })

  it('催辦：停留滿 5 天只補一封，只催最近一次抵達；再執行也不重複', async () => {
    // 三次抵達都搬到 5 天以上以前，順序不變：第 1 關輪到、第 2 關輪到、退回到第 1 關。
    await moveArrivals(6.5, 6.3, 6.1)
    ok(await admin.rpc('mail_enqueue_reminders'))
    ok(await admin.rpc('mail_enqueue_reminders'))
    expect((await brief()).filter(([kind]) => kind === 'reminder')).toEqual([['reminder', 1, EMP.self]])
  })

  it('還沒滿 5 天不催', async () => {
    ok(await admin.from('mail_outbox').delete().eq('assessment_id', form).eq('kind', 'reminder'))
    await moveArrivals(3.9, 3.8, 3.7) // 台北日曆天數最多 4 天
    ok(await admin.rpc('mail_enqueue_reminders'))
    expect((await brief()).filter(([kind]) => kind === 'reminder')).toEqual([])
  })

  it('截止日提醒：廠區截止日前 5 天起，還輪到的人一封，只排一次；提醒日之後才輪到的、過了截止日的不排（Q176、Q195）', async () => {
    const cycle = (ok(await admin.from('assessment').select('cycle_id').eq('id', form).single()) as { cycle_id: string }).cycle_id
    // 停在第 1 關是第一段：看廠區截止日，稽核截止日還在 2099 年。
    const due = (days: number) => admin.from('annual_cycle').update({ plant_due_date: taipeiDay(days) }).eq('id', cycle)
    const deadlines = async () => (await brief()).filter(([kind]) => kind === 'deadline')
    try {
      // 輪到是 3 天多以前；今天是截止日前第 5 天。
      ok(await due(5))
      ok(await admin.rpc('mail_enqueue_deadlines'))
      ok(await admin.rpc('mail_enqueue_reminders'))
      expect(await deadlines()).toEqual([['deadline', 1, EMP.self]])
      const claimed = async () => (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds', p_all: true })) as { kind: string; assessment_id: string | null; still_waiting: boolean; due_date: string }[])
        .find((m) => m.kind === 'deadline' && m.assessment_id === form)
      const waiting = async () => (await claimed())?.still_waiting
      expect(await claimed()).toMatchObject({ still_waiting: true, due_date: taipeiDay(5) })
      // 過了截止日：排好還沒寄出的不寄了，也不再排。
      ok(await due(-1))
      expect(await waiting()).toBe(false)
      ok(await admin.from('mail_outbox').delete().eq('assessment_id', form).eq('kind', 'deadline'))
      ok(await admin.rpc('mail_enqueue_deadlines'))
      expect(await deadlines()).toEqual([])
      // 提醒日是昨天，今天才輪到（剛收到退回信）：不排。
      ok(await due(4))
      ok(await admin.from('mail_outbox').update({ arrived_at: new Date().toISOString() }).eq('assessment_id', form).eq('kind', 'returned'))
      ok(await admin.rpc('mail_enqueue_deadlines'))
      expect(await deadlines()).toEqual([])
    } finally {
      ok(await admin.from('mail_outbox').delete().eq('assessment_id', form).eq('kind', 'deadline'))
      ok(await admin.from('annual_cycle').update({ plant_due_date: '2099-12-31' }).eq('id', cycle))
    }
  })

  it('退回後還沒送出就換人：新的簽核人收到退回信（附原因），原本的人的信不寄', async () => {
    const first = ok(await admin.from('assessment_step').select('id').eq('assessment_id', form).eq('position', 1).single()) as { id: string }
    ok(await boss.rpc('assign_step_signer', { p_step_id: first.id, p_emp_id: EMP.replacement, p_emp_name: null }))
    expect((await brief()).at(-1)).toEqual(['returned', 1, EMP.replacement])
    expect((await mails()).at(-1)).toMatchObject({ return_comment: '請補充說明' })
    const waiting = (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds' })) as { assessment_id: string; recipient_emp_id: string; still_waiting: boolean }[])
      .filter((m) => m.assessment_id === form && m.still_waiting)
    expect(waiting.map((m) => m.recipient_emp_id)).toEqual([EMP.replacement])
  })

  it('自動寄信關閉期間：待寄的與新排的都記成不寄，重新開啟不補寄；之後新的照寄（Q173）', async () => {
    const first = ok(await admin.from('assessment_step').select('id').eq('assessment_id', form).eq('position', 1).single()) as { id: string }
    const assign = async (empId: string) => ok(await boss.rpc('assign_step_signer', { p_step_id: first.id, p_emp_id: empId, p_emp_name: null }))
    const rows = async () => ok(await admin.from('mail_outbox').select('id,kind,recipient_emp_id,status,last_error').eq('assessment_id', form).order('created_at')) as
      { id: string; kind: string; recipient_emp_id: string; status: string; last_error: string | null }[]
    expect((await rows()).at(-1)).toMatchObject({ recipient_emp_id: EMP.replacement, status: 'pending' })

    ok(await maint.rpc('set_mail_switch', { p_enabled: false }))
    expect((await rows()).at(-1)).toMatchObject({ recipient_emp_id: EMP.replacement, status: 'skipped', last_error: 'switched_off' })
    await assign(EMP.self)
    const queued = (await rows()).at(-1)!
    expect(queued).toMatchObject({ kind: 'returned', recipient_emp_id: EMP.self, status: 'skipped', last_error: 'switched_off' })
    // 測試信不受影響。
    const test = await insertRow('mail_outbox', { kind: 'test', recipient_emp_id: `${RUN}S` })
    expect(ok(await admin.from('mail_outbox').select('status').eq('id', test.id).single())).toEqual({ status: 'pending' })
    ok(await admin.from('mail_outbox').delete().eq('id', test.id))
    // 關閉期間就滿 5 天的：打開的時候催辦也記成不寄，之後不再催。
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - 6 * 86_400_000).toISOString() }).eq('id', queued.id))
    for (const [i, m] of (await rows()).filter((m) => m.id !== queued.id).entries()) {
      ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - (9 - i / 10) * 86_400_000).toISOString() }).eq('id', m.id))
    }
    ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
    ok(await admin.rpc('mail_enqueue_reminders'))
    const reminders = (await rows()).filter((m) => m.kind === 'reminder')
    expect(reminders).toMatchObject([{ recipient_emp_id: EMP.self, status: 'skipped', last_error: 'switched_off' }])
    expect((await rows()).filter((m) => m.status === 'pending')).toEqual([])

    await assign(EMP.replacement)
    expect((await rows()).at(-1)).toMatchObject({ kind: 'returned', recipient_emp_id: EMP.replacement, status: 'pending' })
  })

  it('自動寄信關閉期間排的信，重新開啟後才滿 5 天的照樣催（Q173）', async () => {
    ok(await maint.rpc('set_mail_switch', { p_enabled: false }))
    const last = (ok(await admin.from('mail_outbox').select('id,recipient_emp_id').eq('assessment_id', form).order('created_at', { ascending: false }).limit(1).single())) as { id: string }
    expect(ok(await admin.from('mail_outbox').select('status').eq('id', last.id).single())).toEqual({ status: 'skipped' })
    ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
    const arrived = new Date(Date.now() - 5.5 * 86_400_000).toISOString()
    ok(await admin.from('mail_outbox').update({ arrived_at: arrived }).eq('id', last.id))
    ok(await admin.rpc('mail_enqueue_reminders'))
    const reminder = ok(await admin.from('mail_outbox').select('id,recipient_emp_id,status').eq('assessment_id', form).eq('kind', 'reminder').eq('arrived_at', arrived).single()) as { id: string }
    expect(reminder).toMatchObject({ recipient_emp_id: EMP.replacement, status: 'pending' })
    ok(await admin.from('mail_outbox').delete().eq('id', reminder.id))
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - 86_400_000).toISOString() }).eq('id', last.id))
  })

  it('關掉的當下還沒 commit 的簽核或發起：等它排完，它的信也記成不寄（Q173）', async ({ skip }) => {
    const sql = await directDb()
    if (!sql) return skip()
    const step = ok(await admin.from('assessment_step').select('id').eq('assessment_id', form).eq('position', 2).single()) as { id: string }
    try {
      await sql.query('begin')
      const { rows: [row] } = await sql.query(
        "insert into public.mail_outbox (kind, assessment_id, step_id, recipient_emp_id) values ('turn', $1, $2, $3) returning id", [form, step.id, `${RUN}S`])
      const off = Promise.resolve(maint.rpc('set_mail_switch', { p_enabled: false }))
      expect(await stillWaiting(off)).toBe(true)
      await sql.query('commit')
      ok(await off)
      expect(ok(await admin.from('mail_outbox').select('status').eq('id', row.id).single())).toEqual({ status: 'skipped' })
    } finally {
      await sql.end()
      await admin.from('mail_outbox').delete().eq('recipient_emp_id', `${RUN}S`)
      ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
    }
  })

  it('還沒授權（上線前）不排信', async () => {
    ok(await admin.from('mail_auth').delete().eq('id', 1))
    const before = (await brief()).length
    ok(await (await as(EMP.replacement)).rpc('submit_assessment_step', { p_assessment_id: form })) // 第 2 關輪到部門主管
    expect(await brief()).toHaveLength(before)
    ok(await admin.from('mail_auth').upsert({ id: 1, refresh_token: 'rt-test' }))
  })

  it('一路簽到結案：送出後才輪到的關卡是輪到簽核的信，結案後沒有還在等的信', async () => {
    ok(await (await as(EMP.mgr)).rpc('approve_assessment_step', { p_assessment_id: form }))
    ok(await (await as(EMP.plantMgr)).rpc('approve_assessment_step', { p_assessment_id: form }))
    // 輪到台北稽核人員是第二段：廠區截止日到了不提醒，稽核截止日前 5 天才提醒，信裡也是稽核截止日（Q195）。
    const cycle = (ok(await admin.from('assessment').select('cycle_id').eq('id', form).single()) as { cycle_id: string }).cycle_id
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }).eq('assessment_id', form).eq('kind', 'turn').eq('recipient_emp_id', EMP.boss))
    const deadlines = async (plant: number, audit: number) => {
      ok(await admin.from('annual_cycle').update({ plant_due_date: taipeiDay(plant), due_date: taipeiDay(audit) }).eq('id', cycle))
      ok(await admin.rpc('mail_enqueue_deadlines'))
      return (await brief()).filter(([kind]) => kind === 'deadline')
    }
    expect(await deadlines(3, 60)).toEqual([])
    expect(await deadlines(-1, 4)).toEqual([['deadline', 4, EMP.boss]])
    const mail = (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds', p_all: true })) as { kind: string; assessment_id: string | null; due_date: string }[])
      .find((m) => m.kind === 'deadline' && m.assessment_id === form)
    expect(mail).toMatchObject({ due_date: taipeiDay(4), still_waiting: true })
    ok(await admin.from('mail_outbox').delete().eq('assessment_id', form).eq('kind', 'deadline'))
    ok(await admin.from('annual_cycle').update({ plant_due_date: '2099-12-31', due_date: '2099-12-31' }).eq('id', cycle))
    ok(await boss.rpc('approve_assessment_step', { p_assessment_id: form }))
    ok(await boss.rpc('approve_assessment_step', { p_assessment_id: form }))
    expect(ok(await admin.from('assessment').select('status').eq('id', form).single())).toEqual({ status: 'closed' })
    expect((await brief()).slice(-4)).toEqual([
      ['returned', 1, EMP.replacement], ['turn', 3, EMP.plantMgr], ['turn', 4, EMP.boss], ['turn', 5, EMP.boss],
    ])
    const waiting = (ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds' })) as { assessment_id: string; still_waiting: boolean }[])
      .filter((m) => m.assessment_id === form && m.still_waiting)
    expect(waiting).toEqual([])
  })
})

describe('自動寄信的開關（Q173）：誰能讀、誰能改', () => {
  it('稽核主管與一般使用者讀不到、改不了；沒登入的人連呼叫都不行', async () => {
    for (const client of [boss, await as(EMP.self)]) {
      expect(ok(await client.rpc('mail_switch_state'))).toEqual([])
      expect((await client.rpc('set_mail_switch', { p_enabled: false })).error).toMatchObject({ code: '42501', hint: 'maintainer_only' })
    }
    const anon = restClient(async () => null)
    expect((await anon.rpc('mail_switch_state')).error).toBeTruthy()
    expect((await anon.rpc('set_mail_switch', { p_enabled: false })).error).toBeTruthy()
  })

  it('沒改過就是開著；系統維護員關掉，記下誰改的；同樣的值再設一次不算改', async () => {
    ok(await admin.from('mail_switch').delete().eq('id', 1))
    expect(ok(await maint.rpc('mail_switch_state'))).toEqual([{ enabled: true, changed_by_emp_id: null, changed_by_name: null, changed_at: null }])
    ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
    expect(ok(await maint.rpc('mail_switch_state'))).toMatchObject([{ enabled: true, changed_at: null }])
    ok(await maint.rpc('set_mail_switch', { p_enabled: false }))
    const [off] = ok(await maint.rpc('mail_switch_state')) as { changed_at: string }[]
    expect(off).toMatchObject({ enabled: false, changed_by_emp_id: EMP.maint, changed_by_name: 'F' })
    ok(await maint.rpc('set_mail_switch', { p_enabled: false }))
    expect(ok(await maint.rpc('mail_switch_state'))).toEqual([off])
    ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
    expect((await maint.rpc('set_mail_switch', { p_enabled: null })).error).toBeTruthy()
  })
})

/** 範本核定那一段送核定的版本：之後的監控測試拿它的信來用（別的測試檔同時送核定的範本也會排信給這裡的稽核主管）。 */
let tplVersionId = ''

describe('自評彙整與範本核定的通知（Q176）', () => {
  interface Claimed {
    id: string; kind: string; flow: string; recipient_emp_id: string; still_waiting: boolean; year: number | null; factory_code: string | null
    conclusion: string | null; actor_name: string | null; after_return: boolean; return_comment: string | null; template_code: string | null
    version_no: number | null; category_cycle: string | null; tpl_template_id: string | null; all_plants: boolean
  }
  const claim = async (all: boolean) => ok(await admin.rpc('mail_claim', { p_limit: 100000, p_hold: '0 seconds', p_all: all })) as Claimed[]
  const of = async (column: 'summary_id' | 'tpl_version_id', id: string) =>
    ok(await admin.from('mail_outbox').select('id,kind,recipient_emp_id,actor_emp_id,return_comment,status').eq(column, id).order('created_at').order('kind')) as
      { id: string; kind: string; recipient_emp_id: string; actor_emp_id: string | null; return_comment: string | null; status: string }[]
  let summary = ''

  it('自評彙整發出：排一封待簽核的信給董事長；舊版寄信程式（不帶 p_all）拿不到', async () => {
    const cycle = (ok(await admin.from('assessment').select('cycle_id').eq('id', form).single()) as { cycle_id: string }).cycle_id
    summary = (await insertRow('plant_summary', { cycle_id: cycle, plant_id: ID.plant, status: 'signing', chair_emp_id: EMP.plantMgr, conclusion: 'satisfied_except', content: [] })).id
    await insertRow('plant_summary_signoff', { summary_id: summary, action: 'issue', signer_emp_id: EMP.boss })
    expect(await of('summary_id', summary)).toMatchObject([{ kind: 'turn', recipient_emp_id: EMP.plantMgr, actor_emp_id: EMP.boss, status: 'pending' }])
    expect((await claim(false)).filter((m) => m.flow !== 'assessment')).toEqual([])
    const mine = (await claim(true)).filter((m) => m.flow === 'summary' && m.factory_code === FACTORY)
    expect(mine).toMatchObject([{ kind: 'turn', recipient_emp_id: EMP.plantMgr, still_waiting: true, year: YEAR, conclusion: 'satisfied_except', actor_name: 'A', after_return: false, all_plants: false }])
  })

  it('董事長退回：排一封退回信給發出的人，附原因；原本那封不用寄了。核准不通知', async () => {
    ok(await admin.from('plant_summary').update({ status: 'returned' }).eq('id', summary))
    await insertRow('plant_summary_signoff', { summary_id: summary, action: 'return', signer_emp_id: EMP.plantMgr, comment: '請補充期限' })
    expect((await of('summary_id', summary)).at(-1)).toMatchObject({ kind: 'returned', recipient_emp_id: EMP.boss, actor_emp_id: EMP.plantMgr, return_comment: '請補充期限' })
    const mine = (await claim(true)).filter((m) => m.flow === 'summary' && m.factory_code === FACTORY)
    expect(mine.map((m) => [m.kind, m.recipient_emp_id, m.still_waiting])).toEqual([['turn', EMP.plantMgr, false], ['returned', EMP.boss, true]])
  })

  it('退回後停留滿 5 天：催發出的人一次，信裡知道催的是退回', async () => {
    const [turn, returned] = await of('summary_id', summary)
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - 7 * 86_400_000).toISOString() }).eq('id', turn!.id))
    ok(await admin.from('mail_outbox').update({ arrived_at: new Date(Date.now() - 6 * 86_400_000).toISOString() }).eq('id', returned!.id))
    ok(await admin.rpc('mail_enqueue_reminders'))
    ok(await admin.rpc('mail_enqueue_reminders'))
    expect((await of('summary_id', summary)).filter((m) => m.kind === 'reminder')).toMatchObject([{ recipient_emp_id: EMP.boss, actor_emp_id: EMP.plantMgr }])
    const reminder = (await claim(true)).find((m) => m.flow === 'summary' && m.factory_code === FACTORY && m.kind === 'reminder')
    expect(reminder).toMatchObject({ still_waiting: true, after_return: true })
  })

  it('重新發出再核准：新的待簽核信；核准不排信，之後沒有還在等的', async () => {
    ok(await admin.from('plant_summary').update({ status: 'signing' }).eq('id', summary))
    await insertRow('plant_summary_signoff', { summary_id: summary, action: 'issue', signer_emp_id: EMP.boss })
    const before = (await of('summary_id', summary)).length
    ok(await admin.from('plant_summary').update({ status: 'approved' }).eq('id', summary))
    await insertRow('plant_summary_signoff', { summary_id: summary, action: 'approve', signer_emp_id: EMP.plantMgr })
    expect(await of('summary_id', summary)).toHaveLength(before)
    expect((await claim(true)).filter((m) => m.flow === 'summary' && m.factory_code === FACTORY && m.still_waiting)).toEqual([])
  })

  it('範本送核定：通知其他稽核主管，自己送的不寄給自己；退回通知送核定的人', async () => {
    await promoteToAuditAdmin(EMP.plantMgr)
    await listPeople(EMP.plantMgr)
    const second = await as(EMP.plantMgr)
    const category = await tplCategoryId('control_activities', '採購及付款循環')
    const template = await makeTplTemplate(boss, `${RUN}V`, category, [{ name: '第一章', points: [{ text: '要點一', unit_ids: [ID.unit] }] }], { effective: false })
    const version = (ok(await admin.from('tpl_version').select('id').eq('template_id', template).single()) as { id: string }).id
    tplVersionId = version
    ok(await boss.rpc('tpl_submit_version', { p_version_id: version }))
    const queued = await of('tpl_version_id', version)
    expect(queued.map((m) => m.recipient_emp_id)).toContain(EMP.plantMgr)
    expect(queued.map((m) => m.recipient_emp_id)).not.toContain(EMP.boss)
    expect(queued.every((m) => m.kind === 'turn' && m.actor_emp_id === EMP.boss)).toBe(true)
    const turn = (await claim(true)).find((m) => m.flow === 'template' && m.template_code === `${RUN}V` && m.recipient_emp_id === EMP.plantMgr)
    expect(turn).toMatchObject({ still_waiting: true, template_code: `${RUN}V`, version_no: 1, category_cycle: '採購及付款循環', tpl_template_id: template, actor_name: 'A' })

    ok(await second.rpc('tpl_reject_version', { p_version_id: version, p_reason: '單位不對' }))
    expect((await of('tpl_version_id', version)).at(-1)).toMatchObject({ kind: 'returned', recipient_emp_id: EMP.boss, actor_emp_id: EMP.plantMgr, return_comment: '單位不對' })
    const after = (await claim(true)).filter((m) => m.flow === 'template' && m.template_code === `${RUN}V` && [EMP.boss, EMP.plantMgr].includes(m.recipient_emp_id))
    expect(after.map((m) => [m.kind, m.recipient_emp_id, m.still_waiting])).toEqual([['turn', EMP.plantMgr, false], ['returned', EMP.boss, true]])

    // 修改後再送核定：退回那封不用寄了，稽核主管又收到一封。
    ok(await boss.rpc('tpl_submit_version', { p_version_id: version }))
    const again = (await claim(true)).filter((m) => m.flow === 'template' && m.template_code === `${RUN}V` && [EMP.boss, EMP.plantMgr].includes(m.recipient_emp_id))
    expect(again.map((m) => [m.kind, m.recipient_emp_id, m.still_waiting])).toEqual([['turn', EMP.plantMgr, true], ['returned', EMP.boss, false], ['turn', EMP.plantMgr, true]])
  })
})

describe('監控：狀態、寄送紀錄、重寄只給系統維護員（Q176）', () => {
  interface Health { launched: boolean; auth_ok: boolean; ran_at: string | null; stalled: boolean; secret_days_left: number | null; failed: number; pending: number }
  interface LogRow { id: string; flow: string; kind: string; recipient_emp_id: string; recipient_name: string | null; status: string; reason: string | null; can_resend: boolean; factory_code: string | null }
  const health = async () => (ok(await maint.rpc('mail_health_state')) as Health[])[0]!
  const log = async () => (ok(await maint.rpc('mail_log', { p_days: 30 })) as LogRow[]).filter((r) => r.recipient_emp_id.startsWith(RUN))
  let failedMail = ''

  it('稽核主管與一般使用者看不到狀態與紀錄、不能重寄；沒登入的人連呼叫都不行', async () => {
    for (const client of [boss, await as(EMP.self)]) {
      expect(ok(await client.rpc('mail_health_state'))).toEqual([])
      expect(ok(await client.rpc('mail_log'))).toEqual([])
      expect((await client.rpc('mail_resend', { p_id: ID.plant })).error).toMatchObject({ code: '42501', hint: 'maintainer_only' })
    }
    const anon = restClient(async () => null)
    for (const call of [anon.rpc('mail_health_state'), anon.rpc('mail_log'), anon.rpc('mail_resend', { p_id: ID.plant })]) expect((await call).error).toBeTruthy()
  })

  it('寄信程式：沒有執行紀錄或超過 10 分鐘沒執行就是停擺', async () => {
    ok(await admin.from('mail_health').delete().eq('id', 1))
    expect(await health()).toMatchObject({ launched: true, auth_ok: true, ran_at: null, stalled: true, secret_days_left: null })
    ok(await admin.rpc('mail_ran', { p_problem: null }))
    expect(await health()).toMatchObject({ stalled: false })
    ok(await admin.from('mail_health').update({ ran_at: new Date(Date.now() - 11 * 60_000).toISOString(), secret_expires_on: taipeiDay(21) }).eq('id', 1))
    expect(await health()).toMatchObject({ stalled: true, secret_days_left: 21 })
    // 再執行一次不會蓋掉到期日。
    ok(await admin.rpc('mail_ran', { p_problem: 'oms_unavailable' }))
    expect(await health()).toMatchObject({ stalled: false, secret_days_left: 21 })
  })

  it('授權：最近一次失敗比最近一次成功新就是失效', async () => {
    ok(await admin.from('mail_auth').update({ refreshed_at: new Date(Date.now() - 3_600_000).toISOString(), last_error: 'invalid_grant', last_error_at: new Date().toISOString() }).eq('id', 1))
    expect(await health()).toMatchObject({ launched: true, auth_ok: false })
    ok(await admin.from('mail_auth').update({ refreshed_at: new Date().toISOString(), last_error: null, last_error_at: null }).eq('id', 1))
    expect(await health()).toMatchObject({ auth_ok: true })
  })

  it('寄送紀錄：工號與姓名、對象、狀態與原因代碼，沒有 Email 也沒有郵件伺服器的原文', async () => {
    // 範本送核定過兩次，兩封待核定的信都寄失敗：後一次的（OMS 查不到 Email）要人處理；前一次的（被拒）已經被後一次取代，
    // 不算進失敗件數、也不用重寄。
    const waiting = ok(await admin.from('mail_outbox').select('id').eq('recipient_emp_id', EMP.plantMgr).eq('tpl_version_id', tplVersionId).eq('status', 'pending').order('created_at')) as { id: string }[]
    expect(waiting).toHaveLength(2)
    failedMail = waiting[1]!.id
    ok(await admin.from('mail_outbox').update({ status: 'failed', attempts: 1, last_error: 'no_email' }).eq('id', failedMail))
    ok(await admin.from('mail_outbox').update({ status: 'failed', attempts: 1, last_error: '550 5.1.1 someone@example.com rejected' }).eq('id', waiting[0]!.id))
    const rows = await log()
    expect(JSON.stringify(rows)).not.toContain('example.com')
    expect(rows.find((r) => r.id === failedMail)).toMatchObject({ flow: 'template', kind: 'turn', recipient_name: 'D', status: 'failed', reason: 'no_email', can_resend: true })
    expect(rows.find((r) => r.id === waiting[0]!.id)).toMatchObject({ status: 'failed', reason: 'rejected', can_resend: false })
    expect((await maint.rpc('mail_resend', { p_id: waiting[0]!.id })).error).toMatchObject({ hint: 'not_resendable' })
    expect(rows.some((r) => r.flow === 'assessment' && r.status === 'skipped' && r.reason === 'switched_off')).toBe(true)
    expect(rows.some((r) => r.flow === 'summary' && r.factory_code === FACTORY)).toBe(true)
    const before = (await health()).failed
    expect(before).toBeGreaterThanOrEqual(1)
    // 這一版寄信程式不認得的種類有自己的原因；它一樣要人處理（更新寄信程式後重寄）。
    ok(await admin.from('mail_outbox').update({ last_error: 'unknown_kind' }).eq('id', failedMail))
    expect((await log()).find((r) => r.id === failedMail)).toMatchObject({ reason: 'unknown_kind', can_resend: true })
    expect((await health()).failed).toBe(before)
  })

  it('重寄：失敗、對方還在等的信放回待寄；不是失敗的、對方不用處理的、自動寄信關閉中都不行', async () => {
    ok(await maint.rpc('mail_resend', { p_id: failedMail }))
    expect(ok(await admin.from('mail_outbox').select('status,attempts,last_error').eq('id', failedMail).single())).toEqual({ status: 'pending', attempts: 0, last_error: null })
    expect((await maint.rpc('mail_resend', { p_id: failedMail })).error).toMatchObject({ hint: 'not_resendable' })
    // 自評彙整已核准：它那封退回信就算失敗也不能重寄，也不算在失敗件數裡。
    const done = ok(await admin.from('mail_outbox').select('id').not('summary_id', 'is', null).eq('recipient_emp_id', EMP.boss).eq('kind', 'returned').single()) as { id: string }
    ok(await admin.from('mail_outbox').update({ status: 'failed', last_error: 'no_email' }).eq('id', done.id))
    expect((await log()).find((r) => r.id === done.id)).toMatchObject({ status: 'failed', can_resend: false })
    expect((await maint.rpc('mail_resend', { p_id: done.id })).error).toMatchObject({ hint: 'not_resendable' })
    ok(await admin.from('mail_outbox').update({ status: 'failed', last_error: 'no_email' }).eq('id', failedMail))
    ok(await maint.rpc('set_mail_switch', { p_enabled: false }))
    expect((await maint.rpc('mail_resend', { p_id: failedMail })).error).toMatchObject({ hint: 'switched_off' })
    ok(await maint.rpc('set_mail_switch', { p_enabled: true }))
  })
})

describe('寄信程式的資料庫存取（mailer/deps.ts 的 restMailStore，走 PostgREST）', () => {
  const store = restMailStore(readMailEnv({ CSA_REST_URL: REST_URL, CSA_JWT_SECRET: process.env.CSA_JWT_SECRET ?? DEV_DEFAULT_JWT_SECRET }))
  let testMail = ''

  beforeAll(async () => {
    testMail = (await insertRow('mail_outbox', { kind: 'test', recipient_emp_id: `${RUN}T` })).id
  })
  afterAll(async () => {
    await admin.from('mail_outbox').delete().eq('recipient_emp_id', `${RUN}T`)
    await admin.from('mail_auth').delete().eq('id', 1)
  })

  it('測試信先認領；放回、記下寄出結果', async () => {
    expect((await store.claim(1)).map((m) => m.id)).toEqual([testMail])
    await store.release([testMail])
    expect(ok(await admin.from('mail_outbox').select('claimed_at').eq('id', testMail).single())).toEqual({ claimed_at: null })
    expect(typeof (await store.enqueueReminders())).toBe('number')
    await store.ran('oms_unavailable')
    expect(ok(await admin.from('mail_health').select('problem').single())).toEqual({ problem: 'oms_unavailable' })
    await store.update(testMail, { status: 'sent', attempts: 1, last_error: null, sent_at: '2026-12-09T08:00:00Z' })
    expect(ok(await admin.from('mail_outbox').select('status,attempts').eq('id', testMail).single())).toEqual({ status: 'sent', attempts: 1 })
  })

  it('寄信授權：沒有就是 null；更新通行證與記下失敗', async () => {
    await admin.from('mail_auth').delete().eq('id', 1)
    expect(await store.auth()).toBeNull()
    ok(await admin.from('mail_auth').insert({ id: 1, refresh_token: 'rt-1' }))
    expect(await store.auth()).toEqual({ refresh_token: 'rt-1', refreshed_at: null, last_error_at: null })
    await store.authFailed('invalid_grant', new Date('2026-12-09T08:00:00Z'))
    expect(ok(await admin.from('mail_auth').select('refresh_token,last_error').single())).toEqual({ refresh_token: 'rt-1', last_error: 'invalid_grant' })
    await store.saveAuth('rt-2', new Date('2026-12-09T09:00:00Z'))
    const saved = ok(await admin.from('mail_auth').select('refresh_token,refreshed_at,last_error').single()) as { refresh_token: string; refreshed_at: string; last_error: string | null }
    expect({ ...saved, refreshed_at: Date.parse(saved.refreshed_at) }).toEqual({ refresh_token: 'rt-2', refreshed_at: Date.parse('2026-12-09T09:00:00Z'), last_error: null })
  })
})
