import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 簽核流程不分年度 (Q137 (2), #200): nothing is locked by a launched 年度; 簽核設定 always edits the route itself, and a line
// beside the title says the edits go to the next launch and top-ups. (題庫管理, which this file also covered, is gone
// since Q165.) Every /rest/v1 answer is made up here: 2025 and 2026 were launched, which once locked those years.

const TEMPLATE = '00000000-0000-0000-0000-000000000001'
const ROUTE_ID = '00000000-0000-0000-0000-0000000000a1'
const PLANT = '00000000-0000-0000-0000-0000000000b1'

const CHECK = { ready: true, no_steps: false, no_merge_steps: false, missing_units: [], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [] }
const HEAD = {
  id: ROUTE_ID, updated_at: '2026-11-01T05:00:00+00:00', launch_check: CHECK,
  template: { id: TEMPLATE, code: 'EPU_B00', name: '採購及付款循環', component: 'control_activities' },
  plant: { id: PLANT, factory_code: 'FQ', name: '福清富群' },
}
const ROUTE_TREE = {
  ...HEAD,
  branch_units: [{ id: 'u1', name: '資材單位', used: true }],
  route_step: [
    { id: 'r1', position: 1, name: '自行檢查人員－資材', step_group: 'plant', signer_emp_id: null, editable_unit_id: 'u1', branch_unit_id: 'u1', assessing_unit: { name: '資材單位' } },
    { id: 'r2', position: 2, name: '稽核主管', step_group: 'audit_review', signer_emp_id: 'ZZ0001', editable_unit_id: null, branch_unit_id: null, assessing_unit: null },
  ],
}

async function mockApi(page: Page) {
  await page.route('**/rest/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    const select = url.searchParams.get('select') ?? ''
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    if (path.endsWith('/rpc/plant_next_templates')) return route.fulfill({ json: [{ ...HEAD.template, cycle: '採購及付款循環', category_position: 1 }] })
    if (path.endsWith('/plant')) return route.fulfill({ json: [{ id: PLANT, factory_code: 'FQ', name: '福清富群' }] })
    if (path.endsWith('/approval_route')) {
      if (select.includes('branch_units')) return route.fulfill({ json: single ? ROUTE_TREE : [ROUTE_TREE] })
      return route.fulfill({ json: [{ ...HEAD, route_step: [{ count: 2 }] }] })
    }
    if (path.endsWith('/annual_cycle')) return route.fulfill({ json: [{ year: 2026 }, { year: 2025 }] })
    return route.fulfill({ json: single ? null : [] })
  })
}

test('the address of 簽核流程管理 lands on 簽核設定, whose line says changes are for the next launch (Q164)', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page)
  await page.goto('/admin/flows')

  await expect(page).toHaveURL(/\/admin\/signoff-settings\?plant=FQ$/)
  await expect(page.getByTestId('signoff-lead')).toHaveText('這一廠每份自評範本的簽核流程與簽核人；改的是下一次發起與補發，已發出的自評表不受影響。')
  await expect(page.getByTestId('signoff-year')).toContainText('下次發出')
})
