import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 範本管理, 自評單位 and 流程編輯器 lists while their data is on the way: the spinner, never the
// 「沒有可檢視的…」 hint, until the database has answered (the empty hint used to show under the
// spinner). The browser gets a stored session and every /rest/v1 answer is made up here, so no
// database or sign-in is needed and the slow request can be held for as long as the test likes.

/** Answers /rest/v1 like PostgREST would; `table`'s answer waits until the returned function is called. */
async function mockApi(page: Page, table: string, { plants = false } = {}) {
  let release!: (rows: unknown[]) => void
  const held = new Promise<unknown[]>((resolve) => (release = resolve))
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    // 簽核設定 opens on a plant; the 題庫 lists here run without one.
    if (plants && path.endsWith('/plant')) return route.fulfill({ json: [{ id: 'p1', factory_code: 'FQ', name: '福清富群' }] })
    if (path.endsWith(`/${table}`)) return route.fulfill({ json: await held })
    return route.fulfill({ json: [] })
  })
  return release
}

/** antd puts the table inside its spinner, so the busy element is the one around the table. */
function spinnerAround(page: Page, testId: string) {
  return page.locator('[aria-busy="true"]', { has: page.getByTestId(testId) })
}

const TEMPLATE = {
  id: '00000000-0000-0000-0000-000000000001',
  code: '01',
  name: '測試用範本',
  layout: 'element',
  component: 'control_environment',
  status: 'active',
  all_plants: true,
  in_use: false,
  template_plant: [],
}

test('範本管理 shows the spinner, not the empty hint, until the templates arrive', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const release = await mockApi(page, 'questionnaire_template')
  await page.goto('/admin/templates')

  const table = page.getByTestId('template-table')
  await expect(spinnerAround(page, 'template-table')).toBeVisible()
  await expect(page.getByText('沒有可檢視的題庫')).toHaveCount(0)

  release([TEMPLATE])
  await expect(table.getByRole('link', { name: '測試用範本' })).toBeVisible()
  await expect(spinnerAround(page, 'template-table')).toHaveCount(0)
  await expect(page.getByText('沒有可檢視的題庫')).toHaveCount(0)
})

test('範本管理 shows the empty hint once the database answers with no templates', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const release = await mockApi(page, 'questionnaire_template')
  await page.goto('/admin/templates')
  await expect(spinnerAround(page, 'template-table')).toBeVisible()

  release([])
  await expect(page.getByText('沒有可檢視的題庫')).toBeVisible()
})

test('簽核設定 shows the spinner, not the empty hint, until the routes arrive (Q164)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const release = await mockApi(page, 'approval_route', { plants: true })
  await page.goto('/admin/signoff-settings')

  await expect(page.getByTestId('signoff-choice')).toBeVisible()
  await expect(page.getByTestId('signoff-loading')).toBeVisible()
  await expect(page.getByTestId('signoff-no-templates')).toHaveCount(0)

  release([])
  await expect(page.getByTestId('signoff-no-templates')).toHaveText('FQ 福清富群 還沒有題庫，先到題庫管理建立。')
})

test('自評單位 shows the spinner, not the empty hint, until the units arrive', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const release = await mockApi(page, 'assessing_unit')
  await page.goto('/admin/assessing-units')

  await expect(spinnerAround(page, 'unit-table')).toBeVisible()
  await expect(page.getByText('尚無自評單位')).toHaveCount(0)

  release([])
  await expect(page.getByText('尚無自評單位')).toBeVisible()
  await expect(spinnerAround(page, 'unit-table')).toHaveCount(0)
})
