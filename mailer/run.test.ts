import { describe, expect, it } from 'vitest'
import { GraphError, type OutgoingMail } from './graph.ts'
import { BATCH, daysUntil, MAX_ATTEMPTS, mailModeOf, runMailer, type MailAuth, type MailChange, type MailerDeps, type MailSettings, type PendingMail } from './run.ts'

const NOW = new Date('2026-12-09T08:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString()

function mail(id: string, over: Partial<PendingMail> = {}): PendingMail {
  return {
    id, kind: 'turn', recipient_emp_id: `E${id}`, recipient_name: `人${id}`, attempts: 0, still_waiting: true,
    assessment_id: `A${id}`, year: 2026, due_date: '2026-12-31', factory_code: 'SY', plant_name: '台北總公司',
    template_code: 'CA-01', template_name: '採購及付款循環', step_name: '自行檢查人員', return_comment: null,
    flow: 'assessment', all_plants: false, conclusion: null, tpl_template_id: null, version_no: null, category_component: null, category_cycle: null,
    actor_name: null, after_return: false, ...over,
  }
}

interface Fake {
  deps: MailerDeps
  updates: Map<string, MailChange>
  released: string[]
  sent: OutgoingMail[]
  auth: (MailAuth & { last_error?: string }) | null
  claimedLimit: number[]
  remindersCalled: number
  /** 每次執行完記下的原因。 */
  ran: (string | null)[]
  /** 讀了哪幾種語言的資料譯文。 */
  dictionaries: string[]
}

function fake(options: {
  pending?: PendingMail[]
  auth?: MailAuth | null
  refresh?: () => Promise<{ accessToken: string; refreshToken: string | null; account: null; accountNames: string[] }>
  send?: (m: OutgoingMail) => Promise<void>
  emails?: (ids: string[]) => Promise<Map<string, string | null>>
  dictionary?: (lang: 'vi' | 'th') => Promise<Record<string, string>>
} = {}): Fake {
  const f: Fake = {
    updates: new Map(), released: [], sent: [], claimedLimit: [], remindersCalled: 0, ran: [], dictionaries: [],
    auth: options.auth === undefined ? { refresh_token: 'rt-old', refreshed_at: daysAgo(1), last_error_at: null } : options.auth,
    deps: undefined as unknown as MailerDeps,
  }
  f.deps = {
    store: {
      async enqueueReminders() { f.remindersCalled++; return 0 },
      async claim(limit) { f.claimedLimit.push(limit); return options.pending ?? [] },
      async release(ids) { f.released.push(...ids) },
      async auth() { return f.auth },
      async saveAuth(refreshToken, at) { f.auth = { refresh_token: refreshToken, refreshed_at: at.toISOString(), last_error_at: null } },
      async authFailed(message, at) { f.auth = { ...f.auth!, last_error: message, last_error_at: at.toISOString() } },
      async update(id, change) { f.updates.set(id, { ...f.updates.get(id), ...change }) },
      async ran(problem) { f.ran.push(problem) },
      async contentDictionary(lang) { f.dictionaries.push(lang); return (options.dictionary ?? (async () => ({})))(lang) },
    },
    refresh: options.refresh ?? (async () => ({ accessToken: 'at', refreshToken: 'rt-new', account: null, accountNames: [] })),
    async send(_token, m) {
      await (options.send ?? (async () => undefined))(m)
      f.sent.push(m)
    },
    emails: options.emails ?? (async (ids) => new Map(ids.map((id) => [id.toUpperCase(), `${id.toLowerCase()}@example.com`]))),
    now: () => NOW,
  }
  return f
}

const REDIRECT: MailSettings = { mode: 'redirect', testAddress: 'test@example.com', siteUrl: 'https://csa.example.com' }
const LIVE: MailSettings = { ...REDIRECT, mode: 'live' }
const OFF: MailSettings = { ...REDIRECT, mode: 'off' }

describe('寄信模式', () => {
  it('redirect：全部寄到測試信箱，主旨標出原收件人，不向 OMS 查', async () => {
    let asked = false
    const f = fake({ pending: [mail('1')], emails: async () => { asked = true; return new Map() } })
    const report = await runMailer(f.deps, REDIRECT)
    expect(report).toMatchObject({ mode: 'redirect', sent: 1, refreshed: true, problem: null })
    expect(f.sent).toHaveLength(1)
    expect(f.sent[0]!.to).toBe('test@example.com')
    expect(f.sent[0]!.subject).toBe('[測試｜原收件人 人1 E1] 【CSA 內控自評系統通知】待辦自評表')
    expect(asked).toBe(false)
    expect(f.updates.get('1')).toMatchObject({ status: 'sent', attempts: 1, sent_at: NOW.toISOString() })
    expect(f.claimedLimit).toEqual([BATCH])
  })

  it('live：寄到 OMS 的 Email；OMS 沒有 Email 的標成失敗（no_email）', async () => {
    const f = fake({
      pending: [mail('1'), mail('2')],
      emails: async () => new Map([['E1', 'one@example.com'], ['E2', null]]),
    })
    const report = await runMailer(f.deps, LIVE)
    expect(f.sent.map((m) => m.to)).toEqual(['one@example.com'])
    expect(f.sent[0]!.subject.startsWith('【CSA 內控自評系統通知】')).toBe(true)
    expect(f.updates.get('2')).toMatchObject({ status: 'failed', last_error: 'no_email' })
    expect(report).toMatchObject({ sent: 1, failed: 1 })
  })

  it('測試信一律寄到測試信箱，live 也一樣', async () => {
    const f = fake({ pending: [mail('t', { kind: 'test', recipient_emp_id: 'TEST', assessment_id: null })] })
    await runMailer(f.deps, LIVE)
    expect(f.sent.map((m) => [m.to, m.subject])).toEqual([['test@example.com', '【CSA 內控自評系統通知】測試信']])
  })

  it('off：不排催辦、不認領、不寄；通行證到期照樣保活', async () => {
    const f = fake({ pending: [mail('1')], auth: { refresh_token: 'rt-old', refreshed_at: daysAgo(8), last_error_at: null } })
    const report = await runMailer(f.deps, OFF)
    expect(f.remindersCalled).toBe(0)
    expect(f.claimedLimit).toEqual([])
    expect(f.sent).toEqual([])
    expect(report.refreshed).toBe(true)
    expect(f.auth).toMatchObject({ refresh_token: 'rt-new', refreshed_at: NOW.toISOString() })
  })

  it('不認得的模式當成 off', () => {
    expect(mailModeOf('LIVE')).toBe('live')
    expect(mailModeOf(' redirect ')).toBe('redirect')
    expect(mailModeOf('yes')).toBe('off')
    expect(mailModeOf(undefined)).toBe('off')
  })
})

describe('寄出前與保活', () => {
  it('那一關已經不在等這個人：標成不寄，不換權杖', async () => {
    let refreshed = false
    const f = fake({ pending: [mail('1', { still_waiting: false })], refresh: async () => { refreshed = true; return { accessToken: 'at', refreshToken: 'rt', account: null, accountNames: [] } } })
    const report = await runMailer(f.deps, REDIRECT)
    expect(f.updates.get('1')).toEqual({ status: 'skipped' })
    expect(report).toMatchObject({ skipped: 1, sent: 0, refreshed: false })
    expect(refreshed).toBe(false)
  })

  it('沒信可寄、通行證 7 天內更新過：什麼都不做', async () => {
    let refreshed = false
    const f = fake({ refresh: async () => { refreshed = true; return { accessToken: 'at', refreshToken: 'rt', account: null, accountNames: [] } } })
    await runMailer(f.deps, REDIRECT)
    expect(refreshed).toBe(false)
  })

  it('沒信可寄、通行證滿 7 天：更新一次，新的通行證寫回去', async () => {
    const f = fake({ auth: { refresh_token: 'rt-old', refreshed_at: daysAgo(7), last_error_at: null } })
    const report = await runMailer(f.deps, REDIRECT)
    expect(report.refreshed).toBe(true)
    expect(f.auth).toMatchObject({ refresh_token: 'rt-new' })
  })

  it('Microsoft 沒發新的通行證就沿用舊的', async () => {
    const f = fake({ pending: [mail('1')], refresh: async () => ({ accessToken: 'at', refreshToken: null, account: null, accountNames: [] }) })
    await runMailer(f.deps, REDIRECT)
    expect(f.auth).toMatchObject({ refresh_token: 'rt-old', refreshed_at: NOW.toISOString() })
  })
})

describe('失敗時信不會不見', () => {
  it('還沒授權：信放回待寄', async () => {
    const f = fake({ pending: [mail('1'), mail('2')], auth: null })
    const report = await runMailer(f.deps, REDIRECT)
    expect(report).toMatchObject({ authorized: false, problem: 'not_authorized', sent: 0 })
    expect(f.released).toEqual(['1', '2'])
  })

  it('通行證失效：記在授權那一列，信放回待寄、不算次數', async () => {
    const f = fake({ pending: [mail('1')], refresh: async () => { throw new GraphError('auth', 400, 'invalid_grant: AADSTS70008') } })
    const report = await runMailer(f.deps, REDIRECT)
    expect(report.problem).toBe('reauthorize')
    expect(f.auth).toMatchObject({ refresh_token: 'rt-old', last_error: 'invalid_grant: AADSTS70008' })
    expect(f.released).toEqual(['1'])
    expect(f.updates.size).toBe(0)
  })

  it('Microsoft 暫時連不上：problem 是 token_unavailable，信等認領期過後再試', async () => {
    const f = fake({ pending: [mail('1')], refresh: async () => { throw new GraphError('transient', 503, 'temporarily_unavailable') } })
    expect((await runMailer(f.deps, REDIRECT)).problem).toBe('token_unavailable')
    expect(f.released).toEqual([])
    expect(f.auth).toMatchObject({ last_error_at: null }) // 不算授權失效，不會停一小時
  })

  it('OMS 查不到（live）：一封都不寄、不算次數，信等認領期過後再試', async () => {
    const f = fake({ pending: [mail('1')], emails: async () => { throw new Error('oms_rate_limited') } })
    const report = await runMailer(f.deps, LIVE)
    expect(report.problem).toBe('oms_unavailable')
    expect(f.sent).toEqual([])
    expect(f.released).toEqual([])
  })

  it('授權失效後一小時內不再試，信放回；過了一小時再試一次', async () => {
    let tries = 0
    const refresh = async () => { tries++; return { accessToken: 'at', refreshToken: 'rt-new', account: null, accountNames: [] } }
    const failedRecently = { refresh_token: 'rt-old', refreshed_at: daysAgo(1), last_error_at: new Date(NOW.getTime() - 30 * 60_000).toISOString() }
    const f = fake({ pending: [mail('1')], auth: failedRecently, refresh })
    expect((await runMailer(f.deps, REDIRECT)).problem).toBe('reauthorize')
    expect(tries).toBe(0)
    expect(f.released).toEqual(['1'])
    const later = fake({ pending: [mail('1')], auth: { ...failedRecently, last_error_at: new Date(NOW.getTime() - 61 * 60_000).toISOString() }, refresh })
    expect((await runMailer(later.deps, REDIRECT)).sent).toBe(1)
    expect(tries).toBe(1)
  })

  it('寄出後記不進資料庫：再試幾次，還是不行就停下來，不再寄後面的', async () => {
    const f = fake({ pending: [mail('1'), mail('2')] })
    const update = f.deps.store.update
    let failures = 0
    f.deps.store.update = async (id, change) => { if (change.status === 'sent' && id === '1') { failures++; throw new Error('503') } return update(id, change) }
    const report = await runMailer(f.deps, REDIRECT)
    expect(failures).toBe(3)
    expect(report).toMatchObject({ sent: 0, problem: 'record_failed' })
    expect(f.sent.map((m) => m.subject).length).toBe(1)
  })

  it('寄到一半權杖失效：寄出的照記，這封與後面的放回', async () => {
    let n = 0
    const f = fake({
      pending: [mail('1'), mail('2'), mail('3')],
      send: async () => { if (++n === 2) throw new GraphError('auth', 401, 'InvalidAuthenticationToken') },
    })
    const report = await runMailer(f.deps, REDIRECT)
    expect(report).toMatchObject({ sent: 1, problem: 'reauthorize' })
    expect(f.updates.get('1')).toMatchObject({ status: 'sent' })
    expect(f.released).toEqual(['2', '3'])
    expect(f.auth).toMatchObject({ last_error: 'InvalidAuthenticationToken' })
  })

  it('暫時失敗：記次數、等認領期過後再試；滿 MAX_ATTEMPTS 次才標成失敗', async () => {
    const busy = async () => { throw new GraphError('transient', 429, 'ApplicationThrottled') }
    const f = fake({ pending: [mail('1'), mail('2', { attempts: MAX_ATTEMPTS - 1 })], send: busy })
    const report = await runMailer(f.deps, REDIRECT)
    expect(f.updates.get('1')).toEqual({ attempts: 1, last_error: 'ApplicationThrottled' })
    expect(f.updates.get('2')).toEqual({ attempts: MAX_ATTEMPTS, last_error: 'ApplicationThrottled', status: 'failed' })
    expect(report).toMatchObject({ retry: 1, failed: 1 })
  })

  it('被拒（例如收件地址不對）：直接標成失敗，不重試', async () => {
    const f = fake({ pending: [mail('1')], send: async () => { throw new GraphError('rejected', 400, 'ErrorInvalidRecipients') } })
    await runMailer(f.deps, REDIRECT)
    expect(f.updates.get('1')).toMatchObject({ status: 'failed', attempts: 1, last_error: 'ErrorInvalidRecipients' })
  })

  it('沒有設定測試信箱：redirect 的信標成失敗（no_test_address）', async () => {
    const f = fake({ pending: [mail('1')] })
    await runMailer(f.deps, { ...REDIRECT, testAddress: '' })
    expect(f.updates.get('1')).toMatchObject({ status: 'failed', last_error: 'no_test_address' })
    expect(f.sent).toEqual([])
  })
})

describe('執行紀錄與新的通知種類（Q176）', () => {
  it('每次執行完記一次，帶停下來的原因；沒事就是 null', async () => {
    const ok = fake({ pending: [mail('1')] })
    await runMailer(ok.deps, REDIRECT)
    expect(ok.ran).toEqual([null])
    const none = fake({ pending: [mail('1')], auth: null })
    await runMailer(none.deps, REDIRECT)
    expect(none.ran).toEqual(['not_authorized'])
  })

  it('記不進去不影響這次的結果', async () => {
    const f = fake({ pending: [mail('1')] })
    f.deps.store.ran = async () => { throw new Error('db down') }
    expect(await runMailer(f.deps, REDIRECT)).toMatchObject({ sent: 1, problem: null })
  })

  it('到截止日還有幾天：照台北時間的日期算', () => {
    expect(daysUntil('2026-12-15', new Date('2026-12-10T03:00:00Z'))).toBe(5)
    // 台北已經是 12-11（UTC 還在 12-10）。
    expect(daysUntil('2026-12-15', new Date('2026-12-10T16:30:00Z'))).toBe(4)
    expect(daysUntil('2026-12-10', new Date('2026-12-10T03:00:00Z'))).toBe(0)
    expect(daysUntil(null, new Date())).toBeNull()
  })

  it('自評彙整與範本核定的信照對象寫主旨', async () => {
    const f = fake({ pending: [
      mail('1', { flow: 'summary', assessment_id: null, step_name: null, conclusion: 'satisfied', actor_name: '周主管' }),
      mail('2', { flow: 'template', kind: 'returned', assessment_id: null, tpl_template_id: 't1', version_no: 2, return_comment: '單位不對', after_return: true }),
      mail('3', { kind: 'deadline' }),
    ] })
    await runMailer(f.deps, LIVE)
    expect(f.sent.map((m) => m.subject)).toEqual([
      '【CSA 內控自評系統通知】待簽核自評彙整', '【CSA 內控自評系統通知】退回自評範本', '【CSA 內控自評系統通知】自評表即將截止',
    ])
  })

  it('這一版不認得的組合：那一封標成失敗（unknown_kind），其他的照寄', async () => {
    const f = fake({ pending: [mail('1', { flow: 'summary', kind: 'deadline' }), mail('2')] })
    const report = await runMailer(f.deps, REDIRECT)
    expect(f.updates.get('1')).toMatchObject({ status: 'failed', last_error: 'unknown_kind' })
    expect(report).toMatchObject({ sent: 1, failed: 1 })
  })
})

describe('越南廠、泰國廠的雙語信讀資料庫的譯文（Q186）', () => {
  const vn = (id: string, over: Partial<PendingMail> = {}) => mail(id, { factory_code: 'VN', plant_name: '越南廠', ...over })

  it('這一批用到的語言各讀一次；範本名稱用讀到的譯文', async () => {
    const f = fake({
      pending: [vn('1'), vn('2'), mail('3', { factory_code: 'LT' }), mail('4')],
      dictionary: async (lang): Promise<Record<string, string>> => (lang === 'vi' ? { 採購及付款循環: 'Chu trình mua hàng và thanh toán' } : {}),
    })
    await runMailer(f.deps, REDIRECT)
    expect(f.dictionaries.sort()).toEqual(['th', 'vi'])
    expect(f.sent[0]!.html).toContain('CA-01 Chu trình mua hàng và thanh toán<br>CA-01 採購及付款循環')
  })

  it('只有中文的信不讀譯文；讀不到譯文時信照寄，名稱只寫中文', async () => {
    const zh = fake({ pending: [mail('1'), vn('2', { kind: 'test' }), vn('3', { flow: 'summary', assessment_id: null, step_name: null })] })
    await runMailer(zh.deps, REDIRECT)
    expect(zh.dictionaries).toEqual([])
    const down = fake({ pending: [vn('1')], dictionary: async () => { throw new Error('db down') } })
    expect(await runMailer(down.deps, REDIRECT)).toMatchObject({ sent: 1, failed: 0 })
    expect(down.sent[0]!.html).toContain('>CA-01 採購及付款循環<')
  })
})
