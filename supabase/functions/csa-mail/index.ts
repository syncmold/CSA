// 寄信程式的 Edge Function（Q168，#254）：資料庫的排程（pg_cron＋pg_net，部署指令設定）每 1 分鐘 POST 一次。
// 只認排程帶的鑰匙（x-csa-mail-key，由 CSA_JWT_SECRET 推出，見 mailer/deps.ts 的 cronKey）；回應只有這次的件數，
// 不含任何人的資料。寄信的邏輯都在 mailer/，這裡只是外殼，日後搬到地端時換掉這個檔即可（Q168 (8)）。
// Deployed with --no-verify-jwt: the caller is the database's scheduler, not a signed-in user.
import { cronKey, mailerDepsFromEnv, mailSettingsOf, readMailEnv } from '../../../mailer/deps.ts'
import { runMailer } from '../../../mailer/run.ts'

const settings = Deno.env.toObject()
const env = readMailEnv({
  ...settings,
  // This project's own Data API; SUPABASE_URL and SUPABASE_ANON_KEY are provided by the platform.
  CSA_REST_URL: `${settings.SUPABASE_URL}/rest/v1`,
  CSA_REST_APIKEY: settings.SUPABASE_ANON_KEY,
})
const deps = mailerDepsFromEnv(env)
const expectedKey = await cronKey(env.CSA_JWT_SECRET)

function sameKey(given: string): boolean {
  if (given.length !== expectedKey.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expectedKey.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  if (!sameKey(request.headers.get('x-csa-mail-key') ?? '')) return new Response(null, { status: 401 })
  try {
    const report = await runMailer(deps, mailSettingsOf(env))
    return Response.json(report)
  } catch (e) {
    console.error('csa-mail', e)
    return Response.json({ error: 'mail_run_failed' }, { status: 500 })
  }
})
