import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// 自評彙整 on a phone (mockup 16; 使用者 2026-12-17「全部都按照 mockup 做」): who signs, the 全廠區 one, then a card a plant
// with where its 彙整 stands and the buttons that state allows; the 彙整's own page in the same style, its form in a sheet
// and its buttons in the bottom bar. The rules are the database's (tests/db); every /rest/v1 answer is made up here.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const YEAR = 2029
const CHAIR = { emp_id: 'ZZ0100', name: '測試董事長' }
const row = (code: string, name: string, over: Record<string, unknown>) => ({
  plant_id: code === 'ALL' ? null : `p-${code}`, factory_code: code, plant_name: name, total: 3, closed: 3, status: null, issued_at: null, signed_at: null, waiting: 0, ...over,
})
/** As the database lists them: the plants, then 全廠區 last. */
const OVERVIEW = [
  row('SY', '台北總公司', { total: 26, closed: 26, status: 'approved', issued_at: '2029-12-08T02:00:00Z', signed_at: '2029-12-10T03:00:00Z' }),
  row('KH', '東莞冠皇', { total: 17, closed: 17 }),
  row('JS', '中山富鴻齊', { total: 16, closed: 10 }),
  row('ALL', '全廠區', { total: 59, closed: 53, waiting: 2 }),
]

const form = (n: number, over: Record<string, unknown> = {}) => ({
  assessment_id: `a-${n}`, code: `KH-0${n}`, name: `循環${n}`, layout: n === 1 ? 'element' : 'control_activity', status: 'closed', closed_at: '2029-12-01T00:00:00Z',
  units: [{ unit: '管理單位', conclusion: 'satisfied', exceptions: null }], ...over,
})
const FORMS = [
  form(1),
  form(2, { units: [{ unit: '財會單位', conclusion: 'satisfied_except', exceptions: '盤點差異追蹤中' }, { unit: '資材單位', conclusion: 'satisfied', exceptions: null }] }),
  form(3, { status: 'in_progress', closed_at: null, units: [] }),
]
const detail = (code: string, name: string, over: Record<string, unknown> = {}) => ({
  year: YEAR, plant: { id: code === 'ALL' ? null : `p-${code}`, factory_code: code, name }, company: {}, summary_id: null, status: null, total: 3, closed: 3, chair: CHAIR,
  forms: FORMS.slice(0, 2), conclusion: null, plants: [], plants_waiting: 0, signoffs: [], can_issue: false, can_sign: false, is_admin: true, ...over,
})
const signoff = (n: number, action: string, over: Record<string, unknown> = {}) => ({
  serial_no: n, action, signer_emp_id: action === 'issue' ? 'ZZ0001' : CHAIR.emp_id, signer_name: action === 'issue' ? '測試稽核管理者' : CHAIR.name, comment: null,
  signed_at: `2029-12-0${n}T02:00:00Z`, ...over,
})

async function mockApi(page: Page, details: Record<string, unknown>, chair: unknown = null): Promise<Request[]> {
  const writes: Request[] = []
  await page.route('**/rest/v1/**', async (r: Route) => {
    const request = r.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/employee_ref')) return r.fulfill({ json: [{ audit_role: 'audit_admin' }] })
    if (path.endsWith('/annual_cycle')) return r.fulfill({ json: [{ year: YEAR }, { year: YEAR - 1 }] })
    if (path.endsWith('/rpc/summary_overview')) return r.fulfill({ json: (request.postDataJSON() as { p_year: number }).p_year === YEAR ? OVERVIEW : [] })
    if (path.endsWith('/rpc/summary_chair')) return r.fulfill({ json: chair })
    if (path.endsWith('/rpc/summary_get')) return r.fulfill({ json: details[(request.postDataJSON() as { p_factory_code: string }).p_factory_code] ?? null })
    if (path.endsWith('/rpc/summary_issue') || path.endsWith('/rpc/summary_sign')) {
      writes.push(request)
      return r.fulfill({ status: 204, body: '' })
    }
    return r.fulfill({ json: [] })
  })
  return writes
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0)

test('the list is a card a plant under the 全廠區 one, each with its state and the buttons that state allows', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, {})
  await page.goto('/admin/summary')

  await expect(page.getByTestId('phone-title')).toHaveText('自評彙整')
  await expect(page.getByTestId('summary-list')).toBeVisible()
  await expect(page.locator('table')).toHaveCount(0)
  // Who signs, with the button that names them.
  await expect(page.getByTestId('summary-chair')).toContainText('簽核人（董事長）')
  await expect(page.getByTestId('summary-chair')).toContainText('尚未指定')
  await expect(page.getByTestId('summary-chair-change')).toHaveText('指定')

  // 全廠區 first, though the database lists it last; it waits for the plants.
  const cards = page.locator('[data-testid^="summary-card-"]')
  await expect(cards).toHaveCount(4)
  await expect(cards.first()).toHaveAttribute('data-testid', 'summary-card-ALL')
  const all = page.getByTestId('summary-card-ALL')
  await expect(all.getByTestId('summary-state-ALL')).toHaveText('還有 6 張未結案')
  await expect(all.getByTestId('summary-open-ALL')).toHaveText('預覽')
  await expect(all.getByTestId('summary-act-ALL')).toBeDisabled()

  // 董事長已簽核: the facts in a line, 查看 and 下載 PDF.
  const signed = page.getByTestId('summary-card-SY')
  await expect(signed).toContainText('SY 台北總公司')
  await expect(signed.getByTestId('summary-state-SY')).toHaveText('董事長已簽核')
  await expect(signed).toContainText('自評表 26／26 結案・12-08 發出・12-10 簽核')
  await expect(signed.getByTestId('summary-open-SY')).toHaveText('查看')
  await expect(signed.getByTestId('summary-pdf-SY')).toHaveText('下載 PDF')
  // 可以發出: the solid button.
  const ready = page.getByTestId('summary-card-KH')
  await expect(ready.getByTestId('summary-state-KH')).toHaveText('可以發出')
  await expect(ready).toContainText('17／17 結案')
  await expect(ready.getByTestId('summary-act-KH')).toHaveText('填寫結論並發出')
  // Not all 結案 yet: how many are left, and where to see which.
  const open = page.getByTestId('summary-card-JS')
  await expect(open.getByTestId('summary-state-JS')).toHaveText('還有 6 張未結案')
  await expect(open).toContainText('10／16 結案')
  await expect(open.getByTestId('summary-act-JS')).toHaveText('看哪 6 張')
  // Each button is as tall as a thumb.
  expect((await ready.getByTestId('summary-act-KH').boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSidewaysScroll(page)

  // 換年度 is behind the top bar's button.
  await page.getByTestId('summary-year').click()
  await page.getByTestId(`summary-year-${YEAR - 1}`).click()
  await expect(page).toHaveURL(new RegExp(`year=${YEAR - 1}`))
  await expect(page.getByTestId('summary-empty')).toBeVisible()

  // Naming the 董事長 slides up from the bottom.
  await page.getByTestId('summary-chair-change').click()
  await expect(page.getByTestId('summary-chair-sheet')).toContainText('指定簽核自評彙整的董事長')
  await expect(page.getByTestId('summary-chair-save')).toBeDisabled()
})

test('填寫結論並發出 opens the form on the 彙整\'s page; it asks before issuing', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page, { KH: detail('KH', '東莞冠皇', { can_issue: true }) }, CHAIR)
  await page.goto(`/admin/summary?year=${YEAR}`)
  await expect(page.getByTestId('summary-chair')).toContainText('測試董事長')
  await expect(page.getByTestId('summary-chair-change')).toHaveText('變更')
  await page.getByTestId('summary-act-KH').click()

  await expect(page).toHaveURL(new RegExp(`/admin/summary/${YEAR}/KH$`))
  await expect(page.getByTestId('summary-heading')).toHaveText('KH 東莞冠皇')
  await expect(page.locator('table')).toHaveCount(0)
  // The form is up at once: the 整體結論 to choose and the 說明.
  const sheet = page.getByTestId('summary-issue-sheet')
  await expect(sheet).toBeVisible()
  await sheet.getByTestId('summary-issue').click()
  await expect(sheet.getByRole('alert')).toHaveText('請選整體結論')
  await sheet.getByText('除下列事項外，尚屬滿意', { exact: true }).click()
  await sheet.getByTestId('summary-issue').click()
  await expect(sheet.getByRole('alert')).toHaveText('「除下列事項外」請寫說明')
  await sheet.getByTestId('summary-issue-comment').fill('盤點差異追蹤中')
  await sheet.getByTestId('summary-issue').click()
  await expect(page.getByRole('dialog').filter({ hasText: '發出給董事長簽核？' })).toContainText(`${YEAR} 年度 KH 東莞冠皇 自評彙整將送給 測試董事長`)
  expect(writes).toHaveLength(0)
  await page.getByTestId('summary-issue-confirm').click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]!.postDataJSON()).toEqual({ p_year: YEAR, p_factory_code: 'KH', p_comment: '盤點差異追蹤中', p_conclusion: 'satisfied_except' })

  // Closed, the same form is behind the bottom bar's button; the conclusions are a card a 自評表.
  await sheet.getByRole('button', { name: '關閉' }).click()
  await expect(sheet).toHaveCount(0)
  const forms = page.getByTestId('summary-form')
  await expect(forms).toHaveCount(2)
  await expect(forms.nth(1)).toContainText('KH-02 循環2')
  await expect(forms.nth(1)).toContainText('盤點差異追蹤中')
  await expect(page.getByTestId('summary-count-exceptions')).toContainText('1')
  await page.getByTestId('summary-only-exceptions').click()
  await expect(forms).toHaveCount(1)
  await expect(page.getByTestId('summary-issue-open')).toBeInViewport({ ratio: 1 })
  await noSidewaysScroll(page)
  // The arrow in the top bar goes back to the year's list.
  await expect(page.getByTestId('phone-back')).toHaveAttribute('href', `/admin/summary?year=${YEAR}`)
})

test('看哪 N 張 starts the 彙整\'s page on the 自評表 not 結案 yet, which cannot be issued', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, { JS: detail('JS', '中山富鴻齊', { total: 3, closed: 2, forms: FORMS }) }, CHAIR)
  await page.goto(`/admin/summary?year=${YEAR}`)
  await page.getByTestId('summary-act-JS').click()

  await expect(page.getByTestId('summary-status')).toHaveText('尚未發出；還有 1 份自評表未結案，全部結案後才能發出')
  await expect(page.getByTestId('summary-show-open')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('summary-form')).toHaveCount(1)
  await expect(page.getByTestId('summary-form')).toContainText('尚未結案')
  await page.getByTestId('summary-show-all').click()
  await expect(page.getByTestId('summary-form')).toHaveCount(3)
  await expect(page.getByTestId('summary-cannot-issue')).toHaveText('還有 1 份自評表未結案')
  await expect(page.getByTestId('summary-issue-open')).toHaveCount(0)
  await expect(page.getByTestId('summary-foot')).toHaveCount(0)
})

test('the 董事長 writes the 意見 above the bottom bar and signs from it; 退回 needs its reason', async ({ page }) => {
  await signInAsAuditAdmin(page)
  const writes = await mockApi(page, {
    KH: detail('KH', '東莞冠皇', { summary_id: 's-KH', status: 'signing', conclusion: 'satisfied', signoffs: [signoff(1, 'issue', { comment: '無例外' })], can_sign: true, is_admin: false }),
  })
  await page.goto(`/admin/summary/${YEAR}/KH`)

  await expect(page.getByTestId('summary-status')).toHaveText('董事長簽核中')
  await expect(page.getByTestId('summary-flow')).toContainText('測試稽核管理者')
  await expect(page.getByTestId('summary-conclusion')).toContainText('尚屬滿意')
  await expect(page.getByTestId('summary-history')).toContainText('意見：無例外')
  // Not one of those who see the list: back is 首頁, and the 自評表 are not links.
  await expect(page.getByTestId('phone-back')).toHaveAttribute('href', '/')
  await expect(page.getByTestId('summary-conclusions').getByRole('link')).toHaveCount(0)

  await expect(page.getByTestId('summary-approve')).toBeInViewport({ ratio: 1 })
  await page.getByTestId('summary-return').click()
  await expect(page.getByRole('alert')).toHaveText('退回請寫明原因')
  expect(writes).toHaveLength(0)
  await page.getByTestId('summary-sign-comment').fill('同意')
  await page.getByTestId('summary-approve').click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]!.postDataJSON()).toEqual({ p_summary_id: 's-KH', p_approve: true, p_comment: '同意' })
  await noSidewaysScroll(page)
})

test('a signed 彙整 downloads from the bottom bar; the 全廠區 one lists a row a plant', async ({ page }) => {
  await signInAsAuditAdmin(page)
  await mockApi(page, {
    SY: detail('SY', '台北總公司', { summary_id: 's-SY', status: 'approved', conclusion: 'satisfied', signoffs: [signoff(1, 'issue'), signoff(2, 'approve')] }),
    ALL: detail('ALL', '全廠區', {
      forms: [], plants_waiting: 1,
      plants: [
        { factory_code: 'SY', plant_name: '台北總公司', status: 'approved', conclusion: 'satisfied_except', exceptions: '兩項改善中' },
        { factory_code: 'KH', plant_name: '東莞冠皇', status: null, conclusion: null, exceptions: null },
      ],
    }),
  }, CHAIR)
  await page.goto(`/admin/summary/${YEAR}/SY`)
  await expect(page.getByTestId('summary-status')).toHaveText('董事長已簽核')
  await expect(page.getByTestId('summary-foot').getByTestId('summary-export-pdf')).toHaveText('下載 PDF')
  await expect(page.getByTestId('summary-export-pdf')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('summary-history')).toContainText('核准')

  await page.goto(`/admin/summary/${YEAR}/ALL`)
  await expect(page.getByTestId('summary-heading')).toHaveText('全廠區')
  await expect(page.getByTestId('summary-count-waiting')).toContainText('1')
  const plants = page.getByTestId('summary-plants')
  await expect(plants.getByRole('link')).toHaveCount(2)
  await expect(plants.getByRole('link').first()).toContainText('SY 台北總公司')
  await expect(plants.getByRole('link').first()).toContainText('兩項改善中')
  await expect(plants.getByRole('link').nth(1)).toContainText('尚未發出')
  await expect(page.getByTestId('summary-cannot-issue')).toHaveText('還有 1 個廠區的彙整未發出')
  await noSidewaysScroll(page)
})

test('a wider window keeps the tables', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signInAsAuditAdmin(page)
  await mockApi(page, { KH: detail('KH', '東莞冠皇', { can_issue: true }) }, CHAIR)
  await page.goto('/admin/summary')
  await expect(page.getByTestId('summary-list').locator('tbody tr.ant-table-row')).toHaveCount(4)
  await expect(page.getByTestId('summary-open-KH')).toHaveText('預覽並發出')
  await page.getByTestId('summary-open-KH').click()
  await expect(page.getByTestId('summary-heading')).toHaveText(`${YEAR} 年度 KH 東莞冠皇 自評彙整`)
  await expect(page.getByTestId('summary-conclusions').locator('tbody tr.ant-table-row')).toHaveCount(5)
  await expect(page.getByTestId('summary-flow').getByTestId('summary-issue')).toBeVisible()
  await expect(page.getByTestId('summary-issue-sheet')).toHaveCount(0)
})
