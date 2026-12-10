// Email 通知的排信（Q168，#254）：關卡變成輪到、被退回、換人時排一封信；停留滿 5 天補一封催辦，每次抵達只催一次；
// 寄出前 mail_claim 的 still_waiting 說那一關還在不在等同一個人。待寄信件與授權只給 service_role。
// 自動寄信的開關（Q173）：只有系統維護員能讀能改，關閉期間的信記成不寄、重新開啟後不補寄。
// 每次執行建立自己的公司、廠區、自評單位、範本與流程，發起自己的年度作業（34000 區間），結束時全部清掉。
// 測試依序執行，共用同一張自評表，從發起一路簽到結案。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, directDb, insertRow, launchAssigned, linkedAuditSteps, listPeople, loginAs, loginAsMaintainer, makeRoute, makeTemplate, ok, promoteToAuditAdmin, requirePostgrest, REST_URL,
  restClient, stillWaiting, unlistPeople,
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
      for (const table of ['mail_outbox', 'mail_auth', 'mail_switch']) expect((await client.from(table).select('id').limit(1)).error).toBeTruthy()
      expect((await client.rpc('mail_claim')).error).toBeTruthy()
      expect((await client.rpc('mail_enqueue_reminders')).error).toBeTruthy()
      expect((await client.rpc('mail_enqueue_reminders', { p_days: 0 })).error).toBeTruthy()
      expect((await client.rpc('mail_is_on')).error).toBeTruthy()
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
