import { describe, expect, it } from 'vitest'
import type { MailHealth, MailLogRow } from '../api/mailMonitor'
import type { TFunction } from 'i18next'
import { alertIsUrgent, filterMailLog, flagIsUrgent, mailAlert, mailFlagText, mailFormText, mailLogCounts, mailNavFlag, mailResendError, minutesSince, withMailStatus } from './mail'

const t = ((key: string, options?: Record<string, unknown>) => (options ? `${key}(${Object.values(options).join('|')})` : key)) as unknown as TFunction

const OK: MailHealth = {
  launched: true, auth_ok: true, auth_failed_at: null, ran_at: '2026-12-10T07:41:00Z', stalled: false, secret_expires_on: '2028-12-09', secret_days_left: 730,
  failed: 0, pending: 0,
}

const row = (id: string, over: Partial<MailLogRow> = {}): MailLogRow => ({
  id, at: '2026-12-10T07:26:00Z', kind: 'turn', flow: 'assessment', recipient_emp_id: `E${id}`, recipient_name: `人${id}`, year: 2026, factory_code: 'SY',
  plant_name: '台北總公司', all_plants: false, template_code: 'EPD_A00', template_name: '研發循環', version_no: null, step_name: '部門主管', status: 'sent',
  reason: null, can_resend: false, ...over,
})

describe('Email 通知的提醒', () => {
  it('一切正常、還沒上線、還沒讀到：沒有提醒', () => {
    expect(mailAlert(OK)).toBeNull()
    expect(mailAlert({ ...OK, launched: false, auth_ok: false, stalled: true })).toBeNull()
    expect(mailAlert(null)).toBeNull()
  })

  it('最嚴重的先說：授權失效、停擺、寄失敗、密碼快到期', () => {
    const all = { ...OK, auth_ok: false, stalled: true, failed: 2, pending: 3, secret_days_left: 21 }
    expect(mailAlert(all)).toEqual({ kind: 'auth', pending: 3 })
    expect(mailAlert({ ...all, auth_ok: true })).toEqual({ kind: 'stalled', pending: 3 })
    expect(mailAlert({ ...all, auth_ok: true, stalled: false })).toEqual({ kind: 'failed', failed: 2 })
    expect(mailAlert({ ...all, auth_ok: true, stalled: false, failed: 0 })).toEqual({ kind: 'secret', days: 21 })
  })

  it('密碼到期前 60 天起提醒，到期後才算緊急；沒有到期日就不提醒', () => {
    expect(mailAlert({ ...OK, secret_days_left: 61 })).toBeNull()
    expect(mailAlert({ ...OK, secret_days_left: 60 })).toEqual({ kind: 'secret', days: 60 })
    expect(mailAlert({ ...OK, secret_days_left: null })).toBeNull()
    expect(alertIsUrgent({ kind: 'secret', days: 0 })).toBe(false)
    expect(alertIsUrgent({ kind: 'secret', days: -1 })).toBe(true)
    expect(alertIsUrgent({ kind: 'failed', failed: 1 })).toBe(true)
  })

  it('側欄：有提醒說提醒，沒有才說已關閉', () => {
    expect(mailNavFlag(OK, true)).toBeNull()
    expect(mailNavFlag(OK, false)).toEqual({ kind: 'off' })
    expect(mailNavFlag(undefined, undefined)).toBeNull()
    expect(mailNavFlag({ ...OK, stalled: true }, false)).toEqual({ kind: 'problem' })
    expect(mailNavFlag({ ...OK, auth_ok: false }, true)).toEqual({ kind: 'problem' })
    expect(mailNavFlag({ ...OK, failed: 2 }, true)).toEqual({ kind: 'failed', count: 2 })
    expect(mailNavFlag({ ...OK, secret_days_left: 21 }, true)).toEqual({ kind: 'secret', urgent: false })
    expect(mailNavFlag({ ...OK, secret_days_left: -3 }, true)).toEqual({ kind: 'secret', urgent: true })
  })

  it('側欄的字與顏色：寄不出去是紅的，提醒是橘的', () => {
    expect(mailFlagText(t, { kind: 'failed', count: 2 })).toBe('mail:flag.failed(2)')
    expect(mailFlagText(t, { kind: 'problem' })).toBe('mail:flag.problem')
    expect(mailFlagText(t, { kind: 'off' })).toBe('mail:off')
    expect([{ kind: 'problem' } as const, { kind: 'failed', count: 1 } as const, { kind: 'secret', urgent: true } as const].map(flagIsUrgent)).toEqual([true, true, true])
    expect([{ kind: 'secret', urgent: false } as const, { kind: 'off' } as const].map(flagIsUrgent)).toEqual([false, false])
  })

  it('多久沒執行：整數分鐘，不會是負的', () => {
    expect(minutesSince('2026-12-10T07:16:00Z', new Date('2026-12-10T07:41:30Z'))).toBe(25)
    expect(minutesSince('2026-12-10T07:42:00Z', new Date('2026-12-10T07:41:30Z'))).toBe(0)
  })
})

describe('寄送紀錄的篩選', () => {
  const rows = [
    row('1'),
    row('2', { kind: 'returned', status: 'failed', reason: 'no_email', can_resend: true }),
    row('3', { kind: 'reminder', status: 'skipped', reason: 'handled', factory_code: 'KH', plant_name: '東莞冠皇' }),
    row('4', { kind: 'turn', flow: 'template', year: null, factory_code: null, plant_name: null, template_code: 'ESA_A00', status: 'pending' }),
    row('5', { kind: 'test', flow: 'test', recipient_emp_id: 'TEST', recipient_name: null, year: null, factory_code: null, plant_name: null, template_code: null, template_name: null }),
  ]

  it('種類與搜尋（姓名、工號、廠區、範本、年度，不分大小寫）', () => {
    expect(filterMailLog(rows, { kind: 'turn', query: '' }).map((r) => r.id)).toEqual(['1', '4'])
    expect(filterMailLog(rows, { kind: null, query: ' 人3 ' }).map((r) => r.id)).toEqual(['3'])
    expect(filterMailLog(rows, { kind: null, query: 'e2' }).map((r) => r.id)).toEqual(['2'])
    expect(filterMailLog(rows, { kind: null, query: '冠皇' }).map((r) => r.id)).toEqual(['3'])
    expect(filterMailLog(rows, { kind: null, query: 'esa' }).map((r) => r.id)).toEqual(['4'])
    expect(filterMailLog(rows, { kind: null, query: '2026' }).map((r) => r.id)).toEqual(['1', '2', '3'])
    expect(filterMailLog(rows, { kind: 'test', query: '' }).map((r) => r.id)).toEqual(['5'])
  })

  it('表單一欄：自評表、自評彙整（全廠區）、範本版本各自的寫法，測試信沒有', () => {
    expect(mailFormText(t, rows[0]!)).toBe('mail:log.form.assessment(2026|SY 台北總公司|EPD_A00 研發循環)')
    expect(mailFormText(t, row('6', { flow: 'summary', template_code: null, template_name: null }))).toBe('mail:log.form.summary(2026|SY 台北總公司)')
    expect(mailFormText(t, row('7', { flow: 'summary', all_plants: true, factory_code: null, plant_name: null }))).toBe('mail:log.form.summary(2026|mail:log.form.allPlants)')
    expect(mailFormText(t, { ...rows[3]!, version_no: 2 })).toBe('mail:log.form.template(ESA_A00 研發循環|2)')
    expect(mailFormText(t, rows[4]!)).toBe('')
    // 其他廠區只寫名稱，不帶代碼 OTHER（Q175）。
    expect(mailFormText(t, row('8', { factory_code: 'OTHER', plant_name: '其他廠區' }))).toBe('mail:log.form.assessment(2026|其他廠區|EPD_A00 研發循環)')
  })

  it('重寄被拒：照資料庫給的原因說', () => {
    expect(mailResendError(t, { hint: 'switched_off' })).toBe('mail:log.resendOff')
    expect(mailResendError(t, { hint: 'not_resendable' })).toBe('mail:log.resendGone')
    expect(mailResendError(t, new Error('boom'))).toBe('boom')
  })

  it('各狀態的件數與分頁', () => {
    expect(mailLogCounts(rows)).toEqual({ all: 5, failed: 1, pending: 1, sent: 2, skipped: 1 })
    expect(withMailStatus(rows, 'all')).toHaveLength(5)
    expect(withMailStatus(rows, 'failed').map((r) => r.id)).toEqual(['2'])
  })
})
