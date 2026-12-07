import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 簽核設定先選廠區 (#85; Q159, Q164): the list holds the 自評範本 that plant's 範本選用 gives the next launch (Q165),
// under their 組成要素 and in the order the database lists them, each with its state from the 發起檢查 (Q137 (6)),
// with or without a route yet. Every /rest/v1 answer is made up here, so no database or sign-in is needed.

const PLANTS = [
  { id: 'p-gt', factory_code: 'GT', name: '敬得(觀音)' },
  { id: 'p-tc', factory_code: 'TC', name: '敬得(太倉)' },
]

let n = 0
const id = () => `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`

/** A 自評範本 a plant chose (plant_next_templates' row), and the plant it is listed for here. */
const template = (code: string, name: string, component: string, plant: string, position: number) => ({
  id: id(), code, name, component, cycle: component === 'control_activities' ? name : null, category_position: position, plant,
})
/** Each plant's, in the order the database gives them: by 評估類別. */
const TEMPLATES = [
  template('GT-A', '控制環境', 'control_environment', 'GT', 1),
  template('GT-01.1', '銷售及收款循環', 'control_activities', 'GT', 3),
  template('GT-05', '研發循環', 'control_activities', 'GT', 7),
  template('GT-07', '融資循環', 'control_activities', 'GT', 9),
  template('TC-01.1', '銷售及收款循環', 'control_activities', 'TC', 3),
  template('TC-07', '融資循環', 'control_activities', 'TC', 9),
]

const ready = {
  ready: true, no_steps: false, no_merge_steps: false, missing_units: [] as { id: string; name: string }[], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [],
}
const notReady = { ...ready, ready: false, missing_units: [{ id: 'u', name: '財會單位' }] }

const route = (code: string, check: typeof ready, steps: number) => {
  const tpl = TEMPLATES.find((t) => t.code === code)!
  const plant = PLANTS.find((p) => p.factory_code === tpl.plant)!
  return {
    id: id(), updated_at: '2026-10-28T02:05:00+00:00', launch_check: check,
    template: { id: tpl.id, code: tpl.code, name: tpl.name, component: tpl.component }, plant,
    route_step: [{ count: steps }],
  }
}

const ROUTES = [
  route('GT-07', notReady, 6),
  route('GT-01.1', ready, 8),
  route('GT-05', ready, 6),
  route('GT-A', ready, 6),
  route('TC-07', ready, 7),
]

async function mockApi(page: Page) {
  await page.route('**/rest/v1/**', async (r: Route) => {
    const path = new URL(r.request().url()).pathname
    if (path.endsWith('/employee_ref')) return r.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    if (path.endsWith('/plant')) return r.fulfill({ json: PLANTS })
    // Some plant launched 2030; neither plant here has a 自評表 of its own.
    if (path.endsWith('/annual_cycle')) return r.fulfill({ json: [{ year: 2030 }] })
    if (path.endsWith('/rpc/plant_next_templates')) {
      const { p_plant_id } = r.request().postDataJSON() as { p_plant_id: string }
      const code = PLANTS.find((p) => p.id === p_plant_id)?.factory_code
      return r.fulfill({ json: TEMPLATES.filter((t) => t.plant === code).map(({ plant: _, ...t }) => t) })
    }
    // 簽核設定's 指派表 reads a plant's routes in another shape; none here.
    if (path.endsWith('/approval_route')) return r.fulfill({ json: new URL(r.request().url()).searchParams.get('plant_id') ? [] : ROUTES })
    return r.fulfill({ json: [] })
  })
}

test('簽核設定 opens on a plant and lists its 自評範本 by 組成要素, each with its state (#85, Q164, Q165)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page)
  await page.goto('/admin/signoff-settings')

  // Nothing in the URL or remembered: the first plant.
  await expect(page).toHaveURL(/plant=GT/)
  await expect(page.getByTestId('signoff-plant')).toContainText('GT 敬得(觀音)')
  // 下次發出 names the year the list's 範本選用 is of: the newest launched year of any plant + 1, not this plant's own.
  await expect(page.getByTestId('signoff-year')).toContainText('下次發出（2031 年度）')
  const list = page.getByTestId('signoff-list')
  await expect(list).toContainText('GT 敬得(觀音)・4 份自評範本')
  await expect(page.getByTestId('signoff-legend')).toHaveText(/已就緒 3.*待指派 0.*流程異常 1/)
  // Folded until opened; then the rows in the database's order, each with its state.
  await expect(page.getByTestId('signoff-row-GT-01.1')).toHaveCount(0)
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(list.locator('[data-testid^="signoff-row-"]')).toHaveText([/銷售及收款循環/, /研發循環/, /融資循環/])
  await expect(page.getByTestId('signoff-row-GT-01.1')).toContainText('已就緒')
  await expect(page.getByTestId('signoff-row-GT-01.1')).toContainText('GT-01.1・8 關')
  await expect(page.getByTestId('signoff-row-GT-07')).toContainText('流程異常')

  // Another plant: its own 自評範本, one still without a route.
  await page.getByTestId('signoff-plant').click()
  // antd draws the open list apart from the page, with no role to find its options by.
  await page.locator('.ant-select-item-option', { hasText: 'TC 敬得(太倉)' }).click()
  await expect(page).toHaveURL(/plant=TC/)
  await expect(list).toContainText('TC 敬得(太倉)・2 份自評範本')
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(page.getByTestId('signoff-row-TC-01.1')).toContainText('尚未建立流程')
  await expect(page.getByTestId('signoff-row-TC-07')).toContainText('已就緒')
})
