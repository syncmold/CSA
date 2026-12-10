import { describe, expect, it } from 'vitest'
import { authorizeUrl, GraphError, refreshTokens, sendMail } from './graph.ts'

const APP = { tenantId: 'tenant', clientId: 'client', clientSecret: 'secret' }

function respond(status: number, body: unknown, seen: { url?: string; init?: RequestInit }[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    seen.push({ url, init })
    return new Response(body === null ? null : JSON.stringify(body), { status })
  }) as unknown as typeof fetch
}

describe('Microsoft 登入與 Graph', () => {
  it('授權網址：部門帳號自己選帳號登入，要寄信、長期通行證與帳號名稱', () => {
    const url = new URL(authorizeUrl(APP, 'http://localhost', 'st'))
    expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client', redirect_uri: 'http://localhost', state: 'st', prompt: 'select_account',
      scope: 'openid email offline_access https://graph.microsoft.com/Mail.Send',
    })
  })

  it('換權杖：拿到新的存取權杖與長期通行證', async () => {
    const seen: { url?: string; init?: RequestInit }[] = []
    const tokens = await refreshTokens(APP, 'rt', respond(200, { access_token: 'at', refresh_token: 'rt2' }, seen))
    expect(tokens).toEqual({ accessToken: 'at', refreshToken: 'rt2', account: null, accountNames: [] })
    expect(Object.fromEntries(new URLSearchParams(String(seen[0]!.init!.body)))).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'rt', client_secret: 'secret' })
  })

  it('授權那一次：讀出 id_token 裡帳號的 Email 與登入名稱', async () => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const idToken = `${part({ alg: 'none' })}.${part({ email: 'audit@example.com', preferred_username: 'audit.dept@example.onmicrosoft.com' })}.sig`
    const tokens = await refreshTokens(APP, 'rt', respond(200, { access_token: 'at', refresh_token: 'rt2', id_token: idToken }))
    expect(tokens).toMatchObject({ account: 'audit@example.com', accountNames: ['audit@example.com', 'audit.dept@example.onmicrosoft.com'] })
  })

  it('通行證失效是 auth，Microsoft 忙是 transient；錯誤訊息不帶權杖', async () => {
    const bad = refreshTokens(APP, 'rt-secret', respond(400, { error: 'invalid_grant', error_description: 'AADSTS70008: expired\r\nTrace ID: x' }))
    await expect(bad).rejects.toMatchObject({ failure: 'auth', message: 'invalid_grant: AADSTS70008: expired' })
    await expect(refreshTokens(APP, 'rt', respond(503, null))).rejects.toMatchObject({ failure: 'transient' })
  })

  it('寄信：不留寄件備份、只有一位收件人；202 才算收下', async () => {
    const seen: { url?: string; init?: RequestInit }[] = []
    await sendMail('at', { to: 'a@example.com', subject: 's', html: '<p>h</p>' }, respond(202, null, seen))
    expect(seen[0]!.url).toBe('https://graph.microsoft.com/v1.0/me/sendMail')
    expect(JSON.parse(String(seen[0]!.init!.body))).toEqual({
      message: { subject: 's', body: { contentType: 'HTML', content: '<p>h</p>' }, toRecipients: [{ emailAddress: { address: 'a@example.com' } }] },
      saveToSentItems: false,
    })
  })

  it('寄信失敗分三種', async () => {
    const fail = (status: number) => sendMail('at', { to: 'a', subject: 's', html: 'h' }, respond(status, { error: { code: 'X', message: 'm' } })).catch((e: GraphError) => e.failure)
    expect(await fail(401)).toBe('auth')
    expect(await fail(429)).toBe('transient')
    expect(await fail(500)).toBe('transient')
    expect(await fail(400)).toBe('rejected')
  })
})
