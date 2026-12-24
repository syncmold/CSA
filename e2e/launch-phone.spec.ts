import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 自評表發起 on a phone (mockup 15; 使用者 2026-12-17「全部都按照 mockup 做」): 年度 and the two 截止日 on top with the counts that
// filter the list, a row a 範本 × 廠區 with its tick, one button at the bottom saying how many it launches. A row that
// cannot be launched is grey, says why, links to where it is fixed and cannot be ticked. The rules are the desktop
// page's (launch-top-up.spec.ts, launch-departed.spec.ts); every /rest/v1 answer is made up here.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

// The year a site with nothing launched starts on (FIRST_YEAR, Q193), not the calendar's.
const THIS_YEAR = 2026
const PLANT_DUE = `${THIS_YEAR}-11-30`
const DUE = `${THIS_YEAR}-12-31`
/** The calendar open now (the other field's stays in the page, hidden), and its days that can be picked. */
const openCalendar = (page: Page) => page.locator('.ant-picker-dropdown:visible')
const OPEN_DAY = 'td.ant-picker-cell-in-view:not(.ant-picker-cell-disabled)'
const READY = { ready: true, no_steps: false, no_merge_steps: false, missing_units: [], unused_units: [], branch_first_step_not_editable: [], missing_links: [], audit_chief_not_last: false, pending_unit_points: 0, unassigned_steps: [] }
const UNASSIGNED = { ...READY, ready: false, unassigned_steps: [{ id: 's1', name: '自行檢查人員' }] }
const PLANTS = [
  { id: 'p-FQ', factory_code: 'FQ', name: '福清富群' },
  { id: 'p-GT', factory_code: 'GT', name: '敬得(觀音)' },
]

function candidate(template: string, plant: 'FQ' | 'GT', over: Record<string, unknown> = {}) {
  return {
    category_id: `c-${template}`, component: 'control_activities', cycle: `${template} 循環`, category_position: Number(template), version_no: 2,
    template_id: `t-${template}`, template_code: `E${template}_A00`, template_name: `${template} 循環`,
    plant_id: `p-${plant}`, factory_code: plant, plant_name: PLANTS.find((p) => p.factory_code === plant)!.name,
    route_id: `r-${template}-${plant}`, step_count: 6, problem: null, launch_check: READY, launched_years: [], ...over,
  }
}

/** FQ's two can be launched; GT's 01 has a 關卡 nobody is 指派 to, its 02 no route at all. */
const CANDIDATES = [
  candidate('01', 'FQ'),
  candidate('02', 'FQ'),
  candidate('01', 'GT', { problem: 'not_ready', launch_check: UNASSIGNED }),
  candidate('02', 'GT', { problem: 'no_route', route_id: null, step_count: 0, launch_check: null }),
]

async function mockApi(page: Page, candidates: unknown[], cycles: unknown[]): Promise<Request[]> {
  const launches: Request[] = []
  await page.route('**/rest/v1/**', async (r: Route) => {
    const request = r.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/employee_ref')) return r.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    if (path.endsWith('/rpc/tpl_launch_candidates')) return r.fulfill({ json: candidates })
    if (path.endsWith('/annual_cycle')) return r.fulfill({ json: cycles })
    if (path.endsWith('/plant')) return r.fulfill({ json: PLANTS })
    if (path.endsWith('/rpc/tpl_launch_signers')) return r.fulfill({ json: [] })
    if (path.endsWith('/rpc/tpl_launch_cycle')) {
      launches.push(request)
      return r.fulfill({ json: { ok: true, cycle_id: 'c1', top_up: cycles.length > 0, plant_due_date: PLANT_DUE, due_date: DUE, assessments: 1, checked: true } })
    }
    return r.fulfill({ json: [] })
  })
  return launches
}

const rowOf = (page: Page, text: string) => page.getByTestId('launch-row').filter({ hasText: text })
const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('lists a row a 範本 × 廠區, ticks only what can be launched, and launches what is ticked from the one button', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const launches = await mockApi(page, CANDIDATES, [])
  await page.goto('/admin/launch')

  await expect(page.getByTestId('phone-title')).toHaveText('自評表發起')
  // Nothing launched yet: the year to launch is this one.
  await expect(page.getByTestId('year-select')).toContainText(`${THIS_YEAR}（下次發起）`)
  await expect(page.locator('table')).toHaveCount(0)
  // The counts that filter the list.
  await expect(page.getByTestId('launch-status-all')).toHaveText('全部4')
  await expect(page.getByTestId('launch-status-ready')).toHaveText('可發起2')
  await expect(page.getByTestId('launch-status-problem')).toHaveText('還不能發起2')
  await expect(page.getByTestId('launch-status-launched')).toHaveText('已發起0')

  // What can be launched is ticked and says how many 關; what cannot is grey, says why and where to fix it, and has no tick to give.
  await expect(page.getByTestId('launch-row')).toHaveCount(4)
  const ready = rowOf(page, 'E01_A00').filter({ hasText: 'FQ' })
  await expect(ready).toContainText('第 2 版・FQ 福清富群')
  await expect(ready.getByTestId('candidate-ready')).toHaveText('可發起・6 關')
  await expect(ready.getByRole('checkbox')).toBeChecked()
  const unassigned = rowOf(page, 'E01_A00').filter({ hasText: 'GT' })
  await expect(unassigned.getByTestId('candidate-unassigned')).toContainText('還沒指派')
  await expect(unassigned.getByRole('link', { name: '去指派' })).toHaveAttribute('href', '/admin/signoff-settings?plant=GT&template=t-01')
  await expect(unassigned.getByRole('checkbox')).toBeDisabled()
  await expect(unassigned.getByRole('checkbox')).not.toBeChecked()
  const noRoute = rowOf(page, 'E02_A00').filter({ hasText: 'GT' })
  await expect(noRoute.getByTestId('candidate-no_route')).toContainText('沒有簽核流程')
  await expect(noRoute.getByRole('link', { name: '去新增流程' })).toBeVisible()
  await expect(noRoute.getByRole('checkbox')).toBeDisabled()
  await expect(page.getByTestId('launch-select-all')).toContainText('全選可發起的 2 張')
  await expect(page.getByTestId('launch-count')).toHaveText('全部廠區　已勾選 2／2 張')
  await expect(page.getByTestId('launch-blocked')).toHaveCount(0)

  // Without the two 截止日 (Q195) the button waits and the bar says what is missing.
  const submit = page.getByTestId('launch-submit')
  await expect(submit).toHaveText('發起 2 張自評表')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('launch-bar')).toContainText('先選廠區截止日與稽核截止日才能發起。')
  await expect(submit).toBeInViewport({ ratio: 1 })
  expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.getByTestId('launch-plant-due').click()
  await openCalendar(page).locator(OPEN_DAY).last().click()
  await expect(openCalendar(page)).toHaveCount(0)
  await expect(submit).toBeDisabled()
  await page.getByTestId('launch-audit-due').click()
  await openCalendar(page).locator(OPEN_DAY).last().click()
  await expect(submit).toBeEnabled()
  await expect(page.getByTestId('launch-bar')).toContainText('發起時會把範本版本、自評單位與簽核流程凍結進每張自評表。')

  // A tick taken off is left out; 全選 puts every launchable one back, and takes them all off.
  await rowOf(page, 'E02_A00').filter({ hasText: 'FQ' }).getByRole('checkbox').click()
  await expect(submit).toHaveText('發起 1 張自評表')
  await expect(page.getByTestId('launch-select-all')).toHaveAttribute('aria-checked', 'mixed')
  await page.getByTestId('launch-select-all').click()
  await expect(submit).toHaveText('發起 2 張自評表')
  await page.getByTestId('launch-select-all').click()
  await expect(submit).toHaveText('發起 0 張自評表')
  await expect(submit).toBeDisabled()
  await ready.getByRole('checkbox').click()
  await expect(submit).toHaveText('發起 1 張自評表')
  await noSidewaysScroll(page)

  // The same confirmation as the desktop page, then only the ticked combination is sent.
  await submit.click()
  await expect(page.getByTestId('launch-confirm')).toContainText('發起範圍：FQ 福清富群 1 張')
  await page.getByRole('button', { name: '發起', exact: true }).click()
  await expect(page.getByTestId('launch-outcome')).toContainText(`已發起 ${THIS_YEAR} 年度作業：1 張自評表`)
  expect(launches).toHaveLength(1)
  expect(launches[0]!.postDataJSON()).toMatchObject({ p_year: THIS_YEAR, p_combos: [{ template_id: 't-01', plant_id: 'p-FQ' }] })
})

test('the counts and the filter sheet cut the list down, and only what is shown is counted', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, CANDIDATES, [])
  await page.goto('/admin/launch')
  await expect(page.getByTestId('launch-row')).toHaveCount(4)

  await page.getByTestId('launch-status-problem').click()
  await expect(page.getByTestId('launch-row')).toHaveCount(2)
  await expect(page.getByTestId('launch-select-all')).toBeDisabled()
  await page.getByTestId('launch-status-launched').click()
  await expect(page.getByTestId('launch-empty')).toHaveText('沒有符合篩選的組合。')
  await page.getByTestId('launch-status-all').click()

  // 廠區 and 範本 are behind the top bar's button, with the years launched so far.
  await page.getByTestId('launch-filter').click()
  const sheet = page.getByTestId('launch-filter-sheet')
  await expect(sheet.getByTestId('launched-years')).toHaveText('尚未發起任何年度')
  await sheet.getByTestId('launch-plants').click()
  await page.locator('.ant-select-item-option', { hasText: 'GT 敬得(觀音)' }).click()
  await page.getByTestId('launch-filter-done').click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByTestId('launch-row')).toHaveCount(2)
  await expect(page.getByTestId('launch-status-all')).toHaveText('全部2')
  await expect(page.getByTestId('launch-count')).toHaveText('GT 敬得(觀音)　已勾選 0／0 張')
  await expect(page.getByTestId('launch-filter')).toHaveAttribute('aria-label', '篩選廠區與範本（已套用）')

  await page.getByTestId('launch-filter').click()
  await page.getByTestId('launch-filter-clear').click()
  await page.getByTestId('launch-filter-done').click()
  await expect(page.getByTestId('launch-row')).toHaveCount(4)
  await noSidewaysScroll(page)
})

test('a year launched already is topped up: its 截止日 kept, what went out greyed, the button says 補發', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const launches = await mockApi(
    page,
    [candidate('01', 'FQ', { launched_years: [THIS_YEAR] }), candidate('02', 'FQ'), candidate('01', 'GT', { problem: 'not_ready', launch_check: UNASSIGNED })],
    [{ year: THIS_YEAR, plant_due_date: PLANT_DUE, due_date: DUE, assessment: [{ count: 1 }] }],
  )
  await page.goto(`/admin/launch?year=${THIS_YEAR}`)

  await expect(page.getByTestId('year-select')).toContainText(`${THIS_YEAR}（已發起）`)
  await expect(page.getByTestId('launch-plant-due-kept')).toHaveText(PLANT_DUE)
  await expect(page.getByTestId('launch-audit-due-kept')).toHaveText(DUE)
  await expect(page.getByTestId('launch-hero')).toContainText(`都沿用 ${THIS_YEAR} 年度，不能改`)
  await expect(page.getByTestId('launch-plant-due').or(page.getByTestId('launch-audit-due'))).toHaveCount(0)
  await expect(page.getByTestId('already-launched')).toContainText(`${THIS_YEAR} 年度已發起 1 張（廠區截止日 ${PLANT_DUE}、稽核截止日 ${DUE}）`)
  const launched = rowOf(page, 'E01_A00').filter({ hasText: 'FQ' })
  await expect(launched.getByTestId('candidate-launched')).toHaveText('已發起')
  await expect(launched.getByRole('checkbox')).toBeDisabled()

  const submit = page.getByTestId('launch-submit')
  await expect(submit).toHaveText('補發 1 張自評表')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.getByTestId('launch-confirm')).toContainText(`廠區截止日 ${PLANT_DUE}、稽核截止日 ${DUE}（沿用 ${THIS_YEAR} 年度）`)
  await page.getByRole('button', { name: '補發', exact: true }).click()
  await expect(page.getByTestId('launch-outcome')).toContainText(`已補發 ${THIS_YEAR} 年度：1 張自評表`)
  expect(launches[0]!.postDataJSON()).toMatchObject({ p_year: THIS_YEAR, p_plant_due_date: PLANT_DUE, p_due_date: DUE, p_combos: [{ template_id: 't-02', plant_id: 'p-FQ' }] })
})

test('a wider window keeps the table', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signInAsAuditAdmin(page)
  await mockApi(page, CANDIDATES, [])
  await page.goto('/admin/launch')
  await expect(page.getByTestId('launch-table').locator('tbody tr.ant-table-row')).toHaveCount(4)
  await expect(page.getByTestId('launch-hero')).toHaveCount(0)
  // There a row with something missing is still ticked and holds the launch back, as before.
  await expect(page.getByTestId('launch-blocked')).toBeVisible()
  await expect(page.getByTestId('launch-count')).toHaveText('全部廠區　已勾選 4／4 個組合')
})
