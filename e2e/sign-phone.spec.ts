import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 自評表在手機上、不是來作答的人看到的畫面（2026-12-17 定案的 mockup 08、09、10）：最上面一張卡說明輪到誰、誰送來、自己是
// 第幾關；答案是一份清單，用「需注意／全部／有修改」篩選；核准／退回固定在底部，各自從下面滑出一張面板；簽核流程與簽核歷程
// 在頂欄按鈕後面自己一個畫面（?view=flow）。/rest/v1 的回應都在這裡假造，不需要資料庫與登入；能不能簽、退回到哪裡由資料庫決定。

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: 'Asia/Taipei' })

const UNIT = '管理單位'
const Q1 = '公司內部控制制度是否具備產生規劃、執行、監督等所需資訊之機制？'
const Q2 = '是否有適當流程辨識需要之資訊？'
const Q3 = '是否支持內部控制其他組成要素之持續運作？'
const DONE = { design: null, execution: 'yes', satisfaction: 'satisfied', improvement: null }

const point = (id: string, position: number, text: string, answer: object) => ({
  id, position, code: null, text, is_reverse: false,
  assessment_control_point_unit: [{ position: 1, assessing_unit_name: UNIT, assessment_answer: answer }],
})
const STEP = { position: 2, name: `部門主管－${UNIT}`, branch_unit_name: UNIT, editable_unit_name: null, revisable_unit_name: UNIT, return_targets: [1], closes: false }
/** 第 1 題答「否」並寫了補充說明（需注意），第 2 題被主管改過（有修改），第 3 題沒事。 */
const ASSESSMENT = {
  id: '00000000-0000-0000-0000-000000000808',
  template_code: 'JS-C',
  template_name: '資訊與溝通',
  template_layout: 'element',
  status: 'in_progress',
  current_step_position: 2,
  my_current_steps: [STEP],
  can_approve: true,
  plant: { factory_code: 'JS', name: '中山富鴻齊' },
  annual_cycle: { year: 2029, due_date: '2099-12-31' },
  pdf_company: { company: { name: '富群', logo_path: null } },
  assessment_section: [
    {
      id: 'as1', position: 1, level: 1, code: null, name: '企業應蒐集、產生及使用攸關、具品質之資訊',
      assessment_control_point: [
        point('a1', 1, Q1, { ...DONE, execution: 'no', improvement: '下一季補上流程文件' }),
        point('a2', 2, Q2, DONE),
        point('a3', 3, Q3, DONE),
      ],
    },
  ],
  assessment_step: [
    { id: 'st1', position: 1, name: `自行檢查人員－${UNIT}`, step_group: 'plant', signer_emp_id: 'ZZ0002', editable_unit_name: UNIT, branch_unit_name: UNIT, state: 'done' },
    { id: 'st2', position: 2, name: `部門主管－${UNIT}`, step_group: 'plant', signer_emp_id: EMPLOYEE.emp_id, editable_unit_name: null, branch_unit_name: UNIT, state: 'current' },
    { id: 'st3', position: 3, name: '稽核主管', step_group: 'audit_review', signer_emp_id: 'ZZ0004', editable_unit_name: null, branch_unit_name: null, state: 'pending' },
  ],
  assessment_conclusion: [{ assessing_unit_name: UNIT, conclusion: 'satisfied_except', exceptions: '流程文件尚未齊備' }],
  assessment_section_na: [],
}
const CHANGE = {
  id: 1, control_point_id: 'a2', section_id: null, assessing_unit_name: UNIT, field: 'execution', old_value: 'no', new_value: 'yes',
  changed_by_emp_id: EMPLOYEE.emp_id, changed_by_name: '林志明', step_id: 'st2', step_position: 2, step_name: `部門主管－${UNIT}`,
  branch_unit_name: UNIT, changed_at: '2026-12-03T02:21:00+00:00',
}
const SUBMITTED = {
  serial_no: 11, step_id: 'st1', step_position: 1, step_name: `自行檢查人員－${UNIT}`, action: 'submit', signer_emp_id: 'ZZ0002', signer_name: '王小明',
  comment: null, return_to_position: null, signature_method: 'system_record', signed_at: '2026-12-01T06:20:00+00:00', voided_at: null,
}

async function open(page: Page, writes: Request[], sheet: object = ASSESSMENT, changes: object[] = [CHANGE]) {
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    if (route.request().method() !== 'GET') writes.push(route.request())
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'signer' }] })
    if (path.endsWith('/assessment')) return route.fulfill({ json: single ? sheet : [sheet] })
    if (path.endsWith('/assessment_answer_change')) return route.fulfill({ json: changes })
    if (path.endsWith('/assessment_signoff')) return route.fulfill({ json: [SUBMITTED] })
    if (path.endsWith('/rpc/approve_assessment_step')) return route.fulfill({ json: { ok: true, closed: false, current_step_position: 3 } })
    if (path.endsWith('/rpc/return_assessment')) return route.fulfill({ json: { ok: true, voided: 1, current_step_position: 1 } })
    if (path.includes('/rpc/')) return route.fulfill({ status: 204 })
    return route.fulfill({ json: single ? null : [] })
  })
  await page.goto(`/assessments/${(sheet as { id: string }).id}`)
  await expect(page.getByTestId('answer-review')).toBeVisible()
}

const rpcCalls = (writes: Request[], name: string) => writes.filter((w) => w.url().endsWith(`/rpc/${name}`)).map((w) => w.postDataJSON())
const sidewaysScroll = (page: Page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))
const points = (page: Page) => page.getByTestId('phone-point')

test('a signer gets the card of whose turn it is and the answers as a list filtered by 需注意／全部／有修改', async ({ page }) => {
  await open(page, [])
  const card = page.getByTestId('assessment-info')
  await expect(card.getByTestId('sign-state')).toHaveText('等你簽核')
  await expect(card.getByTestId('sign-last')).toContainText('王小明 送出')
  await expect(card.getByTestId('sign-last')).toContainText(`${UNIT}・自行檢查人員・12-01 14:20`)
  await expect(card.getByTestId('my-step')).toHaveText(`${UNIT}・部門主管`)
  await expect(card).toContainText('第 2／3 關')

  // 需注意 first (mockup 08): the answer that asks for 補充說明, with what was written under it, and the changed one.
  await expect(page.getByTestId('review-attention')).toHaveText('需注意2')
  await expect(page.getByTestId('review-attention')).toHaveAttribute('aria-checked', 'true')
  await expect(points(page)).toHaveCount(2)
  await expect(points(page).nth(0)).toContainText(Q1)
  await expect(points(page).nth(0).getByTestId('phone-answer')).toHaveText('否滿意')
  await expect(points(page).nth(0).getByTestId('phone-improvement')).toHaveText('補充說明：下一季補上流程文件')
  await expect(points(page).nth(1)).toContainText(Q2)
  await expect(points(page).nth(1).getByTestId('answer-changed')).toBeVisible()
  // One chapter only: no row for the others.
  await expect(page.getByTestId('review-others')).toHaveCount(0)

  await page.getByTestId('review-all').tap()
  await expect(page.getByTestId('review-all')).toHaveText('全部3')
  await expect(points(page)).toHaveCount(3)
  await expect(page.getByTestId('answer-review').locator('table')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /第 1 章/ })).toHaveCount(0)

  // 有修改: the row a 主管 changed, and its 答案修改紀錄 behind the chip.
  await page.getByTestId('review-changed').tap()
  await expect(page.getByTestId('review-changed')).toHaveText('有修改1')
  await expect(points(page)).toHaveCount(1)
  await expect(points(page)).toContainText(Q2)
  await points(page).getByTestId('answer-changed').tap()
  await expect(page.getByTestId('answer-change-list')).toHaveText(`12-03 10:21 林志明（${EMPLOYEE.emp_id}）・${UNIT}・部門主管：評估結果 否 → 是`)

  // 整體結論 is under every list, with its 下列事項.
  await expect(page.getByTestId('conclusion')).toContainText('除下列事項外，尚屬滿意')
  await expect(page.getByTestId('conclusion')).toContainText('流程文件尚未齊備')
  expect(await sidewaysScroll(page)).toBe(0)
})

test('退回 slides up a sheet: the only 關卡 to go back to is chosen, the reason is asked for, then it is sent', async ({ page }) => {
  const writes: Request[] = []
  await open(page, writes)
  // The bar stays at the bottom with 退回, 改答案 and 核准 on one row.
  const tops = await Promise.all(['open-return', 'toggle-revise', 'open-approve'].map(async (id) => (await page.getByTestId(id).boundingBox())!.y))
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1)
  await expect(page.getByTestId('open-approve')).toBeInViewport()

  await page.getByTestId('open-return').tap()
  const sheet = page.getByTestId('return-sheet')
  await expect(sheet).toContainText('退回這張自評表')
  await expect(page.getByTestId('return-target-1')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('return-target-1')).toContainText(`${UNIT}・自行檢查人員`)
  await expect(page.getByTestId('return-target-1')).toContainText('王小明・重新作答')

  await page.getByTestId('confirm-return').tap()
  await expect(page.getByTestId('return-reason-error')).toHaveText('請填寫退回原因')
  expect(rpcCalls(writes, 'return_assessment')).toEqual([])

  await page.getByTestId('return-reason').fill('第 1 題的補充說明請寫上完成日期')
  await page.getByTestId('confirm-return').tap()
  await expect.poll(() => rpcCalls(writes, 'return_assessment')).toEqual([
    { p_assessment_id: ASSESSMENT.id, p_to_position: 1, p_reason: '第 1 題的補充說明請寫上完成日期', p_step_position: 2 },
  ])
  await expect(page.getByTestId('return-sheet')).toHaveCount(0)
})

test('核准 is the same sheet with an optional 意見', async ({ page }) => {
  const writes: Request[] = []
  await open(page, writes)
  await page.getByTestId('open-approve').tap()
  await expect(page.getByTestId('approve-sheet')).toContainText(`核准：${UNIT}・部門主管`)
  await expect(page.getByTestId('approve-last-note')).toHaveCount(0)
  await page.getByTestId('approve-comment').fill('同意')
  await page.getByTestId('confirm-approve').tap()
  await expect.poll(() => rpcCalls(writes, 'approve_assessment_step')).toEqual([{ p_assessment_id: ASSESSMENT.id, p_comment: '同意', p_step_position: 2 }])
  await expect(page.getByTestId('approve-sheet')).toHaveCount(0)
})

test('改答案 opens the unit’s answers; while a change is not 暫存 the bar offers 暫存 in 核准’s place', async ({ page }) => {
  const writes: Request[] = []
  await open(page, writes)
  await page.getByTestId('toggle-revise').tap()
  await expect(page.getByTestId('revising-note')).toBeVisible()
  await expect(page.getByTestId('review-filter')).toHaveCount(0)
  const row = page.locator(`[data-row-key="a2:${UNIT}"]`)
  await row.getByTestId('phone-folded').tap()
  await row.locator('label.csa-phone-choice', { hasText: /^否$/ }).tap()
  await expect(page.getByTestId('signoff-unsaved')).toBeVisible()
  await expect(page.getByTestId('open-approve')).toHaveCount(0)
  await expect(page.getByTestId('open-return')).toBeDisabled()

  // Back in the list the change shows, still unsaved; 暫存 sends it and 核准 is back.
  await page.getByTestId('toggle-revise').tap()
  await page.getByTestId('review-all').tap()
  await expect(points(page).nth(1).getByTestId('phone-answer')).toHaveText('否滿意')
  await page.getByTestId('save-answers').tap()
  await expect.poll(() => rpcCalls(writes, 'save_assessment_answers').length).toBe(1)
  await expect(page.getByTestId('open-approve')).toBeEnabled()
})

test('the 簽核流程 and 簽核歷程 are a screen of their own behind the top bar’s button, with a way back', async ({ page }) => {
  await open(page, [])
  await expect(page.getByTestId('signoff-route')).toHaveCount(0)
  await page.getByTestId('review-all').tap()
  await page.getByTestId('open-flow').tap()
  await expect(page).toHaveURL(/view=flow/)
  await expect(page.getByTestId('phone-title')).toHaveText('簽核流程')
  const steps = page.getByTestId('route-step')
  await expect(steps).toHaveCount(3)
  await expect(steps.nth(0)).toHaveAttribute('data-state', 'done')
  await expect(steps.nth(1)).toHaveAttribute('data-state', 'current')
  await expect(steps.nth(2)).toHaveAttribute('data-state', 'todo')
  // The timeline starts with the 關卡 whose turn it is, then the records, the newest first.
  const history = page.getByTestId('signoff-history')
  await expect(history.getByTestId('signoff-current')).toContainText(`${UNIT}・部門主管`)
  await expect(history.getByTestId('signoff-row')).toHaveCount(1)
  await expect(history.getByTestId('signoff-row')).toContainText(`${UNIT}・自行檢查人員　送出`)
  await expect(history.getByTestId('signoff-row')).toContainText('王小明（ZZ0002）　2026-12-01 14:20　編號 11')
  expect(await sidewaysScroll(page)).toBe(0)

  await page.getByTestId('phone-back').tap()
  await expect(page).not.toHaveURL(/view=flow/)
  // The list is as it was left.
  await expect(page.getByTestId('review-all')).toHaveAttribute('aria-checked', 'true')
  await expect(points(page)).toHaveCount(3)
})

test('a reader of a closed 自評表 gets the same list without the bar; with nothing to note it opens on 全部', async ({ page }) => {
  const closed = {
    ...ASSESSMENT,
    status: 'closed',
    my_current_steps: [],
    can_approve: false,
    assessment_step: ASSESSMENT.assessment_step.map((s) => ({ ...s, state: 'done' })),
    assessment_section: [{ ...ASSESSMENT.assessment_section[0]!, assessment_control_point: [point('a2', 1, Q2, DONE), point('a3', 2, Q3, DONE)] }],
  }
  await open(page, [], closed, [])
  await expect(page.getByTestId('sign-state')).toHaveText('結案')
  await expect(page.getByTestId('sign-due')).toHaveCount(0)
  await expect(page.getByTestId('signoff-panel')).toHaveCount(0)
  await expect(page.getByTestId('review-attention')).toHaveText('需注意0')
  await expect(page.getByTestId('review-all')).toHaveAttribute('aria-checked', 'true')
  await expect(points(page)).toHaveCount(2)
  await page.getByTestId('review-attention').tap()
  await expect(page.getByTestId('review-empty')).toHaveText('沒有需要注意的題目。')
  await expect(page.getByTestId('export-pdf')).toBeVisible()
})

test('需注意 names a 不適用 without its reason while the 自評表 is open, and not once it is closed (Q190)', async ({ page }) => {
  const na = { ...DONE, execution: 'not_applicable', satisfaction: null }
  const sheet = (over: object) => ({
    ...ASSESSMENT,
    assessment_section: [{ ...ASSESSMENT.assessment_section[0]!, assessment_control_point: [point('a1', 1, Q1, na), point('a2', 2, Q2, { ...na, improvement: '本廠沒有' }), point('a3', 3, Q3, DONE)] }],
    ...over,
  })
  await open(page, [], sheet({}), [])
  await expect(page.getByTestId('review-attention')).toHaveText('需注意1')
  await expect(points(page)).toHaveCount(1)
  await expect(points(page)).toContainText(Q1)
  await expect(points(page).getByTestId('phone-improvement-missing')).toBeVisible()

  await page.unrouteAll()
  await open(page, [], sheet({ status: 'closed', my_current_steps: [], can_approve: false }), [])
  await expect(page.getByTestId('review-attention')).toHaveText('需注意0')
  await expect(page.getByTestId('phone-improvement-missing')).toHaveCount(0)
})
