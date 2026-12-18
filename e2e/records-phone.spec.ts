import { expect, test, type Page, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 歷年自評表 on a phone (mockup 11; 使用者 2026-12-17「全部都按照 mockup 做」) against made-up /rest/v1 answers: the 範本
// search that opens from the top bar, the two filters, and a 結案 row's own PDF button. The list itself (年度 folding,
// the rows, the tabs' counts) is in records.spec.ts with the desktop's rows.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const record = (n: number, year: number, plant: 'FQ' | 'SY', closedAt: string | null) => ({
  assessment_id: `00000000-0000-4000-8000-${year}${plant === 'FQ' ? '01' : '02'}${String(n).padStart(6, '0')}`,
  year, company_id: `c-${plant}`, company_name: plant, plant_id: `p-${plant}`, factory_code: plant, plant_name: plant === 'FQ' ? '福清富群' : '台北總公司',
  template_code: `${plant}-0${n}`, template_name: n === 6 ? '融資循環' : `循環 ${n}`, status: closedAt ? 'closed' : 'in_progress', closed_at: closedAt,
})
/** 2026: 8 FQ (FQ-01 結案) and 2 SY 簽核中; 2025: FQ-06, 結案 the January after. */
const RECORDS = [
  ...Array.from({ length: 8 }, (_, i) => record(i + 1, 2026, 'FQ', i === 0 ? '2026-10-27T17:00:00+00:00' : null)),
  record(5, 2026, 'SY', null),
  record(6, 2026, 'SY', null),
  record(6, 2025, 'FQ', '2026-01-08T02:00:00+00:00'),
]

async function open(page: Page, own = false) {
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: own ? 'signer' : 'audit_admin', viewer_plant_ids: [] }] })
    if (url.pathname.endsWith('/plant_coordinator')) return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, body: '' })
    if (url.pathname.endsWith('/rpc/my_record_scope')) return route.fulfill({ json: { all_plants: !own, plant_ids: [] } })
    if (url.pathname.endsWith('/assessment_record')) return route.fulfill({ json: own ? RECORDS.slice(0, 2) : RECORDS })
    return route.fulfill({ json: [] })
  })
  await page.goto('/records')
  await expect(page.getByTestId('phone-title')).toHaveText('歷年自評表')
}

const rows = (page: Page) => page.getByTestId('record-row')

test('the magnifier opens the 範本 search; a narrowed list shows every row, and closing the search clears it', async ({ page }) => {
  await open(page)
  await expect(rows(page)).toHaveCount(5)
  await expect(page.getByTestId('records-more')).toHaveText('再看 5 張')
  await expect(page.getByTestId('records-template')).toHaveCount(0)
  await expect(page.getByTestId('records-search')).toHaveAttribute('aria-label', '搜尋自評範本')

  await page.getByTestId('records-search').click()
  await expect(page.getByTestId('records-template')).toBeFocused()
  await page.getByTestId('records-template').fill('融資')
  await expect(page.getByTestId('records-tab-all')).toHaveText('全部3')
  // What is left is what one looked for: both 年度 open, nothing held back.
  await expect(page.getByTestId('record-year')).toHaveText(['2026 年度2 張・簽核中 2', '2025 年度1 張・已結案 1'])
  await expect(rows(page)).toHaveCount(3)
  await expect(page.getByTestId('records-more')).toHaveCount(0)
  // A 結案日 outside the 自評表's own 年度 keeps its year.
  await expect(rows(page).last()).toHaveText('FQ-06 融資循環FQ 福清富群・2026-01-08 結案已結案')

  await expect(page.getByTestId('records-search')).toHaveAttribute('aria-label', '關閉搜尋')
  await page.getByTestId('records-search').click()
  await expect(page.getByTestId('records-template')).toHaveCount(0)
  await expect(page.getByTestId('records-tab-all')).toHaveText('全部11')
  await expect(rows(page)).toHaveCount(5)
})

test('年度 and the 狀態 tabs narrow the list; a 結案 row exports its PDF from its own button', async ({ page }) => {
  await open(page)
  await page.getByTestId('records-status').getByRole('tab', { name: /已結案/ }).click()
  await expect(page.getByTestId('record-year')).toHaveText(['2026 年度1 張・已結案 1', '2025 年度1 張・已結案 1'])
  await expect(rows(page)).toHaveCount(1)
  await page.getByTestId('records-year').click()
  await page.getByTitle('2025', { exact: true }).last().click()
  await expect(page.getByTestId('records-tab-all')).toHaveText('全部1')
  await expect(page.getByTestId('record-year')).toHaveText(['2025 年度1 張・已結案 1'])
  await page.getByTestId('records-status').getByRole('tab', { name: /簽核中/ }).click()
  await expect(page.getByTestId('records-empty')).toHaveText('沒有符合條件的自評表')

  await page.getByTestId('records-status').getByRole('tab', { name: /已結案/ }).click()
  await expect(rows(page).getByTestId('export-pdf')).toHaveAttribute('aria-label', '匯出 PDF')
  await rows(page).getByTestId('export-pdf').click()
  await expect(page.getByTestId('export-pdf-without-signed-at')).toBeVisible()
  // The mocked database has no such 自評表 to print: the button says so instead of failing silently.
  await page.getByTestId('export-pdf-with-signed-at').click()
  await expect(page.getByText('讀不到這張自評表，請重新整理頁面')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('the top bar says whose 自評表 these are', async ({ page }) => {
  await open(page, true)
  await expect(page.getByTestId('top-bar').getByTestId('records-scope')).toHaveText('我參與過的・全部年度')
  await expect(rows(page)).toHaveCount(2)
})
