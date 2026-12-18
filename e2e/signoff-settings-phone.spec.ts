import { expect as baseExpect, test, type Page } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admin, insertRow, listPeople, loginAs, makePlantTplTemplate, makeTplRoute, ok, promoteToAuditAdmin, requirePostgrest, unlistPeople } from '../tests/db/helpers'
import { actAs, type Person } from './support/mainFlow'
import { fakeOms } from './support/signoffSettings'

// 簽核設定 on a phone (mockups 17, 18; 使用者 2026-12-17「全部都按照 mockup 做」), against the real Postgres＋PostgREST: two
// levels on one address. The list: the plants as a strip of buttons, the counts of each state, the 評估類別 folded, each
// 自評範本 with what is left; the 年度 and the 指派表 under the top bar's 「⋯」. One 自評範本: its route from top to bottom,
// 選人／換人 in a sheet (assign_route_signer), the structure under 「⋯」, and 回清單. OMS's channel is faked: every 工號 is 在職.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
// The list waits for every route and the plant's 自評範本, and each pick reads them again: slower while other files run.
const expect = baseExpect.configure({ timeout: 20_000 })
test.setTimeout(180_000)

const RUN = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
const FACTORY = `${RUN}P`
const UNIT = `${RUN}資材`
// One per 評估類別 at a plant: T1 is 採購及付款循環, T2 is 銷售及收款循環.
const T1 = `${RUN}-PU`
const T2 = `${RUN}-SA`

const PEOPLE = {
  chief: { empId: `${RUN}A`, name: '手機稽核主管' },
  coordinator: { empId: `${RUN}U`, name: '手機廠區管理員' },
  checker: { empId: `${RUN}W1`, name: '手機自檢' },
  manager: { empId: `${RUN}W2`, name: '手機主管' },
  plantManager: { empId: `${RUN}W3`, name: '手機經理人' },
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

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

/** Opens the sheet with `open`, then picks `p` there by their complete 工號, asked of OMS. Choosing is the save. */
async function pickInSheet(page: Page, open: () => Promise<void>, p: Person) {
  await open()
  const sheet = page.getByTestId('signoff-pick-sheet')
  const select = sheet.getByTestId('plant-employee-select')
  await select.click()
  await select.locator('input').fill(p.empId)
  // antd draws the open list apart from the page, with no role to find its options by.
  await page.locator('.ant-select-dropdown').last().locator('.ant-select-item-option', { hasText: p.name }).click()
  await expect(sheet).toBeHidden()
}

test('手機上的簽核設定：清單選廠區與範本，進一份範本逐關選人，再回清單（mockup 17、18）', async ({ page }) => {
  await fakeOms(page, EVERYONE, FACTORY)
  await actAs(page, PEOPLE.chief)
  await page.goto(`/admin/signoff-settings?plant=${encodeURIComponent(FACTORY)}`)

  // The list (17): the page's name and the 年度 in the top bar, the plants as a strip, no dropdown and no page header.
  await expect(page.getByTestId('signoff-count')).toHaveText('2 份自評範本')
  await expect(page.getByTestId('phone-title')).toHaveText('簽核設定')
  await expect(page.getByTestId('top-bar')).toContainText('下次發出')
  await expect(page.getByTestId('open-menu')).toBeVisible()
  await expect(page.getByTestId('signoff-title')).toHaveCount(0)
  await expect(page.getByTestId('signoff-year')).toHaveCount(0)
  await expect(page.getByTestId('signoff-plant')).toHaveRole('radiogroup')
  await expect(page.getByTestId(`signoff-plant-${FACTORY}`)).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('signoff-plant-name')).toHaveText(`${FACTORY} ${RUN}廠`)
  await expect(page.getByTestId('signoff-count-ready')).toContainText('0')
  await expect(page.getByTestId('signoff-count-assign')).toContainText('1')
  await expect(page.getByTestId('signoff-count-broken')).toContainText('1')
  // The first 評估類別 with something left starts open; tapping its heading folds it.
  await expect(page.getByTestId('signoff-group-control_activities')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId(`signoff-row-${T1}`)).toContainText('待指派 3 關')
  await expect(page.getByTestId(`signoff-row-${T2}`)).toContainText('尚未建立流程')
  await noSidewaysScroll(page)
  await page.getByTestId('signoff-group-control_activities').click()
  await expect(page.getByTestId(`signoff-row-${T1}`)).toHaveCount(0)
  await expect(page.getByTestId('signoff-group-control_activities')).toContainText('待指派 1')
  await page.getByTestId('signoff-group-control_activities').click()

  // 「⋯」 holds the 年度 and the 指派表.
  await page.getByTestId('signoff-more').click()
  await expect(page.getByTestId('signoff-year-next')).toContainText('下次發出')
  await expect(page.getByTestId('assignment-download')).toBeVisible()
  await expect(page.getByTestId('assignment-import')).toBeVisible()
  await page.keyboard.press('Escape')

  // One 自評範本 (18): its name and the way back in the top bar, the route from top to bottom.
  await page.getByTestId(`signoff-row-${T1}`).click()
  await expect(page).toHaveURL(new RegExp(`template=${ID.t1}`))
  await expect(page.getByTestId('phone-title')).toContainText(T1)
  await expect(page.getByTestId('top-bar')).toContainText(`${FACTORY} ${RUN}廠・簽核流程`)
  await expect(page.getByTestId('phone-back')).toBeVisible()
  await expect(page.getByTestId('signoff-plant')).toHaveCount(0)
  await expect(page.getByTestId('signoff-route-line')).toContainText('還有 3 關沒有簽核人')
  const branch = page.getByTestId(`branch-${UNIT}`)
  await expect(branch.getByTestId('branch-step')).toHaveCount(2)
  await expect(branch.getByTestId('branch-step').nth(0)).toContainText('還沒有簽核人')
  await expect(page.getByTestId('merge-band')).toContainText('這個單位完成才往下')
  const merged = page.getByTestId('signoff-merged-steps').getByTestId('merged-step')
  await expect(merged).toHaveCount(3)
  await expect(page.getByTestId('step-pick')).toHaveCount(3)
  // T2 has no route, so nothing else waits for a signer: the bottom bar only leads back.
  await expect(page.getByTestId('signoff-back')).toBeVisible()
  await expect(page.getByTestId('signoff-next')).toHaveCount(0)
  await noSidewaysScroll(page)

  // 選人 opens the sheet; choosing is the save (assign_route_signer), and the 關卡 then offers 換人.
  await pickInSheet(page, () => branch.getByTestId('branch-step').nth(0).getByTestId('step-pick').click(), PEOPLE.checker)
  await expect(branch.getByTestId('branch-step').nth(0)).toContainText(PEOPLE.checker.name)
  await expect(branch.getByTestId('branch-step').nth(0).getByTestId('reassign')).toBeVisible()
  await pickInSheet(page, () => branch.getByTestId('branch-step').nth(1).getByTestId('step-pick').click(), PEOPLE.manager)
  await expect(branch.getByTestId('branch-step').nth(1)).toContainText(PEOPLE.manager.name)
  await pickInSheet(page, () => merged.filter({ hasText: '廠區經理人' }).getByTestId('step-pick').click(), PEOPLE.plantManager)
  await expect(merged.filter({ hasText: '廠區經理人' })).toContainText(PEOPLE.plantManager.name)
  await expect(page.getByTestId('signoff-route-line')).toContainText('流程通過，每一關都有人')
  const signers = Object.fromEntries(
    (ok(await admin.from('route_step').select('name,signer_emp_id').eq('route_id', ID.route!)) as { name: string; signer_emp_id: string }[]).map((s) => [s.name, s.signer_emp_id]),
  )
  expect(signers).toMatchObject({
    [`自行檢查人員－${UNIT}`]: PEOPLE.checker.empId,
    [`部門主管－${UNIT}`]: PEOPLE.manager.empId,
    廠區經理人: PEOPLE.plantManager.empId,
  })
  // 換人's sheet says who is on the 關卡 now; closing it changes nothing.
  await branch.getByTestId('branch-step').nth(0).getByTestId('reassign').click()
  await expect(page.getByTestId('signoff-pick-sheet')).toContainText(`換人：自行檢查人員－${UNIT}`)
  await expect(page.getByTestId('signoff-pick-sheet')).toContainText(`現在是 ${PEOPLE.checker.name}`)
  await page.getByTestId('signoff-pick-sheet').getByRole('button', { name: '關閉' }).click()
  await expect(page.getByTestId('signoff-pick-sheet')).toBeHidden()

  // 「⋯」 here: 修改流程結構 opens every 關卡's 修改 and the buttons that add one; 刪除流程 asks for the 編號 first.
  await page.getByTestId('signoff-more').click()
  await page.getByTestId('signoff-edit-structure').click()
  await expect(page.getByTestId('signoff-editing')).toBeVisible()
  await expect(page.getByTestId('reassign')).toHaveCount(0)
  await expect(page.getByTestId('add-branch-step')).toBeVisible()
  await expect(page.getByTestId('add-step')).toBeVisible()
  await merged.filter({ hasText: '廠區經理人' }).getByTestId('step-edit').click()
  await expect(page.getByTestId('step-edit-open')).toBeVisible()
  await expect(page.getByTestId('step-down')).toBeVisible()
  await expect(page.getByTestId('step-delete')).toBeVisible()
  await page.keyboard.press('Escape')
  await noSidewaysScroll(page)
  await page.getByTestId('signoff-edit-done').click()
  await expect(page.getByTestId('signoff-editing')).toHaveCount(0)
  await page.getByTestId('signoff-more').click()
  await page.getByTestId('signoff-delete-route').click()
  await expect(page.getByTestId('signoff-delete-route-code')).toBeVisible()
  await page.getByTestId('signoff-delete-route-modal').getByRole('button', { name: '取消' }).click()
  await expect(page.getByTestId('signoff-delete-route-code')).toHaveCount(0)

  // Back to the list, as it was left; T1 is 已就緒 now.
  await page.getByTestId('phone-back').click()
  await expect(page).not.toHaveURL(/template=/)
  await expect(page.getByTestId('phone-title')).toHaveText('簽核設定')
  await expect(page.getByTestId(`signoff-row-${T1}`)).toContainText('已就緒')
  await expect(page.getByTestId('signoff-count-ready')).toContainText('1')

  // A 自評範本 without a route: that there is none, and 新增流程 for whoever may make one.
  await page.getByTestId(`signoff-row-${T2}`).click()
  await expect(page.getByTestId('phone-title')).toContainText(T2)
  await expect(page.getByTestId('signoff-route-line')).toContainText('尚未建立流程')
  await expect(page.getByTestId('signoff-create-route')).toBeVisible()
  await page.getByTestId('signoff-back').click()
  await expect(page.getByTestId('signoff-count')).toBeVisible()

  // A 廠區管理員 of one plant: no strip, the plant by name; they 換人 but the structure is not theirs, so no 「⋯」 on a route.
  await actAs(page, PEOPLE.coordinator)
  await page.goto('/admin/signoff-settings')
  await expect(page.getByTestId('signoff-plant')).toHaveText(`${FACTORY} ${RUN}廠`)
  await expect(page.getByTestId('signoff-count')).toHaveText('1 份自評範本')
  await page.getByTestId('signoff-group-control_activities').click()
  await page.getByTestId(`signoff-row-${T1}`).click()
  await expect(page.getByTestId(`branch-${UNIT}`).getByTestId('reassign')).toHaveCount(2)
  await expect(page.getByTestId('signoff-more')).toHaveCount(0)
})
