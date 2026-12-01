import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, insertRow, listPeople, loginAs, makeRoute, makeTemplate, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople } from '../tests/db/helpers'
import { actAs, type Person } from './support/mainFlow'

// 簽核設定（2026-11-30 起的測試頁籤）：簽核流程管理＋指派簽核人合併頁，對真實的 Postgres＋PostgREST。測試期間只有稽核主管
// 與系統維護員看得到；同一頁上選廠區、看每份題庫的狀態（已就緒／待指派／流程異常），在流程上直接選人（同指派簽核人的
// assign_route_signer），還沒有流程的題庫在這裡新增。OMS 通道換成假的：每個工號都在職。

const RUN = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
const T1 = `${RUN}-01`
const T2 = `${RUN}-02`

const PEOPLE = {
  chief: { empId: `${RUN}A`, name: '設定稽核主管' },
  plain: { empId: `${RUN}U`, name: '設定一般使用者' },
  checker: { empId: `${RUN}W1`, name: '設定自檢' },
  manager: { empId: `${RUN}W2`, name: '設定主管' },
  plantManager: { empId: `${RUN}W3`, name: '設定經理人' },
} satisfies Record<string, Person>
const EVERYONE: Person[] = Object.values(PEOPLE)

const ID: Record<string, string> = {}
let chief: SupabaseClient

test.beforeAll(async () => {
  await requirePostgrest()
  for (const p of EVERYONE) await loginAs(p.empId, p.name)
  await promoteToAuditAdmin(PEOPLE.chief.empId)
  await listPeople(...EVERYONE.map((p) => p.empId))
  chief = await loginAs(PEOPLE.chief.empId, PEOPLE.chief.name)

  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: FACTORY, name: `${RUN}廠`, company_id: ID.company })).id
  ID.unit = (await insertRow('assessing_unit', { name: UNIT })).id
  ok(await chief.rpc('set_plant_coordinator', { p_plant_id: ID.plant, p_emp_id: PEOPLE.plain.empId }))
  ID.t1 = await makeTemplate(T1, 'control_activity', FACTORY, [['第一章', [['要點一', ID.unit]]]])
  ID.t2 = await makeTemplate(T2, 'control_activity', FACTORY, [['第一章', [['要點一', ID.unit]]]])
  // T1 has a route nobody is assigned on yet; T2 has none.
  ID.route = await makeRoute(ID.t1, ID.plant, [
    { name: `自行檢查人員－${UNIT}`, group: 'plant', signer: '', unitId: ID.unit },
    { name: `部門主管－${UNIT}`, group: 'plant', signer: '', unitId: null, branchUnitId: ID.unit },
    { name: '廠區經理人', group: 'plant', signer: '', unitId: null },
    { name: '台北稽核人員', group: 'audit_review', signer: PEOPLE.chief.empId, unitId: null },
    { name: '稽核主管', group: 'audit_review', signer: PEOPLE.chief.empId, unitId: null },
  ])
})

test.afterAll(async () => {
  if (ID.plant) await admin.from('approval_route').delete().eq('plant_id', ID.plant)
  for (const t of [ID.t1, ID.t2]) if (t) await admin.from('questionnaire_template').delete().eq('id', t)
  if (ID.plant) await admin.from('plant_coordinator').delete().eq('plant_id', ID.plant)
  await admin.from('plant').delete().eq('factory_code', FACTORY)
  await admin.from('assessing_unit').delete().eq('name', UNIT)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
  await unlistPeople(RUN)
})

/** OMS's channel, as the CSA backend would answer: everyone here is 在職 at this plant. */
async function fakeOms(page: Page) {
  await page.route('**/csa/exchange/oms-people', (r: Route) => {
    const { emp_ids } = r.request().postDataJSON() as { emp_ids: string[] }
    const people = emp_ids.map((asked) => {
      const p = EVERYONE.find((e) => e.empId === asked.toUpperCase())
      return p
        ? { asked, emp_id: p.empId, name: p.name, factory_code: FACTORY, status: 'active', csa: true, other_plant: false }
        : { asked, emp_id: asked, name: null, factory_code: null, status: 'not_found', csa: false, other_plant: false }
    })
    return r.fulfill({ json: { people } })
  })
}

async function pickByEmpId(page: Page, scope: Locator, p: Person) {
  const select = scope.getByTestId('plant-employee-select')
  await select.click()
  await select.locator('input').fill(p.empId)
  await page.locator('.ant-select-dropdown').last().locator('.ant-select-item-option', { hasText: p.name }).click()
  await expect(scope).toContainText(p.name)
}

test('稽核主管在簽核設定選人、新增流程；一般使用者看不到（測試頁籤）', async ({ page }) => {
  await fakeOms(page)
  await actAs(page, PEOPLE.chief)

  // The menu's trial entry, with its 「新」, opens the page; the plant comes from the URL as on the other pages.
  const entry = page.getByTestId('nav-signoff-settings')
  await expect(entry).toContainText('簽核設定')
  await expect(page.getByTestId('nav-signoff-settings-new')).toHaveText('新')
  await page.goto(`/admin/signoff-settings?plant=${encodeURIComponent(FACTORY)}`)
  await expect(page.getByTestId('signoff-title')).toContainText('簽核設定')
  // The list waits for every route and 題庫 (as 簽核流程管理 and 題庫管理 do), slower while other files run.
  await expect(page.getByTestId('signoff-list')).toContainText(`${FACTORY} ${RUN}廠・2 份題庫`, { timeout: 20_000 })
  await expect(page.getByTestId('signoff-legend')).toContainText('待指派 1')
  await expect(page.getByTestId('signoff-legend')).toContainText('流程異常 1')

  // Groups start folded; the rows show once 三、控制作業 is opened.
  await expect(page.getByTestId(`signoff-row-${T1}`)).toHaveCount(0)
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(page.getByTestId(`signoff-row-${T1}`)).toContainText('待指派 3 關')
  await expect(page.getByTestId(`signoff-row-${T2}`)).toContainText('尚未建立流程')

  // 1. Pick everyone on T1's route in place: each pick is saved on the route (assign_route_signer).
  await page.getByTestId(`signoff-row-${T1}`).click()
  await expect(page.getByTestId('signoff-route-title')).toContainText(T1)
  const branch = page.getByTestId(`branch-${UNIT}`)
  await pickByEmpId(page, branch.getByTestId('branch-step').nth(0), PEOPLE.checker)
  await pickByEmpId(page, branch.getByTestId('branch-step').nth(1), PEOPLE.manager)
  await pickByEmpId(page, page.getByTestId('signoff-merged-steps').locator('tr', { hasText: '廠區經理人' }), PEOPLE.plantManager)
  await expect(page.getByTestId(`signoff-row-${T1}`)).toContainText('已就緒')
  await expect(page.getByTestId('signoff-route-line')).toContainText('流程通過，每一關都有人')
  // The 指派表 sits with the pickers, in the header of the route's card (使用者 2026-12-01).
  await expect(page.getByTestId('signoff-detail').getByTestId('assignment-download')).toBeVisible()
  await expect(page.getByTestId('signoff-list').getByTestId('assignment-download')).toHaveCount(0)
  // Each part has its own 修改: 匯流後's opens only its steps (the drag handle), and 刪除這條流程 shows while it is open.
  await expect(page.getByTestId('signoff-delete-route')).toHaveCount(0)
  await page.getByTestId('signoff-edit-merged').click()
  await expect(page.getByTestId('signoff-edit-merged')).toHaveText('完成')
  await expect(page.getByTestId('signoff-edit-branches')).toHaveText('修改')
  await expect(page.getByTestId('signoff-merged-steps').getByLabel('拖曳排序')).not.toHaveCount(0)
  await expect(page.getByTestId('signoff-delete-route')).toBeVisible()
  await page.getByTestId('signoff-edit-merged').click()
  await expect(page.getByTestId('signoff-delete-route')).toHaveCount(0)
  const signers = Object.fromEntries(
    (ok(await admin.from('route_step').select('name,signer_emp_id').eq('route_id', ID.route!)) as { name: string; signer_emp_id: string }[]).map((s) => [s.name, s.signer_emp_id]),
  )
  expect(signers).toMatchObject({
    [`自行檢查人員－${UNIT}`]: PEOPLE.checker.empId,
    [`部門主管－${UNIT}`]: PEOPLE.manager.empId,
    廠區經理人: PEOPLE.plantManager.empId,
  })

  // 2. T2 has no route here: 新增流程 makes it and opens it for editing.
  await page.getByTestId(`signoff-row-${T2}`).click()
  await expect(page.getByTestId('signoff-route-line')).toContainText('還沒有簽核流程')
  await page.getByTestId('signoff-create-route').click()
  await expect(page.getByTestId('signoff-edit-branches')).toHaveText('完成')
  await expect(page.getByTestId(`signoff-row-${T2}`)).not.toContainText('尚未建立流程')
  expect(ok(await admin.from('approval_route').select('id').eq('template_id', ID.t2!).eq('plant_id', ID.plant!))).toHaveLength(1)

  // 3. During the trial anyone else sees neither the entry nor the page.
  await actAs(page, PEOPLE.plain)
  await expect(page.getByTestId('nav-assignment')).toBeVisible()
  await expect(page.getByTestId('nav-signoff-settings')).toHaveCount(0)
  await page.goto('/admin/signoff-settings')
  await expect(page.getByTestId('signoff-not-for-you')).toBeVisible()
})
