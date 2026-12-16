import { expect, test, type Page } from '@playwright/test'
import { signInAsAuditAdmin } from './support/mockSession'

// The switch on 系統監控's Email 通知 tab (Q173, Q178) against made-up /rest/v1 answers: turning it off asks first, and the menu says so while it
// is off. Who may read and change it, and that nothing is sent meanwhile, is the database's job
// (tests/db/mail_notifications.rls.test.ts).

const HEALTHY = {
  launched: true, auth_ok: true, auth_failed_at: null, ran_at: new Date().toISOString(), stalled: false, secret_expires_on: '2028-12-09', secret_days_left: 730,
  failed: 0, pending: 0,
}

/** A database with one switch; returns the values it was set to. */
async function mockApi(page: Page, role: 'system_maintainer' | 'audit_admin') {
  const sets: boolean[] = []
  let row: object = { enabled: true, changed_by_emp_id: null, changed_by_name: null, changed_at: null }
  await signInAsAuditAdmin(page)
  await page.route('**/rest/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/employee_ref')) return route.fulfill({ json: [{ audit_role: role, viewer_plant_ids: [] }] })
    if (path.endsWith('/rpc/mail_switch_state')) return route.fulfill({ json: role === 'system_maintainer' ? [row] : [] })
    // The rest of the page (Q176, e2e/mail-monitor.spec.ts): all well, no mails yet.
    if (path.endsWith('/rpc/mail_health_state')) return route.fulfill({ json: role === 'system_maintainer' ? [HEALTHY] : [] })
    if (path.endsWith('/rpc/set_mail_switch')) {
      const { p_enabled } = route.request().postDataJSON() as { p_enabled: boolean }
      sets.push(p_enabled)
      row = { enabled: p_enabled, changed_by_emp_id: 'ZZ0001', changed_by_name: '測試維護', changed_at: '2026-12-10T02:00:00Z' }
      return route.fulfill({ status: 204, body: '' })
    }
    return route.fulfill({ json: [] })
  })
  return sets
}

test('a 系統維護員 turns the mails off after being asked, and on again at once; the menu says 寄信已關閉 meanwhile', async ({ page }) => {
  const sets = await mockApi(page, 'system_maintainer')
  await page.goto('/')
  await page.getByTestId('nav-monitor').click()
  await page.getByTestId('monitor-tab-mail').click()
  await expect(page).toHaveURL(/\/admin\/monitor\?tab=mail$/)
  const toggle = page.getByTestId('mail-switch')
  await expect(toggle).toBeChecked()
  await expect(page.getByTestId('nav-monitor-off')).toHaveCount(0)
  await expect(page.getByTestId('mail-switch-changed')).toHaveCount(0)

  await toggle.click()
  await page.getByRole('dialog').getByRole('button', { name: /取\s*消/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(toggle).toBeChecked()
  expect(sets).toEqual([])

  await toggle.click()
  await page.getByRole('dialog').getByRole('button', { name: /關\s*閉/ }).click()
  await expect(toggle).not.toBeChecked()
  await expect(page.getByTestId('mail-switch-says')).toContainText('目前不寄任何通知信')
  await expect(page.getByTestId('mail-switch-changed')).toContainText('測試維護（ZZ0001）')
  await expect(page.getByTestId('nav-monitor-off')).toHaveText('寄信已關閉')

  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(page.getByTestId('nav-monitor-off')).toHaveCount(0)
  expect(sets).toEqual([false, true])
})

test('anyone else has no entry, and is told so at the address', async ({ page }) => {
  await mockApi(page, 'audit_admin')
  await page.goto('/admin/mail')
  await expect(page.getByTestId('monitor-not-mine')).toBeVisible()
  await expect(page.getByTestId('nav-access')).toBeVisible()
  await expect(page.getByTestId('nav-monitor')).toHaveCount(0)
  await expect(page.getByTestId('mail-switch')).toHaveCount(0)
})
