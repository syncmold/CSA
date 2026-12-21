// 寄信程式的一次執行（Q168）：排程每 1 分鐘叫一次。和在哪裡執行無關（現在是 Supabase Edge Function，日後可搬到地端，
// Q168 (8)）：資料庫、Microsoft、OMS 都從 deps 進來。
//
//   1. 補排催辦信（停留滿 5 天、每次抵達只催一次；資料庫的 mail_enqueue_reminders）
//   2. 認領待寄的信（同時執行的另一次拿不到同一封）；那一關已經不在等這個人的，標成「不寄」
//   3. 有信要寄，或通行證超過 7 天沒更新（一年一次的空窗期也要保活，Q168 (2)），就用長期通行證換存取權杖，新的通行證寫回去；
//      換不到就記在授權那一列，信放回待寄，重新授權後下一次執行補寄
//   4. 依寄信模式決定收件人：redirect＝全部寄到測試信箱、主旨標出原收件人；live＝向 OMS 查 Email（OMS 加上 Email 之前
//      查不到，Q168 (3)）。測試信一律寄到測試信箱
//   5. 一封一封寄；暫時失敗的等認領期（10 分鐘）過後再試（最多 MAX_ATTEMPTS 次），被拒的標成失敗；權杖中途失效就停下來
//   6. 執行完記下時間與停下來的原因（mail_ran），「Email 通知」頁靠它知道寄信程式有沒有在跑（Q176）
//
// 一封信的對象是自評表的關卡、自評彙整或範本版本（flow，Q176）；內文怎麼寫在 compose.ts。
//
// 模式 off：不排催辦、不寄信，只保活通行證。

import { composeMail, contentLanguageOf, type ContentDictionaries, type ContentLanguage, type MailFacts, type MailFlow, type MailKind } from './compose.ts'
import { GraphError, type OutgoingMail, type Tokens } from './graph.ts'

export type MailMode = 'off' | 'redirect' | 'live'

export const MAIL_MODES: readonly MailMode[] = ['off', 'redirect', 'live']
/** 一次執行最多寄幾封（Exchange Online 每分鐘約 30 封的上限以內）。 */
export const BATCH = 25
/** 一封信暫時失敗最多試幾次（認領期 10 分鐘過後才再試，約 100 分鐘）。 */
export const MAX_ATTEMPTS = 10
/** 通行證多久沒更新就主動更新一次。 */
export const KEEP_ALIVE_DAYS = 7

export interface PendingMail {
  id: string
  kind: MailKind
  recipient_emp_id: string
  recipient_name: string | null
  attempts: number
  still_waiting: boolean
  assessment_id: string | null
  year: number | null
  due_date: string | null
  factory_code: string | null
  plant_name: string | null
  template_code: string | null
  template_name: string | null
  step_name: string | null
  return_comment: string | null
  /** 對象的種類與它的內容（自評彙整、範本版本才有值）；見 compose.ts 的 MailFacts。 */
  flow: MailFlow
  all_plants: boolean
  conclusion: string | null
  tpl_template_id: string | null
  version_no: number | null
  category_component: string | null
  category_cycle: string | null
  actor_name: string | null
  after_return: boolean
}

export interface MailAuth {
  refresh_token: string
  refreshed_at: string | null
  /** 最近一次換權杖或寄信因授權失敗的時間；比 refreshed_at 新就表示現在是失效的。 */
  last_error_at: string | null
}

/** 資料庫：待寄信件與寄信授權（service_role）。 */
export interface MailStore {
  enqueueReminders(): Promise<number>
  /** 認領最多 limit 封待寄的信。 */
  claim(limit: number): Promise<PendingMail[]>
  /** 放回沒寄的信，下次執行再認領。 */
  release(ids: string[]): Promise<void>
  auth(): Promise<MailAuth | null>
  saveAuth(refreshToken: string, at: Date): Promise<void>
  authFailed(message: string, at: Date): Promise<void>
  update(id: string, change: MailChange): Promise<void>
  /** 記下這次執行完了，與停下來的原因。 */
  ran(problem: MailProblem | null): Promise<void>
  /** 一種語言的資料譯文 { 中文原文: 譯文 }（content_translation，Q186）。 */
  contentDictionary(lang: ContentLanguage): Promise<Readonly<Record<string, string>>>
}

export interface MailChange {
  status?: 'sent' | 'failed' | 'skipped'
  attempts?: number
  last_error?: string | null
  sent_at?: string
}

export interface MailerDeps {
  store: MailStore
  /** 用長期通行證換存取權杖。 */
  refresh(refreshToken: string): Promise<Tokens>
  send(accessToken: string, mail: OutgoingMail): Promise<void>
  /** 工號 → Email（OMS）；查不到的沒有這個鍵或是 null。整批失敗就丟錯。 */
  emails(empIds: string[]): Promise<Map<string, string | null>>
  now(): Date
}

export interface MailSettings {
  mode: MailMode
  /** 測試信箱：redirect 模式的收件人，也是測試信的收件人。 */
  testAddress: string
  siteUrl: string
}

/**
 * 這次停下來的原因：還沒授權、授權失效（要重新授權）、Microsoft 暫時連不上、OMS 暫時查不到、寄出後記不進資料庫。
 */
export type MailProblem = 'not_authorized' | 'reauthorize' | 'token_unavailable' | 'oms_unavailable' | 'record_failed'

export interface RunReport {
  mode: MailMode
  authorized: boolean
  reminders: number
  sent: number
  skipped: number
  retry: number
  failed: number
  refreshed: boolean
  /** 這次停下來的原因；沒有就是 null。不含任何人的資料。 */
  problem: MailProblem | null
}

const DAY = 86_400_000
/** 授權失效後多久才再試一次（不要每分鐘都去敲 Microsoft）。 */
export const AUTH_RETRY_MS = 60 * 60_000

export async function runMailer(deps: MailerDeps, settings: MailSettings): Promise<RunReport> {
  const report = await run(deps, settings)
  // 記不進去不影響這次的結果：頁面頂多晚一分鐘才知道它有在跑。整次執行丟錯（資料庫連不上）就不記，那正是停擺。
  await deps.store.ran(report.problem).catch(() => undefined)
  return report
}

async function run(deps: MailerDeps, settings: MailSettings): Promise<RunReport> {
  const { store } = deps
  const report: RunReport = { mode: settings.mode, authorized: false, reminders: 0, sent: 0, skipped: 0, retry: 0, failed: 0, refreshed: false, problem: null }

  const auth = await store.auth()
  report.authorized = auth !== null
  const keepAliveDue = auth !== null && (!auth.refreshed_at || deps.now().getTime() - Date.parse(auth.refreshed_at) >= KEEP_ALIVE_DAYS * DAY)

  let pending: PendingMail[] = []
  if (settings.mode !== 'off') {
    report.reminders = await store.enqueueReminders()
    pending = await store.claim(BATCH)
    for (const mail of pending.filter((m) => !m.still_waiting)) {
      await store.update(mail.id, { status: 'skipped' })
      report.skipped++
    }
    pending = pending.filter((m) => m.still_waiting)
  }
  if (pending.length === 0 && !keepAliveDue) return report
  /** 停下來。要等人授權的放回待寄；對方暫時連不上的不放回，等認領期過後再試，不要每分鐘都去敲 Microsoft 和 OMS。 */
  const stop = async (problem: MailProblem, mails: PendingMail[]) => {
    report.problem = problem
    if (mails.length > 0 && problem !== 'token_unavailable' && problem !== 'oms_unavailable') await store.release(mails.map((m) => m.id))
    return report
  }
  if (!auth) return stop('not_authorized', pending)
  // 授權失效（最近一次失敗比最近一次成功新），一小時內不再試；重新授權（mail-authorize）會清掉失敗紀錄。
  const failedAt = auth.last_error_at ? Date.parse(auth.last_error_at) : NaN
  if (failedAt > (auth.refreshed_at ? Date.parse(auth.refreshed_at) : 0) && deps.now().getTime() - failedAt < AUTH_RETRY_MS) {
    return stop('reauthorize', pending)
  }

  let accessToken: string
  try {
    const tokens = await deps.refresh(auth.refresh_token)
    await store.saveAuth(tokens.refreshToken ?? auth.refresh_token, deps.now())
    accessToken = tokens.accessToken
    report.refreshed = true
  } catch (e) {
    const message = e instanceof GraphError ? e.message : `更新通行證失敗：${(e as Error).message}`
    // 暫時連不上不算授權失效：記下來的話，接下來一小時都不會再試。
    if (e instanceof GraphError && e.failure === 'transient') return stop('token_unavailable', pending)
    await store.authFailed(message, deps.now())
    return stop('reauthorize', pending)
  }
  if (pending.length === 0) return report

  let addresses = new Map<string, string | null>()
  const needLookup = settings.mode === 'live' ? [...new Set(pending.filter((m) => m.kind !== 'test').map((m) => m.recipient_emp_id))] : []
  if (needLookup.length > 0) {
    try {
      addresses = await deps.emails(needLookup)
    } catch {
      // OMS 暫時查不到：這次一封都不寄、也不算次數，認領期過後再查。
      return stop('oms_unavailable', pending)
    }
  }

  // 越南廠、泰國廠的雙語信要範本與關卡名稱的譯文：這一批用到的語言各讀一次。讀不到就只寫中文名稱，信照寄。
  const dictionaries: ContentDictionaries = {}
  for (const lang of new Set(pending.map((m) => contentLanguageOf(factsOf(m, deps.now()))).filter((l) => l !== undefined))) {
    try {
      dictionaries[lang] = await store.contentDictionary(lang)
    } catch {
      /* 名稱只寫中文 */
    }
  }

  for (const [n, mail] of pending.entries()) {
    const target = recipientOf(mail, settings, addresses)
    if ('error' in target) {
      await store.update(mail.id, { status: 'failed', attempts: mail.attempts + 1, last_error: target.error })
      report.failed++
      continue
    }
    let subject: string
    let html: string
    try {
      ;({ subject, html } = composeMail(factsOf(mail, deps.now()), settings.siteUrl, dictionaries))
    } catch {
      // 這一版不認得的通知種類：標成失敗，其他的照寄。
      await store.update(mail.id, { status: 'failed', attempts: mail.attempts + 1, last_error: 'unknown_kind' })
      report.failed++
      continue
    }
    try {
      await deps.send(accessToken, { to: target.to, subject: target.subjectPrefix + subject, html })
    } catch (e) {
      const error = e instanceof GraphError ? e : new GraphError('transient', 0, (e as Error).message)
      if (error.failure === 'auth') {
        // 權杖不能用了：這封與後面的都留著，等重新授權。
        await store.authFailed(error.message, deps.now())
        return stop('reauthorize', pending.slice(n))
      }
      const attempts = mail.attempts + 1
      const giveUp = error.failure === 'rejected' || attempts >= MAX_ATTEMPTS
      await store.update(mail.id, { attempts, last_error: error.message, ...(giveUp ? { status: 'failed' as const } : {}) })
      if (giveUp) report.failed++
      else report.retry++
      continue
    }
    // 已經寄出：一定要記下來，否則認領期過後會再寄一次。資料庫一時失敗就再試幾次，還是不行就停下來（其餘的信不放回，
    // 認領期過後再寄；這一封可能重寄，但不會不見）。
    if (!(await recordSent(store, mail, deps.now()))) {
      report.problem = 'record_failed'
      break
    }
    report.sent++
  }
  return report
}

/** 台北時間的今天到那一天還有幾天（日曆天數）；沒有日期就是 null。 */
export function daysUntil(day: string | null, now: Date): number | null {
  if (!day) return null
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)
  const days = Math.round((Date.parse(day) - Date.parse(today)) / DAY)
  return Number.isNaN(days) ? null : days
}

function factsOf(mail: PendingMail, now: Date): MailFacts {
  return {
    kind: mail.kind,
    flow: mail.flow,
    recipientName: mail.recipient_name,
    assessmentId: mail.assessment_id,
    year: mail.year,
    dueDate: mail.due_date,
    daysLeft: daysUntil(mail.due_date, now),
    factoryCode: mail.factory_code,
    plantName: mail.plant_name,
    templateCode: mail.template_code,
    templateName: mail.template_name,
    stepName: mail.step_name,
    returnComment: mail.return_comment,
    allPlants: mail.all_plants,
    conclusion: mail.conclusion,
    tplTemplateId: mail.tpl_template_id,
    versionNo: mail.version_no,
    categoryComponent: mail.category_component,
    categoryCycle: mail.category_cycle,
    actorName: mail.actor_name,
    afterReturn: mail.after_return,
  }
}

async function recordSent(store: MailStore, mail: PendingMail, at: Date): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await store.update(mail.id, { status: 'sent', attempts: mail.attempts + 1, last_error: null, sent_at: at.toISOString() })
      return true
    } catch {
      // 再試
    }
  }
  return false
}

function recipientOf(mail: PendingMail, settings: MailSettings, addresses: Map<string, string | null>): { to: string; subjectPrefix: string } | { error: string } {
  if (mail.kind === 'test' || settings.mode === 'redirect') {
    if (!settings.testAddress) return { error: 'no_test_address' }
    const original = mail.kind === 'test' ? '' : `[測試｜原收件人 ${mail.recipient_name ?? ''} ${mail.recipient_emp_id}] `
    return { to: settings.testAddress, subjectPrefix: original }
  }
  const email = addresses.get(mail.recipient_emp_id.trim().toUpperCase())
  return email ? { to: email, subjectPrefix: '' } : { error: 'no_email' }
}

/** 寄信模式的設定值；不認得的一律當成 off（寧可不寄，也不要寄錯人）。 */
export function mailModeOf(value: string | undefined): MailMode {
  const v = (value ?? '').trim().toLowerCase()
  return (MAIL_MODES as readonly string[]).includes(v) ? (v as MailMode) : 'off'
}
