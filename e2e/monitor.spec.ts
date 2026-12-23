import { expect, test, type Page } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 系統監控's 使用紀錄 tab (Q163, Q178) against made-up /rest/v1 answers: the numbers, the charts' day, the errors, the
// suspicious activity, the sign-ins, and the one alert above the tabs. What the database records and counts, and who
// may read it, is its own job (tests/db/usage_log.rls.test.ts); what the browser sends is src/usage/tracker.test.ts.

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

async function mockApi(page: Page, alerts: object, health: object = HEALTHY) {
  const asked: string[] = []
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'system_maintainer', viewer_plant_ids: [] }] })
    if (path.endsWith('/rpc/mail_switch_state')) return route.fulfill({ json: [{ enabled: false, changed_by_emp_id: null, changed_by_name: null, changed_at: null }] })
    if (path.endsWith('/rpc/mail_health_state')) return route.fulfill({ json: [health] })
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

test('使用紀錄: the numbers, the errors, the suspicious activity and the sign-ins', async ({ page }) => {
  await mockApi(page, { critical: 0, error_surge: false, errors_last_hour: 0 })
  await page.goto('/')
  await expect(page.getByTestId('nav-monitor-off')).toHaveText('寄信已關閉')
  await page.getByTestId('nav-monitor').click()
  await expect(page).toHaveURL(/\/admin\/monitor$/)
  await expect(page.getByTestId('usage-alert')).toHaveCount(0)
  await expect(page.getByTestId('monitor-tab-mail-flag')).toHaveText('已關閉')

  await expect(page.getByTestId('usage-tile-online-value')).toHaveText('4')
  await expect(page.getByTestId('usage-tile-users-value')).toHaveText('12')
  await expect(page.getByTestId('usage-tile-users')).toContainText('昨天 7 人')
  await expect(page.getByTestId('usage-tile-peak')).toContainText('10:35')
  await expect(page.getByTestId('usage-tile-errors')).toContainText('2 種，影響 2 人')
  await expect(page.getByTestId('usage-tile-loginFailed')).toContainText('其中 12 次來自同一個 IP')

  const pages = page.getByTestId('usage-pages').locator('tbody tr.ant-table-row')
  await expect(pages.nth(0)).toContainText('自評表（作答／簽核）')
  await expect(pages.nth(2)).toContainText('/admin/old-page')

  await expect(page.getByTestId('usage-errors-summary')).toHaveText('今天 2 種、共 5 次，影響 2 人')
  const errors = page.getByTestId('usage-errors-table').locator('tbody tr.ant-table-row')
  await expect(errors.nth(0)).toContainText('資料庫拒絕')
  await expect(errors.nth(1)).toContainText('載入失敗')
  await errors.nth(0).click()
  await expect(page.getByTestId('usage-errors-table')).toContainText('測試二（ZZ0002）')
  await expect(page.getByTestId('usage-errors-table')).toContainText('還有 3 次')

  const suspicious = page.getByTestId('usage-suspicious').locator('tbody tr.ant-table-row')
  await expect(suspicious.nth(0)).toContainText('嚴重')
  await expect(suspicious.nth(0)).toContainText('當天共 12 次，其中有 3 個不同的工號')
  await expect(suspicious.nth(1)).toContainText('非上班時段登入')

  const logins = page.getByTestId('usage-logins-table').locator('tbody tr.ant-table-row')
  await expect(logins).toHaveCount(4)
  await expect(logins.nth(0)).toContainText('不在放行名單')
  await expect(logins.nth(1)).toContainText('（不明）')
  // The deploy command's own check (Q194) is marked as such, and is not a failed sign-in.
  await expect(logins.nth(2)).toContainText('部署測試')
  await expect(logins.nth(2)).not.toContainText('失敗')
  await expect(logins.nth(2)).not.toContainText('（不明）')
  await page.getByTestId('usage-logins-failed').click()
  await expect(logins).toHaveCount(2)
})

test('同時在線: today by default, another day from the bars or the arrows', async ({ page }) => {
  const asked = await mockApi(page, { critical: 0, error_surge: false, errors_last_hour: 0 })
  await page.goto('/admin/monitor')
  await expect(page.getByTestId('usage-day')).toHaveText('12-14（今天）')
  await expect(page.getByTestId('usage-curve-says')).toHaveText('尖峰 9 人 10:35')
  await expect(page.getByTestId('usage-day-next')).toBeDisabled()

  await page.getByTestId('usage-day-prev').click()
  await expect(page.getByTestId('usage-day')).toHaveText('12-13（日）')
  await expect(page.getByTestId('usage-curve-says')).toHaveText('這一天 07:00–19:00 沒有人使用')
  await page.locator('[data-testid="usage-day-bar"][data-day="2026-12-10"]').click()
  await expect(page.getByTestId('usage-day')).toHaveText('12-10（四）')
  expect(asked).toEqual([TODAY, '2026-12-13', '2026-12-10'])
})

test('one alert above the tabs: the 可疑活動 before a failed mail, and each tab says its own', async ({ page }) => {
  await mockApi(page, { critical: 1, error_surge: true, errors_last_hour: 40 }, { ...HEALTHY, failed: 2 })
  await page.goto('/admin/monitor?tab=mail')
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('可疑活動')
  await expect(page.getByTestId('usage-alert')).toContainText('最近 24 小時有 1 個 IP')
  await expect(page.getByTestId('mail-alert')).toHaveCount(0)
  await expect(page.getByTestId('monitor-tab-usage-flag')).toHaveText('1 件嚴重')
  await expect(page.getByTestId('monitor-tab-mail-flag')).toHaveText('2 封失敗')
  await expect(page.getByTestId('mail-switch')).toBeVisible()

  await page.getByTestId('usage-alert-show').click()
  await expect(page).toHaveURL(/\/admin\/monitor$/)
  await expect(page.getByTestId('usage-suspicious')).toBeVisible()
})

test('the mails come first when the 部門信箱 cannot send; a surge of errors alone is said too', async ({ page }) => {
  await mockApi(page, { critical: 1, error_surge: false, errors_last_hour: 0 }, { ...HEALTHY, auth_ok: false, auth_failed_at: new Date().toISOString() })
  await page.goto('/admin/monitor')
  await expect(page.getByTestId('mail-alert')).toHaveAttribute('data-kind', 'auth')
  await expect(page.getByTestId('usage-alert')).toHaveCount(0)
  await expect(page.getByTestId('nav-monitor-flag')).toHaveText('異常')
})
