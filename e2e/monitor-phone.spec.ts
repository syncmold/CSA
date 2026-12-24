import { expect, test, type Page } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 系統監控 on a phone (mockups 24 and 25; 使用者 2026-12-17「全部都按照 mockup 做」) against made-up /rest/v1 answers: the
// numbers as tiles, the days as bars, the lists in sheets, and the Email 通知 as rows with the 寄送紀錄 under them. The
// desktop's page is e2e/monitor.spec.ts and e2e/mail-monitor.spec.ts; what 重寄 and the switch write is theirs and
// e2e/mail-switch.spec.ts's, so this one only looks at them.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const TODAY = '2026-12-14'
const day = (back: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - back)
  return d.toISOString().slice(0, 10)
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

const OVERVIEW = {
  now: `${TODAY}T03:20:00Z`,
  today: TODAY,
  online_now: 4,
  peak_today: { n: 9, at: `${TODAY}T02:35:00Z` },
  daily: Array.from({ length: 30 }, (_, i) => ({ day: day(29 - i), users: i === 29 ? 12 : i === 28 ? 7 : 3, errors: i === 29 ? 5 : 0 })),
  pages: [
    { page: '/assessments/:id', views: 80, users: 10, errors: 4 },
    { page: '/', views: 40, users: 12, errors: 0 },
    { page: '/records', views: 30, users: 9, errors: 0 },
    { page: '/admin/tracking', views: 20, users: 3, errors: 0 },
    { page: '/admin/access', views: 10, users: 2, errors: 0 },
    { page: '/admin/launch', views: 5, users: 1, errors: 0 },
    { page: '/admin/old-page', views: 1, users: 1, errors: 0 },
  ],
  error_people_today: 2,
  errors_today: [
    {
      code: '42501', message: 'rpc/sign_step: 這一關不是你的', page: '/assessments/:id', n: 4, people: 2, last_at: `${TODAY}T03:10:00Z`, app_version: 'abcdef1234',
      instances: [{ at: `${TODAY}T03:10:00Z`, emp_id: 'ZZ0002', name: '測試二', user_agent: UA }],
    },
    { code: 'chunk', message: 'Failed to fetch dynamically imported module', page: '/records', n: 1, people: 1, last_at: `${TODAY}T01:00:00Z`, app_version: 'abcdef1234', instances: [] },
  ],
  login_failed_today: 14,
  login_failed_top_ip: 12,
  logins_total_today: 4,
  logins_today: [
    { at: `${TODAY}T03:00:00Z`, emp_id: 'ZZ0003', name: '測試三', ok: false, reason: 'not_authorized', renewal: false, ip: '203.0.113.9', user_agent: UA },
    { at: `${TODAY}T02:00:00Z`, emp_id: null, name: null, ok: false, reason: 'oms_token_invalid', renewal: true, ip: '203.0.113.9', user_agent: UA },
    { at: `${TODAY}T01:30:00Z`, emp_id: null, name: null, ok: false, reason: 'deploy_probe', renewal: false, ip: '10.1.2.3', user_agent: 'node' },
    { at: `${TODAY}T01:00:00Z`, emp_id: 'ZZ0001', name: '測試一', ok: true, reason: null, renewal: false, ip: '10.1.2.3', user_agent: UA },
  ],
  suspicious: [
    { level: 'critical', rule: 'ip_failures', ip: '203.0.113.9', emp_id: null, name: null, n: 12, people: 3, first_at: `${TODAY}T02:00:00Z`, last_at: `${TODAY}T02:08:00Z` },
    { level: 'info', rule: 'night', ip: '10.1.2.3', emp_id: 'ZZ0001', name: '測試一', n: 1, people: 1, first_at: `${day(1)}T15:30:00Z`, last_at: `${day(1)}T15:30:00Z` },
  ],
}
const HEALTHY = {
  launched: true, auth_ok: true, auth_failed_at: null, ran_at: new Date().toISOString(), stalled: false, secret_expires_on: '2028-12-09', secret_days_left: 730,
  failed: 0, pending: 0,
}
const mail = (id: string, over: object = {}) => ({
  id, at: `2026-12-10T07:${10 + Number(id)}:00Z`, kind: 'turn', flow: 'assessment', recipient_emp_id: `ZZ000${id}`, recipient_name: `測試${id}`, year: 2026, factory_code: 'SY',
  plant_name: '台北總公司', all_plants: false, template_code: 'EPD_A00', template_name: '研發循環', version_no: null, step_name: '部門主管－研發單位', status: 'sent',
  reason: null, can_resend: false, ...over,
})
// Newest first, as the database gives them: the failed one is in the middle.
const LOG = [
  mail('7'),
  mail('6', { kind: 'returned' }),
  mail('5', { kind: 'reminder', status: 'failed', reason: 'no_email', can_resend: true, factory_code: 'FQ', plant_name: '福清富群' }),
  mail('4', { kind: 'turn', flow: 'summary', template_code: null, template_name: null, step_name: null, all_plants: true, factory_code: null, plant_name: null, status: 'pending' }),
  mail('3', { kind: 'deadline', status: 'skipped', reason: 'switched_off' }),
  mail('1', { kind: 'test', flow: 'test', recipient_emp_id: 'TEST', recipient_name: null, year: null, factory_code: null, plant_name: null, template_code: null, template_name: null, step_name: null }),
]

async function mockApi(page: Page, alerts: object, health: object = HEALTHY) {
  const asked: string[] = []
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'system_maintainer', viewer_plant_ids: [] }] })
    if (path.endsWith('/rpc/mail_switch_state')) return route.fulfill({ json: [{ enabled: true, changed_by_emp_id: 'ZZ0001', changed_by_name: '測試維護', changed_at: '2026-12-10T02:00:00Z' }] })
    if (path.endsWith('/rpc/mail_health_state')) return route.fulfill({ json: [health] })
    if (path.endsWith('/rpc/mail_log')) return route.fulfill({ json: LOG })
    if (path.endsWith('/rpc/usage_alerts')) return route.fulfill({ json: [alerts] })
    if (path.endsWith('/rpc/usage_overview')) return route.fulfill({ json: OVERVIEW })
    if (path.endsWith('/rpc/usage_concurrency')) {
      const { p_day } = route.request().postDataJSON() as { p_day: string }
      asked.push(p_day)
      return route.fulfill({ json: p_day === TODAY ? [{ at: `${TODAY}T02:35:00Z`, n: 9 }, { at: `${TODAY}T02:40:00Z`, n: 6 }] : [] })
    }
    return route.fulfill({ json: [] })
  })
  return asked
}
const QUIET = { critical: 0, error_surge: false, errors_last_hour: 0 }

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('使用紀錄: four tiles, the days as bars with the day picked, the pages as bars, and no table', async ({ page }) => {
  const asked = await mockApi(page, QUIET)
  await page.goto('/admin/monitor')
  await expect(page.getByTestId('phone-title')).toHaveText('系統監控')
  await expect(page.getByTestId('usage-updated')).toHaveText(/^資料更新到 \d\d:20$/)
  await expect(page.getByTestId('usage-tile-online-value')).toHaveText('4')
  await expect(page.getByTestId('usage-tile-users-value')).toHaveText('12')
  await expect(page.getByTestId('usage-tile-users')).toContainText('昨天 7 人')
  await expect(page.getByTestId('usage-tile-peak')).toContainText('10:35')
  await expect(page.getByTestId('usage-tile-loginFailed-value')).toHaveText('14')
  await expect(page.getByTestId('usage-tile-errors')).toHaveText('今天錯誤 5 次')

  // Today by default; another day from the arrows or by tapping its bar.
  await expect(page.getByTestId('usage-day-bar')).toHaveCount(30)
  await expect(page.getByTestId('usage-day-users')).toHaveText('12-14　12 人')
  await expect(page.getByTestId('usage-day')).toHaveText('12-14（今天）')
  await expect(page.getByTestId('usage-curve-says')).toHaveText('尖峰 9 人 10:35')
  await expect(page.getByTestId('usage-day-next')).toBeDisabled()
  await page.getByTestId('usage-day-prev').click()
  await expect(page.getByTestId('usage-day')).toHaveText('12-13（日）')
  await expect(page.getByTestId('usage-day-users')).toHaveText('12-13　7 人')
  await expect(page.getByTestId('usage-curve-says')).toHaveText('這一天 07:00–19:00 沒有人使用')
  await page.locator('[data-testid="usage-day-bar"][data-day="2026-12-10"]').click()
  await expect(page.getByTestId('usage-day')).toHaveText('12-10（四）')
  expect(asked).toEqual([TODAY, '2026-12-13', '2026-12-10'])

  // 最常用的頁面: the first five, the rest on 看全部.
  const pages = page.getByTestId('usage-page')
  await expect(pages).toHaveCount(5)
  await expect(pages.nth(0)).toContainText('自評表（作答／簽核）')
  await expect(pages.nth(0)).toContainText('80 次・10 人・錯誤 4 次')
  await page.getByTestId('usage-pages-all').click()
  await expect(pages).toHaveCount(7)
  await expect(pages.nth(6)).toContainText('/admin/old-page')

  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)
})

test('使用紀錄: 錯誤, 可疑活動 and 登入紀錄 are a row each that opens its list in a sheet', async ({ page }) => {
  await mockApi(page, QUIET)
  await page.goto('/admin/monitor')
  await expect(page.getByTestId('usage-errors-summary')).toHaveText('今天 2 種、共 5 次，影響 2 人')
  // Each row is as tall as a fingertip.
  expect((await page.getByTestId('usage-errors-row').boundingBox())!.height).toBeGreaterThanOrEqual(44)

  await page.getByTestId('usage-errors-row').click()
  const errors = page.getByTestId('usage-error')
  await expect(errors).toHaveCount(2)
  await expect(errors.nth(0)).toContainText('資料庫拒絕')
  await expect(errors.nth(0)).toContainText('4 次・2 人')
  await expect(errors.nth(1)).toContainText('載入失敗')
  await errors.nth(0).getByRole('button', { name: '展開每一次' }).click()
  await expect(errors.nth(0)).toContainText('測試二（ZZ0002）')
  await expect(errors.nth(0)).toContainText('還有 3 次')
  await page.getByTestId('usage-errors').getByRole('button', { name: '關閉' }).click()

  await expect(page.getByTestId('usage-suspicious-row')).toContainText('最近 7 天 2 件')
  await expect(page.getByTestId('usage-suspicious-row')).toContainText('1 件嚴重')
  await page.getByTestId('usage-suspicious-row').click()
  const suspicious = page.getByTestId('usage-suspicious-item')
  await expect(suspicious).toHaveCount(2)
  await expect(suspicious.nth(0)).toContainText('嚴重')
  await expect(suspicious.nth(0)).toContainText('當天共 12 次，其中有 3 個不同的工號')
  await expect(suspicious.nth(1)).toContainText('非上班時段登入')
  await page.getByTestId('usage-suspicious').getByRole('button', { name: '關閉' }).click()

  await expect(page.getByTestId('usage-logins-row')).toContainText('今天 4 次・失敗 14 次（其中 12 次來自同一個 IP）')
  await page.getByTestId('usage-logins-row').click()
  const logins = page.getByTestId('usage-login')
  await expect(logins).toHaveCount(4)
  await expect(logins.nth(0)).toContainText('不在放行名單')
  await expect(logins.nth(1)).toContainText('（不明）')
  await expect(logins.nth(2)).toContainText('部署測試')
  await expect(logins.nth(2)).not.toContainText('失敗')
  await page.getByTestId('usage-logins-failed').click()
  await expect(logins).toHaveCount(2)
  await expect(page.getByTestId('usage-logins-count')).toHaveText('顯示 2 筆，今天共 4 筆')
  await noSidewaysScroll(page)
  await page.getByTestId('usage-logins').getByRole('button', { name: '關閉' }).click()

  await page.getByTestId('usage-limits-row').click()
  await expect(page.getByTestId('usage-limits')).toContainText('猜密碼')
})

test('the alert sits under the tabs, each tab says its own state, and 查看 opens the list it is about', async ({ page }) => {
  await mockApi(page, { critical: 1, error_surge: true, errors_last_hour: 40 }, { ...HEALTHY, failed: 1 })
  await page.goto('/admin/monitor?tab=mail')
  await expect(page.getByTestId('usage-alert')).toContainText('最近 24 小時有 1 個 IP')
  await expect(page.getByTestId('monitor-tab-usage-flag')).toHaveText('1 件嚴重')
  await expect(page.getByTestId('monitor-tab-mail-flag')).toHaveText('1 封失敗')
  await expect(page.getByTestId('mail-status')).toBeVisible()
  await noSidewaysScroll(page)

  await page.getByTestId('usage-alert-show').click()
  await expect(page).toHaveURL(/\/admin\/monitor$/)
  await expect(page.getByTestId('usage-suspicious-item')).toHaveCount(2)
})

test('Email 通知: four rows say whether the mails go out, and the 寄送紀錄 puts the failed one first with 重寄', async ({ page }) => {
  await mockApi(page, QUIET, { ...HEALTHY, failed: 1 })
  await page.goto('/admin/monitor')
  await page.getByTestId('monitor-tab-mail').click()
  await expect(page).toHaveURL(/\/admin\/monitor\?tab=mail$/)

  await expect(page.getByTestId('mail-switch')).toBeChecked()
  await expect(page.getByTestId('mail-switch-says')).toHaveText('輪到處理、退回、催辦、截止日提醒')
  await expect(page.getByTestId('mail-switch-changed')).toContainText('測試維護（ZZ0001）')
  await expect(page.getByTestId('mail-job')).toHaveText('正常')
  await expect(page.getByTestId('mail-job-says')).toContainText('每 1 分鐘檢查一次，上次')
  await expect(page.getByTestId('mail-auth')).toHaveText('有效')
  await expect(page.getByTestId('mail-secret')).toHaveText('授權密碼 2028-12-09 到期，前 60 天提醒')
  await expect(page.getByTestId('mail-alert')).toContainText('有 1 封信寄失敗')

  // The counts are the filter; under 全部 the failed mail comes first, and it alone can be sent again.
  await expect(page.getByTestId('mail-tab-all')).toHaveText('全部6')
  await expect(page.getByTestId('mail-tab-failed')).toHaveText('失敗1')
  const rows = page.getByTestId('mail-row')
  await expect(rows).toHaveCount(6)
  await expect(rows.nth(0)).toHaveAttribute('data-status', 'failed')
  await expect(rows.nth(0)).toContainText('催辦・2026 FQ 福清富群・EPD_A00 研發循環')
  await expect(rows.nth(0)).toContainText('測試5 ZZ0005')
  await expect(rows.nth(0)).toContainText('OMS 查不到 Email')
  await expect(rows.nth(0).getByTestId('mail-resend')).toBeEnabled()
  await expect(page.getByTestId('mail-resend')).toHaveCount(1)
  await expect(rows.nth(1)).toContainText('輪到處理・2026 SY 台北總公司・EPD_A00 研發循環')
  await expect(rows.nth(1)).toContainText('關卡：部門主管－研發單位')
  await expect(rows.nth(5)).toContainText('測試信箱')
  await expect(page.getByTestId('mail-log-count')).toHaveText('共 6 筆')

  await page.getByTestId('mail-tab-skipped').click()
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('自動寄信關閉中')
  await page.getByTestId('mail-only-failed').click()
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toHaveAttribute('data-status', 'failed')
  await page.getByTestId('mail-tab-all').click()
  await page.getByTestId('mail-search').fill('福清')
  await expect(rows).toHaveCount(1)
  await expect(page.getByTestId('mail-tab-all')).toHaveText('全部1')

  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)

  // 寄信時機 opens everything that sends a mail.
  await page.getByTestId('mail-events-more').click()
  const list = page.getByTestId('mail-events-list')
  await expect(list).toContainText('那一關的截止日（廠區或稽核）前 5 天還沒處理')
  await expect(list).toContainText('寄給：每一位稽核主管')
  await expect(list).toContainText('不寄信的事：指派簽核人')
})
