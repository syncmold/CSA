import { expect, test, type Page, type Route } from '@playwright/test'

// 答題頁在手機上的版面（2026-12-17 定案的 mockup 04、05、07）：一題一張卡，正在答的展開、每組選項一排等寬按鈕，
// 答完換下一題就收成一行；頂欄下面固定一條進度與章節鈕，整體結論前有作答摘要；頁面不能左右捲。瀏覽器拿到存好的 session，/rest/v1 的回應都在這裡假造，所以不需要資料庫與登入。

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const EMPLOYEE = { emp_id: 'ZZ0002', name: '測試品保', factory_code: 'FQ' }
const QUESTION = '製程階段之物料標示是否依既定之作業程序確實遵循？'
const SECOND = '不合格品是否隔離存放並標示？'
const CHAPTER = '物料標示與追溯性管理作業（名稱很長的一章，手機上要整行顯示，不能被截成刪節號）'

async function signIn(page: Page) {
  const session = {
    oms: { accessToken: '', refreshToken: '', userId: '', email: '' },
    csa: { token: 'not-checked-by-the-mocked-api', expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    employee: EMPLOYEE,
    issuedAt: new Date().toISOString(),
    devLogin: true,
  }
  await page.addInitScript((s) => sessionStorage.setItem('csa.session', s), JSON.stringify(session))
}

const answered = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }

/** 第 1 題兩個單位：品保單位輪到登入的人作答，生產單位已經答完（唯讀）；第 2 題只有品保單位。 */
const ASSESSMENT = {
  id: '00000000-0000-0000-0000-000000000390',
  template_code: '04',
  template_name: '存貨循環',
  template_layout: 'control_activity',
  status: 'in_progress',
  current_step_position: 1,
  my_current_steps: [
    { position: 1, name: '自行檢查人員－品保單位', branch_unit_name: '品保單位', editable_unit_name: '品保單位', return_targets: [], closes: false },
  ],
  can_approve: false,
  plant: { factory_code: 'FQ', name: '福清富群' },
  annual_cycle: { year: 2026, due_date: '2026-12-31' },
  pdf_company: { company: { name: '福清富群電子有限公司', logo_path: null } },
  assessment_section: [
    {
      id: 's1',
      position: 1,
      level: 1,
      code: null,
      name: CHAPTER,
      assessment_control_point: [
        {
          id: 'p1',
          position: 1,
          code: null,
          text: QUESTION,
          assessment_control_point_unit: [
            { position: 1, assessing_unit_name: '品保單位', assessment_answer: null },
            { position: 2, assessing_unit_name: '生產單位', assessment_answer: answered },
          ],
        },
        {
          id: 'p2',
          position: 2,
          code: null,
          text: SECOND,
          assessment_control_point_unit: [{ position: 1, assessing_unit_name: '品保單位', assessment_answer: null }],
        },
      ],
    },
  ],
  assessment_step: [
    { id: 'st1', position: 1, name: '自行檢查人員－品保單位', step_group: 'plant', signer_emp_id: EMPLOYEE.emp_id, editable_unit_name: '品保單位', branch_unit_name: '品保單位', state: 'current' },
    { id: 'st2', position: 2, name: '自行檢查人員－生產單位', step_group: 'plant', signer_emp_id: 'ZZ0003', editable_unit_name: '生產單位', branch_unit_name: '生產單位', state: 'done' },
    { id: 'st3', position: 3, name: '稽核主管', step_group: 'audit_review', signer_emp_id: 'ZZ0004', editable_unit_name: null, branch_unit_name: null, state: 'pending' },
  ],
  assessment_conclusion: [],
  assessment_section_na: [],
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    if (path.endsWith('/assessment')) return route.fulfill({ json: single ? ASSESSMENT : [ASSESSMENT] })
    return route.fulfill({ json: single ? null : [] })
  })
  await page.goto(`/assessments/${ASSESSMENT.id}`)
})

const mine = (page: Page, point: string) => page.locator(`[data-row-key="${point}:品保單位"]`)
const card = (page: Page, text: string) => page.getByTestId('phone-point').filter({ hasText: text })
const option = (page: Page, point: string, text: RegExp) => mine(page, point).locator('label.csa-phone-choice', { hasText: text })
const radio = (page: Page, number: number, option: string) =>
  page.getByRole('radio', { name: `第 1 章第 ${number} 題 品保單位 內部控制制度執行情形：${option}`, exact: true })
const sidewaysScroll = (page: Page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))

test('a phone gets a card per control point under its own top bar, and the page does not scroll sideways', async ({ page }) => {
  await expect(page.getByTestId('assessment-section').locator('table')).toHaveCount(0)
  await expect(page.getByTestId('phone-point')).toHaveCount(2)
  await expect(card(page, QUESTION)).toHaveAttribute('data-open', 'true')
  // The top bar says which 自評表 this is and leads back; the menu button is on the page it came from.
  await expect(page.getByTestId('phone-title')).toHaveText('04 存貨循環')
  await expect(page.getByTestId('phone-back')).toBeVisible()
  await expect(page.getByTestId('open-menu')).toHaveCount(0)
  // The chapter's whole title, on as many lines as it takes, with how many of my questions are answered.
  await expect(page.getByTestId('chapter-title')).toHaveText(`1. ${CHAPTER}`)
  expect(await page.getByTestId('chapter-title').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(page.getByTestId('chapter-count')).toHaveText('0／2 題')
  expect(await sidewaysScroll(page)).toBe(0)
})

test('each group of options is one row of buttons to tap; a choice that asks for 改善措施 opens its box', async ({ page }) => {
  const options = mine(page, 'p1').locator('label.csa-phone-choice')
  // 2 + 4 + 5 options, each as tall as a fingertip and each group on one line.
  await expect(options).toHaveCount(11)
  const boxes = await options.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ y: Math.round(r.y), height: r.height })))
  expect(Math.min(...boxes.map((b) => b.height))).toBeGreaterThanOrEqual(44)
  expect(new Set(boxes.map((b) => b.y)).size).toBe(3)

  await expect(page.getByTestId('phone-add-note')).toHaveCount(2)
  await option(page, 'p1', /^否$/).tap()
  await expect(radio(page, 1, '否')).toBeChecked()
  await expect(mine(page, 'p1').getByTestId('phone-note-required')).toBeVisible()
  await expect(mine(page, 'p1').getByTestId('answer-improvement')).toBeVisible()
  await option(page, 'p1', /^是$/).tap()
  await expect(radio(page, 1, '是')).toBeChecked()
  await expect(radio(page, 1, '否')).not.toBeChecked()
  await expect(mine(page, 'p1').getByTestId('answer-improvement')).toHaveCount(0)
  await expect(page.getByTestId('save-state')).toHaveText('有 1 處還沒暫存')

  // The other unit's answer to the same question reads as words at the foot of the card.
  const other = card(page, QUESTION).locator('[data-testid="control-point-row"][data-unit="生產單位"]')
  await expect(other.getByRole('radio')).toHaveCount(0)
  await expect(other.getByTestId('phone-answer')).toHaveText('有內控規範是滿意')
  expect(await sidewaysScroll(page)).toBe(0)
})

test('an answered card folds to a line once the next one is touched, without moving the one under the finger', async ({ page }) => {
  await option(page, 'p1', /^有內控規範$/).tap()
  await option(page, 'p1', /^是$/).tap()
  await option(page, 'p1', /^滿意$/).tap()
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 1／2 題')
  // Still open: it is the one being answered.
  await expect(card(page, QUESTION)).toHaveAttribute('data-open', 'true')

  const next = option(page, 'p2', /^有內控規範$/)
  await next.scrollIntoViewIfNeeded()
  const before = (await next.boundingBox())!.y
  await next.tap()
  await expect(card(page, QUESTION)).toHaveAttribute('data-open', 'false')
  expect(Math.abs((await next.boundingBox())!.y - before)).toBeLessThanOrEqual(2)
  const folded = card(page, QUESTION).getByTestId('phone-folded')
  await expect(folded).toContainText(QUESTION)
  await expect(folded.getByTestId('phone-answer')).toHaveText('有內控規範是滿意')
  await expect(page.getByTestId('chapter-count')).toHaveText('1／2 題')

  // A tap opens it again to change the answer.
  await folded.tap()
  await expect(card(page, QUESTION)).toHaveAttribute('data-open', 'true')
  await expect(radio(page, 1, '是')).toBeChecked()
})

test('the strip under the top bar jumps between chapters, and 作答摘要 leads back to what is missing', async ({ page }) => {
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 0／2 題')
  const chips = page.getByTestId('chapter-chip')
  await expect(chips).toHaveCount(2)
  await chips.last().tap()
  await expect(page.getByTestId('answer-summary')).toBeInViewport()
  await expect(page.getByTestId('summary-answered')).toContainText('0／2')
  await expect(chips.last()).toHaveAttribute('aria-current', 'true')
  await page.getByTestId('summary-unanswered').tap()
  await expect(mine(page, 'p1')).toBeInViewport()
  // The strip stays where it is while the page scrolls.
  const strip = (await page.getByTestId('answer-strip').boundingBox())!
  const topBar = (await page.getByTestId('top-bar').boundingBox())!
  expect(Math.abs(strip.y - (topBar.y + topBar.height))).toBeLessThanOrEqual(1)
})

test('the bar at the bottom keeps 暫存, 下一題未填 and 送出 on one row', async ({ page }) => {
  const tops = await Promise.all(
    ['save-answers', 'next-unanswered', 'submit-answers'].map(async (id) => (await page.getByTestId(id).boundingBox())!.y),
  )
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1)
  await expect(page.getByTestId('submit-answers')).toBeInViewport()
})

test('a choice still waiting for its 改善措施 keeps the chapter and 送出 from reading as done', async ({ page }) => {
  await option(page, 'p1', /^有內控規範$/).tap()
  await option(page, 'p1', /^否$/).tap()
  await option(page, 'p1', /^滿意$/).tap()
  await option(page, 'p2', /^有內控規範$/).tap()
  await option(page, 'p2', /^是$/).tap()
  await option(page, 'p2', /^滿意$/).tap()
  await page.locator('[data-testid="conclusion"][data-unit="品保單位"]').getByText('尚屬滿意', { exact: true }).tap()
  // Everything is answered, but 送出 would be refused over the first question.
  await expect(page.getByTestId('answer-progress')).toHaveText('✓ 已答 2／2 題')
  await expect(page.getByTestId('chapter-count')).toHaveText('1／2 題')
  await expect(page.getByTestId('summary-lacking')).toHaveCount(1)
  await expect(page.getByTestId('submit-answers')).toHaveText('送出')
  await page.getByTestId('next-lacking').tap()
  await expect(card(page, QUESTION)).toHaveAttribute('data-open', 'true')
  await mine(page, 'p1').getByTestId('answer-improvement').fill('下個月補上標示')
  await mine(page, 'p1').getByTestId('answer-improvement').blur()
  await expect(page.getByTestId('chapter-count')).toHaveText('2／2 題')
  await expect(page.getByTestId('next-lacking')).toHaveCount(0)
  await expect(page.getByTestId('submit-answers')).toHaveText('送出給稽核主管')
})

test('本單位整組不適用 is a switch: on, the unit’s own questions give way to the 不適用說明', async ({ page }) => {
  await page.getByTestId('section-na-toggle').tap()
  await expect(page.getByTestId('section-na-note')).toBeVisible()
  // The question only 品保單位 answers is not listed; the one 生產單位 also answers stays, read only.
  await expect(page.getByTestId('phone-point')).toHaveCount(1)
  await expect(card(page, QUESTION).getByTestId('answer-not-applicable')).toBeVisible()
  await expect(card(page, QUESTION).locator('label.csa-phone-choice')).toHaveCount(0)
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 2／2 題')
  await expect(page.getByTestId('summary-not-applicable')).toContainText('2')
  await page.getByTestId('section-na-toggle').tap()
  await expect(page.getByTestId('phone-point')).toHaveCount(2)
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 0／2 題')
})
