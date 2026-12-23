import { CheckCircleOutlined, DownOutlined, EyeOutlined, InfoCircleOutlined, LeftOutlined, LoginOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { UsageDay, UsageErrorGroup, UsageOverview } from '../../api/usage'
import { personLabel } from '../../domain/access'
import { shownMessage } from '../../domain/errors'
import {
  browserOf, clockOf, concurrencyCurve, CURVE_FROM, CURVE_STEP, CURVE_TO, curvePeak, ERROR_KIND_INK, errorKindOf, isDeployProbe, isFailedLogin, shiftDay, taipeiMinutes,
  weekdayOf,
} from '../../domain/monitor'
import { useUsageConcurrency } from '../../hooks/useUsage'
import { INK, palette, textSize } from '../../theme'
import { LEVEL_INK, LOGINS_SHOWN, PageName } from '../monitor/UsagePanel'
import {
  ICON_BUTTON, PHONE_H2, PHONE_KPI_GRID, PHONE_NUM, PHONE_SUB, PHONE_UI, phoneCard, PhoneCard, PhoneChip, PhoneKpi, PhoneList, PhoneMeter, PhonePicks, PhoneRow, PhoneSheet,
} from './kit'

/** Which of the lists under the charts is open in its sheet. */
export type UsageSheet = 'errors' | 'suspicious' | 'logins' | 'limits' | null

/** The pages 最常用的頁面 lists before 「看全部」. */
const PAGES_SHOWN = 5
/** The bars' purples: the chosen day in the primary, the others pale, and between them for 最常用的頁面 (mixed from the theme's own). */
const BAR = palette.selectedBorder
const BAR_ON = palette.primary
const BAR_MID = `color-mix(in srgb, ${palette.primary} 45%, ${palette.surface})`
const LEAD_ICON: CSSProperties = { flex: 'none', width: 20, fontSize: textSize(18), display: 'flex', justifyContent: 'center' }
const MONO: CSSProperties = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: textSize(11), overflowWrap: 'anywhere' }
const LINES: CSSProperties = { '--csa-phone-line': palette.rowLine } as CSSProperties
const AXIS: CSSProperties = { ...PHONE_SUB, ...PHONE_NUM, fontSize: textSize(10), display: 'flex', alignItems: 'center', gap: 8 }
/** A sheet's own content: never squeezed, so the sheet scrolls instead. */
const SHEET_BODY: CSSProperties = { flex: 'none', display: 'flex', flexDirection: 'column', gap: 12 }

const dayLabel = (day: string) => day.slice(5)
const timeOf = (at: string) => dayjs(at).format('HH:mm:ss')
const stampOf = (at: string) => dayjs(at).format(dayjs(at).isSame(dayjs(), 'day') ? 'HH:mm' : 'MM-DD HH:mm')

/**
 * 系統監控's 使用紀錄 on a phone (mockup 24): four numbers as tiles, 每日使用人數 as bars (a day is picked by tapping it or
 * with the arrows, and its 同時在線 follows), 最常用的頁面 as bars too, then a row each for 錯誤, 可疑活動, 登入紀錄 and what
 * the page cannot see, which open their lists in a sheet. The numbers and the rules are the desktop's (usage_overview).
 */
export function MonitorUsagePhone({ data, sheet, onSheet }: { data: UsageOverview; sheet: UsageSheet; onSheet: (sheet: UsageSheet) => void }) {
  const { t } = useTranslation('monitor')
  const [picked, setPicked] = useState<string | null>(null)
  // A day picked before midnight may have left the 30 days; then today again.
  const day = picked && data.daily.some((d) => d.day === picked) ? picked : data.today
  const today = data.daily.find((d) => d.day === data.today)
  const yesterday = data.daily.find((d) => d.day === shiftDay(data.today, -1))
  const errors = today?.errors ?? 0
  const errorCount = data.errors_today.reduce((sum, g) => sum + g.n, 0)
  const critical = data.suspicious.filter((s) => s.level === 'critical').length
  const close = () => onSheet(null)

  return (
    <>
      <div style={PHONE_KPI_GRID} data-testid="usage-panel">
        <PhoneKpi
          testId="usage-tile-online"
          value={<span data-testid="usage-tile-online-value">{data.online_now}</span>}
          name={t('tiles.online')}
          sub={t('tiles.onlineNote')}
          color={data.online_now > 0 ? INK.green.color : undefined}
        />
        <PhoneKpi
          testId="usage-tile-users"
          value={<span data-testid="usage-tile-users-value">{today?.users ?? 0}</span>}
          name={t('tiles.users')}
          sub={t('tiles.usersNote', { count: yesterday?.users ?? 0 })}
        />
        <PhoneKpi
          testId="usage-tile-peak"
          value={<span data-testid="usage-tile-peak-value">{data.peak_today?.n ?? 0}</span>}
          name={t('tiles.peak')}
          sub={data.peak_today ? clockOf(taipeiMinutes(data.peak_today.at)) : t('tiles.peakNone')}
        />
        <PhoneKpi
          testId="usage-tile-loginFailed"
          value={<span data-testid="usage-tile-loginFailed-value">{data.login_failed_today}</span>}
          name={t('tiles.loginFailed')}
          sub={<span style={{ color: errors > 0 ? INK.orange.color : undefined }} data-testid="usage-tile-errors">{t('phone.errorsToday', { count: errors })}</span>}
          color={data.login_failed_today > 0 ? INK.orange.color : undefined}
        />
      </div>
      <Traffic data={data} day={day} onDay={setPicked} />
      <Pages data={data} />
      <PhoneList testId="usage-lists">
        <PhoneRow
          testId="usage-errors-row"
          onClick={() => onSheet('errors')}
          lead={data.errors_today.length ? <WarningOutlined aria-hidden style={{ ...LEAD_ICON, color: INK.red.color }} /> : <CheckCircleOutlined aria-hidden style={{ ...LEAD_ICON, color: INK.green.color }} />}
          title={<b>{t('errors.title')}</b>}
          sub={<span data-testid="usage-errors-summary">{data.errors_today.length ? t('errors.summary', { kinds: data.errors_today.length, count: errorCount, people: data.error_people_today }) : t('errors.empty')}</span>}
        />
        <PhoneRow
          testId="usage-suspicious-row"
          onClick={() => onSheet('suspicious')}
          lead={<EyeOutlined aria-hidden style={{ ...LEAD_ICON, color: critical ? INK.red.color : palette.textTertiary }} />}
          title={<b>{t('suspicious.title')}</b>}
          sub={data.suspicious.length ? t('phone.suspiciousCount', { count: data.suspicious.length }) : t('suspicious.empty')}
          trail={critical > 0 && <PhoneChip tone="red">{t('tabFlag.suspicious', { count: critical })}</PhoneChip>}
        />
        <PhoneRow
          testId="usage-logins-row"
          onClick={() => onSheet('logins')}
          lead={<LoginOutlined aria-hidden style={{ ...LEAD_ICON, color: palette.textTertiary }} />}
          title={<b>{t('logins.title')}</b>}
          sub={
            t('phone.loginsSummary', { total: data.logins_total_today, failed: data.login_failed_today }) +
            (data.login_failed_top_ip > 1 ? t('common:inParens', { text: t('tiles.loginFailedNote', { count: data.login_failed_top_ip }) }) : '')
          }
        />
        <PhoneRow
          testId="usage-limits-row"
          onClick={() => onSheet('limits')}
          lead={<InfoCircleOutlined aria-hidden style={{ ...LEAD_ICON, color: palette.textTertiary }} />}
          title={<b>{t('limits.title')}</b>}
        />
      </PhoneList>

      <PhoneSheet open={sheet === 'errors'} onClose={close} title={t('errors.title')} closeLabel={t('phone.close')} testId="usage-errors">
        <ErrorsList data={data} />
      </PhoneSheet>
      <PhoneSheet open={sheet === 'suspicious'} onClose={close} title={t('suspicious.title')} closeLabel={t('phone.close')} testId="usage-suspicious">
        <SuspiciousList data={data} />
      </PhoneSheet>
      <PhoneSheet open={sheet === 'logins'} onClose={close} title={t('logins.title')} closeLabel={t('phone.close')} testId="usage-logins">
        <LoginsList data={data} />
      </PhoneSheet>
      <PhoneSheet open={sheet === 'limits'} onClose={close} title={t('limits.title')} closeLabel={t('phone.close')} testId="usage-limits">
        <div style={{ ...SHEET_BODY, fontSize: textSize(12), lineHeight: 1.6, color: palette.textSecondary }}>
          <div>{t('limits.password')}</div>
          <div>{t('limits.api')}</div>
          <div>{t('limits.loginPage')}</div>
        </div>
      </PhoneSheet>
    </>
  )
}

/** A card's title with a few grey words at its end. */
function CardHead({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
      <h2 style={{ ...PHONE_H2, flex: 1, minWidth: 0 }}>{title}</h2>
      {note && <span style={{ ...PHONE_SUB, flex: 'none' }}>{note}</span>}
    </div>
  )
}

/**
 * Thirty days as bars of plain boxes, the tallest as tall as the chart. With `onPick` each day is a button as tall as
 * the chart (a day of 0 can be tapped too) and the chosen one is in the primary purple.
 */
function DayBars({ days, value, picked, onPick, color, height, label, tip }: {
  days: UsageDay[]; value: (d: UsageDay) => number; picked?: string; onPick?: (day: string) => void; color?: string; height: number; label: string; tip: (d: UsageDay) => string
}) {
  const max = Math.max(1, ...days.map(value))
  const frame: CSSProperties = { display: 'flex', alignItems: 'flex-end', gap: 3, height, borderBottom: `1px solid ${palette.controlBorder}` }
  const bar = (d: UsageDay): CSSProperties => {
    const v = value(d)
    return {
      display: 'block', width: '100%', height: Math.max(2, Math.round((v / max) * height)), borderRadius: '2px 2px 0 0',
      background: v === 0 ? palette.rowLine : color ?? (d.day === picked ? BAR_ON : BAR),
    }
  }
  if (!onPick)
    return (
      <div role="img" aria-label={label} style={frame}>
        {days.map((d) => (
          <span key={d.day} style={{ flex: 1, minWidth: 0 }} title={tip(d)}>
            <i style={bar(d)} />
          </span>
        ))}
      </div>
    )
  return (
    <div role="group" aria-label={label} style={frame}>
      {days.map((d) => (
        <button
          key={d.day}
          type="button"
          onClick={() => onPick(d.day)}
          aria-label={tip(d)}
          aria-pressed={d.day === picked}
          data-testid="usage-day-bar"
          data-day={d.day}
          style={{ flex: 1, minWidth: 0, height: '100%', padding: 0, border: 0, background: 'none', display: 'flex', alignItems: 'flex-end', cursor: 'pointer' }}
        >
          <i style={bar(d)} />
        </button>
      ))}
    </div>
  )
}

function Traffic({ data, day, onDay }: { data: UsageOverview; day: string; onDay: (day: string) => void }) {
  const { t } = useTranslation('monitor')
  const isToday = day === data.today
  const points = useUsageConcurrency(day, isToday)
  const curve = concurrencyCurve(points.data ?? [], isToday ? taipeiMinutes(data.now) : null)
  const peak = curvePeak(curve)
  const weekdays = t('traffic.weekdays', { returnObjects: true }) as string[]
  const first = data.daily[0]?.day ?? data.today
  const middle = data.daily[Math.floor(data.daily.length / 2)]?.day
  const shown = data.daily.find((d) => d.day === day)
  const tip = (d: UsageDay) => t('traffic.dailyTip', { day: dayLabel(d.day), weekday: weekdays[weekdayOf(d.day)], count: d.users })
  // Every 5 minutes from 07:00 to 19:00 a box; a time that has not come yet (today) stays empty.
  const byTime = new Map(curve.map((p) => [p.t, p.n]))
  const slots = Array.from({ length: (CURVE_TO - CURVE_FROM) / CURVE_STEP + 1 }, (_, i) => CURVE_FROM + i * CURVE_STEP)
  const most = Math.max(1, peak?.n ?? 0)
  const curveSays = peak ? t('traffic.peak', { count: peak.n, at: clockOf(peak.t) }) : t('traffic.noOne')

  return (
    <PhoneCard testId="usage-traffic">
      <CardHead title={t('traffic.daily')} note={t('phone.days30')} />
      <DayBars days={data.daily} value={(d) => d.users} picked={day} onPick={onDay} height={96} label={t('traffic.dailyAria')} tip={tip} />
      <div style={AXIS}>
        <span>{dayLabel(first)}</span>
        <span style={{ flex: 1 }} />
        {middle && <span>{dayLabel(middle)}</span>}
        <span style={{ flex: 1 }} />
        <b style={{ color: palette.selectedText, fontSize: textSize(11) }} data-testid="usage-day-users">{t('phone.dayUsers', { day: dayLabel(day), count: shown?.users ?? 0 })}</b>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: `1px solid ${palette.rowLine}` }}>
        <CardHead title={t('traffic.concurrency')} note={`${clockOf(CURVE_FROM)}–${clockOf(CURVE_TO)}`} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" style={{ ...ICON_BUTTON, opacity: day <= first ? 0.35 : 1 }} aria-label={t('traffic.prevDay')} disabled={day <= first} onClick={() => onDay(shiftDay(day, -1))} data-testid="usage-day-prev">
            <LeftOutlined />
          </button>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <b style={{ ...PHONE_NUM, fontSize: textSize(13) }} data-testid="usage-day">
              {dayLabel(day)}{t('common:inParens', { text: isToday ? t('traffic.today') : weekdays[weekdayOf(day)] })}
            </b>
            <span style={PHONE_SUB} data-testid="usage-curve-says">{curveSays}</span>
          </span>
          <button type="button" style={{ ...ICON_BUTTON, opacity: isToday ? 0.35 : 1 }} aria-label={t('traffic.nextDay')} disabled={isToday} onClick={() => onDay(shiftDay(day, 1))} data-testid="usage-day-next">
            <RightOutlined />
          </button>
        </div>
        <div role="img" aria-label={`${t('traffic.concurrencyAria', { day })}${t('common:colonSep')}${curveSays}`} style={{ display: 'flex', alignItems: 'flex-end', height: 56, borderBottom: `1px solid ${palette.controlBorder}` }}>
          {slots.map((at) => {
            const n = byTime.get(at) ?? 0
            return <i key={at} style={{ flex: 1, minWidth: 0, display: 'block', height: n ? Math.max(2, Math.round((n / most) * 56)) : 0, background: peak && at === peak.t ? BAR_ON : BAR }} />
          })}
        </div>
        <div style={{ ...AXIS, justifyContent: 'space-between' }}>
          <span>{clockOf(CURVE_FROM)}</span>
          <span>{clockOf((CURVE_FROM + CURVE_TO) / 2)}</span>
          <span>{clockOf(CURVE_TO)}</span>
        </div>
      </div>
    </PhoneCard>
  )
}

function Pages({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const [all, setAll] = useState(false)
  const most = Math.max(1, ...data.pages.map((p) => p.views))
  const shown = all ? data.pages : data.pages.slice(0, PAGES_SHOWN)
  return (
    <PhoneCard testId="usage-pages">
      <CardHead title={t('phone.pages')} note={t('phone.days30')} />
      {shown.length === 0 && <span style={PHONE_SUB}>{t('pages.empty')}</span>}
      {shown.map((p) => (
        <div key={p.page} style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="usage-page">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: textSize(12), overflowWrap: 'anywhere' }}><PageName page={p.page} /></span>
            <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>
              {t('phone.pageCount', { views: p.views, users: p.users })}
              {p.errors > 0 && <span style={{ color: INK.red.color }}>{`・${t('phone.pageErrors', { count: p.errors })}`}</span>}
            </span>
          </div>
          <div style={{ display: 'flex' }}>
            <PhoneMeter parts={[{ value: p.views, color: BAR_MID }]} total={most} />
          </div>
        </div>
      ))}
      {data.pages.length > PAGES_SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          aria-expanded={all}
          data-testid="usage-pages-all"
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, height: 36, padding: 0, border: 0, background: 'none', color: palette.primary, fontFamily: 'inherit', fontSize: textSize(12), fontWeight: 500, cursor: 'pointer' }}
        >
          {all ? t('phone.fewerPages') : t('phone.allPages', { count: data.pages.length })}
          {all ? <DownOutlined style={{ fontSize: textSize(10), transform: 'rotate(180deg)' }} /> : <RightOutlined style={{ fontSize: textSize(10) }} />}
        </button>
      )}
    </PhoneCard>
  )
}

/** A list inside a sheet: rows with a thin line between them, in a card. */
function SheetRows({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="csa-phone-list" style={{ ...phoneCard(), ...LINES, padding: `2px ${PHONE_UI.cardPad}px` }} data-testid={testId}>
      {children}
    </div>
  )
}
const SHEET_ROW: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0' }

const groupKey = (g: UsageErrorGroup) => `${g.code}\n${g.message}\n${g.page}`

/** 錯誤: the 30 days as bars, then today's errors, one kind a row that opens to each time it happened. */
function ErrorsList({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const weekdays = t('traffic.weekdays', { returnObjects: true }) as string[]
  const [open, setOpen] = useState<string | null>(null)
  const groups = data.errors_today
  const total = groups.reduce((sum, g) => sum + g.n, 0)
  const last = data.daily.at(-1)
  const tip = (d: UsageDay) => t('errors.dailyTip', { day: dayLabel(d.day), weekday: weekdays[weekdayOf(d.day)], count: d.errors })
  return (
    <div style={SHEET_BODY}>
      <div style={PHONE_SUB}>{t('errors.note')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <CardHead title={t('errors.daily')} note={t('errors.dailyNote')} />
        <DayBars days={data.daily} value={(d) => d.errors} color={INK.red.color} height={48} label={t('errors.dailyAria')} tip={tip} />
        {last && <div style={{ ...AXIS, justifyContent: 'space-between' }}><span>{dayLabel(data.daily[0]!.day)}</span><span>{tip(last)}</span></div>}
      </div>
      <div style={{ fontSize: textSize(12) }}>
        {groups.length ? t('errors.summary', { kinds: groups.length, count: total, people: data.error_people_today }) : <span style={PHONE_SUB}>{t('errors.empty')}</span>}
      </div>
      {groups.length > 0 && (
        <SheetRows testId="usage-errors-table">
          {groups.map((g) => {
            const key = groupKey(g)
            const on = open === key
            return (
              <div key={key} className="csa-phone-row" style={SHEET_ROW} data-testid="usage-error">
                <button
                  type="button"
                  onClick={() => setOpen(on ? null : key)}
                  aria-expanded={on}
                  aria-label={t('errors.expand')}
                  style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 0, border: 0, background: 'none', color: palette.text, fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                    <PhoneChip tone={ERROR_KIND_INK[errorKindOf(g)]}>{t(`errors.kind.${errorKindOf(g)}`)}</PhoneChip>
                    <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 1, minWidth: 0 }}>{t('phone.errorCount', { count: g.n, people: g.people })}</span>
                    <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{stampOf(g.last_at)}</span>
                    {on ? <DownOutlined aria-hidden style={{ flex: 'none', color: palette.dashed, fontSize: textSize(10) }} /> : <RightOutlined aria-hidden style={{ flex: 'none', color: palette.dashed, fontSize: textSize(10) }} />}
                  </span>
                  <span style={MONO}>{shownMessage(g.message ?? '', g.code)}</span>
                  <span style={PHONE_SUB}>
                    <PageName page={g.page} />
                    {g.app_version && <code style={{ marginInlineStart: 8, fontSize: textSize(10) }}>{g.app_version.slice(0, 7)}</code>}
                  </span>
                </button>
                {on && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 10px', borderRadius: 8, background: palette.bg }}>
                    <code style={{ ...MONO, color: palette.textSecondary }}>{shownMessage(g.message ?? '') === g.message ? g.code : `${g.code} ${g.message}`}</code>
                    {g.instances.map((i, n) => (
                      <div key={n} style={{ ...PHONE_SUB, ...PHONE_NUM, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span>{timeOf(i.at)}</span>
                        {i.emp_id && <span style={{ color: palette.textSecondary }}>{personLabel(i.emp_id, i.name)}</span>}
                        <span>{browserOf(i.user_agent)}</span>
                      </div>
                    ))}
                    {g.n > g.instances.length && <div style={PHONE_SUB}>{t('errors.more', { count: g.n - g.instances.length })}</div>}
                  </div>
                )}
              </div>
            )
          })}
        </SheetRows>
      )}
    </div>
  )
}

/** 可疑活動: what the rules flagged in the last 7 days, each with where it came from, when, and what to do about it. */
function SuspiciousList({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const rows = data.suspicious
  return (
    <div style={SHEET_BODY}>
      <div style={PHONE_SUB}>{t('suspicious.note')}</div>
      {rows.length === 0 ? (
        <div style={{ ...PHONE_SUB, textAlign: 'center', padding: 12 }} data-testid="usage-suspicious-none">{t('suspicious.empty')}</div>
      ) : (
        <SheetRows>
          {rows.map((r) => {
            const from = dayjs(r.first_at)
            const to = dayjs(r.last_at)
            return (
              <div key={`${r.rule}\n${r.ip}\n${r.emp_id}\n${r.first_at}`} className="csa-phone-row" style={SHEET_ROW} data-testid="usage-suspicious-item" data-level={r.level} data-rule={r.rule}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <PhoneChip tone={LEVEL_INK[r.level]}>{t(`suspicious.level.${r.level}`)}</PhoneChip>
                  <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 1, minWidth: 0, textAlign: 'end' }}>
                    {from.format('MM-DD HH:mm')}
                    {to.diff(from, 'minute') >= 1 ? `–${to.format('HH:mm')}` : ''}
                  </span>
                </div>
                <div style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.45 }}>
                  {t(`suspicious.what.${r.rule === 'ip_failures' && r.people > 1 ? 'ip_failuresPeople' : r.rule}`, { count: r.n, people: r.people })}
                </div>
                {(r.emp_id || r.ip) && (
                  <div style={{ ...PHONE_SUB, color: palette.textSecondary }}>
                    {r.emp_id && <span style={{ marginInlineEnd: 8 }}>{personLabel(r.emp_id, r.name)}</span>}
                    {r.ip && <code style={MONO}>{r.ip}</code>}
                  </div>
                )}
                <div style={PHONE_SUB}>{t(`suspicious.advice.${r.rule}`)}</div>
              </div>
            )
          })}
        </SheetRows>
      )}
    </div>
  )
}

/** 登入紀錄: today's sign-ins and refusals, newest first; 只看失敗 narrows them. */
function LoginsList({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const [only, setOnly] = useState<'all' | 'failed'>('all')
  const rows = only === 'failed' ? data.logins_today.filter(isFailedLogin) : data.logins_today
  const shown = rows.slice(0, LOGINS_SHOWN)
  return (
    <div style={SHEET_BODY}>
      <div style={PHONE_SUB}>{t('logins.note')}</div>
      <PhonePicks<'all' | 'failed'>
        label={t('logins.title')}
        value={only}
        onChange={setOnly}
        items={[{ key: 'all', label: t('logins.all') }, { key: 'failed', label: t('logins.failed'), testId: 'usage-logins-failed' }]}
      />
      {shown.length === 0 ? (
        <div style={{ ...PHONE_SUB, textAlign: 'center', padding: 12 }}>{t(only === 'failed' ? 'logins.emptyFailed' : 'logins.empty')}</div>
      ) : (
        <SheetRows testId="usage-logins-table">
          {shown.map((l) => (
            <div key={`${l.at}\n${l.emp_id}\n${l.ip}\n${l.reason}`} className="csa-phone-row" style={{ ...SHEET_ROW, flexDirection: 'row', alignItems: 'flex-start', gap: 12 }} data-testid="usage-login" data-ok={String(l.ok)}>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: textSize(13), fontWeight: 500, overflowWrap: 'anywhere' }}>
                  {l.emp_id ? personLabel(l.emp_id, l.name) : <span style={{ fontWeight: 400, color: palette.textTertiary }}>{isDeployProbe(l) ? '—' : t('logins.unknown')}</span>}
                </span>
                {l.reason && <span style={{ fontSize: textSize(11), color: isDeployProbe(l) ? palette.textTertiary : INK.red.color }}>{t([`logins.reason.${l.reason}`, 'logins.reason.other'], { code: l.reason })}</span>}
                <span style={{ ...PHONE_SUB, ...PHONE_NUM, overflowWrap: 'anywhere' }}>{[timeOf(l.at), l.ip, browserOf(l.user_agent)].filter(Boolean).join('・')}</span>
              </div>
              <span style={{ flex: 'none', display: 'flex', gap: 4 }}>
                {isDeployProbe(l) ? <PhoneChip>{t('logins.deployProbe')}</PhoneChip> : <PhoneChip tone={l.ok ? 'green' : 'red'}>{t(l.ok ? 'logins.ok' : 'logins.refused')}</PhoneChip>}
                {l.renewal && <PhoneChip>{t('logins.renewal')}</PhoneChip>}
              </span>
            </div>
          ))}
        </SheetRows>
      )}
      <div style={PHONE_SUB} data-testid="usage-logins-count">{t('logins.count', { shown: shown.length, total: data.logins_total_today })}</div>
    </div>
  )
}
