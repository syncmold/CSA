// Microsoft 的登入服務與 Graph（Q168 (2)）：部門信箱自己在 Entra 註冊的應用程式「CSA Email Notification」，委派權限
// Mail.Send＋offline_access，由部門帳號自己同意。CSA 只保存長期通行證（refresh token），每次執行換一張存取權杖
// （約一小時有效，不保存），Microsoft 同時發一張新的長期通行證，要寫回去取代舊的。
// 只用 fetch，Node（部署指令的授權）與 Deno（Edge Function）共用。錯誤訊息只帶 Microsoft 的錯誤代碼與說明，不帶任何權杖。

export interface GraphApp {
  tenantId: string
  clientId: string
  clientSecret: string
}

/** 要的權限：寄信，加上長期通行證。openid／email 只在授權那一次多要，為了讀出登入的是哪個信箱。 */
export const MAIL_SCOPE = 'offline_access https://graph.microsoft.com/Mail.Send'
const AUTHORIZE_SCOPE = `openid email ${MAIL_SCOPE}`

/** 失敗的原因：`auth` 要重新授權（通行證失效、密碼過期等），`transient` 晚點再試會好，`rejected` 這封信本身被拒。 */
export type GraphFailure = 'auth' | 'transient' | 'rejected'

export class GraphError extends Error {
  readonly failure: GraphFailure
  readonly status: number
  constructor(failure: GraphFailure, status: number, detail: string) {
    super(detail)
    this.failure = failure
    this.status = status
  }
}

const loginBase = (app: GraphApp) => `https://login.microsoftonline.com/${encodeURIComponent(app.tenantId)}/oauth2/v2.0`

/** 部門帳號登入並同意的網址；prompt=select_account 讓瀏覽器不要直接用已經登入的個人帳號。 */
export function authorizeUrl(app: GraphApp, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: app.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: AUTHORIZE_SCOPE,
    state,
    prompt: 'select_account',
  })
  return `${loginBase(app)}/authorize?${q}`
}

export interface Tokens {
  accessToken: string
  /** Microsoft 每次都會發新的；萬一沒發，沿用舊的。 */
  refreshToken: string | null
  /** 授權那一次才有：登入的帳號（給人看的那一個）。 */
  account: string | null
  /** 授權那一次才有：id_token 裡這個帳號的各種名稱（登入名稱 UPN、Email），核對部門信箱用。 */
  accountNames: string[]
}

async function token(app: GraphApp, grant: Record<string, string>, fetchImpl: typeof fetch): Promise<Tokens> {
  let response: Response
  try {
    response = await fetchImpl(`${loginBase(app)}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...grant }),
    })
  } catch (e) {
    throw new GraphError('transient', 0, `連不到 Microsoft 登入服務：${(e as Error).message}`)
  }
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok || typeof body?.access_token !== 'string') {
    const detail = `${body?.error ?? `HTTP ${response.status}`}: ${String(body?.error_description ?? '').split('\r\n')[0]}`.slice(0, 300)
    // 400 invalid_grant／invalid_client／unauthorized_client：通行證或用戶端密碼不能用了，要人處理。
    throw new GraphError(response.status >= 500 || response.status === 429 ? 'transient' : 'auth', response.status, detail)
  }
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
    ...namesOf(typeof body.id_token === 'string' ? body.id_token : null),
  }
}

/** id_token 裡的帳號名稱（只讀不驗：它直接來自 Microsoft 的 token 端點，用來給人確認是不是部門信箱）。 */
function namesOf(idToken: string | null): { account: string | null; accountNames: string[] } {
  if (!idToken) return { account: null, accountNames: [] }
  try {
    const payload = idToken.split('.')[1] ?? ''
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))))
    const names = [json.email, json.preferred_username, json.upn].filter((n): n is string => typeof n === 'string' && n !== '')
    return { account: names[0] ?? null, accountNames: [...new Set(names)] }
  } catch {
    return { account: null, accountNames: [] }
  }
}

/** 授權那一次：把瀏覽器帶回來的 code 換成權杖。 */
export const redeemCode = (app: GraphApp, code: string, redirectUri: string, fetchImpl: typeof fetch = fetch) =>
  token(app, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, scope: AUTHORIZE_SCOPE }, fetchImpl)

/** 用長期通行證換一張存取權杖（同時拿到新的長期通行證）。 */
export const refreshTokens = (app: GraphApp, refreshToken: string, fetchImpl: typeof fetch = fetch) =>
  token(app, { grant_type: 'refresh_token', refresh_token: refreshToken, scope: MAIL_SCOPE }, fetchImpl)

export interface OutgoingMail {
  to: string
  subject: string
  html: string
}

/** 以部門信箱寄出：不留寄件備份（saveToSentItems: false）、不設回覆對象。202＝郵件伺服器收下，不等於送達。 */
export async function sendMail(accessToken: string, mail: OutgoingMail, fetchImpl: typeof fetch = fetch): Promise<void> {
  let response: Response
  try {
    response = await fetchImpl('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject: mail.subject,
          body: { contentType: 'HTML', content: mail.html },
          toRecipients: [{ emailAddress: { address: mail.to } }],
        },
        saveToSentItems: false,
      }),
    })
  } catch (e) {
    throw new GraphError('transient', 0, `連不到 Microsoft Graph：${(e as Error).message}`)
  }
  if (response.status === 202) return
  const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
  const detail = `${body?.error?.code ?? `HTTP ${response.status}`}: ${body?.error?.message ?? ''}`.slice(0, 300)
  if (response.status === 401 || response.status === 403) throw new GraphError('auth', response.status, detail)
  if (response.status === 429 || response.status >= 500) throw new GraphError('transient', response.status, detail)
  throw new GraphError('rejected', response.status, detail)
}
