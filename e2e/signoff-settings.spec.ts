import { expect, test } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, insertRow, listPeople, loginAs, makePlantTplTemplate, makeTplRoute, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople } from '../tests/db/helpers'
import { actAs, type Person } from './support/mainFlow'
import { fakeOms, openRoute, pickByEmpId } from './support/signoffSettings'

// 簽核設定（Q159；Q164 起取代簽核流程管理與指派簽核人），對真實的 Postgres＋PostgREST：稽核主管選廠區、看這一廠下次發起選用的
// 每份自評範本（Q165，不再是題庫）的狀態（已就緒／待指派／流程異常），在流程上直接選人（assign_route_signer），各區自己的修改，
// 還沒有流程的自評範本在這裡新增；舊網址落在這裡；廠區管理員只看自己的廠區、能選人不能改結構；其他人沒有這一頁。
// 側欄的第 1 步是自評範本管理，沒有題庫管理。OMS 通道換成假的：每個工號都在職。
const RUN = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
// 一個廠區一個評估類別選一份：T1 是採購及付款循環，T2 是銷售及收款循環。
const T1 = `${RUN}-PU`
const T2 = `${RUN}-SA`

const PEOPLE = {
  chief: { empId: `${RUN}A`, name: '設定稽核主管' },
  coordinator: { empId: `${RUN}U`, name: '設定廠區管理員' },
  nobody: { empId: `${RUN}N`, name: '設定一般使用者' },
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
  ok(await chief.rpc('set_plant_coordinator', { p_plant_id: ID.plant, p_emp_id: PEOPLE.coordinator.empId }))
  const sections = [{ name: '第一章', points: [{ text: '要點一', unit_ids: [ID.unit] }] }]
  ID.t1 = await makePlantTplTemplate(chief, T1, ID.plant, sections, '採購及付款循環')
  ID.t2 = await makePlantTplTemplate(chief, T2, ID.plant, sections, '銷售及收款循環')
  // T1 has a route nobody is assigned on yet; T2 has none.
  ID.route = await makeTplRoute(ID.t1, ID.plant, [
    { name: `自行檢查人員－${UNIT}`, group: 'plant', signer: '', unitId: ID.unit },
    { name: `部門主管－${UNIT}`, group: 'plant', signer: '', unitId: null, branchUnitId: ID.unit },
    { name: '廠區經理人', group: 'plant', signer: '', unitId: null },
    { name: '台北稽核人員', group: 'audit_review', signer: PEOPLE.chief.empId, unitId: null },
    { name: '稽核主管', group: 'audit_review', signer: PEOPLE.chief.empId, unitId: null },
  ])
})

test.afterAll(async () => {
  if (ID.plant) await admin.from('approval_route').delete().eq('plant_id', ID.plant)
  if (ID.plant) await admin.from('plant_coordinator').delete().eq('plant_id', ID.plant)
  await admin.from('plant').delete().eq('factory_code', FACTORY)
  await admin.from('tpl_template').delete().like('code', `${RUN}-%`)
  await admin.from('assessing_unit').delete().eq('name', UNIT)
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
  await unlistPeople(RUN)
})

test('稽核主管在簽核設定選人、改結構、新增流程；廠區管理員只能選人；其他人沒有這一頁（Q164）', async ({ page }) => {
  await fakeOms(page, EVERYONE, FACTORY)
  await actAs(page, PEOPLE.chief)

  // 發出自評表's steps: 1 自評範本管理 (in place of 題庫管理, Q165), 2 簽核設定 (Q164), neither marked 「新」 any more.
  await expect(page.getByRole('menuitem').filter({ has: page.getByTestId('nav-template-mgmt') })).toHaveText('1自評範本管理')
  await expect(page.getByRole('menuitem').filter({ hasText: '題庫管理' })).toHaveCount(0)
  await expect(page.getByRole('menuitem').filter({ has: page.getByTestId('nav-signoff-settings') })).toHaveText('2簽核設定')
  // The plant comes from the URL as on the other pages.
  await page.goto(`/admin/signoff-settings?plant=${encodeURIComponent(FACTORY)}`)
  await expect(page.getByTestId('signoff-title')).toContainText('簽核設定')
  // The list waits for every route and the plant's 自評範本, slower while other files run.
  await expect(page.getByTestId('signoff-list')).toContainText(`${FACTORY} ${RUN}廠・2 份自評範本`, { timeout: 20_000 })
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
  // The list reads every route again after the last pick, slower while other files run.
  await expect(page.getByTestId(`signoff-row-${T1}`)).toContainText('已就緒', { timeout: 20_000 })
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
  // The new route shows once the list has read every route again, slower on a database with every plant's routes.
  await expect(page.getByTestId('signoff-edit-branches')).toHaveText('完成', { timeout: 20_000 })
  await expect(page.getByTestId(`signoff-row-${T2}`)).not.toContainText('尚未建立流程')
  expect(ok(await admin.from('approval_route').select('id').eq('tpl_template_id', ID.t2!).eq('plant_id', ID.plant!))).toHaveLength(1)

  // 3. The old addresses land here (Q164): a route on its plant and 自評範本, 指派簽核人 on the same plant and 年度; 題庫管理's
  // land on 自評範本管理 (Q165).
  await page.goto(`/admin/flows/${ID.route}`)
  await expect(page).toHaveURL(new RegExp(`/admin/signoff-settings\\?plant=${FACTORY}&template=${ID.t1}$`))
  await expect(page.getByTestId('signoff-route-title')).toContainText(T1, { timeout: 20_000 })
  await page.goto(`/admin/assignment?plant=${FACTORY}&year=next`)
  await expect(page).toHaveURL(new RegExp(`/admin/signoff-settings\\?plant=${FACTORY}&year=next$`))
  await expect(page.getByTestId('signoff-year')).toContainText('下次發出')
  await page.goto('/admin/templates/some-old-id/edit')
  await expect(page).toHaveURL(/\/admin\/template-mgmt$/)
  await expect(page.getByTestId('tpl-title')).toHaveText('自評範本管理')
  await page.goto('/admin/assessing-units')
  await expect(page).toHaveURL(/\/admin\/template-mgmt\?tab=units$/)

  // 4. A 廠區管理員 gets the page for their plant: they pick signers, the structure is the 稽核室's.
  await actAs(page, PEOPLE.coordinator)
  await expect(page.getByRole('menuitem').filter({ has: page.getByTestId('nav-signoff-settings') })).toHaveText('簽核設定')
  await expect(page.getByTestId('nav-flows')).toHaveCount(0)
  await expect(page.getByTestId('nav-assignment')).toHaveCount(0)
  await page.getByTestId('nav-signoff-settings').click()
  await expect(page.getByTestId('signoff-plant')).toHaveText(`${FACTORY} ${RUN}廠`)
  await openRoute(page, T1)
  await expect(page.getByTestId(`branch-${UNIT}`).getByTestId('reassign')).not.toHaveCount(0)
  await expect(page.getByTestId('signoff-edit-branches')).toHaveCount(0)
  await expect(page.getByTestId('signoff-edit-merged')).toHaveCount(0)

  // 5. Anyone else has no entry; the address says whom the page is for.
  await actAs(page, PEOPLE.nobody)
  await expect(page.getByTestId('nav-records')).toBeVisible()
  await expect(page.getByTestId('nav-signoff-settings')).toHaveCount(0)
  await page.goto('/admin/signoff-settings')
  await expect(page.getByTestId('signoff-not-for-you')).toBeVisible()
})
