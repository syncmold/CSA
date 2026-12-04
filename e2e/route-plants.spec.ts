import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 簽核設定先選廠區 (#85; Q159, Q164): the plant chosen there is the plant on 題庫管理 and back; the list holds that plant's
// 題庫 under their 組成要素, each with its state from the 發起檢查 (Q137 (6)), with or without a route yet. Every
// /rest/v1 answer is made up here, so no database or sign-in is needed.

const PLANTS = [
  { id: 'p-gt', factory_code: 'GT', name: '敬得(觀音)' },
  { id: 'p-tc', factory_code: 'TC', name: '敬得(太倉)' },
]

let n = 0
const id = () => `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`

const template = (code: string, name: string, component: string, plant: string) => ({
  id: id(), code, name, component, layout: component === 'control_activities' ? 'control_activity' : 'element',
  status: 'active', all_plants: false, in_use: false,
  template_plant: [{ factory_code: plant }], control_point_count: 10, content_fingerprint: code,
})
const TEMPLATES = [
  template('GT-01.1', '銷售及收款循環', 'control_activities', 'GT'),
  template('GT-07', '融資循環', 'control_activities', 'GT'),
  template('GT-05', '研發循環', 'control_activities', 'GT'),
  template('GT-A', '控制環境', 'control_environment', 'GT'),
  template('TC-07', '融資循環', 'control_activities', 'TC'),
  template('TC-01.1', '銷售及收款循環', 'control_activities', 'TC'),
  { ...template('SAMOA-01', '銷售及收款循環', 'control_activities', 'TC'), template_plant: [] },
]

const ready = {
  ready: true, no_steps: false, no_merge_steps: false, missing_units: [] as { id: string; name: string }[], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [],
}
const notReady = { ...ready, ready: false, missing_units: [{ id: 'u', name: '財會單位' }] }

const route = (code: string, check: typeof ready, steps: number) => {
  const tpl = TEMPLATES.find((t) => t.code === code)!
  const plant = PLANTS.find((p) => p.factory_code === tpl.template_plant[0]!.factory_code)!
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
    if (path.endsWith('/questionnaire_template')) return r.fulfill({ json: TEMPLATES })
    // 簽核設定's 指派表 reads a plant's routes in another shape; none here.
    if (path.endsWith('/approval_route')) return r.fulfill({ json: new URL(r.request().url()).searchParams.get('plant_id') ? [] : ROUTES })
    return r.fulfill({ json: [] })
  })
}

test('簽核設定 opens on a plant and lists its 題庫 by 組成要素, each with its state (#85, Q164)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page)
  await page.goto('/admin/signoff-settings')

  // Nothing in the URL or remembered: the first plant.
  await expect(page).toHaveURL(/plant=GT/)
  await expect(page.getByTestId('signoff-plant')).toContainText('GT 敬得(觀音)')
  const list = page.getByTestId('signoff-list')
  await expect(list).toContainText('GT 敬得(觀音)・4 份題庫')
  await expect(page.getByTestId('signoff-legend')).toHaveText(/已就緒 3.*待指派 0.*流程異常 1/)
  // Folded until opened; then the rows in paper order, each with its state.
  await expect(page.getByTestId('signoff-row-GT-01.1')).toHaveCount(0)
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(list.locator('[data-testid^="signoff-row-"]')).toHaveText([/銷售及收款循環/, /研發循環/, /融資循環/])
  await expect(page.getByTestId('signoff-row-GT-01.1')).toContainText('已就緒')
  await expect(page.getByTestId('signoff-row-GT-01.1')).toContainText('GT-01.1・8 關')
  await expect(page.getByTestId('signoff-row-GT-07')).toContainText('流程異常')

  // Another plant: its own 題庫, one still without a route.
  await page.getByTestId('signoff-plant').click()
  // antd draws the open list apart from the page, with no role to find its options by.
  await page.locator('.ant-select-item-option', { hasText: 'TC 敬得(太倉)' }).click()
  await expect(page).toHaveURL(/plant=TC/)
  await expect(list).toContainText('TC 敬得(太倉)・2 份題庫')
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(page.getByTestId('signoff-row-TC-01.1')).toContainText('尚未建立流程')
  await expect(page.getByTestId('signoff-row-TC-07')).toContainText('已就緒')
})

test('the plant chosen on 簽核設定 is the plant on 題庫管理, and back (#85)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page)
  await page.goto('/admin/signoff-settings?plant=TC')
  await expect(page.getByTestId('signoff-plant')).toContainText('TC 敬得(太倉)')

  // The same plant on 題庫管理.
  await page.getByTestId('nav-templates').click()
  await expect(page).toHaveURL(/\/admin\/templates\?.*plant=TC/)
  await expect(page.getByTestId('plant-picker').getByRole('button')).toHaveText(['GT 敬得(觀音)', 'TC 敬得(太倉)', '未指定廠區'])
  await page.getByTestId('plant-picker').getByRole('button', { name: 'GT 敬得(觀音)' }).click()

  await page.getByTestId('nav-signoff-settings').click()
  await expect(page).toHaveURL(/\/admin\/signoff-settings\?.*plant=GT/)
  await expect(page.getByTestId('signoff-plant')).toContainText('GT 敬得(觀音)')

  // 未指定廠區 is only on 題庫管理 (routes always have a plant): 簽核設定 shows its first plant without forgetting it.
  await page.getByTestId('nav-templates').click()
  await page.getByTestId('plant-picker').getByRole('button', { name: '未指定廠區' }).click()
  await page.getByTestId('nav-signoff-settings').click()
  await expect(page).toHaveURL(/plant=GT/)
  await page.getByTestId('nav-templates').click()
  await expect(page).toHaveURL(/plant=none/)
})
