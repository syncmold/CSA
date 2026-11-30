import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 整組不適用 (Q157, #244): a card's title carries 「本單位整組不適用」 for the unit being answered. Ticked, its rows grey
// out with 不適用 and no 滿意度, count as answered, and the card asks for one 不適用說明; unticked, the answers come back.
// Every /rest/v1 answer is made up here; the rules themselves are the database's (tests/db/section_na.rls.test.ts).

const UNIT = '管理單位'
const CARD = '高階管理階層應重視誠信與道德價值'
const Q1 = '是否建立內部行為準則包括員工行為準則等規範？'
const Q2 = '行為準則內容是否強調對於誠信與道德價值之重要性？'
const Q3 = '管理階層是否設定明確目標？'

const answerPoint = (id: string, position: number, text: string, answer: object | null = null) => ({
  id, position, code: null, text, is_reverse: false,
  assessment_control_point_unit: [{ position: 1, assessing_unit_name: UNIT, assessment_answer: answer }],
})
const ANSWERED = { design: null, execution: 'yes', satisfaction: 'satisfied', improvement: null }
const ASSESSMENT = {
  id: '00000000-0000-0000-0000-000000000244',
  template_code: 'KH-A',
  template_name: '控制環境',
  template_layout: 'element',
  status: 'in_progress',
  current_step_position: 1,
  my_current_steps: [{ position: 1, name: `自行檢查人員－${UNIT}`, branch_unit_name: UNIT, editable_unit_name: UNIT, return_targets: [], closes: false }],
  can_approve: false,
  plant: { factory_code: 'KH', name: '東莞冠皇' },
  annual_cycle: { year: 2026, due_date: '2026-11-30' },
  pdf_company: { company: { name: '富群', logo_path: null } },
  assessment_section: [
    { id: 'as1', position: 1, level: 1, code: null, name: CARD, assessment_control_point: [answerPoint('a1', 1, Q1, ANSWERED), answerPoint('a2', 2, Q2)] },
    { id: 'as2', position: 2, level: 1, code: null, name: '管理階層應設定明確目標', assessment_control_point: [answerPoint('a3', 1, Q3)] },
  ],
  assessment_step: [
    { id: 'st1', position: 1, name: `自行檢查人員－${UNIT}`, step_group: 'plant', signer_emp_id: EMPLOYEE.emp_id, editable_unit_name: UNIT, branch_unit_name: UNIT, state: 'current' },
    { id: 'st2', position: 2, name: `部門主管－${UNIT}`, step_group: 'plant', signer_emp_id: 'ZZ0003', editable_unit_name: null, branch_unit_name: UNIT, state: 'pending' },
  ],
  assessment_conclusion: [],
  assessment_section_na: [] as object[],
}

/** Answers like PostgREST would and records every write; 送出 is refused over the card's missing 說明. */
async function mockApi(page: Page, writes: Request[], assessment: object = ASSESSMENT) {
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    if (route.request().method() !== 'GET') writes.push(route.request())
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'signer' }] })
    if (path.endsWith('/assessment')) return route.fulfill({ json: single ? assessment : [assessment] })
    if (path.endsWith('/rpc/submit_assessment_step')) {
      return route.fulfill({
        json: {
          ok: false,
          error: 'incomplete',
          violations: [{ kind: 'section', section_id: 'as1', section_position: 1, assessing_unit_name: UNIT, rule: 'note_required' }],
        },
      })
    }
    if (path.includes('/rpc/')) return route.fulfill({ status: 204 })
    return route.fulfill({ json: single ? null : [] })
  })
}

const rpcCalls = (writes: Request[], name: string) => writes.filter((w) => w.url().endsWith(`/rpc/${name}`)).map((w) => w.postDataJSON())
const card = (page: Page, title: string) => page.getByTestId('assessment-section').filter({ hasText: title })

test.describe('整組不適用', () => {
  let writes: Request[]
  test.beforeEach(async ({ page }) => {
    writes = []
    await signInAsAuditAdmin(page)
  })

  test('greys out the card’s rows with 不適用, counts them as answered, and saves the tick with its 說明', async ({ page }) => {
    await mockApi(page, writes)
    await page.goto(`/assessments/${ASSESSMENT.id}`)
    const first = card(page, CARD)
    await expect(page.getByTestId('answer-progress')).toHaveText('已答 1／3 題')

    await first.getByTestId('section-na-toggle').click()
    const rows = first.getByTestId('control-point-row')
    await expect(rows.nth(0)).toHaveAttribute('data-editable', 'false')
    await expect(rows.nth(0).getByRole('radio', { name: /不適用/ })).toBeChecked()
    await expect(rows.nth(0).getByRole('radio', { name: /不適用/ })).toBeDisabled()
    await expect(rows.nth(1).getByTestId('answer-not-applicable')).toHaveText('本題組不適用')
    await expect(page.getByTestId('answer-progress')).toHaveText('已答 2／3 題')
    // 另一張卡片照舊作答
    await expect(card(page, '管理階層應設定明確目標').getByTestId('control-point-row').nth(0)).toHaveAttribute('data-editable', 'true')

    await first.getByTestId('section-na-note').fill('本廠為代工生產廠，行為準則由台北總公司統一訂定與宣導。')
    await page.getByTestId('save-answers').click()
    await expect.poll(() => rpcCalls(writes, 'save_assessment_answers')).toEqual([
      {
        p_assessment_id: ASSESSMENT.id,
        p_answers: [],
        p_conclusions: [],
        p_section_na: [{ section_id: 'as1', assessing_unit_name: UNIT, not_applicable: true, note: '本廠為代工生產廠，行為準則由台北總公司統一訂定與宣導。' }],
      },
    ])
  })

  test('brings the answers back when unticked', async ({ page }) => {
    await mockApi(page, writes)
    await page.goto(`/assessments/${ASSESSMENT.id}`)
    const first = card(page, CARD)
    await first.getByTestId('section-na-toggle').click()
    await first.getByTestId('section-na-toggle').click()
    await expect(first.getByTestId('section-na')).toHaveCount(0)
    const row = first.getByTestId('control-point-row').nth(0)
    await expect(row).toHaveAttribute('data-editable', 'true')
    await expect(row.getByRole('radio', { name: /：是$/ })).toBeChecked()
    await expect(page.getByTestId('answer-progress')).toHaveText('已答 1／3 題')
  })

  test('lists a card ticked without its 說明 when 送出 is refused', async ({ page }) => {
    await mockApi(page, writes, { ...ASSESSMENT, assessment_section_na: [{ section_id: 'as1', assessing_unit_name: UNIT, not_applicable: true, note: null }] })
    await page.goto(`/assessments/${ASSESSMENT.id}`)
    await page.getByTestId('submit-answers').click()
    await page.getByRole('button', { name: /確\s*定|OK/ }).click()
    await expect(page.getByTestId('violations')).toContainText(`第 1 章 ${UNIT} 本題組不適用：勾選本題組不適用時須填不適用說明`)
    await expect(card(page, CARD).getByTestId('section-na')).toHaveAttribute('data-violation', 'true')
  })

  test('shows another unit’s tick and 說明 as text to whoever only reads', async ({ page }) => {
    const readOnly = {
      ...ASSESSMENT,
      my_current_steps: [],
      assessment_section_na: [{ section_id: 'as1', assessing_unit_name: UNIT, not_applicable: true, note: '由總公司自評' }],
    }
    await mockApi(page, writes, readOnly)
    await page.goto(`/assessments/${ASSESSMENT.id}`)
    const first = card(page, CARD)
    await expect(first.getByTestId('section-na-toggle')).toHaveCount(0)
    await expect(first.getByTestId('section-na')).toHaveText(`${UNIT}：本題組不適用。說明：由總公司自評`)
    await expect(first.getByTestId('answer-not-applicable')).toHaveCount(2)
  })
})
