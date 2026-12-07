import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 稽核人員維護負責廠區的流程 (Q144): he has 自評範本管理 (Q158 (3), in place of 題庫管理 since Q165) and 簽核設定 (Q164) in
// his menu and sees every plant's 簽核流程; the controls to change one appear only on his plants' (FQ here). The
// database decides (tests/db/audit_staff_edit.rls.test.ts, template_versions.rls.test.ts); every /rest/v1 answer is
// made up here.

const FQ = { id: 'pl-FQ', factory_code: 'FQ', name: '福清' }
const SZ = { id: 'pl-SZ', factory_code: 'SZ', name: '兆利' }
const MINE = '00000000-0000-0000-0000-0000000000a1'
const THEIRS = '00000000-0000-0000-0000-0000000000b2'
const ROUTE_MINE = '00000000-0000-0000-0000-0000000000c1'
const ROUTE_THEIRS = '00000000-0000-0000-0000-0000000000c2'

/** The 自評範本 each plant chose for the next launch (plant_next_templates' row), and the plant it is listed for here. */
const template = (id: string, code: string, plant: string) => ({
  id, code, name: `${code} 範本`, component: 'control_activities', cycle: '採購及付款循環', category_position: 4, plant,
})
const TEMPLATES = [template(MINE, 'FQ-02', FQ.id), template(THEIRS, 'SZ-02', SZ.id)]
const route = (id: string, t: (typeof TEMPLATES)[number], plant: typeof FQ) => ({
  id, updated_at: '2026-11-19T05:00:00+00:00', step_count: 1,
  launch_check: { ready: true, no_steps: false, no_merge_steps: false, missing_units: [], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [] },
  // tpl_template_id: what the route's old address reads to find its place on 簽核設定.
  tpl_template_id: t.id,
  template: { id: t.id, code: t.code, name: t.name, component: 'control_activities' },
  plant, route_step: [], branch_units: [],
})
const ROUTES = [route(ROUTE_MINE, TEMPLATES[0]!, FQ), route(ROUTE_THEIRS, TEMPLATES[1]!, SZ)]

async function mockApi(page: Page, runs: string[]) {
  await page.route('**/rest/v1/**', async (r: Route) => {
    const url = new URL(r.request().url())
    const path = url.pathname
    const eq = url.searchParams.get('id')?.replace('eq.', '')
    if (path.endsWith('/employee_ref')) return r.fulfill({ json: [{ audit_role: 'audit_staff', viewer_plant_ids: [] }] })
    if (path.endsWith('/plant_coordinator')) {
      if (r.request().method() === 'HEAD') return r.fulfill({ status: 200, headers: { 'content-range': runs.length ? `0-0/${runs.length}` : '*/0' }, body: '' })
      // The plants he runs, as ids (his rights) or whole (where 簽核設定 lets him pick signers).
      if ((url.searchParams.get('select') ?? '').startsWith('plant(')) return r.fulfill({ json: runs.map((id) => ({ plant: [FQ, SZ].find((p) => p.id === id) })) })
      return r.fulfill({ json: runs.map((plant_id) => ({ plant_id })) })
    }
    if (path.endsWith('/plant')) return r.fulfill({ json: [FQ, SZ] })
    if (path.endsWith('/rpc/plant_next_templates')) {
      const { p_plant_id } = r.request().postDataJSON() as { p_plant_id: string }
      return r.fulfill({ json: TEMPLATES.filter((t) => t.plant === p_plant_id).map(({ plant: _, ...t }) => t) })
    }
    if (path.endsWith('/approval_route')) {
      // 簽核設定's 指派表 reads a plant's routes in another shape; none here.
      if (url.searchParams.get('plant_id')) return r.fulfill({ json: [] })
      const rows = eq ? ROUTES.filter((x) => x.id === eq) : ROUTES
      return r.fulfill({ json: eq ? rows[0] ?? null : rows })
    }
    return r.fulfill({ json: [] })
  })
}

test.beforeEach(async ({ page }) => {
  await signInAsAuditAdmin(page)
})

test('a 稽核人員 who runs FQ sees both plants’ 簽核流程 and changes only FQ’s', async ({ page }) => {
  await mockApi(page, [FQ.id])
  await page.goto('/')
  // 自評範本管理 is his first step, as 題庫管理 was; launching is not his.
  await expect(page.getByRole('menuitem').filter({ has: page.getByTestId('nav-template-mgmt') })).toHaveText('1自評範本管理')
  await expect(page.getByRole('menuitem').filter({ hasText: '題庫管理' })).toHaveCount(0)
  await expect(page.getByTestId('nav-signoff-settings')).toBeVisible()
  await expect(page.getByTestId('nav-launch')).toHaveCount(0)

  // 簽核設定 (Q164): each part of FQ's route has its 修改; SZ's is only to look at.
  await page.goto(`/admin/flows/${ROUTE_MINE}`)
  await expect(page.getByTestId('signoff-route-title')).toContainText('FQ-02')
  await expect(page.getByTestId('signoff-edit-branches')).toBeVisible()
  await page.goto(`/admin/flows/${ROUTE_THEIRS}`)
  await expect(page.getByTestId('signoff-route-title')).toContainText('SZ-02')
  await expect(page.getByTestId('signoff-edit-branches')).toHaveCount(0)
  await expect(page.getByTestId('signoff-edit-merged')).toHaveCount(0)
})

test('a 稽核人員 who runs no plant only looks: nothing to edit', async ({ page }) => {
  await mockApi(page, [])
  await page.goto(`/admin/flows/${ROUTE_MINE}`)
  await expect(page.getByTestId('signoff-route-title')).toContainText('FQ-02')
  await expect(page.getByTestId('signoff-edit-branches')).toHaveCount(0)
  await expect(page.getByTestId('signoff-edit-merged')).toHaveCount(0)
})
