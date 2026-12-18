import { expect, test, type Page } from '@playwright/test'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 人員管理 on a phone (mockup 23; 使用者 2026-12-17「全部都按照 mockup 做」) against made-up /rest/v1 answers: one row a
// person, a sheet with what the desktop's row offers, 廠區管理員 as a list of plants, and 異動紀錄 and 權限說明 as lists.
// What the dialogs write, against the real database, is e2e/access.spec.ts; here they are only opened.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: 'Asia/Taipei' })

const PLANTS = [
  { id: 'p-sy', factory_code: 'SY', name: '台北總公司' },
  { id: 'p-kh', factory_code: 'KH', name: '東莞冠皇' },
  { id: 'p-js', factory_code: 'JS', name: '中山富鴻齊' },
]
const empId = (n: number) => `ZZ00${String(n).padStart(2, '0')}`
const member = (n: number, over: object = {}) => ({
  emp_id: empId(n), name: `測試${n}`, factory_code: 'SY', audit_role: 'signer', viewer_plant_ids: [], note: null, added_at: '2026-11-01T00:00:00Z',
  added_by_emp_id: EMPLOYEE.emp_id, added_by_name: EMPLOYEE.name, last_login_at: '2026-12-08T05:35:00Z', coordinator_plant_ids: [], ...over,
})
const MEMBERS = [
  member(1, { name: EMPLOYEE.name, audit_role: 'system_maintainer' }),
  member(2, { audit_role: 'audit_admin' }),
  member(3, { audit_role: 'audit_staff', coordinator_plant_ids: ['p-sy'] }),
  member(4, { factory_code: 'KH', viewer_plant_ids: ['p-kh'], last_login_at: null, note: '廠長' }),
  ...Array.from({ length: 21 }, (_, i) => member(i + 5, { factory_code: 'JS' })),
]
const LOG = [
  { id: 3, changed_at: '2026-12-08T02:00:00Z', actor_emp_id: EMPLOYEE.emp_id, actor_name: EMPLOYEE.name, target_emp_id: empId(3), target_name: '測試3', action: 'role', before: 'signer', after: 'audit_staff' },
  { id: 2, changed_at: '2026-12-07T02:00:00Z', actor_emp_id: null, actor_name: null, target_emp_id: empId(4), target_name: '測試4', action: 'viewer_plants', before: [], after: ['KH'] },
  { id: 1, changed_at: '2026-12-06T02:00:00Z', actor_emp_id: EMPLOYEE.emp_id, actor_name: EMPLOYEE.name, target_emp_id: empId(3), target_name: '測試3', action: 'coordinator_assigned', before: null, after: { plant: 'SY' } },
]

async function mockApi(page: Page, role: 'system_maintainer' | 'audit_admin') {
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: role, viewer_plant_ids: [] }] })
    if (path.endsWith('/access_member')) return route.fulfill({ json: MEMBERS })
    if (path.endsWith('/plant')) return route.fulfill({ json: PLANTS })
    if (path.endsWith('/access_change_log')) return route.fulfill({ json: LOG })
    if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
    return route.fulfill({ json: [] })
  })
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('人員: one row a person with their role in its colour, the filters above, and more on 再看', async ({ page }) => {
  await mockApi(page, 'system_maintainer')
  await page.goto('/admin/access')
  await expect(page.getByTestId('phone-title')).toHaveText('人員管理')
  await expect(page.getByTestId('access-tab-members')).toHaveText('人員25')
  const rows = page.locator('[data-testid="access-members"] > [data-testid^="access-member-"]')
  await expect(rows).toHaveCount(20)
  await expect(rows.nth(0)).toContainText(`${EMPLOYEE.name}SY・ZZ0001`)
  await expect(rows.nth(0).getByTestId('access-member-role')).toHaveText('系統維護員')
  await expect(rows.nth(0)).toContainText('最後登入 12-08 13:35')
  await expect(rows.nth(2)).toContainText('負責廠區：SY')
  await expect(rows.nth(3)).toContainText('尚未登入')
  await expect(rows.nth(3)).toContainText('檢視廠區：KH')
  // A row is as tall as a fingertip and as wide as the card.
  const box = (await rows.nth(0).boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect(box.width).toBeGreaterThan(300)

  await page.getByTestId('access-members-more').click()
  await expect(rows).toHaveCount(25)
  await expect(page.getByTestId('access-members-more')).toHaveCount(0)

  await page.getByTestId('access-search').fill('測試4')
  await expect(rows).toHaveCount(1)
  await page.getByTestId('access-search').fill('')
  await page.getByTestId('access-role-filter').click()
  await page.getByTitle('稽核人員', { exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('測試3')

  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)
})

test('a row opens the person with what a 系統維護員 may do; the top bar’s ＋ is 加入人員', async ({ page }) => {
  await mockApi(page, 'system_maintainer')
  await page.goto('/admin/access')
  await page.getByTestId(`access-member-${empId(4)}`).click()
  const sheet = page.getByTestId('access-member-sheet')
  await expect(sheet).toContainText(`測試4（${empId(4)}）`)
  await expect(sheet).toContainText('KH 東莞冠皇')
  await expect(sheet).toContainText('廠長')
  await expect(sheet).toContainText(`2026-11-01 加入・${EMPLOYEE.name}`)
  await expect(sheet.getByTestId('access-plant-rights')).toBeVisible()
  await expect(sheet.getByTestId('access-remove')).toBeVisible()
  // 編輯 is the desktop's dialog, in the sheet's place.
  await sheet.getByTestId('access-edit').click()
  const dialog = page.getByTestId('access-edit-modal')
  await expect(dialog).toContainText(`編輯 測試4（${empId(4)}）`)
  await noSidewaysScroll(page)
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByTestId('access-member-sheet')).toHaveCount(0)

  await page.getByRole('button', { name: '加入人員' }).click()
  await expect(page.getByRole('dialog', { name: '加入人員' })).toBeVisible()
})

test('a 稽核主管 only sets 廠區權限, and 廠區管理員 lists the plants with who runs each', async ({ page }) => {
  await mockApi(page, 'audit_admin')
  await page.goto('/admin/access')
  await expect(page.getByTestId('access-add')).toHaveCount(0)
  await page.getByTestId(`access-member-${empId(5)}`).click()
  const sheet = page.getByTestId('access-member-sheet')
  await expect(sheet.getByTestId('access-plant-rights')).toBeVisible()
  await expect(sheet.getByTestId('access-edit')).toHaveCount(0)
  await expect(sheet.getByTestId('access-remove')).toHaveCount(0)
  await sheet.getByRole('button', { name: '關閉' }).click()

  const plants = page.getByTestId('access-plants')
  await expect(plants).toContainText('3 廠，2 個未指定')
  await plants.click()
  const cells = page.getByTestId('access-plant-cells')
  await expect(cells.getByTestId('access-plant-SY').getByTestId('access-plant-coordinator')).toHaveText('測試3')
  await expect(cells.getByTestId('access-plant-KH').getByTestId('access-plant-coordinator')).toHaveText('未指定')
  await expect(cells.getByTestId('access-plant-KH')).toContainText('檢視廠區：測試4')
  await page.getByTestId('access-plant-search').fill('測試3')
  await expect(cells.locator('button')).toHaveCount(1)
  await page.getByTestId('access-plant-search').fill('')
  // A plant opens the desktop's dialog over the sheet.
  await cells.getByTestId('access-plant-KH').click()
  const dialog = page.getByTestId('access-coordinator-modal')
  await expect(dialog).toContainText('指定 KH 東莞冠皇 的廠區管理員')
  await noSidewaysScroll(page)
  await dialog.getByRole('button', { name: '取消' }).click()
})

test('異動紀錄 and 權限說明 are lists: who changed, what, when and by whom; one 身分 at a time', async ({ page }) => {
  await mockApi(page, 'system_maintainer')
  await page.goto('/admin/access')
  await page.getByRole('tab', { name: '異動紀錄' }).click()
  const log = page.getByTestId('access-log-row')
  await expect(log).toHaveCount(3)
  await expect(log.nth(0)).toContainText(`測試3（${empId(3)}）`)
  await expect(log.nth(0).getByTestId('access-log-content')).toHaveText('角色　一般使用者 → 稽核人員')
  await expect(log.nth(0)).toContainText(`操作者 ${EMPLOYEE.name}（${EMPLOYEE.emp_id}）`)
  await expect(log.nth(1).getByTestId('access-log-content')).toHaveText('檢視廠區　（無） → KH 東莞冠皇')
  await expect(log.nth(1)).toContainText('操作者 部署指令')
  await page.getByTestId('access-log-search').fill('測試4')
  await expect(log).toHaveCount(1)
  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)

  await page.getByRole('tab', { name: '權限說明' }).click()
  const guide = page.getByTestId('access-guide')
  // The signed-in person's own role first.
  await expect(guide.getByTestId('access-guide-role-system_maintainer')).toHaveAttribute('aria-checked', 'true')
  await expect(guide.getByTestId('access-guide-row-admit').locator('[data-cell]')).toHaveAttribute('data-cell', 'yes')
  await guide.getByTestId('access-guide-role-signer').click()
  await expect(guide.getByTestId('access-guide-row-admit').locator('[data-cell]')).toHaveAttribute('data-cell', 'no')
  await expect(guide.getByTestId('access-guide-row-allAnswers')).toContainText('檢視廠區')
  await guide.getByTestId('access-guide-role-coordinator').click()
  await expect(guide.getByTestId('access-guide-add-on-hint')).toContainText('空白＝和原本角色一樣')
  await expect(guide.getByTestId('access-guide-row-tracking')).toContainText('＋負責廠區')
  await expect(guide.getByTestId('access-guide-row-pdf').locator('[data-cell]')).toHaveCount(0)
  await expect(guide.getByTestId('access-guide-notes')).toContainText('兼任廠區管理員者')
  await expect(page.locator('table')).toHaveCount(0)
  await noSidewaysScroll(page)
})
