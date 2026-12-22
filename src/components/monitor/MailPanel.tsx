import { QuestionCircleOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Flex, Input, Modal, Segmented, Select, Switch, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import type { TFunction } from 'i18next'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { hasContentTranslation } from '../../i18n/content'
import { ADMIN_EMP_ID } from '../../../exchange/adminAccount'
import type { MailHealth, MailLogKind, MailLogRow, MailLogStatus } from '../../api/mailMonitor'
import type { MailSwitch } from '../../api/mailSwitch'
import { useFillToBottom } from '../useFillToBottom'
import { useWriteToast } from '../useWriteToast'
import { personLabel } from '../../domain/access'
import { errorText } from '../../domain/errors'
import {
  alertIsUrgent, filterMailLog, MAIL_LOG_KINDS, MAIL_LOG_SHOWN, MAIL_LOG_TABS, mailFormText, mailLogCounts, mailResendError, minutesSince, NO_MAIL_LOG_FILTER, withMailStatus,
  type MailAlert, type MailLogFilter, type MailLogTab,
} from '../../domain/mail'
import { useMailLog, useResendMail } from '../../hooks/useMailMonitor'
import { useSetMailSwitch } from '../../hooks/useMailSwitch'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { ACCESS_CARD_BODY, ACCESS_CARD_STYLE, INK, palette, ROW_STRIPE_BG, textSize, VISUALLY_HIDDEN, type Ink } from '../../theme'

/**
 * The four status cells: in one row from STRIP_ROW, where the last three are never narrower than their words and 自動寄信
 * takes what is left; two by two from STRIP_PAIRS; narrower they stack.
 */
const STRIP_ROW = '(min-width: 1500px)'
const STRIP_PAIRS = '(min-width: 900px)'
const STRIP_COLUMNS = { row: 'minmax(0, 1.7fr) repeat(3, minmax(max-content, 1fr))', pairs: 'repeat(2, minmax(0, 1fr))', stacked: 'minmax(0, 1fr)' }
/** The lines between the cells are the grid's own colour showing through its 1px gaps, so they fit any of the three layouts. */
const STRIP_CELL: CSSProperties = { padding: '14px 20px', minWidth: 0, background: palette.surface }
/** From this width the 寄送紀錄 fills the window and scrolls on its own; narrower the page scrolls. */
const LIST_FILLS = '(min-width: 900px)'
const MIN_LOG_HEIGHT = 360
const STACKED_LOG: CSSProperties = { maxHeight: '75vh' }
const LOG_MIN_WIDTH = 1140
/** The periods the 寄送紀錄 offers, in days; 0 stands for all of it (a Select option cannot be null). */
export const DAYS = [7, 30, 0] as const
export const ALL_KINDS = 'all'
export const STATUS_INK: Record<MailLogStatus, Ink> = { pending: 'orange', sent: 'green', failed: 'red', skipped: 'grey' }
const STRIPES = { '--csa-stripe-bg': ROW_STRIPE_BG, '--csa-stripe-hover-bg': palette.tableHeaderBg, '--csa-focus-bg': palette.selectedBg } as CSSProperties
const NOTE: CSSProperties = { marginTop: 2, color: palette.textTertiary, fontSize: textSize(11) }
/** Everything that sends a mail (Q168, Q176), as the 寄信時機 list tells it: what the mail is about, and its kinds. */
export const MAIL_EVENTS = [
  { subject: 'assessment', kinds: ['turn', 'returned', 'reminder', 'deadline'] },
  { subject: 'summary', kinds: ['turn', 'returned', 'reminder'] },
  { subject: 'template', kinds: ['turn', 'returned', 'reminder'] },
] as const
const EVENT_ROWS = MAIL_EVENTS.flatMap(({ subject, kinds }) => kinds.map((kind, i) => ({ key: `${subject}.${kind}`, subject, span: i === 0 ? kinds.length : 0 })))
type EventRow = (typeof EVENT_ROWS)[number]

/**
 * The Email 通知 tab of 系統監控 (Q173, Q176, Q178), for a 系統維護員: whether the mails go out and which did. Along the
 * top the switch that stops every automatic mail, whether the mailer runs, and whether the 部門信箱's authorization
 * works; below, the 寄送紀錄, where a failed mail can be sent again. What is wrong with the mails is said by the page's
 * one alert, above the tabs (MailAlertBar), which is why the 寄送紀錄's 狀態 tab is the page's to set. Where the mails
 * go (the 寄信模式) is a deployment setting, not here.
 */
export function MailPanel({ state, refreshing, health, tab, onTab }: { state: MailSwitch; refreshing: boolean; health: MailHealth; tab: MailLogTab; onTab: (tab: MailLogTab) => void }) {
  const { t, i18n } = useTranslation('mail')
  // 越南文 and 泰文 run too long for four in one row.
  const stripRow = useMediaQuery(STRIP_ROW) && !hasContentTranslation(i18n.language)
  const stripPairs = useMediaQuery(STRIP_PAIRS)
  return (
    <Flex vertical gap={12}>
      <Card styles={{ body: { padding: 0, overflow: 'hidden', borderRadius: 'inherit' } }} role="group" aria-label={t('status')} data-testid="mail-status">
        <div style={{ display: 'grid', gap: 1, background: palette.rowLine, gridTemplateColumns: STRIP_COLUMNS[stripRow ? 'row' : stripPairs ? 'pairs' : 'stacked'] }}>
          <div style={STRIP_CELL}><SwitchCell state={state} refreshing={refreshing} /></div>
          <div style={STRIP_CELL}><JobCell health={health} /></div>
          <div style={STRIP_CELL}><AuthCell health={health} /></div>
          <div style={STRIP_CELL} data-testid="mail-events"><EventsCell /></div>
        </div>
      </Card>
      <MailLog tab={tab} onTab={onTab} />
    </Flex>
  )
}

/** A short state in the colour of its meaning, in a box (the mockup's): 正常, 停擺, 有效, 失效 and a mail's 狀態. */
function StateTag({ ink, children, testId }: { ink: Ink; children: ReactNode; testId?: string }) {
  const { color, background, border } = INK[ink]
  return (
    <span
      data-testid={testId}
      style={{
        display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 8px', borderRadius: palette.radius, border: `1px solid ${border}`, color, background,
        fontSize: textSize(12), whiteSpace: 'nowrap', flex: 'none',
      }}
    >
      {children}
    </span>
  )
}

/** One of the three status cells: its name with its state on the right, what that means, and a small note. */
function StatusCell({ title, state, says, note, saysTestId, noteTestId }: { title: string; state: ReactNode; says: ReactNode; note?: ReactNode; saysTestId?: string; noteTestId?: string }) {
  return (
    <>
      <Flex justify="space-between" align="center" gap={12} style={{ minHeight: 26 }}>
        <Typography.Title level={3} style={{ margin: 0, fontSize: textSize(15), fontWeight: 600, whiteSpace: 'nowrap' }}>{title}</Typography.Title>
        {state}
      </Flex>
      <div style={{ marginTop: 5, color: palette.textSecondary, fontSize: textSize(13) }} data-testid={saysTestId}>{says}</div>
      {note && <div style={NOTE} data-testid={noteTestId}>{note}</div>}
    </>
  )
}

/** 自動寄信 (Q173): turning it off asks first; what would have gone out meanwhile is not sent later. */
function SwitchCell({ state, refreshing }: { state: MailSwitch; refreshing: boolean }) {
  const { t } = useTranslation(['mail', 'access'])
  return (
    <StatusCell
      title={t('switch')}
      state={
        <Flex align="center" gap={8} style={{ flex: 'none' }}>
          <span style={{ color: state.enabled ? undefined : INK.orange.color, whiteSpace: 'nowrap' }}>{state.enabled ? t('on') : t('off')}</span>
          <MailSwitchControl state={state} refreshing={refreshing} />
        </Flex>
      }
      says={state.enabled ? t('onSays') : t('offSays')}
      saysTestId="mail-switch-says"
      note={mailSwitchChanged(t, state)}
      noteTestId="mail-switch-changed"
    />
  )
}

/** The switch itself, for the desktop's cell and the phone's row: turning it off asks first, a refused write is a toast. */
export function MailSwitchControl({ state, refreshing }: { state: MailSwitch; refreshing: boolean }) {
  const { t } = useTranslation('mail')
  const set = useSetMailSwitch()
  const { holder, withToast } = useWriteToast()
  const [modal, modalHolder] = Modal.useModal()
  const save = (enabled: boolean) => withToast(set.run(enabled))
  const onChange = (enabled: boolean) => {
    if (enabled) return void save(true)
    void modal.confirm({
      title: t('offTitle'), content: t('offConsequence'), okText: t('offConfirm'), cancelText: t('cancel'), icon: null,
      onOk: () => save(false),
    })
  }
  return (
    <>
      {holder}
      {modalHolder}
      <Switch checked={state.enabled} loading={set.isPending || refreshing} onChange={onChange} aria-label={t('switch')} data-testid="mail-switch" />
    </>
  )
}

/** 「最後變更：…」 under the switch; null while it has never been changed. */
export function mailSwitchChanged(t: TFunction, state: MailSwitch): string | null {
  if (!state.changed_at) return null
  const who = state.changed_by_emp_id === ADMIN_EMP_ID ? t('access:byAdminAccount') : personLabel(state.changed_by_emp_id ?? '', state.changed_by_name)
  return t('mail:changed', { at: dayjs(state.changed_at).format('YYYY-MM-DD HH:mm'), who })
}

const clock = (at: string) => dayjs(at).format(dayjs(at).isSame(dayjs(), 'day') ? 'HH:mm' : 'MM-DD HH:mm')

/** 寄信程式: it runs every minute and says so (mail_ran); none for 10 minutes is 停擺. */
function JobCell({ health }: { health: MailHealth }) {
  const { t } = useTranslation('mail')
  const job = mailJobState(t, health)
  return <StatusCell title={t('job.title')} state={<StateTag ink={job.ink} testId="mail-job">{job.label}</StateTag>} says={job.says} saysTestId="mail-job-says" note={t('job.note')} />
}

/** A status cell's state in its colour and what it means in a line, for the desktop's cell and the phone's row. */
export interface MailState {
  ink: Ink
  label: string
  says: string
}

export function mailJobState(t: TFunction, health: MailHealth): MailState {
  const says = !health.launched ? t('mail:job.notLaunchedSays')
    : !health.ran_at ? t('mail:job.neverSays')
    : health.stalled ? t('mail:job.stalledSays', { minutes: minutesSince(health.ran_at, new Date()), at: clock(health.ran_at) })
    : t('mail:job.okSays', { at: clock(health.ran_at) })
  if (!health.launched) return { ink: 'grey', label: t('mail:job.notLaunched'), says }
  return health.stalled ? { ink: 'red', label: t('mail:job.stalled'), says } : { ink: 'green', label: t('mail:job.ok'), says }
}

/** 部門信箱授權: whether the mails can be sent as the 部門信箱, and when its 用戶端密碼 runs out. */
function AuthCell({ health }: { health: MailHealth }) {
  const { t } = useTranslation('mail')
  const auth = mailAuthState(t, health)
  return (
    <StatusCell title={t('auth.title')} state={<StateTag ink={auth.ink} testId="mail-auth">{auth.label}</StateTag>} says={auth.says} saysTestId="mail-auth-says" note={mailSecretNote(t, health)} noteTestId="mail-secret" />
  )
}

export function mailAuthState(t: TFunction, health: MailHealth): MailState {
  if (!health.launched) return { ink: 'grey', label: t('mail:auth.none'), says: t('mail:auth.noneSays') }
  return health.auth_ok
    ? { ink: 'green', label: t('mail:auth.ok'), says: t('mail:auth.okSays') }
    : { ink: 'red', label: t('mail:auth.failed'), says: t('mail:auth.failedSays', { at: health.auth_failed_at ? clock(health.auth_failed_at) : '' }) }
}

/** When the 用戶端密碼 runs out, as the settings say. */
export const mailSecretNote = (t: TFunction, health: MailHealth): string =>
  health.secret_expires_on ? t('mail:auth.secret', { date: health.secret_expires_on }) : t('mail:auth.secretUnknown')

/** 寄信時機: the fourth cell says in a line what sends a mail; 說明, where the others have their state, lists every event, who gets it and what never does. */
function EventsCell() {
  const { t } = useTranslation('mail')
  const [open, setOpen] = useState(false)
  const columns: ColumnsType<EventRow> = [
    { title: t('events.columns.subject'), width: 130, onCell: (r) => ({ rowSpan: r.span }), render: (_, r) => <b style={{ fontWeight: 600 }}>{t(`events.${r.subject}.name`)}</b> },
    { title: t('events.columns.when'), render: (_, r) => t(`events.${r.key}.when`) },
    { title: t('events.columns.to'), width: 270, render: (_, r) => t(`events.${r.key}.to`) },
    { title: t('events.columns.note'), width: 360, render: (_, r) => <span style={{ color: palette.textSecondary }}>{t(`events.${r.key}.note`)}</span> },
  ]
  return (
    <>
      <StatusCell
        title={t('events.title')}
        state={<Button size="small" icon={<QuestionCircleOutlined />} style={{ flex: 'none' }} onClick={() => setOpen(true)} data-testid="mail-events-more">{t('events.more')}</Button>}
        says={t('events.brief')}
        note={t('events.scope')}
      />
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} centered title={t('events.title')} width={1160} data-testid="mail-events-list">
        <Table<EventRow> size="small" bordered pagination={false} rowKey="key" columns={columns} dataSource={EVENT_ROWS} scroll={{ x: 860 }} />
        <p style={{ margin: '12px 0 0' }}>{t('events.never')}</p>
        <p style={{ margin: '4px 0 0', color: palette.textSecondary }}>{t('events.also')}</p>
      </Modal>
    </>
  )
}

/** The mails' warning, above the tabs: what is wrong in bold, then what to do; 失敗 offers to show only those mails. */
export function MailAlertBar({ alert, onShowFailed }: { alert: MailAlert; onShowFailed: () => void }) {
  const { t } = useTranslation('mail')
  const ink = INK[alertIsUrgent(alert) ? 'red' : 'orange']
  const [lead, rest] = alert.kind === 'failed' ? [t('alert.failed', { count: alert.failed }), t('alert.failedDo')]
    : alert.kind === 'secret' ? (
      alert.days < 0 ? [t('alert.expired'), t('alert.expiredDo')] : [alert.days === 0 ? t('alert.secretToday') : t('alert.secret', { count: alert.days }), t('alert.secretDo')]
    ) : [t(`alert.${alert.kind}`), (alert.pending > 0 ? t('alert.pending', { count: alert.pending }) : '') + t(`alert.${alert.kind}Do`)]
  return (
    <Flex
      role="alert"
      align="center"
      gap={12}
      wrap
      data-testid="mail-alert"
      data-kind={alert.kind}
      style={{ padding: '9px 16px', minHeight: 52, borderRadius: palette.radiusLG, border: `1px solid ${ink.border}`, background: ink.background }}
    >
      <span style={{ flex: '1 1 260px', minWidth: 0 }}>
        <b style={{ fontWeight: 600, color: ink.color }}>{lead}</b>
        {rest}
      </span>
      {alert.kind === 'failed' && <Button onClick={onShowFailed} data-testid="mail-only-failed">{t('alert.onlyFailed')}</Button>}
    </Flex>
  )
}

/**
 * 寄送紀錄: every mail queued in the chosen period, newest first, as dense rows in a card that scrolls on its own
 * (#215). The tabs count by 狀態 within the other filters. A failed mail whose signer is still waited for can be sent
 * again; 「已送出」 only means the mail server took it.
 */
function MailLog({ tab, onTab }: { tab: MailLogTab; onTab: (tab: MailLogTab) => void }) {
  const { t } = useTranslation('mail')
  const [days, setDays] = useState<number>(30)
  const [filter, setFilter] = useState<MailLogFilter>(NO_MAIL_LOG_FILTER)
  const log = useMailLog(days || null)
  const resend = useResendMail()
  const fills = useMediaQuery(LIST_FILLS)
  const fill = useFillToBottom<HTMLDivElement>()
  const { holder, messageApi, withToast } = useWriteToast((error) => mailResendError(t, error))
  const [sending, setSending] = useState<string | null>(null)

  const all = log.data ?? []
  const filtered = filterMailLog(all, filter)
  const counts = mailLogCounts(filtered)
  const matching = withMailStatus(filtered, tab)
  const shown = matching.slice(0, MAIL_LOG_SHOWN)

  const again = async (r: MailLogRow) => {
    setSending(r.id)
    if (await withToast(resend.run(r.id))) messageApi.success(t('log.resent'))
    setSending(null)
  }

  const muted: CSSProperties = { color: palette.textTertiary, fontSize: textSize(12) }
  const columns: ColumnsType<MailLogRow> = [
    { title: t('log.columns.at'), key: 'at', width: 116, render: (_, r) => <span style={{ fontVariantNumeric: 'tabular-nums', color: palette.textSecondary }}>{dayjs(r.at).format('MM-DD HH:mm')}</span> },
    { title: t('log.columns.kind'), key: 'kind', width: 100, render: (_, r) => t(`log.kind.${r.kind}`) },
    {
      title: t('log.columns.recipient'), key: 'recipient', width: 144, ellipsis: true,
      render: (_, r) => r.flow === 'test' ? <span style={muted}>{t('log.testRecipient')}</span> : <>{r.recipient_name} <span style={muted}>{r.recipient_emp_id}</span></>,
    },
    { title: t('log.columns.form'), key: 'form', ellipsis: true, render: (_, r) => mailFormText(t, r) },
    { title: t('log.columns.step'), key: 'step', width: 196, ellipsis: true, render: (_, r) => r.step_name },
    { title: t('log.columns.status'), key: 'status', width: 86, render: (_, r) => <StateTag ink={STATUS_INK[r.status]}>{t(`log.status.${r.status}`)}</StateTag> },
    {
      title: t('log.columns.note'), key: 'note', width: 208, ellipsis: true,
      render: (_, r) => {
        const text = [r.reason && t(`log.reason.${r.reason}`), r.status === 'failed' && !r.can_resend && t('log.gone')].filter(Boolean).join('・')
        return <span title={text} style={{ ...muted, ...(r.status === 'failed' ? { color: INK.red.color } : {}) }}>{text}</span>
      },
    },
    {
      title: <span style={VISUALLY_HIDDEN}>{t('log.columns.action')}</span>, key: 'action', width: 64,
      render: (_, r) => r.can_resend && (
        <Button type="link" size="small" style={{ padding: 0 }} loading={sending === r.id} onClick={() => void again(r)} data-testid="mail-resend">{t('log.resend')}</Button>
      ),
    },
  ]

  return (
    <Card
      ref={fill.ref}
      style={{ ...ACCESS_CARD_STYLE, ...(fills ? { height: Math.max(MIN_LOG_HEIGHT, fill.style.minHeight ?? 0) } : STACKED_LOG) }}
      styles={{ body: ACCESS_CARD_BODY }}
      data-testid="mail-log"
    >
      {holder}
      <Flex align="center" gap="8px 10px" wrap style={{ padding: '10px 20px' }}>
        <Typography.Title level={3} style={{ margin: 0, marginInlineEnd: 8, fontSize: textSize(15), fontWeight: 600, whiteSpace: 'nowrap' }}>{t('log.title')}</Typography.Title>
        <Segmented<MailLogTab>
          aria-label={t('log.statusFilter')}
          value={tab}
          onChange={onTab}
          style={{ maxWidth: '100%', overflowX: 'auto' }}
          options={MAIL_LOG_TABS.map((s) => ({
            value: s,
            label: (
              <span data-testid={`mail-tab-${s}`}>
                {t(`log.status.${s}`)}
                {/* No count before the list is in: 0 would read as none. */}
                {log.isSuccess && (
                  <span style={{ marginInlineStart: 4, fontSize: textSize(11), ...(s === 'failed' && counts[s] > 0 ? { color: INK.red.color, fontWeight: 600 } : { color: palette.textTertiary, fontWeight: 400 }) }}>
                    {counts[s]}
                  </span>
                )}
              </span>
            ),
          }))}
        />
        <Select<MailLogKind | typeof ALL_KINDS>
          aria-label={t('log.kindFilter')}
          value={filter.kind ?? ALL_KINDS}
          onChange={(kind) => setFilter({ ...filter, kind: kind === ALL_KINDS ? null : kind })}
          style={{ width: 132 }}
          data-testid="mail-kind"
          options={[{ value: ALL_KINDS, label: t('log.allKinds') }, ...MAIL_LOG_KINDS.map((k) => ({ value: k, label: t(`log.kind.${k}`) }))]}
        />
        <Select<number>
          aria-label={t('log.daysFilter')}
          value={days}
          onChange={setDays}
          style={{ width: 132 }}
          data-testid="mail-days"
          options={DAYS.map((d) => ({ value: d, label: t(`log.days.${d || 'all'}`) }))}
        />
        <Input
          allowClear
          aria-label={t('log.search')}
          placeholder={t('log.search')}
          prefix={<SearchOutlined style={{ color: palette.textTertiary }} />}
          onChange={(e) => setFilter({ ...filter, query: e.target.value })}
          style={{ width: 240, marginInlineStart: 'auto', flex: '0 1 240px' }}
          data-testid="mail-search"
        />
      </Flex>
      {log.isError ? (
        <Alert type="warning" showIcon title={errorText(log.error)} style={{ margin: '0 20px 16px' }} />
      ) : (
        <div className="csa-access-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto', borderTop: `1px solid ${palette.border}`, ...STRIPES }}>
          <Table<MailLogRow>
            data-testid="mail-log-table"
            rowKey="id"
            size="small"
            tableLayout="fixed"
            loading={log.isPending}
            dataSource={shown}
            columns={columns}
            pagination={false}
            style={{ minWidth: LOG_MIN_WIDTH }}
            rowClassName={(_, i) => (i % 2 ? 'csa-row-stripe' : '')}
            onRow={(r) => ({ 'data-status': r.status }) as object}
            locale={{ emptyText: log.isPending ? null : t(all.length ? 'log.empty' : 'log.emptyAll') }}
          />
        </div>
      )}
      <Flex justify="space-between" gap="4px 16px" wrap style={{ padding: '8px 20px', borderTop: `1px solid ${palette.border}`, ...NOTE, marginTop: 0 }}>
        <span data-testid="mail-log-count">
          {log.isSuccess && (matching.length > shown.length ? t('log.capped', { count: matching.length, shown: shown.length }) : t('log.count', { count: matching.length }))}
        </span>
        <span>{t('log.sentNote')}</span>
      </Flex>
    </Card>
  )
}
