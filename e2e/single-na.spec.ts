import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { EMPLOYEE, signInAsAuditAdmin } from './support/mockSession'

// 單題「不適用」 (Q189): on the row where 執行情形／評估結果 is 不適用, 內控設計 and 滿意度 are emptied and cannot be chosen,
// and the row counts as answered; 無此情形 changes nothing. Every /rest/v1 answer is made up here; the rule itself is the
// database's (tests/db/answer.rls.test.ts). Its reason is required (Q190): the text box says so, and 送出 names the row.

const UNIT = '資材單位'
const FULL = { design: 'has_rule', execution: 'yes', satisfaction: 'satisfied', improvement: null }
const point = (id: string, position: number, text: string, answer: object | null) => ({
  id, position, code: null, text, is_reverse: false,
  assessment_control_point_unit: [{ position: 1, assessing_unit_name: UNIT, assessment_answer: answer }],
})
const assessment = (layout: 'control_activity' | 'element') => ({
  id: '00000000-0000-0000-0000-000000000189',
  template_code: 'KH-04',
  template_name: '存貨循環',
  template_layout: layout,
  status: 'in_progress',
  current_step_position: 1,
  my_current_steps: [{ position: 1, name: `自行檢查人員－${UNIT}`, branch_unit_name: UNIT, editable_unit_name: UNIT, return_targets: [], closes: false }],
  can_approve: false,
  plant: { factory_code: 'KH', name: '東莞冠皇' },
  due_date: '2026-12-31', annual_cycle: { year: 2026 },
  pdf_company: { company: { name: '富群', logo_path: null } },
  assessment_section: [
    {
      id: 's1', position: 1, level: 1, code: null, name: '存貨管理',
      assessment_control_point: [
        point('p1', 1, '倉庫是否定期盤點？', layout === 'element' ? { ...FULL, design: null } : FULL),
        point('p2', 2, '寄倉品是否另外管理？', null),
      ],
    },
  ],
  assessment_step: [
    { id: 'st1', position: 1, name: `自行檢查人員－${UNIT}`, step_group: 'plant', signer_emp_id: EMPLOYEE.emp_id, editable_unit_name: UNIT, branch_unit_name: UNIT, state: 'current' },
  ],
  assessment_conclusion: [],
  assessment_section_na: [],
})

async function open(page: Page, layout: 'control_activity' | 'element') {
  const saved: Request[] = []
  const data = assessment(layout)
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object')
    if (path.endsWith('/rpc/save_assessment_answers')) saved.push(route.request())
    if (path.endsWith('/rpc/submit_assessment_step'))
      return route.fulfill({ json: { ok: false, error: 'incomplete', violations: [{ kind: 'control_point', control_point_id: 'p2', section_position: 1, position: 2, rule: 'reason_required' }] } })
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: 'signer' }] })
    if (path.endsWith('/assessment')) return route.fulfill({ json: single ? data : [data] })
    if (path.includes('/rpc/')) return route.fulfill({ status: 204 })
    return route.fulfill({ json: single ? null : [] })
  })
  await page.goto(`/assessments/${data.id}`)
  return saved
}

const radios = (page: Page, row: number, field: string) => page.getByTestId('control-point-row').nth(row).getByTestId(`answer-${field}`)
const pick = (page: Page, row: number, field: string, option: string) => page.getByTestId('control-point-row').nth(row).locator(`input[data-testid="answer-${field}"][value="${option}"]`)

async function expectGroup(page: Page, row: number, field: string, enabled: boolean) {
  for (const radio of await radios(page, row, field).all()) await expect(radio).toBeEnabled({ enabled })
}

for (const phone of [false, true]) {
  test.describe(`單題不適用${phone ? '（手機）' : ''}`, () => {
    if (phone) test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

    test('控制活動類：不適用 greys out 內控設計 and 滿意度 and is saved without them; 無此情形 does not', async ({ page }) => {
      const saved = await open(page, 'control_activity')
      if (phone) await page.getByTestId('phone-point').first().getByRole('button').first().click()
      await pick(page, 0, 'execution', 'no_case').check()
      await expectGroup(page, 0, 'satisfaction', true)
      await expectGroup(page, 0, 'design', true)

      await pick(page, 0, 'execution', 'not_applicable').check()
      for (const field of ['design', 'satisfaction']) {
        await expectGroup(page, 0, field, false)
        for (const radio of await radios(page, 0, field).all()) await expect(radio).not.toBeChecked()
      }
      await expectGroup(page, 0, 'execution', true)
      await expect(page.getByTestId('control-point-row').first().getByTestId('answer-improvement')).toHaveAttribute('placeholder', '必填：不適用的原因')
      await page.getByTestId('save-answers').click()
      await expect.poll(() => saved.map((r) => r.postDataJSON().p_answers)).toEqual([
        [{ control_point_id: 'p1', assessing_unit_name: UNIT, design: null, execution: 'not_applicable', satisfaction: null, improvement: null }],
      ])

      // 改回「是」：可以再選，但要重新選。
      await pick(page, 0, 'execution', 'yes').check()
      await expectGroup(page, 0, 'satisfaction', true)
      await expect(pick(page, 0, 'satisfaction', 'satisfied')).not.toBeChecked()
    })
  })
}

test('要素類：不適用 alone counts the row as answered', async ({ page }) => {
  await open(page, 'element')
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 1／2 題')
  await pick(page, 1, 'execution', 'not_applicable').check()
  await expectGroup(page, 1, 'satisfaction', false)
  await expectGroup(page, 0, 'satisfaction', true)
  await expect(page.getByTestId('answer-progress')).toHaveText('已答 2／2 題')
})

test('不適用 without its reason: 送出 is refused and the row says what to write', async ({ page }) => {
  await open(page, 'element')
  await pick(page, 1, 'execution', 'not_applicable').check()
  await page.getByTestId('submit-answers').click()
  await page.getByRole('button', { name: /確\s*定|OK/ }).click()
  const row = page.getByTestId('control-point-row').nth(1)
  await expect(row).toHaveAttribute('data-violation', 'true')
  await expect(row.getByTestId('answer-violation')).toHaveText('選「不適用」時須填補充說明')
})
