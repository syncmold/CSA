import { expect, test, type Page, type Route } from '@playwright/test'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 首頁 and the menu on a phone (mockups 02, 03, 12; 使用者 2026-12-17「全部都按照 mockup 做」): what to do today as
// cards, the rest as rows, 各廠填單進度 for whoever sees 進度追蹤, and a menu in three groups with the account at its foot.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const sheet = (n: number, over: Record<string, unknown>) => ({
  assessment_id: `a-${n}`, year: 2026, due_date: '2026-11-30', template_code: `KH-0${n}`, template_name: `循環${n}`, factory_code: 'KH', plant_name: '東莞冠皇',
  status: 'in_progress', current_step_position: 1, current_step_name: '自行檢查人員', stage: 'filling', due_in_days: 5,
  my_part: 'fill', my_answered: 3, my_question_count: 7, my_started: true, can_open: true, ...over,
})
const MINE = [
  // 台北稽核退回過的表看稽核截止日，標題列最近的那一個（Q195）。
  sheet(1, { due_date: '2026-12-31' }),
  sheet(2, { my_part: 'sign', due_in_days: -2, stage: 'signing', current_step_name: '部門主管', my_answered: null, my_question_count: null, my_started: null }),
  sheet(3, { my_part: 'upcoming', current_step_name: '自行檢查人員' }),
  sheet(4, { my_part: 'upcoming', can_open: false, current_step_position: null, current_step_name: null }),
  sheet(5, { my_part: 'done', stage: 'signing' }),
  sheet(6, { my_part: 'done', status: 'closed', stage: 'closed' }),
]
const track = (n: number, plant: string, over: Record<string, unknown>) => ({
  assessment_id: `t-${plant}-${n}`, year: 2026, due_date: '2026-11-30', company_id: `c-${plant}`, company_name: plant, plant_id: `p-${plant}`, factory_code: plant, plant_name: `${plant} 廠`,
  template_id: `tpl-${n}`, template_code: `${plant}-0${n}`, template_name: `循環${n}`, status: 'in_progress', current_step_position: 1, step_count: 4, current_step_name: '自行檢查人員',
  current_signer_emp_id: 'ZZ0009', current_signer_name: '某人', entered_step_at: '2026-11-01T00:00:00Z', days_at_step: 3, closed_at: null, stage: 'filling', due_in_days: 5,
  branch_count: 0, branches_done: 0, current_step_branch_unit: null, ...over,
})
const TRACKING = [
  track(1, 'SY', { status: 'closed', stage: 'closed', days_at_step: null }),
  track(2, 'SY', { stage: 'signing', days_at_step: 9 }),
  track(1, 'KH', { due_in_days: -3 }),
  track(2, 'KH', { status: 'closed', stage: 'closed', days_at_step: null }),
]

async function mockApi(page: Page, role: string | null) {
  await page.route('**/rest/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: role, viewer_plant_ids: [] }] })
    if (url.pathname.endsWith('/plant_coordinator') && route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
    if (url.pathname.endsWith('/my_assessment')) {
      if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
      return route.fulfill({ json: MINE })
    }
    // The menu's count of what waits (我的待簽).
    if (url.pathname.endsWith('/my_pending_assessment')) return route.fulfill({ json: MINE.filter((r) => r.my_part === 'fill' || r.my_part === 'sign') })
    if (url.pathname.endsWith('/annual_cycle')) return route.fulfill({ json: [{ year: 2026, plant_due_date: '2026-11-30', due_date: '2026-12-31', assessment: [{ count: TRACKING.length }] }] })
    if (url.pathname.endsWith('/tracking_assessment')) return route.fulfill({ json: TRACKING })
    return route.fulfill({ json: [] })
  })
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('a 填單者 sees what waits as cards with one button each, the rest as rows, and no table', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, null)
  await page.goto('/')
  await expect(page.getByTestId('greeting')).toHaveText(`你好，${EMPLOYEE.name}`)
  await expect(page.getByTestId('home-year-line')).toHaveText('2026 年度自評・截止日 2026-11-30')
  await expect(page.getByTestId('home-tile-todo')).toContainText('2')
  await expect(page.getByTestId('home-tile-upcoming')).toContainText('2')
  await expect(page.getByTestId('home-tile-done')).toContainText('2')

  const tasks = page.getByTestId('home-task')
  await expect(tasks).toHaveCount(2)
  await expect(tasks.nth(0)).toContainText('填寫')
  await expect(tasks.nth(0)).toContainText('KH-01 循環1')
  await expect(tasks.nth(0).getByTestId('due-soon')).toHaveText('剩 5 天')
  await expect(tasks.nth(0).getByTestId('my-progress')).toHaveText('已答 3／7 題')
  await expect(tasks.nth(0).getByTestId('my-action')).toHaveText('繼續填寫')
  await expect(tasks.nth(1)).toContainText('簽核')
  await expect(tasks.nth(1).getByTestId('due-overdue')).toHaveText('已逾期 2 天')
  await expect(tasks.nth(1).getByTestId('my-action')).toHaveText('前往簽核')
  // The button is as tall as a thumb and as wide as the card.
  const button = (await tasks.nth(0).getByRole('button').boundingBox())!
  expect(button.height).toBeGreaterThanOrEqual(44)
  expect(button.width).toBeGreaterThan(300)

  // 還沒輪到我: a row each; the one that cannot be opened yet is not a link.
  const upcoming = page.getByTestId('home-upcoming')
  await expect(upcoming.getByTestId('my-assessment')).toHaveCount(1)
  await expect(upcoming.getByTestId('my-assessment-unopened')).toContainText('輪到你那一關時才能打開')
  // 我已完成 stays folded until asked for.
  await expect(page.getByTestId('home-done')).toHaveCount(0)
  await page.getByTestId('home-show-done').click()
  await expect(page.getByTestId('home-done').getByTestId('my-assessment')).toHaveCount(2)
  await expect(page.getByTestId('home-done')).toContainText('已結案')

  await expect(page.getByTestId('plant-progress')).toHaveCount(0)
  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)

  await tasks.nth(0).getByTestId('my-action').click()
  await expect(page).toHaveURL(/\/assessments\/a-1$/)
})

test('whoever sees 進度追蹤 gets their role and three tiles, then 各廠填單進度 as one number, one bar and a row per plant', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, 'audit_admin')
  await page.goto('/')
  // Mockup 12: the role and how many plants, then what waits for them and what is stuck.
  await expect(page.getByTestId('home-audit-line')).toHaveText('稽核主管・負責 2 個廠區')
  await expect(page.getByTestId('home-tile-todo')).toBeVisible()
  await expect(page.getByTestId('home-tile-stuck')).toContainText('停留超過 7 天')
  await expect(page.getByTestId('home-tile-upcoming')).toBeVisible()
  await expect(page.getByTestId('home-year-line')).toHaveCount(0)
  const progress = page.getByTestId('plant-progress')
  await expect(progress).toContainText('2026 年度　各廠填單進度')
  await expect(progress).toContainText('50%')
  await expect(progress.getByTestId('plant-progress-total')).toHaveText('已結案 2／4 張')
  await expect(progress.getByTestId('plant-progress-overdue')).toHaveText('逾期 1 張')
  await expect(progress.getByTestId('plant-progress-stuck')).toContainText('停留 7 天以上')
  const rows = progress.getByTestId('plant-progress-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'KH' })).toContainText('逾期還在填寫 1 張（KH-01）')
  await noSidewaysScroll(page)
  await progress.getByTestId('plant-progress-link').click()
  await expect(page).toHaveURL(/\/admin\/tracking$/)
})

test('the menu slides in with the desktop menu’s parts and order, and the account, language, SyncHub and 登出 at its foot', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, 'audit_admin')
  await page.goto('/')
  await expect(page.getByTestId('logout')).toHaveCount(0)
  await page.getByTestId('open-menu').click()
  const menu = page.getByTestId('side-nav')
  // The desktop menu's parts and order (使用者 2026-12-18): 我的待辦; 發出自評表; 紀錄; 系統設定. The phone keeps its icons.
  await expect(menu.getByTestId('nav-steps-title')).toHaveText('發出自評表')
  await expect(menu.getByTestId('nav-data-title')).toHaveText('紀錄')
  await expect(menu.getByTestId('nav-settings-title')).toHaveText('系統設定')
  const order = await menu.getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('data-testid') ?? '').filter((id) => id.startsWith('nav-')))
  expect(order).toEqual(['nav-home', 'nav-template-mgmt', 'nav-signoff-settings', 'nav-launch', 'nav-summary', 'nav-records', 'nav-tracking', 'nav-access'])
  await expect(menu.getByTestId('nav-step-1')).toHaveCount(0)
  await expect(menu.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page')
  await expect(menu.getByTestId('nav-pending-count')).toContainText('2')
  // Each entry is as tall as a fingertip.
  expect((await menu.getByTestId('nav-records').boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(menu.getByTestId('signed-in-as')).toContainText(EMPLOYEE.name)
  for (const id of ['language-switcher', 'back-to-synchub', 'logout']) await expect(menu.getByTestId(id)).toBeInViewport({ ratio: 1 })

  // The language button says the language in use and opens a list of every language, the one in use ticked.
  await expect(menu.getByTestId('language-switcher')).toHaveText('繁中')
  const pick = async (code: string) => {
    await menu.getByTestId('language-switcher').click()
    await expect(page.locator('[data-testid^="language-option-"]')).toHaveText(['繁中', 'English', 'Tiếng Việt', 'ไทย'])
    await page.getByTestId(`language-option-${code}`).click()
  }
  await pick('en')
  await expect(menu.getByTestId('language-switcher')).toHaveText('English')
  await expect(menu.getByTestId('nav-data-title')).toHaveText('Records')
  await pick('th')
  await expect(menu.getByTestId('language-switcher')).toHaveText('ไทย')
  await expect(menu.getByTestId('nav-data-title')).toHaveText('ประวัติ')
  await pick('zh-TW')
  await expect(menu.getByTestId('language-switcher')).toHaveText('繁中')

  await menu.getByTestId('nav-records').click()
  await expect(page).toHaveURL(/\/records$/)
  await expect(page.getByTestId('side-nav')).toBeHidden()
})

test('a 填單者 has 我的待辦 and 紀錄 alone in the menu', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, null)
  await page.goto('/')
  await page.getByTestId('open-menu').click()
  const menu = page.getByTestId('side-nav')
  await expect(menu.getByTestId('nav-data-title')).toBeVisible()
  await expect(menu.getByTestId('nav-steps-title')).toHaveCount(0)
  await expect(menu.getByTestId('nav-settings-title')).toHaveCount(0)
  await menu.getByTestId('close-menu').click()
  await expect(page.getByTestId('side-nav')).toBeHidden()
})
