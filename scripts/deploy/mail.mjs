// 部署指令的 Email 通知步驟（Q168，#254）。放在自己的檔案，deploy.mjs 只接上指令名稱（組織 repo 的 deploy.mjs 改過很多，
// 這樣同步比較不會衝突）。設定都在 <csa-deploy>/.env.deploy.<環境>：
//   MS_TENANT_ID、MS_CLIENT_ID        部門帳號註冊的應用程式「CSA Email Notification」（不是秘密，但也不進 GitHub）
//   MS_CLIENT_SECRET                  應用程式的用戶端密碼（秘密）；MS_CLIENT_SECRET_EXPIRES＝它的到期日 YYYY-MM-DD，到期前 60 天起提醒
//   MS_SENDER                         部門信箱的地址：授權時確認登入的是它，不是個人帳號
//   MS_REDIRECT_URI                   應用程式登記的重新導向網址（預設 http://localhost）
//   CSA_MAIL_MODE                     off／redirect／live（預設 redirect：全部寄到測試信箱）
//   CSA_MAIL_TEST_TO                  測試信箱：redirect 模式的收件人，也是 mail-test 的收件人
// 步驟：
//   mail            設定寄信程式的 secrets、部署 Edge Function csa-mail、排程每 1 分鐘執行一次（pg_cron＋pg_net），試叫一次；
//                   用戶端密碼的到期日抄進資料庫，給「Email 通知」頁提醒（Q176）。改了 mailer/ 的程式也要重跑這一步
//   mail-authorize  一次性授權：開瀏覽器讓部門帳號登入並同意，長期通行證直接寫進資料庫（不顯示、不存檔）。第一次授權＝
//                   Email 通知上線：在那之前資料庫不排信（Q168 (6)）
//   mail-test       排一封測試信寄到 CSA_MAIL_TEST_TO，馬上執行一次並顯示結果（每年發起前做一次，Q168 (2)）
//   mail-status     授權狀態、最近 30 天的寄送件數、排程最近幾次的結果、用戶端密碼到期日
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorizeUrl, redeemCode } from '../../mailer/graph.ts'
import { cronKey } from '../../mailer/deps.ts'
import { MAIL_MODES } from '../../mailer/run.ts'

/** 會改動環境的步驟：和 deploy.mjs 的 FROM_MAIN_ONLY 一樣，只能從 main 執行（CLAUDE.md）。 */
export const MAIL_FROM_MAIN_ONLY = new Set(['mail', 'mail-authorize', 'mail-test'])
const CRON_JOB = 'csa-mail'
const CRON_SCHEDULE = '* * * * *'
/** 排程每分鐘記一列執行紀錄，pg_cron 自己不清：每天清掉 7 天前的，免得佔滿資料庫。 */
const CRON_LOG_JOB = 'csa-mail-log'

/**
 * ctx: { config, configFile, envName, projectRef, projectUrl, siteOrigin, withDb, supabase, fail, step }，都是 deploy.mjs 的。
 * 回傳各步驟，deploy.mjs 放進它的 steps。
 */
export function mailSteps(ctx) {
  const { config, configFile, projectRef, projectUrl, siteOrigin, withDb, supabase, fail, step } = ctx
  const functionUrl = `${projectUrl}/functions/v1/csa-mail`

  const app = () => {
    for (const key of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET']) if (!config[key]) fail(`${configFile} 的 ${key} 還沒填（Email 通知，Q168）`)
    return { tenantId: config.MS_TENANT_ID, clientId: config.MS_CLIENT_ID, clientSecret: config.MS_CLIENT_SECRET }
  }
  const mode = () => {
    // 設定檔沒寫時用 redirect（全部寄到測試信箱）；寄信程式收到的一定是明寫的值。
    const m = (config.CSA_MAIL_MODE || 'redirect').trim().toLowerCase()
    if (!MAIL_MODES.includes(m)) fail(`CSA_MAIL_MODE 只能是 ${MAIL_MODES.join('／')}，現在是 ${config.CSA_MAIL_MODE}`)
    if (m !== 'off' && !config.CSA_MAIL_TEST_TO) fail(`${configFile} 的 CSA_MAIL_TEST_TO（測試信箱）還沒填`)
    return m
  }

  function warnSecretExpiry() {
    const at = config.MS_CLIENT_SECRET_EXPIRES
    if (!at) return console.warn(`  ⚠ ${configFile} 沒有 MS_CLIENT_SECRET_EXPIRES（用戶端密碼的到期日），到期前不會提醒`)
    const days = Math.floor((Date.parse(`${at}T00:00:00+08:00`) - Date.now()) / 86_400_000)
    if (Number.isNaN(days)) return console.warn(`  ⚠ MS_CLIENT_SECRET_EXPIRES 要寫成 YYYY-MM-DD，現在是 ${at}`)
    if (days < 0) console.warn(`  ✗ 用戶端密碼已在 ${at} 到期：寄信會失敗。請在 Entra 新增密碼、更新 MS_CLIENT_SECRET 後重跑 mail`)
    else if (days <= 60) console.warn(`  ⚠ 用戶端密碼 ${at} 到期（還有 ${days} 天）：請在 Entra 新增密碼、更新 MS_CLIENT_SECRET 與到期日後重跑 mail`)
    else console.log(`  用戶端密碼 ${at} 到期（還有 ${days} 天）`)
  }

  async function invoke() {
    const key = await cronKey(config.CSA_JWT_SECRET)
    const r = await fetch(functionUrl, { method: 'POST', headers: { 'x-csa-mail-key': key, 'Content-Type': 'application/json' }, body: '{}' })
    return { status: r.status, body: await r.json().catch(() => null) }
  }

  function describe(report) {
    if (!report) return '沒有回應內容'
    const problem = {
      not_authorized: '還沒授權：請跑 mail-authorize',
      reauthorize: '授權失效：請重跑 mail-authorize',
      token_unavailable: 'Microsoft 暫時連不上，下次再試',
      oms_unavailable: 'OMS 暫時查不到 Email，下次再試',
      record_failed: '信已寄出但記不進資料庫，認領期過後可能重寄一次',
    }[report.problem] ?? report.problem
    return `模式 ${report.mode}、${report.authorized ? '已授權' : '未授權'}；寄出 ${report.sent}、不寄 ${report.skipped}、待重試 ${report.retry}、失敗 ${report.failed}、新排催辦 ${report.reminders}${problem ? `；${problem}` : ''}`
  }

  return {
    async mail() {
      step('Email 通知：寄信程式 csa-mail（Q168）')
      if (!config.MS_CLIENT_ID) {
        console.warn(`  ⚠ ${configFile} 沒有 MS_CLIENT_ID：Email 通知還沒設定，跳過（設定好再跑 mail）`)
        return
      }
      const m = mode()
      const { clientSecret } = app()
      warnSecretExpiry()
      const dir = mkdtempSync(join(tmpdir(), 'csa-mail-'))
      const secretsFile = join(dir, 'secrets.env')
      writeFileSync(secretsFile, [
        `MS_TENANT_ID=${config.MS_TENANT_ID}`,
        `MS_CLIENT_ID=${config.MS_CLIENT_ID}`,
        `MS_CLIENT_SECRET=${clientSecret}`,
        `CSA_MAIL_MODE=${m}`,
        `CSA_MAIL_TEST_TO=${config.CSA_MAIL_TEST_TO || ''}`,
        `CSA_SITE_URL=${siteOrigin}`,
      ].join('\n'))
      try {
        supabase(['secrets', 'set', '--project-ref', projectRef, '--env-file', secretsFile])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
      supabase(['functions', 'deploy', 'csa-mail', '--project-ref', projectRef, '--no-verify-jwt', '--use-api'])

      // 排程：資料庫每 1 分鐘 POST 一次。鑰匙由 CSA_JWT_SECRET 推出，只存在排程的指令裡（cron.job 只有 postgres 讀得到）。
      const key = await cronKey(config.CSA_JWT_SECRET)
      await withDb(async (c) => {
        await c.query('create extension if not exists pg_cron with schema pg_catalog')
        await c.query('create extension if not exists pg_net with schema extensions')
        const command = `select net.http_post(url := ${literal(functionUrl)}, headers := jsonb_build_object('Content-Type', 'application/json', 'x-csa-mail-key', ${literal(key)}), body := '{}'::jsonb, timeout_milliseconds := 120000)`
        await c.query('select cron.schedule($1, $2, $3)', [CRON_JOB, CRON_SCHEDULE, command])
        await c.query('select cron.schedule($1, $2, $3)', [CRON_LOG_JOB, '20 19 * * *', "delete from cron.job_run_details where start_time < now() - interval '7 days'"])
        // 「Email 通知」頁的到期提醒看這一格；設定檔沒寫或寫錯就清掉（warnSecretExpiry 已經說過了）。
        const at = config.MS_CLIENT_SECRET_EXPIRES ?? ''
        const expires = /^\d{4}-\d{2}-\d{2}$/.test(at) && !Number.isNaN(Date.parse(at)) ? at : null
        await c.query(
          'insert into public.mail_health (id, secret_expires_on) values (1, $1) on conflict (id) do update set secret_expires_on = excluded.secret_expires_on',
          [expires],
        )
      })
      console.log(`  排程 ${CRON_JOB}：${CRON_SCHEDULE}`)

      // 剛部署好的函式可能還是舊的或還沒拿到新 secrets：問到模式對了為止。
      let answer
      for (let attempt = 0; attempt < 15; attempt++) {
        answer = await invoke()
        if (answer.status === 200 && answer.body?.mode === m) break
        await new Promise((done) => setTimeout(done, 2000))
      }
      if (answer.status !== 200 || answer.body?.mode !== m) fail(`寄信程式回應不對：HTTP ${answer.status} ${JSON.stringify(answer.body)}`)
      console.log(`  寄信程式上線：${describe(answer.body)}`)
      if (m === 'live') console.log('  ⚠ 正式寄出：信會寄給簽核人本人（Email 取自 OMS）')
    },

    async 'mail-authorize'() {
      step('Email 通知：部門信箱授權（Q168 (2)）')
      const a = app()
      const redirectUri = config.MS_REDIRECT_URI || 'http://localhost'
      const port = Number(new URL(redirectUri).port || 80)
      const state = randomBytes(16).toString('hex')
      const url = authorizeUrl(a, redirectUri, state)

      const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { server.close(); reject(new Error('10 分鐘內沒有完成登入')) }, 10 * 60_000)
        const server = createServer(async (req, res) => {
          const q = new URL(req.url ?? '/', redirectUri).searchParams
          if (!q.has('code') && !q.has('error')) { res.writeHead(404).end(); return }
          const done = (ok, text) => {
            res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' })
            res.end(`<!doctype html><meta charset="utf-8"><p style="font:16px sans-serif">${text}</p>`)
            clearTimeout(timer)
            server.close()
          }
          try {
            if (q.get('state') !== state) throw new Error('state 不符，可能不是這次發出的登入')
            if (q.has('error')) throw new Error(`${q.get('error')}: ${q.get('error_description') ?? ''}`)
            const tokens = await redeemCode(a, q.get('code'), redirectUri)
            if (!tokens.refreshToken) throw new Error('Microsoft 沒有發長期通行證（offline_access 沒有同意？）')
            if (config.MS_SENDER && !tokens.accountNames.some((n) => n.toLowerCase() === config.MS_SENDER.toLowerCase())) {
              throw new Error(`登入的是 ${tokens.account ?? '（不明帳號）'}，不是部門信箱 ${config.MS_SENDER}；沒有儲存，請用部門帳號重來`)
            }
            await withDb((c) => c.query(
              `insert into public.mail_auth (id, refresh_token, account, authorized_at, refreshed_at, last_error, last_error_at)
               values (1, $1, $2, now(), now(), null, null)
               on conflict (id) do update set refresh_token = excluded.refresh_token, account = excluded.account,
                 authorized_at = now(), refreshed_at = now(), last_error = null, last_error_at = null`,
              [tokens.refreshToken, tokens.account],
            ))
            done(true, '授權完成，可以關閉這個分頁。')
            resolve(tokens.account)
          } catch (e) {
            done(false, `授權沒有完成：${String(e.message).replace(/[<>&]/g, '')}`)
            reject(e)
          }
        })
        server.on('error', (e) => { clearTimeout(timer); reject(new Error(`本機 ${port} 埠開不起來（${e.code}），可在設定檔改 MS_REDIRECT_URI 並在 Entra 登記同一個網址`)) })
        server.listen(port, () => {
          console.log('  請在開啟的瀏覽器用「部門帳號」登入並同意（不是個人帳號）。沒有自動開啟的話，手動開這個網址：')
          console.log(`  ${url}`)
          openBrowser(url)
        })
      }).catch((e) => fail(e.message))
      console.log(`  ✓ 已授權：${result ?? '（帳號不明）'}；長期通行證已寫進資料庫`)
      if (!config.MS_SENDER) console.warn(`  ⚠ ${configFile} 沒有 MS_SENDER：沒有核對登入的是不是部門信箱，請確認上面這個帳號`)
    },

    async 'mail-test'() {
      step('Email 通知：寄一封測試信')
      if (mode() === 'off') fail('CSA_MAIL_MODE 是 off：寄信程式不寄任何信，先改成 redirect 或 live 並重跑 mail')
      const id = await withDb(async (c) => (await c.query(
        `insert into public.mail_outbox (kind, recipient_emp_id) values ('test', 'TEST') returning id`,
      )).rows[0].id)
      const answer = await invoke()
      if (answer.status !== 200) fail(`寄信程式回應不對：HTTP ${answer.status} ${JSON.stringify(answer.body)}`)
      console.log(`  ${describe(answer.body)}`)
      const row = await withDb(async (c) => (await c.query('select status, last_error from public.mail_outbox where id = $1', [id])).rows[0])
      if (row.status === 'sent') console.log(`  ✓ 測試信已送出給 ${config.CSA_MAIL_TEST_TO}（郵件伺服器收下；請到信箱確認有收到）`)
      else console.warn(`  ✗ 測試信沒有寄出：${row.status}${row.last_error ? `（${row.last_error}）` : ''}；它會留在待寄，修好後下一次排程補寄`)
    },

    async 'mail-status'() {
      step('Email 通知：狀態')
      warnSecretExpiry()
      await withDb(async (c) => {
        const auth = (await c.query('select account, authorized_at, refreshed_at, last_error, last_error_at from public.mail_auth')).rows[0]
        if (!auth) console.log('  授權：還沒授權（mail-authorize）')
        else {
          console.log(`  授權：${auth.account ?? '（帳號不明）'}，${fmt(auth.authorized_at)} 授權，通行證最後更新 ${fmt(auth.refreshed_at)}`)
          if (auth.last_error) console.warn(`  ✗ 最近一次失敗 ${fmt(auth.last_error_at)}：${auth.last_error}`)
        }
        const health = (await c.query('select ran_at, problem from public.mail_health')).rows[0]
        console.log(`  寄信程式：${health?.ran_at ? `最後執行 ${fmt(health.ran_at)}${health.problem ? `（${health.problem}）` : ''}` : '還沒有執行紀錄'}`)
        const off = (await c.query('select changed_at from public.mail_switch where not enabled')).rows[0]
        if (off) console.log(`  自動寄信：網站上已關閉（${fmt(off.changed_at)}），通知信都不寄`)
        const counts = (await c.query(
          `select kind, status, count(*)::int as n from public.mail_outbox where created_at > now() - interval '30 days' group by 1, 2 order by 1, 2`,
        )).rows
        console.log(`  最近 30 天：${counts.length ? counts.map((r) => `${r.kind}/${r.status} ${r.n}`).join('、') : '沒有信'}`)
        const runs = await c.query(
          `select d.status, d.start_time, d.return_message from cron.job_run_details d join cron.job j on j.jobid = d.jobid
           where j.jobname = $1 order by d.start_time desc limit 3`, [CRON_JOB],
        ).catch(() => null)
        if (!runs) console.log('  排程：還沒設定（mail）')
        else console.log(`  排程最近：${runs.rows.map((r) => `${fmt(r.start_time)} ${r.status}`).join('、') || '還沒執行過'}`)
      })
    },
  }
}

const literal = (s) => `'${String(s).replace(/'/g, "''")}'`
const fmt = (t) => (t ? new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) : '—')

function openBrowser(url) {
  // rundll32 直接交給預設瀏覽器，網址裡的 & 不會被 cmd 拆開。
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
