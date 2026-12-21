// 寄信程式的實際 deps，從設定組出來（Q168 (8)）：資料庫走 PostgREST（service_role，和換證同一種簽法），Microsoft 走
// graph.ts，Email 走 OMS 的 csa-channel。只用 fetch 與 jose，Edge Function（Deno）與日後的地端服務共用。
import { mintServiceToken } from '../exchange/deps.ts'
import { omsChannelFromEnv } from '../exchange/omsChannel.ts'
import { refreshTokens, sendMail, type GraphApp } from './graph.ts'
import { mailModeOf, type MailAuth, type MailChange, type MailerDeps, type MailSettings, type MailStore, type PendingMail } from './run.ts'

export interface MailEnv {
  /** 這個環境的 PostgREST（…/rest/v1）與它要的 apikey（Supabase 的 anon key；地端 PostgREST 可空白）。 */
  CSA_REST_URL: string
  CSA_REST_APIKEY: string
  CSA_JWT_SECRET: string
  MS_TENANT_ID: string
  MS_CLIENT_ID: string
  MS_CLIENT_SECRET: string
  CSA_MAIL_MODE: string
  CSA_MAIL_TEST_TO: string
  CSA_SITE_URL: string
  OMS_URL: string
  OMS_CHANNEL_KEY: string
}

export function readMailEnv(source: Record<string, string | undefined>): MailEnv {
  const pick = (key: string) => (source[key] ?? '').trim()
  return {
    CSA_REST_URL: pick('CSA_REST_URL'),
    CSA_REST_APIKEY: pick('CSA_REST_APIKEY'),
    CSA_JWT_SECRET: pick('CSA_JWT_SECRET'),
    MS_TENANT_ID: pick('MS_TENANT_ID'),
    MS_CLIENT_ID: pick('MS_CLIENT_ID'),
    MS_CLIENT_SECRET: pick('MS_CLIENT_SECRET'),
    CSA_MAIL_MODE: pick('CSA_MAIL_MODE'),
    CSA_MAIL_TEST_TO: pick('CSA_MAIL_TEST_TO'),
    CSA_SITE_URL: pick('CSA_SITE_URL'),
    OMS_URL: pick('VITE_OMS_URL'),
    OMS_CHANNEL_KEY: pick('OMS_CHANNEL_KEY'),
  }
}

export const mailSettingsOf = (env: MailEnv): MailSettings => ({
  mode: mailModeOf(env.CSA_MAIL_MODE),
  testAddress: env.CSA_MAIL_TEST_TO,
  siteUrl: env.CSA_SITE_URL,
})

/** 排程呼叫寄信程式時帶的鑰匙：由 CSA_JWT_SECRET 推出來，不用另外保管一把（洩漏也推不回 CSA_JWT_SECRET）。 */
export async function cronKey(jwtSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(jwtSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('csa-mail-cron')))
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 資料庫的那一半：待寄信件與寄信授權，以 service_role 走 PostgREST。 */
export function restMailStore(env: MailEnv, fetchImpl: typeof fetch = fetch): MailStore {
  const base = env.CSA_REST_URL.replace(/\/$/, '')
  async function call(path: string, init: { method: string; body?: unknown; prefer?: string }): Promise<unknown> {
    const token = await mintServiceToken(env.CSA_JWT_SECRET, 300)
    const response = await fetchImpl(`${base}/${path}`, {
      method: init.method,
      headers: {
        ...(env.CSA_REST_APIKEY ? { apikey: env.CSA_REST_APIKEY } : {}),
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.prefer ? { Prefer: init.prefer } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
    if (!response.ok) throw new Error(`資料庫 ${init.method} ${path.split('?')[0]}：HTTP ${response.status} ${(await response.text()).slice(0, 200)}`)
    return response.status === 204 ? null : response.json().catch(() => null)
  }
  const patch = (path: string, body: object) => call(path, { method: 'PATCH', body, prefer: 'return=minimal' })
  return {
    async enqueueReminders() {
      return Number(await call('rpc/mail_enqueue_reminders', { method: 'POST', body: {} })) || 0
    },
    async claim(limit) {
      return ((await call('rpc/mail_claim', { method: 'POST', body: { p_limit: limit, p_all: true } })) ?? []) as PendingMail[]
    },
    async release(ids) {
      if (ids.length > 0) await patch(`mail_outbox?id=in.(${ids.join(',')})`, { claimed_at: null })
    },
    async auth() {
      const rows = (await call('mail_auth?select=refresh_token,refreshed_at,last_error_at&id=eq.1', { method: 'GET' })) as MailAuth[] | null
      return rows?.[0] ?? null
    },
    async saveAuth(refreshToken, at) {
      await patch('mail_auth?id=eq.1', { refresh_token: refreshToken, refreshed_at: at.toISOString(), last_error: null, last_error_at: null })
    },
    async authFailed(message, at) {
      await patch('mail_auth?id=eq.1', { last_error: message, last_error_at: at.toISOString() })
    },
    async update(id, change: MailChange) {
      await patch(`mail_outbox?id=eq.${encodeURIComponent(id)}`, change)
    },
    async ran(problem) {
      await call('rpc/mail_ran', { method: 'POST', body: { p_problem: problem } })
    },
    async contentDictionary(lang) {
      return ((await call('rpc/content_dictionary', { method: 'POST', body: { p_lang: lang } })) ?? {}) as Record<string, string>
    },
  }
}

export function mailerDepsFromEnv(env: MailEnv, fetchImpl: typeof fetch = fetch): MailerDeps {
  if (!env.CSA_JWT_SECRET || env.CSA_JWT_SECRET.length < 32) throw new Error('CSA_JWT_SECRET is unset or shorter than 32 characters')
  const app: GraphApp = { tenantId: env.MS_TENANT_ID, clientId: env.MS_CLIENT_ID, clientSecret: env.MS_CLIENT_SECRET }
  const channel = omsChannelFromEnv(env, fetchImpl)
  return {
    store: restMailStore(env, fetchImpl),
    refresh: (refreshToken) => refreshTokens(app, refreshToken, fetchImpl),
    send: (accessToken, mail) => sendMail(accessToken, mail, fetchImpl),
    async emails(empIds) {
      // OMS 的 csa-channel 加上 email 之後才有值（Q168 (3)）；之前一律是 null，正式寄出會記成 no_email。
      const rows = await channel(empIds)
      return new Map([...rows].map(([id, row]) => [id, row.found ? (row.email ?? null) : null]))
    },
    now: () => new Date(),
  }
}
