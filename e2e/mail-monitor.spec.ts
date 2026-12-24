import { expect, test, type Page } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 系統監控's Email 通知 tab (Q176, Q178; the old address /admin/mail opens it) against made-up /rest/v1 answers: the status cells, the warning above them and in the
// menu, the 寄送紀錄's filters and 重寄. What the database counts as stalled, failed or resendable, and who may see
// any of it, is its own job (tests/db/mail_notifications.rls.test.ts).

const HEALTHY = {
  launched: true, auth_ok: true, auth_failed_at: null, ran_at: new Date().toISOString(), stalled: false, secret_expires_on: '2028-12-09', secret_days_left: 730,
  failed: 0, pending: 0,
}
type Health = typeof HEALTHY | (Omit<typeof HEALTHY, 'auth_failed_at' | 'ran_at'> & { auth_failed_at: string | null; ran_at: string | null })

const mail = (id: string, over: object = {}) => ({
  id, at: `2026-12-10T07:${10 + Number(id)}:00Z`, kind: 'turn', flow: 'assessment', recipient_emp_id: `ZZ000${id}`, recipient_name: `測試${id}`, year: 2026, factory_code: 'SY',
  plant_name: '台北總公司', all_plants: false, template_code: 'EPD_A00', template_name: '研發循環', version_no: null, step_name: '部門主管－研發單位', status: 'sent',
  reason: null, can_resend: false, ...over,
})

const LOG = [
  mail('7', { status: 'failed', reason: 'no_email', can_resend: true, factory_code: 'FQ', plant_name: '福清富群' }),
  mail('6', { kind: 'returned', status: 'failed', reason: 'rejected', can_resend: true }),
  mail('5', { kind: 'turn', flow: 'summary', template_code: null, template_name: null, step_name: null, all_plants: true, factory_code: null, plant_name: null, status: 'pending' }),
  mail('4', { kind: 'returned', flow: 'template', year: null, factory_code: null, plant_name: null, step_name: null, version_no: 2 }),
  mail('3', { kind: 'reminder', status: 'skipped', reason: 'handled' }),
  mail('2', { kind: 'deadline', status: 'skipped', reason: 'switched_off' }),
  mail('1', { kind: 'test', flow: 'test', recipient_emp_id: 'TEST', recipient_name: null, year: null, factory_code: null, plant_name: null, template_code: null, template_name: null, step_name: null }),
]

/** A database with these mails and this health; returns the ids 重寄 was asked for and the periods the log was asked for. */
async function mockApi(page: Page, health: Health, log: object[] = LOG) {
  const calls = { resent: [] as string[], days: [] as (number | null)[] }
  let rows = log as { id: string; status: string; reason: string | null; can_resend: boolean }[]
  let state = { ...health }
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'system_maintainer', viewer_plant_ids: [] }] })
    if (path.endsWith('/rpc/mail_switch_state')) return route.fulfill({ json: [{ enabled: true, changed_by_emp_id: null, changed_by_name: null, changed_at: null }] })
    if (path.endsWith('/rpc/mail_health_state')) return route.fulfill({ json: [state] })
    if (path.endsWith('/rpc/mail_log')) {
      calls.days.push((route.request().postDataJSON() as { p_days: number | null }).p_days)
      return route.fulfill({ json: rows })
    }
    if (path.endsWith('/rpc/mail_resend')) {
      const { p_id } = route.request().postDataJSON() as { p_id: string }
      calls.resent.push(p_id)
      rows = rows.map((r) => (r.id === p_id ? { ...r, status: 'pending', reason: null, can_resend: false } : r))
      state = { ...state, failed: state.failed - 1 }
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fulfill({ json: [] })
  })
  return calls
}

test('all well: three green states, no warning, and the log of every kind of mail', async ({ page }) => {
  await mockApi(page, HEALTHY, LOG.map((r) => ({ ...r, ...(r.status === 'failed' ? { status: 'sent', reason: null, can_resend: false } : {}) })))
  await page.goto('/admin/mail')
  await expect(page.getByTestId('mail-switch')).toBeChecked()
  await expect(page.getByTestId('mail-job')).toHaveText('正常')
  await expect(page.getByTestId('mail-job-says')).toContainText('每 1 分鐘檢查一次，上次')
  await expect(page.getByTestId('mail-auth')).toHaveText('有效')
  await expect(page.getByTestId('mail-secret')).toHaveText('授權密碼 2028-12-09 到期，前 60 天提醒')
  await expect(page.getByTestId('mail-alert')).toHaveCount(0)
  await expect(page.getByTestId('nav-monitor-flag')).toHaveCount(0)

  const rows = page.getByTestId('mail-log-table').locator('tbody tr.ant-table-row')
  await expect(rows).toHaveCount(7)
  await expect(rows.nth(0)).toContainText('2026 FQ 福清富群・EPD_A00 研發循環')
  await expect(rows.nth(0)).toContainText('測試7 ZZ0007')
  await expect(rows.nth(2)).toContainText('2026 全廠區・自評彙整')
  await expect(rows.nth(3)).toContainText('自評範本 EPD_A00 研發循環・第 2 版')
  await expect(rows.nth(4)).toContainText('寄出前對方已處理完')
  await expect(rows.nth(5)).toContainText('截止日提醒')
  await expect(rows.nth(6)).toContainText('測試信箱')
  await expect(page.getByTestId('mail-resend')).toHaveCount(0)
  await expect(page.getByTestId('mail-log-count')).toHaveText('共 7 筆')
})

test('failed mails: the warning and the menu count them, 只看失敗的 shows them, 重寄 puts one back', async ({ page }) => {
  const calls = await mockApi(page, { ...HEALTHY, failed: 2 })
  await page.goto('/')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('2 封失敗')
  await page.getByTestId('nav-monitor').click()
  await page.getByTestId('monitor-tab-mail').click()
  await expect(page.getByTestId('mail-alert')).toContainText('有 2 封信寄失敗')
  await expect(page.getByTestId('mail-tab-failed')).toHaveText('失敗2')

  await page.getByTestId('mail-only-failed').click()
  const rows = page.getByTestId('mail-log-table').locator('tbody tr.ant-table-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('OMS 查不到 Email')
  await expect(rows.nth(1)).toContainText('郵件伺服器拒收')

  await rows.nth(0).getByTestId('mail-resend').click()
  await expect(page.getByText('已重新排入，1 分鐘內寄出')).toBeVisible()
  expect(calls.resent).toEqual(['7'])
  await expect(rows).toHaveCount(1)
  await expect(page.getByTestId('mail-alert')).toContainText('有 1 封信寄失敗')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('1 封失敗')
})

test('the filters: 種類, 搜尋 and 期間 narrow the list, and the tabs count within them', async ({ page }) => {
  const calls = await mockApi(page, { ...HEALTHY, failed: 2 })
  await page.goto('/admin/mail')
  const rows = page.getByTestId('mail-log-table').locator('tbody tr.ant-table-row')
  await expect(rows).toHaveCount(7)
  expect(calls.days).toEqual([30])

  await page.getByTestId('mail-search').fill('福清')
  await expect(rows).toHaveCount(1)
  await expect(page.getByTestId('mail-tab-all')).toHaveText('全部1')
  await page.getByTestId('mail-search').fill('')

  await page.getByTestId('mail-kind').click()
  await page.getByTitle('退回', { exact: true }).click()
  await expect(rows).toHaveCount(2)
  await expect(page.getByTestId('mail-tab-failed')).toHaveText('失敗1')
  await page.getByTestId('mail-tab-sent').click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('自評範本 EPD_A00 研發循環・第 2 版')

  await page.getByTestId('mail-days').click()
  await page.getByTitle('全部期間', { exact: true }).click()
  await expect.poll(() => calls.days).toEqual([30, null])
})

test('nothing goes out: 授權失效 and 寄信程式停擺 say so in red, with how many wait', async ({ page }) => {
  await mockApi(page, { ...HEALTHY, auth_ok: false, auth_failed_at: '2026-12-10T07:28:00Z', pending: 3 })
  await page.goto('/admin/mail')
  await expect(page.getByTestId('mail-auth')).toHaveText('失效')
  await expect(page.getByTestId('mail-auth-says')).toContainText('起無法使用部門信箱寄信')
  await expect(page.getByTestId('mail-alert')).toHaveAttribute('data-kind', 'auth')
  await expect(page.getByTestId('mail-alert')).toContainText('部門信箱授權失效，寄信已暫停。有 3 封待寄。')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('異常')
})

test('the mailer stopped, or the secret is about to expire', async ({ page }) => {
  await mockApi(page, { ...HEALTHY, stalled: true, ran_at: new Date(Date.now() - 25 * 60_000).toISOString(), secret_days_left: 21, secret_expires_on: '2026-12-31' })
  await page.goto('/admin/mail')
  await expect(page.getByTestId('mail-job')).toHaveText('停擺')
  await expect(page.getByTestId('mail-job-says')).toContainText('已 25 分鐘沒有執行')
  await expect(page.getByTestId('mail-alert')).toContainText('寄信程式停擺，寄信已暫停。請聯絡開發人員')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('異常')
})

test('the secret about to expire is an orange reminder', async ({ page }) => {
  await mockApi(page, { ...HEALTHY, secret_days_left: 21, secret_expires_on: '2026-12-31' })
  await page.goto('/admin/mail')
  await expect(page.getByTestId('mail-alert')).toHaveAttribute('data-kind', 'secret')
  await expect(page.getByTestId('mail-alert')).toContainText('授權密碼剩 21 天到期。')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('密碼到期')
  await expect(page.getByTestId('mail-job')).toHaveText('正常')
})

test('寄信時機: a fourth cell beside the status, and 說明 lists everything that sends a mail', async ({ page }) => {
  await mockApi(page, HEALTHY)
  await page.goto('/admin/mail')
  await expect(page.getByTestId('mail-events')).toContainText('寄信時機')
  await expect(page.getByTestId('mail-events')).toContainText('輪到處理、被退回、催辦、截止日提醒')
  await page.getByTestId('mail-events-more').click()
  const list = page.getByRole('dialog', { name: '寄信時機' })
  const rows = list.locator('tbody tr.ant-table-row')
  await expect(rows).toHaveCount(10)
  await expect(rows.nth(0)).toContainText('自評表')
  await expect(rows.nth(3)).toContainText('那一關的截止日（廠區或稽核）前 5 天還沒處理')
  await expect(rows.nth(4)).toContainText('董事長')
  await expect(rows.nth(7)).toContainText('每一位稽核主管')
  await expect(list).toContainText('不寄信的事：指派簽核人')
})
