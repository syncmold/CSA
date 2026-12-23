// 使用紀錄（Q163、Q178，#249）：登入由換證服務以 service_role 記；頁面、錯誤、在線報到由登入者自己記，工號取自 token。
// 資料表誰都讀不到（只給 service_role），統計只回給系統維護員。每次執行用自己的工號、頁面名稱與 IP，結束時清掉。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admin, loginAs, loginAsMaintainer, ok, requirePostgrest, restClient, unlistPeople } from './helpers'

const RUN = `U${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { maint: `${RUN}A`, user: `${RUN}B`, refused: `${RUN}C` }
const PAGE = `/t/${RUN}/:id`
/** 這次執行自己的假 IP（文件用位址段），免得和別的執行互相算進去。 */
const IP = `203.0.113.${1 + Math.floor(Math.random() * 250)}:${RUN}`

let maint: SupabaseClient
let user: SupabaseClient
const anon = restClient(async () => null)

interface Overview {
  online_now: number
  peak_today: { n: number; at: string } | null
  daily: { day: string; users: number; errors: number }[]
  pages: { page: string; views: number; users: number; errors: number }[]
  errors_today: { code: string; message: string | null; page: string | null; n: number; people: number; app_version: string | null; instances: { emp_id: string; user_agent: string | null }[] }[]
  login_failed_today: number
  login_failed_top_ip: number
  logins_today: { emp_id: string | null; ok: boolean; reason: string | null; renewal: boolean; ip: string | null }[]
  suspicious: { level: string; rule: string; ip: string | null; emp_id: string | null; n: number; people: number }[]
}

const overview = async (as: SupabaseClient) => ok(await as.rpc('usage_overview')) as unknown as Overview
const events = async (filter: Record<string, string>) => {
  let q = admin.from('usage_event').select('kind,emp_id,page,code,message,renewal,ip,user_agent,app_version').order('id')
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v)
  return ok(await q) as { kind: string; emp_id: string | null; page: string | null; code: string | null; message: string | null; renewal: boolean; ip: string | null; user_agent: string | null; app_version: string | null }[]
}
const recordLogin = (args: { p_ok: boolean; p_reason?: string; p_emp_id?: string; p_renewal?: boolean; p_ip?: string; p_user_agent?: string }) =>
  admin.rpc('usage_record_login', args)

async function cleanUp() {
  ok(await admin.from('usage_event').delete().like('emp_id', `${RUN}%`))
  ok(await admin.from('usage_event').delete().like('ip', `${IP}%`))
  ok(await admin.from('usage_presence').delete().like('emp_id', `${RUN}%`))
}

beforeAll(async () => {
  await requirePostgrest()
  maint = await loginAsMaintainer(EMP.maint, '維')
  user = await loginAs(EMP.user, '用')
})

afterAll(async () => {
  await cleanUp()
  await unlistPeople(RUN)
})

describe('使用紀錄的資料表與寫入', () => {
  it('資料表誰都讀不到、寫不進，連系統維護員也只能走函式', async () => {
    for (const client of [anon, user, maint]) {
      expect((await client.from('usage_event').select('id').limit(1)).error).not.toBeNull()
      expect((await client.from('usage_presence').select('emp_id').limit(1)).error).not.toBeNull()
      expect((await client.from('usage_event').insert({ kind: 'page', emp_id: EMP.user })).error).not.toBeNull()
    }
  })

  it('沒登入的人不能記；登入的人不能替換證服務記登入', async () => {
    expect((await anon.rpc('usage_track', { p_kind: 'page', p_page: PAGE })).error).not.toBeNull()
    expect((await user.rpc('usage_record_login', { p_ok: true, p_emp_id: EMP.user })).error).not.toBeNull()
    expect((await maint.rpc('usage_record_login', { p_ok: true, p_emp_id: EMP.user })).error).not.toBeNull()
  })

  it('進入頁面記一筆：工號取自登入憑證，IP 與瀏覽器取自請求，同時算一次在線報到', async () => {
    ok(await user.rpc('usage_track', { p_kind: 'page', p_page: PAGE, p_app_version: 'abc1234' }).setHeader('cf-connecting-ip', IP).setHeader('user-agent', 'TestBrowser/1'))
    expect(await events({ page: PAGE, kind: 'page' })).toEqual([
      { kind: 'page', emp_id: EMP.user, page: PAGE, code: null, message: null, renewal: false, ip: IP, user_agent: 'TestBrowser/1', app_version: 'abc1234' },
    ])
    const presence = ok(await admin.from('usage_presence').select('emp_id').eq('emp_id', EMP.user)) as unknown[]
    expect(presence).toHaveLength(1)
  })

  it('來源 IP 先看閘道自己寫的標頭：x-forwarded-for 的第一段呼叫端可以亂填', async () => {
    const page = `${PAGE}/gateway`
    ok(await user.rpc('usage_track', { p_kind: 'page', p_page: page }).setHeader('x-forwarded-for', '1.2.3.4, 10.0.0.1').setHeader('cf-connecting-ip', IP))
    expect((await events({ page })).map((e) => e.ip)).toEqual([IP])
    // 後面的測試數這個人的事件，這一筆不留。
    ok(await admin.from('usage_event').delete().eq('page', page))
  })

  it('沒有閘道標頭時用 x-forwarded-for，只留一段：直連 PostgREST 是第一段，Supabase 的閘道會先把它換成真正的來源', async () => {
    const page = `${PAGE}/forwarded`
    ok(await user.rpc('usage_track', { p_kind: 'page', p_page: page }).setHeader('x-forwarded-for', `${IP}, 10.0.0.1`))
    const [ip] = (await events({ page })).map((e) => e.ip)
    // 閘道改寫過就不會是呼叫端填的那一段（CI 的 Supabase 本機環境）；沒改寫就要正好是第一段。
    if (ip?.includes(RUN)) expect(ip).toBe(IP)
    expect(ip).toBeTruthy()
    expect(ip).not.toContain(',')
    expect(ip).not.toBe('10.0.0.1')
    ok(await admin.from('usage_event').delete().eq('page', page))
  })

  it('同一個 5 分鐘時段重複報到只留一列；beat 只報到、不記事件', async () => {
    ok(await user.rpc('usage_track', { p_kind: 'beat' }))
    ok(await user.rpc('usage_track', { p_kind: 'beat' }))
    expect(ok(await admin.from('usage_presence').select('emp_id').eq('emp_id', EMP.user)) as unknown[]).toHaveLength(1)
    expect(await events({ emp_id: EMP.user })).toHaveLength(1)
  })

  it('錯誤：沒給種類記成 crash，訊息截到 300 字；不認得的種類安靜略過', async () => {
    ok(await user.rpc('usage_track', { p_kind: 'error', p_page: PAGE, p_message: 'x'.repeat(500) }))
    ok(await user.rpc('usage_track', { p_kind: 'error', p_page: PAGE, p_message: 'x'.repeat(500) }))
    ok(await user.rpc('usage_track', { p_kind: 'login', p_page: PAGE }))
    ok(await user.rpc('usage_track', { p_kind: 'nonsense', p_page: PAGE }))
    const errors = await events({ page: PAGE, kind: 'error' })
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({ emp_id: EMP.user, code: 'crash' })
    expect(errors[0]!.message).toHaveLength(300)
    expect(await events({ page: PAGE, kind: 'login' })).toHaveLength(0)
  })

  it('換證服務記登入：成功、失敗（帶原因）、續期', async () => {
    ok(await recordLogin({ p_ok: true, p_emp_id: EMP.user, p_ip: `${IP}, 10.0.0.9`, p_user_agent: 'TestBrowser/1' }))
    ok(await recordLogin({ p_ok: true, p_emp_id: EMP.user, p_renewal: true, p_ip: IP }))
    ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: IP }))
    const logins = (await events({ ip: IP })).filter((e) => e.kind.startsWith('login'))
    expect(logins.map((e) => [e.kind, e.emp_id, e.code, e.renewal])).toEqual([
      ['login', EMP.user, null, false],
      ['login', EMP.user, null, true],
      ['login_failed', null, 'oms_token_invalid', false],
    ])
  })

  it('記登入時順手清掉超過 180 天的紀錄', async () => {
    const old = new Date(Date.now() - 181 * 86_400_000).toISOString()
    ok(await admin.from('usage_event').insert({ kind: 'page', emp_id: EMP.user, page: `${PAGE}/old`, at: old }))
    ok(await admin.from('usage_presence').insert({ emp_id: EMP.user, bucket: old }))
    ok(await recordLogin({ p_ok: true, p_emp_id: EMP.user, p_renewal: true, p_ip: IP }))
    expect(await events({ page: `${PAGE}/old` })).toHaveLength(0)
    expect(ok(await admin.from('usage_presence').select('emp_id').eq('emp_id', EMP.user)) as unknown[]).toHaveLength(1)
  })
})

describe('使用紀錄的統計只給系統維護員', () => {
  it('其他人拿不到：一整包是 null、在線曲線與提醒是空的', async () => {
    expect((await user.rpc('usage_overview')).data).toBeNull()
    expect(ok(await user.rpc('usage_concurrency', { p_day: new Date().toISOString().slice(0, 10) }))).toEqual([])
    expect(ok(await user.rpc('usage_alerts'))).toEqual([])
    expect((await anon.rpc('usage_overview')).error).not.toBeNull()
  })

  it('系統維護員看到今天的人數、頁面、合併後的錯誤與登入紀錄', async () => {
    const o = await overview(maint)
    expect(o.online_now).toBeGreaterThanOrEqual(1)
    expect(o.peak_today!.n).toBeGreaterThanOrEqual(1)
    expect(o.daily).toHaveLength(30)
    expect(o.daily.at(-1)!.users).toBeGreaterThanOrEqual(1)
    expect(o.daily.at(-1)!.errors).toBeGreaterThanOrEqual(2)
    expect(o.pages.find((p) => p.page === PAGE)).toEqual({ page: PAGE, views: 1, users: 1, errors: 2 })
    const mine = o.errors_today.find((e) => e.page === PAGE)!
    expect(mine).toMatchObject({ code: 'crash', n: 2, people: 1 })
    expect(mine.instances.map((i) => i.emp_id)).toEqual([EMP.user, EMP.user])
    // 登入紀錄不列成功的續期。
    const logins = o.logins_today.filter((l) => l.ip === IP)
    expect(logins.map((l) => [l.ok, l.reason, l.renewal]).sort()).toEqual([[false, 'oms_token_invalid', false], [true, null, false]].sort())
    expect(o.login_failed_today).toBeGreaterThanOrEqual(1)

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
    const curve = ok(await maint.rpc('usage_concurrency', { p_day: today })) as unknown as { at: string; n: number }[]
    expect(curve.length).toBeGreaterThanOrEqual(1)
    expect(curve.every((c) => c.n >= 1)).toBe(true)
  })

  it('可疑活動：同一 IP 10 分鐘內登入失敗 10 次算嚴重，也出現在提醒裡', async () => {
    const before = ok(await maint.rpc('usage_alerts')) as unknown as { critical: number }[]
    // 前面已有 1 次失敗；再 8 次還不到門檻。
    for (let i = 0; i < 8; i++) ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: IP }))
    // OMS 連不上是我們這邊的問題，不算進去。
    ok(await recordLogin({ p_ok: false, p_reason: 'oms_unavailable', p_ip: IP }))
    expect((await overview(maint)).suspicious.find((s) => s.ip === IP && s.rule === 'ip_failures')).toBeUndefined()
    ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: IP }))
    const hit = (await overview(maint)).suspicious.find((s) => s.ip === IP && s.rule === 'ip_failures')
    expect(hit).toMatchObject({ level: 'critical', n: 10 })
    const after = ok(await maint.rpc('usage_alerts')) as unknown as { critical: number }[]
    expect(after[0]!.critical).toBe(before[0]!.critical + 1)
    expect((await overview(maint)).login_failed_top_ip).toBeGreaterThanOrEqual(10)
  })

  it('部署測試：登入紀錄照列，不算登入失敗次數，再多次也不進可疑活動（Q194）', async () => {
    const ip = `${IP}P`
    const before = await overview(maint)
    for (let i = 0; i < 12; i++) ok(await recordLogin({ p_ok: false, p_reason: 'deploy_probe', p_ip: ip }))
    for (let i = 0; i < 9; i++) ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: ip }))
    const after = await overview(maint)
    expect(after.logins_today.filter((l) => l.ip === ip && l.reason === 'deploy_probe')).toHaveLength(12)
    expect(after.login_failed_today).toBe(before.login_failed_today + 9)
    expect(after.suspicious.find((s) => s.ip === ip)).toBeUndefined()
    // 真正的失敗到 10 次照樣算嚴重，次數不含部署測試。
    ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: ip }))
    expect((await overview(maint)).suspicious.find((s) => s.ip === ip)).toMatchObject({ level: 'critical', rule: 'ip_failures', n: 10 })
    // 拿部署測試的假憑證灌滿 100 筆，也擋不掉真正失敗的紀錄。
    for (let i = 12; i < 105; i++) ok(await recordLogin({ p_ok: false, p_reason: 'deploy_probe', p_ip: ip }))
    ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: ip }))
    const kept = await events({ ip, kind: 'login_failed' })
    expect(kept.filter((e) => e.code === 'deploy_probe')).toHaveLength(100)
    expect(kept.filter((e) => e.code === 'oms_token_invalid')).toHaveLength(11)
    // 清單只給 500 筆：再多的部署測試也擠不掉較早的真正失敗。
    ok(await admin.from('usage_event').insert(Array.from({ length: 500 }, () => ({ kind: 'login_failed', code: 'deploy_probe', ip }))))
    const listed = (await overview(maint)).logins_today
    expect(listed).toHaveLength(500)
    expect(listed.filter((l) => l.ip === ip && l.reason === 'oms_token_invalid')).toHaveLength(11)
  })

  it('同一 IP 的登入失敗 10 分鐘內最多記 100 筆：換證不必登入就能打，不能被灌爆', async () => {
    const before = (await events({ ip: IP, kind: 'login_failed' })).length
    for (let i = before; i < 105; i++) ok(await recordLogin({ p_ok: false, p_reason: 'oms_token_invalid', p_ip: IP }))
    expect(await events({ ip: IP, kind: 'login_failed' })).toHaveLength(100)
    // 成功的登入照記。
    ok(await recordLogin({ p_ok: true, p_emp_id: EMP.user, p_ip: IP }))
    expect((await events({ ip: IP, kind: 'login' })).some((e) => e.emp_id === EMP.user)).toBe(true)
  })

  it('可疑活動：沒被放行的同一工號一天內嘗試 5 次算注意', async () => {
    for (let i = 0; i < 4; i++) ok(await recordLogin({ p_ok: false, p_reason: 'not_authorized', p_emp_id: EMP.refused }))
    expect((await overview(maint)).suspicious.find((s) => s.emp_id === EMP.refused)).toBeUndefined()
    ok(await recordLogin({ p_ok: false, p_reason: 'csa_not_enabled', p_emp_id: EMP.refused }))
    expect((await overview(maint)).suspicious.find((s) => s.emp_id === EMP.refused)).toMatchObject({ level: 'warning', rule: 'refused', n: 5 })
  })

  it('可疑活動：同一人 5 分鐘內被資料庫拒絕 10 次算注意', async () => {
    for (let i = 0; i < 9; i++) ok(await user.rpc('usage_track', { p_kind: 'error', p_page: PAGE, p_code: '42501', p_message: 'denied' }))
    expect((await overview(maint)).suspicious.find((s) => s.emp_id === EMP.user && s.rule === 'denied')).toBeUndefined()
    ok(await user.rpc('usage_track', { p_kind: 'error', p_page: PAGE, p_code: '42501', p_message: 'denied' }))
    expect((await overview(maint)).suspicious.find((s) => s.emp_id === EMP.user && s.rule === 'denied')).toMatchObject({ level: 'warning', n: 10 })
  })
})
