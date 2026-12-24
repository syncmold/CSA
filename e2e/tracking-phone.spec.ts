import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 進度追蹤 on a phone (mockups 13 and 14; 使用者 2026-12-17「全部都按照 mockup 做」) against made-up /rest/v1 answers: the
// 熱度矩陣 as one row per 廠區 with a cell per 組成要素, 控制作業 opening its forms under the row; the filters as buttons
// that open a sheet; 待處理優先 as rows under each 廠區. What the numbers are is the desktop spec's job (tracking.spec.ts).
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const NAMES: Record<string, string> = {
  '02': '採購及付款循環', A: '控制環境', '10.3': '研發循環（沖壓）', '10.4': '研發循環（塑膠）', '13': '董事會議事運作之管理',
}
const id = (plant: string, template: string) => `00000000-0000-4000-8000-${Buffer.from(`${plant}${template}`).toString('hex').padStart(12, '0').slice(-12)}`

function row(plant: string, template: string, over: Record<string, unknown> = {}) {
  return {
    assessment_id: id(plant, template), year: 2027, due_date: '2027-03-31', plant_due_date: '2027-03-31', audit_due_date: '2027-04-30', due_in_days: 20,
    company_id: `c-${plant}`, company_name: `${plant}公司`, plant_id: `p-${plant}`, factory_code: plant, plant_name: `${plant}廠`,
    template_id: `t-${template}`, template_code: template, template_name: NAMES[template],
    status: 'in_progress', current_step_position: 3, step_count: 10, current_step_name: '部門主管－資材',
    current_signer_emp_id: 'ZZ0008', current_signer_name: '王小明',
    entered_step_at: '2027-01-10T01:30:00+00:00', days_at_step: 5, closed_at: null, stage: 'signing',
    branch_count: 2, branches_done: 2, current_step_branch_unit: null,
    ...over,
  }
}
const closedOn = (at: string) => ({
  status: 'closed', stage: 'closed', current_step_position: 10, current_step_name: '稽核主管', days_at_step: null, entered_step_at: at, closed_at: at,
})

const ROWS_2027 = [
  row('FQ', '02', { due_in_days: -2 }),
  // Nobody CSA has a name for signs this one: the row falls back to the 工號.
  row('FQ', 'A', { current_step_position: 1, current_step_name: '自行檢查人員－生管', current_signer_emp_id: 'ZZ0009', current_signer_name: null, days_at_step: 0, stage: 'filling' }),
  row('SY', '02', closedOn('2027-02-17T20:00:00+00:00')),
  row('SZ', 'A', { days_at_step: 12 }),
  // SZ has two 研發 範本: one 研發循環 form, two tiles named by what sets them apart.
  row('SZ', '10.3', { days_at_step: 3 }),
  row('SZ', '10.4', closedOn('2027-02-20T02:00:00+00:00')),
]
const ROWS_2026 = [row('FQ', '02', { year: 2026, due_date: '2026-03-31', ...closedOn('2026-03-01T02:00:00+00:00') })]

/** SY has A and 13 but has not launched them. */
const TEMPLATES = Object.entries({ '02': ['FQ', 'SY'], A: ['FQ', 'SY', 'SZ'], '10.3': ['SZ'], '10.4': ['SZ'], '13': ['SY'] }).map(([code, plants]) => ({
  template_id: `t-${code}`, template_code: code, template_name: NAMES[code],
  template_component: code === 'A' ? 'control_environment' : 'control_activities', applies_to: plants.map((p) => `p-${p}`),
}))

async function open(page: Page, path = '/admin/tracking') {
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'audit_admin', viewer_plant_ids: [] }] })
    if (url.pathname.endsWith('/plant_coordinator') && route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
    if (url.pathname.endsWith('/annual_cycle')) return route.fulfill({ json: [{ year: 2027, plant_due_date: '2027-03-31', due_date: '2027-04-30', assessment: [{ count: 6 }] }, { year: 2026, plant_due_date: '2026-03-31', due_date: '2026-04-30', assessment: [{ count: 1 }] }] })
    if (url.pathname.endsWith('/rpc/tracking_template')) return route.fulfill({ json: TEMPLATES })
    if (url.pathname.endsWith('/tracking_assessment')) return route.fulfill({ json: url.searchParams.get('year') === 'eq.2026' ? ROWS_2026 : ROWS_2027 })
    return route.fulfill({ json: [] })
  })
  await page.goto(path)
  await expect(page.getByTestId('phone-title')).toHaveText('進度追蹤')
}

const cell = (page: Page, plant: string, column: 'control_environment' | 'control_activities') => page.getByTestId(`tracking-cell-${plant}-${column}`)
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

test('熱度矩陣 is a row per 廠區 and a cell per 組成要素; 控制作業 opens its forms under the row', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('top-bar')).toContainText('截止日 廠區 2027-03-31、稽核 2027-04-30')
  await expect(page.getByTestId('tracking-view-heatmap')).toHaveAttribute('aria-checked', 'true')
  // The desktop's table and its dropdowns are not drawn.
  await expect(page.locator('table')).toHaveCount(0)
  await expect(page.getByTestId('tracking-expand-controls')).toHaveCount(0)

  await expect(page.getByTestId('tracking-kpi-total')).toHaveText('6自評表3 廠區・未發起 2 張')
  await expect(page.getByTestId('tracking-kpi-in-progress')).toHaveText('4進行中')
  await expect(page.getByTestId('tracking-kpi-closed')).toHaveText('2已結案33%')
  await expect(page.getByTestId('tracking-kpi-long')).toHaveText('1停留 7 天以上其中 14 天以上 0 張')

  await expect(page.getByTestId(/^tracking-col-/)).toHaveText(['環境', '作業'])
  await expect(page.getByTestId(/^tracking-row-/)).toHaveCount(3)
  // One 自評表: its 停留天數, a link to it. Several, or 控制作業: 已結案/張數. 未發起: an empty frame.
  await expect(cell(page, 'FQ', 'control_environment')).toHaveText('0')
  await expect(cell(page, 'FQ', 'control_environment')).toHaveAttribute('href', `/assessments/${id('FQ', 'A')}`)
  await expect(cell(page, 'SZ', 'control_environment')).toHaveText('12')
  await expect(cell(page, 'SY', 'control_environment')).toHaveText('')
  await expect(cell(page, 'SY', 'control_environment')).toHaveAttribute('aria-label', /未發起/)
  await expect(cell(page, 'FQ', 'control_activities')).toHaveText('0/1')
  await expect(cell(page, 'SY', 'control_activities')).toHaveText('1/1')
  await expect(cell(page, 'SZ', 'control_activities')).toHaveText('1/2')

  await cell(page, 'SZ', 'control_activities').click()
  await expect(cell(page, 'SZ', 'control_activities')).toHaveAttribute('aria-expanded', 'true')
  const forms = page.getByTestId('tracking-forms-SZ')
  await expect(forms).toContainText('SZ 控制作業　2 張')
  await expect(forms.getByTestId('tracking-form-10.3')).toHaveText('沖壓3')
  await expect(forms.getByTestId('tracking-form-10.4')).toHaveText('塑膠')
  // Another 廠區's cell takes the box over: its one form by the form's short name, the 範本 not yet launched after it.
  await cell(page, 'SY', 'control_activities').click()
  await expect(forms).toHaveCount(0)
  await expect(page.getByTestId('tracking-forms-SY')).toContainText('SY 控制作業　1 張')
  await expect(page.getByTestId('tracking-forms-SY').getByTestId('tracking-form-02')).toHaveText('採購')
  await expect(page.getByTestId('tracking-forms-SY').getByRole('img', { name: /董事會議事運作之管理 未發起/ })).toHaveText('董事會')
  await fits(page)

  await page.getByTestId('tracking-forms-SY').getByTestId('tracking-form-02').click()
  await expect(page).toHaveURL(new RegExp(`/assessments/${id('SY', '02')}$`))
})

test('the filters are three buttons that each open a sheet; 匯出 Excel is the top bar\'s button', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('tracking-year')).toHaveText('2027 年度')
  await expect(page.getByTestId('tracking-plant')).toHaveText('全部廠區')
  await expect(page.getByTestId('tracking-status')).toHaveText('全部狀態')

  await page.getByTestId('tracking-status').click()
  await page.getByTestId('tracking-status-closed').click()
  await expect(page.getByTestId('tracking-status-sheet')).toHaveCount(0)
  await expect(page.getByTestId('tracking-status')).toHaveText('已結案')
  await expect(page.getByTestId(/^tracking-row-/)).toHaveCount(2)
  await expect(page.getByTestId('tracking-row-FQ')).toHaveCount(0)

  await page.getByTestId('tracking-status').click()
  await page.getByTestId('tracking-status-all').click()
  // 廠區 takes several; the sheet stays open until 完成.
  await page.getByTestId('tracking-plant').click()
  await page.getByTestId('tracking-plant-option-FQ').click()
  await expect(page.getByTestId('tracking-plant-option-FQ')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('tracking-plant-all')).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('tracking-plant-done').click()
  await expect(page.getByTestId('tracking-plant')).toHaveText('FQ FQ廠')
  await expect(page.getByTestId(/^tracking-row-/)).toHaveCount(1)
  await page.getByTestId('tracking-plant').click()
  await page.getByTestId('tracking-plant-option-SZ').click()
  await page.getByTestId('tracking-plant-done').click()
  await expect(page.getByTestId('tracking-plant')).toHaveText('2 個廠區')
  await expect(page.getByTestId(/^tracking-row-/)).toHaveCount(2)

  const download = page.waitForEvent('download')
  await expect(page.getByTestId('tracking-export')).toHaveAttribute('aria-label', '匯出 Excel')
  await page.getByTestId('tracking-export').click()
  expect((await download).suggestedFilename()).toBe('進度追蹤_2027.xlsx')

  // Another 年度 starts from every 廠區 again.
  await page.getByTestId('tracking-year').click()
  await page.getByTestId('tracking-year-2026').click()
  await expect(page.getByTestId('top-bar')).toContainText('截止日 廠區 2026-03-31、稽核 2026-04-30')
  await expect(page.getByTestId('tracking-plant')).toHaveText('全部廠區')
  await expect(page.getByTestId('tracking-kpi-total')).toContainText('1 廠區')
  await fits(page)
})

test('待處理優先 lists each 廠區\'s waiting 自評表 longest first; a row opens the 自評表', async ({ page }) => {
  await open(page)
  await page.getByTestId('tracking-view-queue').click()
  await expect(page).toHaveURL(/[?&]view=queue/)
  await expect(page.getByTestId('tracking-view-queue')).toHaveAttribute('aria-checked', 'true')
  // The counts stand over the 熱度矩陣 only.
  await expect(page.getByTestId('tracking-summary')).toHaveCount(0)

  // The first 廠區 starts open, the others are a row each.
  const fq = page.getByTestId('tracking-plant-FQ')
  await expect(page.getByTestId('tracking-plant-FQ-fold')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('tracking-plant-FQ-fold')).toHaveText('FQ FQ廠2 張進行中')
  await expect(fq.getByTestId(/^tracking-queue-FQ-/)).toHaveText(['5天02 採購及付款循環逾期部門主管－資材・王小明', '0天A 控制環境自行檢查人員－生管・ZZ0009'])
  await expect(page.getByTestId('tracking-plant-SY-fold')).toHaveText('SY SY廠已結案 1／1')
  await expect(page.getByTestId('tracking-plant-SZ-fold')).toHaveText('SZ SZ廠2 張進行中・最久 12 天')
  await expect(page.getByTestId('tracking-plant-SZ-fold')).toHaveAttribute('aria-expanded', 'false')

  await page.getByTestId('tracking-plant-SZ-fold').click()
  const sz = page.getByTestId('tracking-plant-SZ')
  await expect(sz.getByTestId(/^tracking-queue-SZ-/)).toHaveCount(2)
  await sz.getByTestId('tracking-plant-SZ-closed').click()
  await expect(sz.getByTestId('tracking-plant-SZ-closed-list')).toHaveText('10.4 研發循環（塑膠）2027-02-20 結案')
  // A 廠區 with nothing waiting shows its 已結案 ones at once.
  await page.getByTestId('tracking-plant-SY-fold').click()
  await expect(page.getByTestId('tracking-plant-SY-closed-list')).toContainText('02 採購及付款循環')
  await fits(page)

  await page.getByTestId('tracking-queue-FQ-02').click()
  await expect(page).toHaveURL(new RegExp(`/assessments/${id('FQ', '02')}$`))
})
