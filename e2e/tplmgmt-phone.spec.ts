import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 自評範本管理 on a phone (mockups 19–22; 使用者 2026-12-17「全部都按照 mockup 做」): the three tabs under the top bar,
// 範本選用 a plant at a time, 範本版本庫 as rows filtered by the state chips, 自評單位 a template at a time with a row a
// plant, and a 範本版本 as a card over an indented outline. Every answer is made up here, and nothing may be written.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const SY = { id: 'p-sy', factory_code: 'SY', name: '台北總公司' }
const KH = { id: 'p-kh', factory_code: 'KH', name: '東莞冠皇' }
const OTHER = { id: 'p-other', factory_code: 'OTHER', name: '其他廠區' }
const PLANTS = [SY, KH, OTHER]

const CATEGORIES = [
  { id: 'c-env', component: 'control_environment', cycle: null, position: 1 },
  { id: 'c-sale', component: 'control_activities', cycle: '銷售及收款循環', position: 2 },
  { id: 'c-buy', component: 'control_activities', cycle: '採購及付款循環', position: 3 },
]

const UNITS = [
  { id: 'u-pending', name: '待指定單位' },
  { id: 'u-none', name: '無自評單位' },
  { id: 'u-sales', name: '業務單位' },
  { id: 'u-fin', name: '財會單位' },
  { id: 'u-admin', name: '管理單位' },
]

const version = (id: string, no: number, status: string, over: Record<string, unknown> = {}) => ({
  id, no, status, from_no: no > 1 ? no - 1 : null, note: no > 1 ? '配合新辦法修訂' : '', element_unit_id: null,
  created_at: '2026-11-30T02:00:00Z', created_by: 'ZZ0001', created_by_name: '測試稽核管理者',
  submitted_at: status === 'editing' ? null : '2026-12-01T02:00:00Z', submitted_by: null, submitted_by_name: null,
  approved_at: status === 'effective' ? '2026-12-02T02:00:00Z' : null, approved_by: null, approved_by_name: null, retired_at: null,
  updated_at: '2026-12-02T05:54:00Z', updated_by: 'ZZ0001', updated_by_name: '測試稽核管理者', ...over,
})
const template = (id: string, code: string, name: string, category_id: string, tpl_version: unknown[]) => ({
  id, code, name, category_id, editable: true, updated_at: '2026-12-02T05:54:00Z', updated_by: 'ZZ0001', updated_by_name: '測試稽核管理者', tpl_version,
})
const TEMPLATES = [
  template('t-env', 'C00_A00', '控制環境', 'c-env', [version('v-env-1', 1, 'effective', { element_unit_id: 'u-admin' })]),
  template('t-esa', 'ESA_A00', '銷售及收款循環', 'c-sale', [version('v-esa-1', 1, 'effective'), version('v-esa-2', 2, 'pending')]),
  template('t-epr', 'EPR_A00', '採購及付款循環', 'c-buy', [version('v-epr-1', 1, 'editing')]),
]

const YEAR = 2027
const pick = (plant: { id: string }, category_id: string, template_id: string | null) => ({
  plant_id: plant.id, category_id, template_id, not_applicable: template_id === null, source_year: YEAR,
})
// SY has no 採購及付款循環; 其他廠區 has not chosen a 控制環境 yet.
const SELECTION = [
  pick(SY, 'c-env', 't-env'), pick(SY, 'c-sale', 't-esa'), pick(SY, 'c-buy', null),
  pick(KH, 'c-env', 't-env'), pick(KH, 'c-sale', 't-esa'), pick(KH, 'c-buy', 't-epr'),
  pick(OTHER, 'c-sale', 't-esa'), pick(OTHER, 'c-buy', 't-epr'),
]

const point = (key: string, position: number, text: string, unitIds: string[], is_reverse = false) => ({
  id: `cp-${key}`, key, position, text, code: null, is_reverse, tpl_control_point_unit: unitIds.map((assessing_unit_id, i) => ({ position: i + 1, assessing_unit_id })),
})
const section = (key: string, position: number, name: string, level: number, code: string | null, points: unknown[]) => ({
  id: `s-${key}`, key, position, name, level, code, tpl_control_point: points,
})
const ESA = (first: string) => [
  section('a', 1, '客戶授信作業', 1, null, [
    point('k1', 1, first, ['u-sales']),
    point('k2', 2, '是否定期與客戶對帳？', ['u-sales', 'u-fin'], true),
  ]),
  section('b', 2, '報價', 2, '1.1', [point('k3', 1, '報價是否經主管核准？', ['u-sales'])]),
]
const CONTENT: Record<string, unknown[]> = {
  'v-esa-1': ESA('客戶之信用額度是否經核准？'),
  'v-esa-2': ESA('客戶之信用額度是否經權責主管核准？'),
  'v-epr-1': [section('p', 1, '請購作業', 1, null, [point('e1', 1, '請購是否經核准？', ['u-pending'])])],
  'v-env-1': [section('e', 1, '誠信與道德', 1, null, [point('c1', 1, '是否訂有行為準則？', []), point('c2', 2, '是否宣導行為準則？', [])])],
}
const EVENTS = [
  { id: 2, version_no: 2, kind: 'submitted', reason: null, at: '2026-12-10T03:00:00Z', by: 'ZZ0001', by_name: '測試稽核管理者' },
  { id: 1, version_no: 1, kind: 'approved', reason: null, at: '2026-12-02T03:00:00Z', by: 'ZZ0001', by_name: '測試稽核管理者' },
]
// KH answers the first 銷售 question with 財會; on 控制環境 KH has its own unit and SY sets its questions one by one.
const PLANT_UNITS: Record<string, unknown[]> = {
  't-esa': [{ plant_id: KH.id, point_key: 'k1', position: 1, assessing_unit_id: 'u-fin' }],
  't-env': [{ plant_id: SY.id, point_key: 'c1', position: 1, assessing_unit_id: 'u-fin' }],
}

/** Answers every read of the pages; anything that would write is noted in the list it returns. */
async function mockApi(page: Page) {
  const writes: string[] = []
  await page.route('**/rest/v1/**', async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const table = url.pathname.split('/rest/v1/')[1] ?? ''
    const eq = (column: string) => url.searchParams.get(column)?.replace(/^eq\./, '') ?? ''
    if (request.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
    if (table === 'rpc/tpl_selection_for') return route.fulfill({ json: SELECTION })
    if (table === 'rpc/tpl_launch_years') return route.fulfill({ json: [] })
    if (request.method() !== 'GET') {
      // The other pages' own calls (the menu's counts, the usage log) are not this page's writes.
      if (table.startsWith('rpc/tpl_') || !table.startsWith('rpc/')) writes.push(`${request.method()} ${table}`)
      return route.fulfill({ json: [] })
    }
    if (table === 'employee_ref') return route.fulfill({ json: [{ audit_role: 'audit_admin', viewer_plant_ids: [] }] })
    if (table === 'annual_cycle') return route.fulfill({ json: [{ year: YEAR - 1 }] })
    if (table === 'tpl_selection_year') return route.fulfill({ json: [{ year: YEAR }] })
    if (table === 'plant') return route.fulfill({ json: PLANTS })
    if (table === 'tpl_category') return route.fulfill({ json: CATEGORIES })
    if (table === 'tpl_template') return route.fulfill({ json: TEMPLATES })
    if (table === 'assessing_unit') return route.fulfill({ json: UNITS })
    if (table === 'tpl_section') return route.fulfill({ json: CONTENT[eq('version_id')] ?? [] })
    if (table === 'tpl_event') return route.fulfill({ json: eq('template_id') === 't-esa' ? EVENTS : [] })
    if (table === 'tpl_plant_unit') return route.fulfill({ json: PLANT_UNITS[eq('template_id')] ?? [] })
    if (table === 'tpl_plant_element_unit') return route.fulfill({ json: eq('template_id') === 't-env' ? [{ plant_id: KH.id, assessing_unit_id: 'u-sales' }] : [] })
    if (table === 'tpl_plant_per_point') return route.fulfill({ json: eq('template_id') === 't-env' ? [{ plant_id: SY.id }] : [] })
    return route.fulfill({ json: [] })
  })
  return writes
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('範本選用 reads one plant at a time: a strip of plants, a row a 評估類別, and a sheet to choose another template', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt')
  await expect(page.getByTestId('tpl-title')).toHaveText('自評範本管理')
  // No page header and no table on a phone; the three tabs sit under the top bar, 待核定 counted on 範本版本庫.
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByTestId('tpl-tab-selection')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('tpl-pending-badge')).toContainText('1')

  // The plants are square buttons side by side, never a dropdown; 其他廠區 goes by its name, not by a code.
  const strip = page.getByTestId('tpl-plants')
  await expect(strip.getByRole('radio')).toHaveCount(3)
  await expect(page.getByTestId('tpl-plant-SY')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('tpl-plant-OTHER')).toHaveText('其他廠區')
  expect((await page.getByTestId('tpl-plant-SY').boundingBox())!.height).toBeGreaterThanOrEqual(36)
  await expect(page.getByTestId('tpl-plant-name')).toHaveText('SY 台北總公司')
  // The newest launched year, whose batches may still be going out (Q193).
  await expect(page.getByTestId('tpl-year')).toContainText(`${YEAR - 1} 年度`)
  await expect(page.getByTestId('tpl-launched')).toHaveText('已發起 0 張')

  await expect(page.getByTestId('tpl-cell-SY-1')).toContainText('C00_A00・第 1 版')
  await expect(page.getByTestId('tpl-cell-SY-2')).toContainText('ESA_A00・第 1 版')
  await expect(page.getByTestId('tpl-cell-SY-3')).toContainText('本廠沒有這份')
  await expect(page.getByTestId('tpl-selection-note')).toContainText('同一個底色＝同一份自評範本')
  await noSidewaysScroll(page)

  // Another plant: its own column. A template with no 生效 version says so; a 評估類別 not chosen yet is flagged.
  await page.getByTestId('tpl-plant-KH').click()
  await expect(page.getByTestId('tpl-plant-name')).toHaveText('KH 東莞冠皇')
  await expect(page.getByTestId('tpl-cell-KH-3')).toContainText('EPR_A00')
  await expect(page.getByTestId('tpl-cell-KH-3')).toContainText('沒有生效版本')
  await page.getByTestId('tpl-plant-OTHER').click()
  await expect(page.getByTestId('tpl-plant-name')).toHaveText('其他廠區')
  await expect(page.getByTestId('tpl-cell-OTHER-1')).toContainText('尚未選擇')

  // A row opens the choices of its 評估類別; nothing is saved until 「改用這份」, which waits for a change.
  await page.getByTestId('tpl-cell-OTHER-2').click()
  const sheet = page.getByTestId('tpl-pick-sheet')
  await expect(sheet).toContainText('銷售及收款循環')
  await expect(sheet.getByTestId('tpl-pick-ESA_A00')).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.getByTestId('tpl-pick-ESA_A00')).toContainText('3 個廠區')
  await expect(sheet.getByTestId('tpl-pick-na')).toBeVisible()
  await expect(sheet.getByTestId('tpl-pick-none')).toBeVisible()
  await expect(sheet.getByTestId('tpl-pick-ok')).toBeDisabled()
  await expect(sheet.getByTestId('tpl-pick-ok')).toBeInViewport({ ratio: 1 })
  await sheet.getByLabel('關閉').click()
  await expect(sheet).toBeHidden()

  // The year stays a choice: the next launch's and the launched ones, no later one to change by mistake (Q193).
  await page.getByTestId('tpl-year').click()
  await expect(page.getByTestId('tpl-year-sheet').getByRole('radio')).toHaveCount(2)
  await expect(page.getByTestId(`tpl-year-${YEAR - 1}`)).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId(`tpl-year-${YEAR}`)).toContainText('下次發起')
  await page.getByTestId(`tpl-year-${YEAR}`).click()
  await expect(page.getByTestId('tpl-year')).toContainText(`${YEAR} 年度`)
  expect(writes).toEqual([])
})

test('範本版本庫 lists the templates under their 組成要素, filtered by the state chips and the search', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt?tab=library')
  await expect(page.getByTestId('tpl-tab-library')).toHaveAttribute('aria-selected', 'true')
  // 新增自評範本 is the + in the top bar.
  await expect(page.getByTestId('tpl-create')).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)

  await expect(page.getByTestId('tpl-pill-all')).toContainText('3')
  await expect(page.getByTestId('tpl-pill-effective')).toContainText('2')
  await expect(page.getByTestId('tpl-pill-pending')).toContainText('1')
  await expect(page.getByTestId('tpl-pill-editing')).toContainText('1')
  const list = page.getByTestId('tpl-library')
  await expect(list.locator('[data-testid^="tpl-row-"]')).toHaveCount(3)
  await expect(page.getByTestId('tpl-row-C00_A00')).toContainText('選用 2 廠・SY、KH')
  // The row shows the newest version and says which one a launch uses; 其他廠區 by its name.
  await expect(page.getByTestId('tpl-row-ESA_A00')).toContainText('選用 3 廠')
  await expect(page.getByTestId('tpl-row-ESA_A00')).toContainText('發起時用第 1 版')
  await expect(page.getByTestId('tpl-row-ESA_A00')).toContainText(/第 2 版\s*待核定/)
  await expect(page.getByTestId('tpl-row-EPR_A00')).toContainText('選用 2 廠・KH、其他廠區')
  await expect(page.getByTestId('tpl-row-EPR_A00')).toContainText(/第 1 版\s*編修中/)
  await noSidewaysScroll(page)

  await page.getByTestId('tpl-pill-effective').click()
  await expect(list.locator('[data-testid^="tpl-row-"]')).toHaveCount(2)
  await expect(page.getByTestId('tpl-row-ESA_A00')).toContainText(/第 1 版\s*生效/)
  await page.getByTestId('tpl-pill-all').click()
  await page.getByTestId('tpl-search').fill('epr')
  await expect(list.locator('[data-testid^="tpl-row-"]')).toHaveCount(1)
  await page.getByTestId('tpl-search').fill('沒有這個')
  await expect(page.getByTestId('tpl-library-empty')).toBeVisible()
  await page.getByTestId('tpl-search').fill('')

  // 首頁's 前往核定 (?comp=pending) lands on the 待核定 chip; its row opens the version that waits.
  await page.goto('/admin/template-mgmt?tab=library&comp=pending')
  await expect(page.getByTestId('tpl-pill-pending')).toHaveAttribute('aria-checked', 'true')
  await expect(list.locator('[data-testid^="tpl-row-"]')).toHaveCount(1)
  await page.getByTestId('tpl-row-ESA_A00').click()
  await expect(page).toHaveURL(/\/admin\/template-mgmt\/t-esa\?no=2$/)
  expect(writes).toEqual([])
})

test('自評單位 shows a template’s default units and a row a plant; a plant’s 控制要點 open on their own screen', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt?tab=units&template=t-esa')
  await expect(page.getByTestId('tpl-units-template')).toContainText('ESA_A00')
  await expect(page.getByTestId('tpl-units-default')).toContainText('業務單位、財會單位')
  await expect(page.getByTestId('tpl-units-default')).toContainText(/第 1 版\s*生效/)
  const rows = page.getByTestId('tpl-units-plant-row')
  await expect(rows).toHaveCount(3)
  await expect(page.getByTestId('tpl-units-count')).toHaveText('另外指定 1 個')
  await expect(rows.nth(0).getByTestId('tpl-units-kind')).toHaveText('同預設')
  await expect(rows.nth(1)).toContainText('KH 東莞冠皇')
  await expect(rows.nth(1).getByTestId('tpl-units-kind')).toHaveText('另外指定')
  await expect(rows.nth(2)).toContainText('其他廠區')
  await expect(page.getByRole('table')).toHaveCount(0)
  await noSidewaysScroll(page)

  // 完整說明 and 自評單位清單 are a tap away; the desktop's all-plants table only inside its own scrolling sheet.
  await page.getByTestId('tpl-units-more').click()
  await expect(page.getByTestId('tpl-units-rules')).toContainText('單位跟著廠區')
  await page.getByTestId('tpl-units-rules').getByLabel('關閉').click()
  await page.getByTestId('tpl-units-list').click()
  await expect(page.getByTestId('tpl-units-list-sheet')).toContainText('無自評單位')
  await page.getByTestId('tpl-units-list-sheet').getByLabel('關閉').click()
  await page.getByTestId('tpl-units-compare').click()
  await expect(page.getByTestId('tpl-units-compare-sheet').getByRole('table')).toBeVisible()
  await noSidewaysScroll(page)
  await page.getByTestId('tpl-units-compare-sheet').getByLabel('關閉').click()

  // 「改」: the plant's 控制要點 as the template's outline, its own units in place of the default's.
  await rows.nth(1).getByTestId('tpl-units-change').click()
  await expect(page).toHaveURL(/detail=p-kh/)
  await expect(page.getByTestId('phone-title')).toContainText('KH 東莞冠皇')
  await expect(page.getByTestId('tpl-tab-units')).toHaveCount(0)
  await expect(page.getByTestId('tpl-units-count')).toHaveText('KH 另外指定 1 個控制要點，共 3 個')
  const points = page.getByTestId('tpl-units-row')
  await expect(points).toHaveCount(3)
  await expect(points.nth(0).getByTestId('tpl-units-own')).toContainText('財會單位')
  await expect(points.nth(0).getByTestId('tpl-units-restore')).toBeVisible()
  await expect(points.nth(1).getByTestId('tpl-units-own')).toContainText('同預設')
  await expect(page.getByTestId('tpl-units-restore')).toHaveCount(1)
  await noSidewaysScroll(page)

  // A 控制要點's sheet: tick the units; 無自評單位 stands alone (Q166). Nothing is written before 套用.
  await points.nth(1).getByTestId('tpl-units-change').click()
  const sheet = page.getByTestId('tpl-units-point-sheet')
  await expect(sheet).toContainText('第 2 題的自評單位')
  const option = (name: string) => sheet.getByTestId('tpl-units-option').filter({ hasText: name })
  await expect(option('業務單位')).toHaveAttribute('aria-checked', 'true')
  await expect(option('財會單位')).toHaveAttribute('aria-checked', 'true')
  await option('無自評單位').click()
  await expect(option('無自評單位')).toHaveAttribute('aria-checked', 'true')
  await expect(option('業務單位')).toHaveAttribute('aria-checked', 'false')
  await expect(sheet.getByTestId('tpl-units-apply')).toHaveText('套用到 KH')
  await expect(sheet.getByTestId('tpl-units-apply')).toBeInViewport({ ratio: 1 })
  await sheet.getByLabel('關閉').click()

  // The top bar goes back to the list of plants.
  await page.getByTestId('phone-back').click()
  await expect(page).toHaveURL(/tab=units&template=t-esa$/)
  await expect(rows).toHaveCount(3)
  expect(writes).toEqual([])
})

test('自評單位 of a 要素類 template: one unit a plant, or its 控制要點 one by one with several ticked at once', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt?tab=units')
  // The first template by 評估類別 is shown; another is chosen from a sheet with a search.
  await expect(page.getByTestId('tpl-units-template')).toContainText('C00_A00')
  await page.getByTestId('tpl-units-template').click()
  await expect(page.getByTestId('tpl-units-template-C00_A00')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('tpl-units-template-search').fill('esa')
  await expect(page.getByTestId('tpl-units-template-sheet').getByRole('radio')).toHaveCount(1)
  await page.getByTestId('tpl-units-template-sheet').getByLabel('關閉').click()

  await expect(page.getByTestId('tpl-units-default')).toContainText('管理單位')
  const rows = page.getByTestId('tpl-units-element').getByTestId('tpl-units-plant-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0).getByTestId('tpl-units-kind')).toHaveText('逐題指定')
  await expect(rows.nth(1).getByTestId('tpl-units-kind')).toHaveText('另外指定')
  await expect(rows.nth(1)).toContainText('業務單位')
  await expect(page.getByTestId('tpl-units-count')).toHaveText('另外指定 2 個')
  await noSidewaysScroll(page)

  // A plant with one unit: the unit is chosen in a sheet; 無自評單位 is not offered to a 要素類 template.
  await rows.nth(1).getByTestId('tpl-units-change').click()
  const sheet = page.getByTestId('tpl-units-element-sheet')
  await expect(sheet.getByTestId('tpl-units-mode-KH-whole')).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.getByTestId('tpl-units-option').filter({ hasText: '業務單位' })).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.getByTestId('tpl-units-option').filter({ hasText: '無自評單位' })).toHaveCount(0)
  await expect(sheet.getByTestId('tpl-units-apply')).toBeDisabled()
  await expect(sheet.getByTestId('tpl-units-restore')).toBeVisible()
  await sheet.getByLabel('關閉').click()

  // A plant on 逐題指定: its sheet leads to the 控制要點, which can be ticked and given one unit together.
  await rows.nth(0).getByTestId('tpl-units-change').click()
  await expect(sheet.getByTestId('tpl-units-mode-SY-point')).toHaveAttribute('aria-checked', 'true')
  await sheet.getByTestId('tpl-units-show').click()
  await expect(page).toHaveURL(/detail=p-sy/)
  await expect(page.getByTestId('tpl-units-count')).toHaveText('SY：逐題指定，2 題中 1 題和整份的單位不同')
  await expect(page.getByTestId('tpl-units-route-hint')).toBeVisible()
  await expect(page.getByTestId('tpl-units-check')).toHaveCount(2)
  await expect(page.getByTestId('tpl-units-bulk-foot')).toHaveCount(0)
  await page.getByTestId('tpl-units-check').first().check()
  await expect(page.getByTestId('tpl-units-picked')).toHaveText('已勾選 1 題')
  await expect(page.getByTestId('tpl-units-bulk-foot')).toBeInViewport({ ratio: 1 })
  await page.getByTestId('tpl-units-bulk-open').click()
  const bulk = page.getByTestId('tpl-units-bulk-sheet')
  await expect(bulk.getByTestId('tpl-units-option').filter({ hasText: '無自評單位' })).toHaveCount(0)
  await expect(bulk.getByTestId('tpl-units-bulk-apply')).toBeDisabled()
  await bulk.getByLabel('關閉').click()
  await noSidewaysScroll(page)
  expect(writes).toEqual([])
})

test('a 範本版本 is a card with its facts and two buttons over the questions as an outline', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt/t-esa?no=1')
  await expect(page.getByTestId('tpl-detail-title')).toContainText('ESA_A00')
  await expect(page.getByTestId('phone-back')).toHaveAttribute('href', /\/admin\/template-mgmt\?tab=library$/)
  const card = page.getByTestId('tpl-version-card')
  await expect(card).toContainText('第 1 版')
  await expect(card).toContainText('生效')
  await expect(card.getByTestId('tpl-chosen-by')).toContainText('SY、KH、其他廠區')
  await expect(card.getByTestId('tpl-banner')).toContainText('第 1 版生效中')
  // 複製成下一版 and 空白表單 are the card's two buttons; a version already open blocks the copy.
  await expect(card.getByTestId('tpl-copy')).toHaveText('複製成第 3 版')
  await expect(card.getByTestId('tpl-copy')).toBeDisabled()
  await expect(card.getByTestId('tpl-blank-form')).toBeEnabled()
  expect((await card.getByTestId('tpl-blank-form').boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // The questions: headings by level (◆ ☆), numbers as chips, the units and who has their own under each.
  await expect(page.getByTestId('tpl-question-count')).toContainText('共 3 題')
  const sections = page.getByTestId('tpl-section')
  await expect(sections).toHaveCount(2)
  await expect(sections.nth(0)).toHaveAttribute('data-level', '1')
  await expect(sections.nth(1)).toHaveAttribute('data-level', '2')
  await expect(sections.nth(1)).toContainText('1.1')
  const points = page.getByTestId('tpl-point')
  await expect(points).toHaveCount(3)
  await expect(points.nth(0).getByTestId('tpl-point-no')).toHaveText('1')
  await expect(points.nth(0).getByTestId('tpl-point-unit-names')).toContainText('業務單位')
  await expect(points.nth(0).getByTestId('tpl-own-note')).toHaveText('KH 另有指定 ›')
  await expect(points.nth(1)).toContainText('反向題')
  await expect(page.getByRole('table')).toHaveCount(0)
  await noSidewaysScroll(page)

  // 找題目 narrows the outline.
  await page.getByTestId('tpl-find').click()
  await page.getByTestId('tpl-find-input').fill('對帳')
  await expect(points).toHaveCount(1)
  await page.getByTestId('tpl-find-input').fill('沒有這題')
  await expect(page.getByTestId('tpl-find-none')).toBeVisible()
  await page.getByTestId('tpl-find-input').fill('')
  await expect(points).toHaveCount(3)

  // 空白表單 opens the same dialog as the desktop.
  await card.getByTestId('tpl-blank-form').click()
  await expect(page.getByTestId('tpl-blank-one')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()

  // The rest is under ⋯: the two other tabs and the history.
  await page.getByTestId('tpl-more').click()
  await expect(page.getByTestId('tpl-more-select')).toBeVisible()
  await expect(page.getByTestId('tpl-more-units')).toBeVisible()
  await expect(page.getByTestId('tpl-more-blank')).toHaveCount(0)
  await expect(page.getByTestId('tpl-more-delete')).toHaveCount(0)
  await page.getByTestId('tpl-more-history').click()
  await expect(page.getByTestId('tpl-history')).toContainText('第 2 版送核定')
  await expect(page.getByTestId('tpl-history')).toContainText('核定第 1 版生效')
  await page.getByTestId('tpl-history').getByLabel('關閉').click()
  expect(writes).toEqual([])
})

test('a 待核定 version offers 核定生效 and 退回, a 編修中 one its form and 送核定', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  // Without ?no= the version that is open (待核定) is shown; the versions are a strip of buttons.
  await page.goto('/admin/template-mgmt/t-esa')
  await expect(page.getByTestId('tpl-versions').getByRole('radio')).toHaveCount(2)
  await expect(page.getByTestId('tpl-vcard-2')).toHaveAttribute('aria-checked', 'true')
  const card = page.getByTestId('tpl-version-card')
  await expect(card).toContainText('待核定')
  await expect(card).toContainText('發起時用')
  await expect(card).toContainText('配合新辦法修訂')
  await expect(card.getByTestId('tpl-approve')).toHaveText('核定生效')
  await expect(card.getByTestId('tpl-reject')).toHaveText('退回')
  await expect(card.getByTestId('tpl-copy')).toHaveCount(0)
  await expect(page.getByTestId('tpl-point')).toHaveCount(3)
  await noSidewaysScroll(page)
  // 匯出空白表單 moves under ⋯ while the two buttons are 核定生效 and 退回.
  await page.getByTestId('tpl-more').click()
  await expect(page.getByTestId('tpl-more-blank')).toBeVisible()
  await page.keyboard.press('Escape')
  // 退回 asks for its reason in the desktop's dialog; nothing is sent by opening it.
  await card.getByTestId('tpl-reject').click()
  await expect(page.getByTestId('tpl-reject-reason')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()

  await page.getByTestId('tpl-vcard-1').click()
  await expect(page).toHaveURL(/no=1/)
  await expect(card.getByTestId('tpl-copy')).toBeVisible()

  // 編修中: the questions are a form stacked for the phone, with 送核定 on the card and 刪除 under ⋯.
  await page.goto('/admin/template-mgmt/t-epr')
  await expect(card).toContainText('編修中')
  await expect(card.getByTestId('tpl-submit')).toHaveText('送核定')
  await expect(page.getByTestId('tpl-versions')).toHaveCount(0)
  await expect(page.getByTestId('tpl-section-name')).toHaveValue('請購作業')
  await expect(page.getByTestId('tpl-point-text')).toHaveValue('請購是否經核准？')
  await expect(page.getByTestId('tpl-point-units')).toBeVisible()
  await expect(page.getByTestId('tpl-add-point')).toBeVisible()
  await expect(page.getByTestId('tpl-add-section')).toBeVisible()
  await noSidewaysScroll(page)
  await page.getByTestId('tpl-more').click()
  await expect(page.getByTestId('tpl-more-delete')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(writes).toEqual([])
})

test('a 要素類 version says its one unit and which plants differ', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page)
  await page.goto('/admin/template-mgmt/t-env')
  const card = page.getByTestId('tpl-version-card')
  await expect(card.getByTestId('tpl-element-unit')).toContainText('管理單位（整份同一個單位）')
  await expect(card.getByTestId('tpl-own-note')).toHaveText('SY、KH 另有指定 ›')
  await expect(page.getByTestId('tpl-point')).toHaveCount(2)
  await expect(page.getByTestId('tpl-point-unit-names')).toHaveCount(0)
  await noSidewaysScroll(page)
  await card.getByTestId('tpl-own-note').click()
  await expect(page).toHaveURL(/tab=units&template=t-env$/)
  expect(writes).toEqual([])
})
