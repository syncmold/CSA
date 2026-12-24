import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { expectWholeAtBottom, heightOf } from './support/bottomBar'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 主管修改 (Q155, #242): when it is a 部門主管's turn, their unit's answers become inputs (not the 整體結論); they 暫存
// from the 核准／退回 panel, which stays shut while something is unsaved, and a 核准 the database refuses over a changed
// answer is listed on the sheet. Rows changed after the unit's 送出 show 「已修改 N 次」 and their 答案修改紀錄. Every
// /rest/v1 answer is made up here; the rules themselves are the database's (tests/db/supervisor_revision.rls.test.ts).

const UNIT = '管理單位'
const Q1 = '公司內部控制制度是否具備產生規劃、執行、監督等所需資訊之機制？'
const Q2 = '是否有適當流程辨識需要之資訊？'
const DONE = { design: null, execution: 'yes', satisfaction: 'satisfied', improvement: null }

const answerPoint = (id: string, position: number, text: string) => ({
  id, position, code: null, text, is_reverse: false,
  assessment_control_point_unit: [{ position: 1, assessing_unit_name: UNIT, assessment_answer: DONE }],
})
const STEP = { position: 2, name: `部門主管－${UNIT}`, branch_unit_name: UNIT, editable_unit_name: null, revisable_unit_name: UNIT, return_targets: [1], closes: false }
const ASSESSMENT = {
  id: '00000000-0000-0000-0000-000000000242',
  template_code: 'JS-C',
  template_name: '資訊與溝通',
  template_layout: 'element',
  status: 'in_progress',
  current_step_position: 2,
  my_current_steps: [STEP],
  can_approve: true,
  plant: { factory_code: 'JS', name: '中山富鴻齊' },
  due_date: '2026-12-11', annual_cycle: { year: 2029 },
  pdf_company: { company: { name: '富群', logo_path: null } },
  assessment_section: [
    { id: 'as1', position: 1, level: 1, code: null, name: '企業應蒐集、產生及使用攸關、具品質之資訊', assessment_control_point: [answerPoint('a1', 1, Q1), answerPoint('a2', 2, Q2)] },
  ],
  assessment_step: [
    { id: 'st1', position: 1, name: `自行檢查人員－${UNIT}`, step_group: 'plant', signer_emp_id: 'ZZ0002', editable_unit_name: UNIT, branch_unit_name: UNIT, state: 'done' },
    { id: 'st2', position: 2, name: `部門主管－${UNIT}`, step_group: 'plant', signer_emp_id: EMPLOYEE.emp_id, editable_unit_name: null, branch_unit_name: UNIT, state: 'current' },
    { id: 'st3', position: 3, name: '稽核主管', step_group: 'audit_review', signer_emp_id: 'ZZ0004', editable_unit_name: null, branch_unit_name: null, state: 'pending' },
  ],
  assessment_conclusion: [{ assessing_unit_name: UNIT, conclusion: 'satisfied', exceptions: null }],
  assessment_section_na: [],
}
const CHANGE = {
  id: 1, control_point_id: 'a2', section_id: null, assessing_unit_name: UNIT, field: 'execution', old_value: 'no', new_value: 'yes',
  changed_by_emp_id: EMPLOYEE.emp_id, changed_by_name: '林志明', step_id: 'st2', step_position: 2, step_name: `部門主管－${UNIT}`,
  branch_unit_name: UNIT, changed_at: '2026-12-03T02:21:00+00:00',
}

/** Answers like PostgREST would and records every write; 核准 is refused over 第 1 題 until `approveOk`. */
async function mockApi(page: Page, writes: Request[], approveOk = false) {
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    if (route.request().method() !== 'GET') writes.push(route.request())
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'signer' }] })
    if (path.endsWith('/assessment')) return route.fulfill({ json: single ? ASSESSMENT : [ASSESSMENT] })
    if (path.endsWith('/assessment_answer_change')) return route.fulfill({ json: [CHANGE] })
    if (path.endsWith('/rpc/approve_assessment_step')) {
      return route.fulfill({
        json: approveOk
          ? { ok: true, closed: false, current_step_position: 3 }
          : { ok: false, error: 'incomplete', violations: [{ kind: 'control_point', control_point_id: 'a1', section_position: 1, position: 1, rule: 'improvement_required' }] },
      })
    }
    if (path.includes('/rpc/')) return route.fulfill({ status: 204 })
    return route.fulfill({ json: single ? null : [] })
  })
}

const rpcCalls = (writes: Request[], name: string) => writes.filter((w) => w.url().endsWith(`/rpc/${name}`)).map((w) => w.postDataJSON())

test.describe('部門主管修改答案', () => {
  // The change record shows local time; the CI browser runs in UTC.
  test.use({ timezoneId: 'Asia/Taipei' })
  let writes: Request[]
  test.beforeEach(async ({ page }) => {
    writes = []
    await signInAsAuditAdmin(page)
    await mockApi(page, writes)
    await page.goto(`/assessments/${ASSESSMENT.id}`)
  })

  test('opens the unit’s answers for change but not its 整體結論, and shows the change record of a changed row', async ({ page }) => {
    await expect(page.getByTestId('revising-note')).toContainText(`輪到你核准「${UNIT}」`)
    const rows = page.getByTestId('control-point-row')
    await expect(rows.nth(0)).toHaveAttribute('data-editable', 'true')
    await expect(rows.nth(0).getByRole('radio', { name: /第 1 章第 1 題.*否/ })).toBeEnabled()
    await expect(page.getByTestId('conclusion-choice')).toHaveCount(0)
    await expect(page.getByTestId('answer-bar')).toHaveCount(0)

    await expect(rows.nth(0).getByTestId('answer-changed')).toHaveCount(0)
    await rows.nth(1).getByTestId('answer-changed').click()
    await expect(rows.nth(1).getByTestId('answer-changed')).toHaveText('已修改 1 次')
    await expect(page.getByTestId('answer-change-list')).toHaveText(`12-03 10:21 林志明（${EMPLOYEE.emp_id}）・${UNIT}・部門主管：評估結果 否 → 是`)
  })

  test('saves from the panel, and keeps 核准 and 退回 shut while a change is unsaved', async ({ page }) => {
    const panel = page.getByTestId('signoff-panel')
    await expect(panel.getByTestId('save-answers')).toBeDisabled()
    await page.getByTestId('control-point-row').nth(0).getByRole('radio', { name: /第 1 章第 1 題.*否/ }).click()
    await expect(panel.getByTestId('signoff-unsaved')).toBeVisible()
    await expect(panel.getByTestId('open-approve')).toBeDisabled()
    await expect(panel.getByTestId('open-return')).toBeDisabled()

    await panel.getByTestId('save-answers').click()
    await expect.poll(() => rpcCalls(writes, 'save_assessment_answers')).toEqual([
      { p_assessment_id: ASSESSMENT.id, p_answers: [{ control_point_id: 'a1', assessing_unit_name: UNIT, ...DONE, execution: 'no' }], p_conclusions: [], p_section_na: [] },
    ])
    await expect(panel.getByTestId('signoff-unsaved')).toHaveCount(0)
    await expect(panel.getByTestId('open-approve')).toBeEnabled()
  })

  // The 尚未暫存 note folds the bar onto a second line; the bar kept its one-line height and its buttons hung below the window.
  for (const [width, height] of [[1328, 747], [1536, 730]] as const) {
    test(`keeps the whole panel on screen when a change folds it onto two lines (${width}×${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      // With the side menu folded the panel starts on one line at both widths.
      await page.addInitScript(() => localStorage.setItem('csa.siderCollapsed', '1'))
      await page.reload()
      const panel = page.getByTestId('signoff-panel')
      await expectWholeAtBottom(page, panel)
      const oneLine = await heightOf(panel)

      await page.getByTestId('control-point-row').nth(0).getByRole('radio', { name: /第 1 章第 1 題.*否/ }).click()
      await expect(panel.getByTestId('signoff-unsaved')).toBeVisible()
      expect(await heightOf(panel)).toBeGreaterThan(oneLine)
      await expectWholeAtBottom(page, panel)

      await panel.getByTestId('save-answers').click()
      await expect(panel.getByTestId('signoff-unsaved')).toHaveCount(0)
      expect(await heightOf(panel)).toBe(oneLine)
      await expectWholeAtBottom(page, panel)
    })
  }

  test('lists on the sheet what a refused 核准 reported', async ({ page }) => {
    await page.getByTestId('open-approve').click()
    await page.getByTestId('confirm-approve').click()
    await expect(page.getByTestId('violations')).toContainText('還有 1 處需要補齊，尚未核准')
    await expect(page.getByTestId('control-point-row').nth(0).getByTestId('answer-violation')).toHaveText('勾選「否」「需要加強」或「不滿意」時須填補充說明')
  })
})
