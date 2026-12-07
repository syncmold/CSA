import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 簽核設定's list while its data is on the way: the spinner, never the empty hint, until the database has
// answered (the empty hint used to show under the spinner; 題庫管理's lists, which this file also covered,
// are gone since Q165). The browser gets a stored session and every /rest/v1 answer is made up here, so no
// database or sign-in is needed and the slow request can be held for as long as the test likes.

/** Answers /rest/v1 like PostgREST would; `table`'s answer waits until the returned function is called. */
async function mockApi(page: Page, table: string) {
  let release!: (rows: unknown[]) => void
  const held = new Promise<unknown[]>((resolve) => (release = resolve))
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    // 簽核設定 opens on a plant.
    if (path.endsWith('/plant')) return route.fulfill({ json: [{ id: 'p1', factory_code: 'FQ', name: '福清富群' }] })
    if (path.endsWith(`/${table}`)) return route.fulfill({ json: await held })
    return route.fulfill({ json: [] })
  })
  return release
}

test('簽核設定 shows the spinner, not the empty hint, until the routes arrive (Q164)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const release = await mockApi(page, 'approval_route')
  await page.goto('/admin/signoff-settings')

  await expect(page.getByTestId('signoff-choice')).toBeVisible()
  await expect(page.getByTestId('signoff-loading')).toBeVisible()
  await expect(page.getByTestId('signoff-no-templates')).toHaveCount(0)

  release([])
  await expect(page.getByTestId('signoff-no-templates')).toHaveText('FQ 福清富群 下次發起還沒有選用的自評範本，先到自評範本管理的「範本選用」選定。')
})
