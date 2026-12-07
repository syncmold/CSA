// Shared steps for the specs that work on 簽核設定 (Q159, Q164) against the real database: OMS's channel answered here,
// picking someone on a 關卡, and opening a 自評範本's route from the list.
import { expect, type Locator, type Page, type Route } from '@playwright/test'
import type { Person } from './mainFlow'

/** OMS's channel, as the CSA backend would answer: everyone in `people` is 在職 at `factoryCode`, anyone else unknown. */
export async function fakeOms(page: Page, people: readonly Person[], factoryCode: string) {
  await page.route('**/csa/exchange/oms-people', (r: Route) => {
    const { emp_ids } = r.request().postDataJSON() as { emp_ids: string[] }
    const found = emp_ids.map((asked) => {
      const p = people.find((e) => e.empId === asked.toUpperCase())
      return p
        ? { asked, emp_id: p.empId, name: p.name, factory_code: factoryCode, status: 'active', csa: true, other_plant: false }
        : { asked, emp_id: asked, name: null, factory_code: null, status: 'not_found', csa: false, other_plant: false }
    })
    return r.fulfill({ json: { people: found } })
  })
}

/**
 * Picks `p` in the 關卡 picker inside `scope` by their complete 工號, asked of OMS. antd draws the open list apart from
 * the page, with no role to find its options by, so they are found by its class, here only.
 */
export async function pickByEmpId(page: Page, scope: Locator, p: Person) {
  const select = scope.getByTestId('plant-employee-select')
  await select.click()
  await select.locator('input').fill(p.empId)
  await page.locator('.ant-select-dropdown').last().locator('.ant-select-item-option', { hasText: p.name }).click()
  await expect(scope).toContainText(p.name)
}

/** The list's row of a 自評範本, its group opened first when it is folded. */
export async function openRoute(page: Page, templateCode: string) {
  const row = page.getByTestId(`signoff-row-${templateCode}`)
  // The list waits for every route and the plant's 自評範本, slower while other files run.
  await expect(page.getByTestId('signoff-legend')).toBeVisible({ timeout: 20_000 })
  if ((await row.count()) === 0) await page.getByTestId('signoff-toggle-all').click()
  await row.click()
  await expect(page.getByTestId('signoff-route-title')).toContainText(templateCode)
}
