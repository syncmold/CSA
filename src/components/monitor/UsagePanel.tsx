import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Card, Flex, Segmented, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { useState, type CSSProperties, type MouseEvent, type ReactNode, type SVGProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { Suspicious, SuspiciousLevel, UsageDay, UsageErrorGroup, UsageLogin, UsageOverview, UsagePage } from '../../api/usage'
import { personLabel } from '../../domain/access'
import { shownMessage } from '../../domain/errors'
import {
  browserOf, clockOf, concurrencyCurve, CURVE_FROM, CURVE_TO, curvePeak, ERROR_KIND_INK, errorKindOf, isDeployProbe, isFailedLogin, niceMax, PAGE_NAMES, shiftDay, taipeiMinutes, weekdayOf,
  type CurvePoint,
} from '../../domain/monitor'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useUsageConcurrency } from '../../hooks/useUsage'
import { INK, palette, textSize, type Ink } from '../../theme'

/**
 * The 使用紀錄 tab of 系統監控 (Q163, Q178), for a 系統維護員: how much CSA is used (people a day, how many at once),
 * which errors people met, what the rules flagged as suspicious, and today's sign-ins. Plain on purpose: a page for
 * checking and upkeep, with simple SVG charts in one colour and the status colours only where they mean a state.
 */

const TWO_COLUMNS = '(min-width: 1100px)'
const TILES_ROW = '(min-width: 1100px)'
const SERIES = INK.blue.color
const ERROR_SERIES = INK.red.color
export const LEVEL_INK: Record<SuspiciousLevel, Ink> = { critical: 'red', warning: 'orange', info: 'grey' }
const MUTED: CSSProperties = { color: palette.textTertiary, fontSize: textSize(12) }
const NUM: CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const SECTION_TITLE: CSSProperties = { margin: 0, fontSize: textSize(15), fontWeight: 600, whiteSpace: 'nowrap' }
const CHART_TITLE: CSSProperties = { fontSize: textSize(13), fontWeight: 600 }
const CARD_BODY = { body: { padding: '14px 20px 16px' } }
/** The sign-ins shown at once; today's count is said under the list. */
export const LOGINS_SHOWN = 100

const dayLabel = (day: string) => day.slice(5)
const timeOf = (at: string) => dayjs(at).format('HH:mm:ss')
const stampOf = (at: string) => dayjs(at).format(dayjs(at).isSame(dayjs(), 'day') ? 'HH:mm' : 'MM-DD HH:mm')

export function UsagePanel({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const [picked, setPicked] = useState<string | null>(null)
  // A day picked before midnight may have left the 30 days; then today again.
  const day = picked && data.daily.some((d) => d.day === picked) ? picked : data.today
  return (
    <Flex vertical gap={12} data-testid="usage-panel">
      <Flex justify="flex-end" gap={12} style={MUTED}>
        <span data-testid="usage-updated">{t('updated', { at: dayjs(data.now).format('HH:mm') })}</span>
        <span>{t('keep')}</span>
      </Flex>
      <Tiles data={data} />
      <Traffic data={data} day={day} onDay={setPicked} />
      <Pages pages={data.pages} />
      <Errors data={data} />
      <SuspiciousList rows={data.suspicious} />
      <Logins data={data} />
      <Limits />
    </Flex>
  )
}

function Section({ title, note, extra, children, testId }: { title: string; note?: ReactNode; extra?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <Card styles={CARD_BODY} data-testid={testId}>
      <Flex align="baseline" gap="4px 12px" wrap style={{ marginBottom: 12 }}>
        <Typography.Title level={3} style={SECTION_TITLE}>{title}</Typography.Title>
        {note && <span style={{ ...MUTED, flex: '1 1 200px', minWidth: 0 }}>{note}</span>}
        {extra}
      </Flex>
      {children}
    </Card>
  )
}

function Tag({ ink, children }: { ink: Ink; children: ReactNode }) {
  const { color, background, border } = INK[ink]
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 7px', borderRadius: palette.radius, border: `1px solid ${border}`, color, background, fontSize: textSize(12), whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

function Tiles({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const row = useMediaQuery(TILES_ROW)
  const today = data.daily.find((d) => d.day === data.today)
  const yesterday = data.daily.find((d) => d.day === shiftDay(data.today, -1))
  const errors = today?.errors ?? 0
  const tiles: { key: string; label: string; value: number; note: string; ink?: Ink }[] = [
    { key: 'online', label: t('tiles.online'), value: data.online_now, note: t('tiles.onlineNote') },
    { key: 'users', label: t('tiles.users'), value: today?.users ?? 0, note: t('tiles.usersNote', { count: yesterday?.users ?? 0 }) },
    { key: 'peak', label: t('tiles.peak'), value: data.peak_today?.n ?? 0, note: data.peak_today ? clockOf(taipeiMinutes(data.peak_today.at)) : t('tiles.peakNone') },
    {
      key: 'errors', label: t('tiles.errors'), value: errors, ink: errors > 0 ? 'orange' : undefined,
      note: errors > 0 ? t('tiles.errorsNote', { kinds: data.errors_today.length, people: data.error_people_today }) : t('tiles.errorsNone'),
    },
    {
      key: 'loginFailed', label: t('tiles.loginFailed'), value: data.login_failed_today, ink: data.login_failed_today > 0 ? 'orange' : undefined,
      note: data.login_failed_today === 0 ? t('tiles.loginFailedNone') : data.login_failed_top_ip > 1 ? t('tiles.loginFailedNote', { count: data.login_failed_top_ip }) : '',
    },
  ]
  return (
    <Card styles={{ body: { padding: 0, overflow: 'hidden', borderRadius: 'inherit' } }}>
      <div style={{ display: 'grid', gap: 1, background: palette.rowLine, gridTemplateColumns: row ? 'repeat(5, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        {tiles.map((tile) => (
          <div key={tile.key} style={{ padding: '12px 20px', background: palette.surface, minWidth: 0 }} data-testid={`usage-tile-${tile.key}`}>
            <div style={{ color: palette.textSecondary, fontSize: textSize(13) }}>{tile.label}</div>
            <div style={{ ...NUM, fontSize: textSize(26), fontWeight: 600, lineHeight: 1.3, color: tile.ink ? INK[tile.ink].color : undefined }} data-testid={`usage-tile-${tile.key}-value`}>{tile.value}</div>
            <div style={{ ...MUTED, minHeight: 18 }}>{tile.note}</div>
          </div>
        ))}
      </div>
    </Card>
  )
}

// The charts share one frame: a 640 × 190 drawing that scales with its column.
const W = 640
const H = 190
const PLOT = { left: 34, right: 10, top: 12, bottom: 24 }
const PLOT_W = W - PLOT.left - PLOT.right
const PLOT_H = H - PLOT.top - PLOT.bottom
/** In the drawing's own units, which shrink with a narrow column. */
const AXIS_TEXT = { fontSize: textSize(10), fill: palette.textTertiary } as const

function Frame({ max, label, children, ...pointer }: { max: number; label: string; children: ReactNode } & Pick<SVGProps<SVGSVGElement>, 'onMouseMove' | 'onMouseLeave'>) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ display: 'block', width: '100%', height: 'auto' }} {...pointer}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = PLOT.top + PLOT_H * (1 - f)
        return (
          <g key={f}>
            <line x1={PLOT.left} x2={W - PLOT.right} y1={y} y2={y} stroke={f === 0 ? palette.border : palette.rowLine} />
            {(f === 0 || f === 0.5 || f === 1) && <text x={PLOT.left - 6} y={y + 4} textAnchor="end" {...AXIS_TEXT}>{max * f}</text>}
          </g>
        )
      })}
      {children}
    </svg>
  )
}

/** One bar a day for the 30 days; the line above says the day under the pointer, else the picked one. */
function DayBars({ days, value, color, picked, onPick, tip, label }: {
  days: UsageDay[]; value: (d: UsageDay) => number; color: string; picked?: string; onPick?: (day: string) => void
  tip: (d: UsageDay) => string; label: string
}) {
  const [hover, setHover] = useState<string | null>(null)
  const max = niceMax(Math.max(0, ...days.map(value)))
  const slot = PLOT_W / Math.max(1, days.length)
  const shown = days.find((d) => d.day === hover) ?? days.find((d) => d.day === picked) ?? days.at(-1)
  return (
    <>
      <div style={{ ...MUTED, minHeight: 18 }} aria-live="off">{shown ? tip(shown) : ''}</div>
      <Frame max={max} label={label}>
        {days.map((d, i) => {
          const v = value(d)
          const h = (v / max) * PLOT_H
          const x = PLOT.left + i * slot
          return (
            <g key={d.day} onMouseEnter={() => setHover(d.day)} onMouseLeave={() => setHover(null)} onClick={onPick && (() => onPick(d.day))} style={onPick ? { cursor: 'pointer' } : undefined} data-testid={onPick ? 'usage-day-bar' : undefined} data-day={d.day}>
              {/* The whole column takes the pointer, so a day of 0 can be pointed at too. */}
              <rect x={x} y={PLOT.top} width={slot} height={PLOT_H + PLOT.bottom} fill={d.day === picked ? palette.selectedBg : 'transparent'} />
              <rect x={x + slot * 0.18} y={PLOT.top + PLOT_H - h} width={slot * 0.64} height={h} fill={color} opacity={hover === d.day || d.day === picked || (!hover && !picked) ? 1 : 0.75} rx={1} />
              {(days.length - 1 - i) % 5 === 0 && <text x={x + slot / 2} y={H - 7} textAnchor="middle" {...AXIS_TEXT}>{dayLabel(d.day)}</text>}
            </g>
          )
        })}
      </Frame>
    </>
  )
}

const xOf = (t: number) => PLOT.left + ((t - CURVE_FROM) / (CURVE_TO - CURVE_FROM)) * PLOT_W

/** One day's 同時在線 as a line from 07:00 to 19:00; pointing at it reads the nearest 5 minutes. */
function ConcurrencyChart({ curve, label }: { curve: CurvePoint[]; label: string }) {
  const { t } = useTranslation('monitor')
  const [hover, setHover] = useState<CurvePoint | null>(null)
  const peak = curvePeak(curve)
  const max = niceMax(peak?.n ?? 0)
  const yOf = (n: number) => PLOT.top + PLOT_H * (1 - n / max)
  const line = curve.map((p, i) => `${i ? 'L' : 'M'}${xOf(p.t).toFixed(1)},${yOf(p.n).toFixed(1)}`).join('')
  const last = curve.at(-1)
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * W
    const at = CURVE_FROM + ((x - PLOT.left) / PLOT_W) * (CURVE_TO - CURVE_FROM)
    let nearest: CurvePoint | null = null
    for (const p of curve) if (!nearest || Math.abs(p.t - at) < Math.abs(nearest.t - at)) nearest = p
    setHover(nearest)
  }
  return (
    <>
      <div style={{ ...MUTED, minHeight: 18 }} data-testid="usage-curve-says">
        {hover ? t('traffic.at', { at: clockOf(hover.t), count: hover.n }) : peak ? t('traffic.peak', { count: peak.n, at: clockOf(peak.t) }) : t('traffic.noOne')}
      </div>
      <Frame max={max} label={label} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {[7, 9, 11, 13, 15, 17, 19].map((h) => (
          <text key={h} x={xOf(h * 60)} y={H - 7} textAnchor={h === 19 ? 'end' : h === 7 ? 'start' : 'middle'} {...AXIS_TEXT}>{clockOf(h * 60)}</text>
        ))}
        {curve.length > 1 && last && (
          <>
            <path d={`${line}L${xOf(last.t).toFixed(1)},${yOf(0)}L${xOf(CURVE_FROM)},${yOf(0)}Z`} fill={SERIES} opacity={0.1} />
            <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" />
          </>
        )}
        {peak && !hover && <circle cx={xOf(peak.t)} cy={yOf(peak.n)} r={4} fill={SERIES} stroke={palette.surface} strokeWidth={2} />}
        {hover && (
          <>
            <line x1={xOf(hover.t)} x2={xOf(hover.t)} y1={PLOT.top} y2={PLOT.top + PLOT_H} stroke={palette.textTertiary} strokeDasharray="3 3" />
            <circle cx={xOf(hover.t)} cy={yOf(hover.n)} r={4} fill={SERIES} stroke={palette.surface} strokeWidth={2} />
          </>
        )}
      </Frame>
    </>
  )
}

function Traffic({ data, day, onDay }: { data: UsageOverview; day: string; onDay: (day: string) => void }) {
  const { t } = useTranslation('monitor')
  const two = useMediaQuery(TWO_COLUMNS)
  const isToday = day === data.today
  const points = useUsageConcurrency(day, isToday)
  const curve = concurrencyCurve(points.data ?? [], isToday ? taipeiMinutes(data.now) : null)
  const weekdays = t('traffic.weekdays', { returnObjects: true }) as string[]
  const first = data.daily[0]?.day ?? data.today
  const step = (by: number) => onDay(shiftDay(day, by))
  return (
    <Section title={t('traffic.title')} note={t('traffic.note')} testId="usage-traffic">
      <div style={{ display: 'grid', gap: '16px 32px', gridTemplateColumns: two ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' }}>
        <div>
          <Flex align="baseline" gap={10} wrap style={{ minHeight: 28 }}>
            <span style={CHART_TITLE}>{t('traffic.daily')}</span>
            <span style={MUTED}>{t('traffic.dailyNote')}</span>
          </Flex>
          <DayBars
            days={data.daily}
            value={(d) => d.users}
            color={SERIES}
            picked={day}
            onPick={onDay}
            label={t('traffic.dailyAria')}
            tip={(d) => t('traffic.dailyTip', { day: dayLabel(d.day), weekday: weekdays[weekdayOf(d.day)], count: d.users })}
          />
        </div>
        <div>
          <Flex align="center" gap={10} wrap style={{ minHeight: 28 }}>
            <span style={CHART_TITLE}>{t('traffic.concurrency')}</span>
            <span style={{ ...MUTED, flex: 1, minWidth: 0 }}>{t('traffic.concurrencyNote')}</span>
            <Flex align="center" gap={4} style={{ flex: 'none' }}>
              <Button size="small" icon={<LeftOutlined />} aria-label={t('traffic.prevDay')} disabled={day <= first} onClick={() => step(-1)} data-testid="usage-day-prev" />
              <span style={{ ...NUM, minWidth: 92, textAlign: 'center', fontSize: textSize(13) }} data-testid="usage-day">
                {dayLabel(day)}{t('common:inParens', { text: isToday ? t('traffic.today') : weekdays[weekdayOf(day)] })}
              </span>
              <Button size="small" icon={<RightOutlined />} aria-label={t('traffic.nextDay')} disabled={isToday} onClick={() => step(1)} data-testid="usage-day-next" />
            </Flex>
          </Flex>
          <ConcurrencyChart curve={curve} label={t('traffic.concurrencyAria', { day })} />
        </div>
      </div>
    </Section>
  )
}

/** A page's name as the menu says it, with its pattern in grey; a pattern the page does not know as it is. */
export function PageName({ page }: { page: string | null }) {
  const { t } = useTranslation('monitor')
  if (!page) return <span style={MUTED}>{t('errors.unknownPage')}</span>
  const name = PAGE_NAMES[page]
  return name ? <span title={page}>{t(`pages.name.${name}`)}</span> : <code style={{ fontSize: textSize(12) }}>{page}</code>
}

function Pages({ pages }: { pages: UsagePage[] }) {
  const { t } = useTranslation('monitor')
  const most = Math.max(1, ...pages.map((p) => p.views))
  const columns: ColumnsType<UsagePage> = [
    { title: t('pages.title'), key: 'page', render: (_, p) => <PageName page={p.page} /> },
    {
      title: t('pages.views'), key: 'views', width: '34%',
      render: (_, p) => (
        <Flex align="center" gap={8}>
          <span style={{ ...NUM, width: 48, textAlign: 'right', flex: 'none' }}>{p.views}</span>
          <span style={{ flex: 1, height: 8, background: palette.rowLine, borderRadius: 2 }}>
            <span style={{ display: 'block', height: '100%', width: `${(p.views / most) * 100}%`, background: SERIES, borderRadius: 2 }} />
          </span>
        </Flex>
      ),
    },
    { title: t('pages.users'), key: 'users', width: 110, align: 'right', render: (_, p) => <span style={NUM}>{p.users}</span> },
    { title: t('pages.errors'), key: 'errors', width: 110, align: 'right', render: (_, p) => <span style={{ ...NUM, ...(p.errors > 0 ? { color: INK.red.color, fontWeight: 600 } : { color: palette.textTertiary }) }}>{p.errors}</span> },
  ]
  return (
    <Card styles={{ body: { padding: 0 } }} data-testid="usage-pages">
      <Table<UsagePage> size="small" rowKey="page" pagination={false} columns={columns} dataSource={pages} scroll={{ x: 640 }} locale={{ emptyText: t('pages.empty') }} />
    </Card>
  )
}

function Errors({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const weekdays = t('traffic.weekdays', { returnObjects: true }) as string[]
  const groups = data.errors_today
  const total = groups.reduce((sum, g) => sum + g.n, 0)
  const columns: ColumnsType<UsageErrorGroup> = [
    { title: t('errors.columns.kind'), key: 'kind', width: 124, render: (_, g) => <span title={g.code}><Tag ink={ERROR_KIND_INK[errorKindOf(g)]}>{t(`errors.kind.${errorKindOf(g)}`)}</Tag></span> },
    { title: t('errors.columns.message'), key: 'message', ellipsis: true, render: (_, g) => <span title={g.message ?? ''} style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: textSize(12) }}>{shownMessage(g.message ?? '', g.code)}</span> },
    { title: t('errors.columns.page'), key: 'page', width: 200, ellipsis: true, render: (_, g) => <PageName page={g.page} /> },
    { title: t('errors.columns.n'), key: 'n', width: 70, align: 'right', render: (_, g) => <b style={{ ...NUM, fontWeight: 600 }}>{g.n}</b> },
    { title: t('errors.columns.people'), key: 'people', width: 70, align: 'right', render: (_, g) => <span style={NUM}>{g.people}</span> },
    { title: t('errors.columns.last'), key: 'last', width: 96, render: (_, g) => <span style={{ ...NUM, color: palette.textSecondary }}>{stampOf(g.last_at)}</span> },
    { title: t('errors.columns.version'), key: 'version', width: 92, render: (_, g) => <code style={{ fontSize: textSize(12), color: palette.textTertiary }}>{g.app_version?.slice(0, 7)}</code> },
  ]
  return (
    <Section title={t('errors.title')} note={t('errors.note')} testId="usage-errors">
      <Flex align="baseline" gap={10} wrap style={{ minHeight: 24 }}>
        <span style={CHART_TITLE}>{t('errors.daily')}</span>
        <span style={MUTED}>{t('errors.dailyNote')}</span>
      </Flex>
      <div style={{ maxWidth: 760 }}>
        <DayBars
          days={data.daily}
          value={(d) => d.errors}
          color={ERROR_SERIES}
          label={t('errors.dailyAria')}
          tip={(d) => t('errors.dailyTip', { day: dayLabel(d.day), weekday: weekdays[weekdayOf(d.day)], count: d.errors })}
        />
      </div>
      <div style={{ margin: '14px 0 8px', fontSize: textSize(13) }} data-testid="usage-errors-summary">
        {groups.length ? t('errors.summary', { kinds: groups.length, count: total, people: data.error_people_today }) : <span style={MUTED}>{t('errors.empty')}</span>}
      </div>
      {groups.length > 0 && (
        <Table<UsageErrorGroup>
          data-testid="usage-errors-table"
          size="small"
          tableLayout="fixed"
          rowKey={(g) => `${g.code}\n${g.message}\n${g.page}`}
          pagination={false}
          columns={columns}
          dataSource={groups}
          scroll={{ x: 900 }}
          expandable={{
            expandRowByClick: true,
            expandedRowRender: (g) => (
              <div style={{ padding: '2px 0 4px', fontSize: textSize(12) }}>
                <div style={{ marginBottom: 4, color: palette.textSecondary, wordBreak: 'break-word' }}>
                  <code>{g.code}</code>　{g.message}
                </div>
                {g.instances.map((i, n) => (
                  <Flex key={n} gap={16} style={{ color: palette.textSecondary }}>
                    <span style={{ ...NUM, width: 64, flex: 'none' }}>{timeOf(i.at)}</span>
                    <span style={{ width: 150, flex: 'none' }}>{i.emp_id ? personLabel(i.emp_id, i.name) : ''}</span>
                    <span title={i.user_agent ?? ''} style={MUTED}>{browserOf(i.user_agent)}</span>
                  </Flex>
                ))}
                {g.n > g.instances.length && <div style={MUTED}>{t('errors.more', { count: g.n - g.instances.length })}</div>}
              </div>
            ),
          }}
        />
      )}
    </Section>
  )
}

function SuspiciousList({ rows }: { rows: Suspicious[] }) {
  const { t } = useTranslation('monitor')
  const columns: ColumnsType<Suspicious> = [
    { title: t('suspicious.columns.level'), key: 'level', width: 76, render: (_, r) => <Tag ink={LEVEL_INK[r.level]}>{t(`suspicious.level.${r.level}`)}</Tag> },
    {
      title: t('suspicious.columns.what'), key: 'what',
      render: (_, r) => t(`suspicious.what.${r.rule === 'ip_failures' && r.people > 1 ? 'ip_failuresPeople' : r.rule}`, { count: r.n, people: r.people }),
    },
    {
      title: t('suspicious.columns.source'), key: 'source', width: 190,
      render: (_, r) => (
        <>
          {r.emp_id && <div>{personLabel(r.emp_id, r.name)}</div>}
          {r.ip && <code style={{ fontSize: textSize(12) }}>{r.ip}</code>}
        </>
      ),
    },
    {
      title: t('suspicious.columns.when'), key: 'when', width: 150,
      render: (_, r) => {
        const from = dayjs(r.first_at)
        const to = dayjs(r.last_at)
        return <span style={{ ...NUM, color: palette.textSecondary }}>{from.format('MM-DD HH:mm')}{to.diff(from, 'minute') >= 1 ? `–${to.format('HH:mm')}` : ''}</span>
      },
    },
    { title: t('suspicious.columns.advice'), key: 'advice', width: '30%', render: (_, r) => <span style={{ color: palette.textSecondary }}>{t(`suspicious.advice.${r.rule}`)}</span> },
  ]
  return (
    <Section title={t('suspicious.title')} note={t('suspicious.note')} testId="usage-suspicious">
      {rows.length ? (
        <Table<Suspicious>
          size="small"
          rowKey={(r) => `${r.rule}\n${r.ip}\n${r.emp_id}\n${r.first_at}`}
          pagination={false}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 900 }}
          onRow={(r) => ({ 'data-level': r.level, 'data-rule': r.rule }) as object}
        />
      ) : (
        <span style={MUTED} data-testid="usage-suspicious-none">{t('suspicious.empty')}</span>
      )}
    </Section>
  )
}

function Logins({ data }: { data: UsageOverview }) {
  const { t } = useTranslation('monitor')
  const [only, setOnly] = useState<'all' | 'failed'>('all')
  const rows = only === 'failed' ? data.logins_today.filter(isFailedLogin) : data.logins_today
  const shown = rows.slice(0, LOGINS_SHOWN)
  const columns: ColumnsType<UsageLogin> = [
    { title: t('logins.columns.at'), key: 'at', width: 90, render: (_, l) => <span style={{ ...NUM, color: palette.textSecondary }}>{timeOf(l.at)}</span> },
    { title: t('logins.columns.who'), key: 'who', width: 180, ellipsis: true, render: (_, l) => (l.emp_id ? personLabel(l.emp_id, l.name) : <span style={MUTED}>{isDeployProbe(l) ? '—' : t('logins.unknown')}</span>) },
    {
      title: t('logins.columns.result'), key: 'result', width: 200,
      render: (_, l) => (
        <Flex gap={4}>
          {isDeployProbe(l) ? <Tag ink="grey">{t('logins.deployProbe')}</Tag> : <Tag ink={l.ok ? 'green' : 'red'}>{t(l.ok ? 'logins.ok' : 'logins.refused')}</Tag>}
          {l.renewal && <Tag ink="grey">{t('logins.renewal')}</Tag>}
        </Flex>
      ),
    },
    { title: t('logins.columns.reason'), key: 'reason', ellipsis: true, render: (_, l) => l.reason && t([`logins.reason.${l.reason}`, 'logins.reason.other'], { code: l.reason }) },
    { title: t('logins.columns.ip'), key: 'ip', width: 150, render: (_, l) => <code style={{ fontSize: textSize(12) }}>{l.ip}</code> },
    { title: t('logins.columns.browser'), key: 'browser', width: 150, ellipsis: true, render: (_, l) => <span title={l.user_agent ?? ''} style={MUTED}>{browserOf(l.user_agent)}</span> },
  ]
  return (
    <Section
      title={t('logins.title')}
      note={t('logins.note')}
      testId="usage-logins"
      extra={
        <Segmented<'all' | 'failed'>
          size="small"
          value={only}
          onChange={setOnly}
          options={[{ value: 'all', label: t('logins.all') }, { value: 'failed', label: <span data-testid="usage-logins-failed">{t('logins.failed')}</span> }]}
        />
      }
    >
      <Table<UsageLogin>
        data-testid="usage-logins-table"
        size="small"
        tableLayout="fixed"
        rowKey={(l) => `${l.at}\n${l.emp_id}\n${l.ip}\n${l.reason}`}
        pagination={false}
        columns={columns}
        dataSource={shown}
        scroll={{ x: 940, y: 360 }}
        onRow={(l) => ({ 'data-ok': String(l.ok) }) as object}
        locale={{ emptyText: t(only === 'failed' ? 'logins.emptyFailed' : 'logins.empty') }}
      />
      <div style={{ ...MUTED, marginTop: 8 }} data-testid="usage-logins-count">{t('logins.count', { shown: shown.length, total: data.logins_total_today })}</div>
    </Section>
  )
}

function Limits() {
  const { t } = useTranslation('monitor')
  return (
    <Section title={t('limits.title')} testId="usage-limits">
      <ul style={{ margin: 0, paddingInlineStart: 20, color: palette.textSecondary, fontSize: textSize(13), lineHeight: 1.8 }}>
        <li>{t('limits.password')}</li>
        <li>{t('limits.api')}</li>
        <li>{t('limits.loginPage')}</li>
      </ul>
    </Section>
  )
}
