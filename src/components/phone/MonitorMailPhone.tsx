import { ClockCircleOutlined, MailOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Select, Spin } from 'antd'
import dayjs from 'dayjs'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { MailHealth, MailLogKind, MailLogRow } from '../../api/mailMonitor'
import type { MailSwitch } from '../../api/mailSwitch'
import { errorText } from '../../domain/errors'
import {
  filterMailLog, MAIL_LOG_KINDS, MAIL_LOG_SHOWN, MAIL_LOG_TABS, mailFormText, mailLogCounts, mailResendError, NO_MAIL_LOG_FILTER, withMailStatus, type MailLogFilter, type MailLogTab,
} from '../../domain/mail'
import { useMailLog, useResendMail } from '../../hooks/useMailMonitor'
import { INK, palette, textSize } from '../../theme'
import { ALL_KINDS, DAYS, MAIL_EVENTS, mailAuthState, mailJobState, mailSecretNote, mailSwitchChanged, MailSwitchControl, STATUS_INK } from '../monitor/MailPanel'
import { useWriteToast } from '../useWriteToast'
import {
  PHONE_BUTTON_SMALL, PHONE_LABEL, PHONE_NUM, PHONE_SUB, PHONE_UI, phoneCard, PhoneChip, PhoneDot, PhoneList, PhoneMore, PhonePicks, PhoneRow, PhoneSection, PhoneSheet,
} from './kit'

/** The mails shown before 「再看」. */
const LOG_SHOWN = 30
const LEAD_ICON: CSSProperties = { flex: 'none', width: 20, fontSize: textSize(18), display: 'flex', justifyContent: 'center' }
const CONTROL: CSSProperties = { height: 40, fontSize: textSize(13) }

/**
 * 系統監控's Email 通知 on a phone (mockup 25): one card says whether the mails go out, a row each for the switch, the
 * mailer, the 部門信箱's authorization and what sends a mail (which opens the full list); under it the 寄送紀錄, its
 * counts by 狀態 as the filter, the failed mails first with 重寄. The switch, its confirm and 重寄 are the desktop's.
 */
export function MonitorMailPhone({ state, refreshing, health, tab, onTab }: { state: MailSwitch; refreshing: boolean; health: MailHealth; tab: MailLogTab; onTab: (tab: MailLogTab) => void }) {
  const { t } = useTranslation(['mail', 'access'])
  const [eventsOpen, setEventsOpen] = useState(false)
  const job = mailJobState(t, health)
  const auth = mailAuthState(t, health)
  const changed = mailSwitchChanged(t, state)
  return (
    <>
      <div role="group" aria-label={t('status')} data-testid="mail-status">
        <PhoneList>
          <PhoneRow
            lead={<MailOutlined aria-hidden style={{ ...LEAD_ICON, color: palette.primary }} />}
            title={
              <>
                <b>{t('switch')}</b>
                {!state.enabled && <span style={{ marginInlineStart: 8, fontSize: textSize(11), color: INK.orange.color }}>{t('off')}</span>}
              </>
            }
            sub={<span data-testid="mail-switch-says">{state.enabled ? t('phone.onSays') : t('offSays')}</span>}
            below={changed && <span style={PHONE_SUB} data-testid="mail-switch-changed">{changed}</span>}
            trail={<MailSwitchControl state={state} refreshing={refreshing} />}
          />
          <PhoneRow
            lead={<span style={LEAD_ICON}><PhoneDot color={INK[job.ink].color} /></span>}
            title={<b>{t('job.title')}</b>}
            sub={<span data-testid="mail-job-says">{job.says}</span>}
            trail={<PhoneChip tone={job.ink} testId="mail-job">{job.label}</PhoneChip>}
          />
          <PhoneRow
            lead={<span style={LEAD_ICON}><PhoneDot color={INK[auth.ink].color} /></span>}
            title={<b>{t('auth.title')}</b>}
            sub={<span data-testid="mail-auth-says">{auth.says}</span>}
            below={<span style={PHONE_SUB} data-testid="mail-secret">{mailSecretNote(t, health)}</span>}
            trail={<PhoneChip tone={auth.ink} testId="mail-auth">{auth.label}</PhoneChip>}
          />
          <PhoneRow
            testId="mail-events-more"
            onClick={() => setEventsOpen(true)}
            lead={<ClockCircleOutlined aria-hidden style={{ ...LEAD_ICON, color: palette.textTertiary }} />}
            title={<b>{t('events.title')}</b>}
            sub={<span data-testid="mail-events">{t('phone.eventsBrief')}</span>}
          />
        </PhoneList>
      </div>
      <MailLogPhone tab={tab} onTab={onTab} />
      <PhoneSheet open={eventsOpen} onClose={() => setEventsOpen(false)} title={t('events.title')} closeLabel={t('phone.close')} testId="mail-events-list">
        <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={PHONE_SUB}>{t('events.scope')}</div>
          {MAIL_EVENTS.map(({ subject, kinds }) => (
            <div key={subject} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ ...PHONE_LABEL, fontWeight: 700 }}>{t(`events.${subject}.name`)}</div>
              <PhoneList>
                {kinds.map((kind) => {
                  const note = t(`events.${subject}.${kind}.note`)
                  return (
                    <PhoneRow
                      key={kind}
                      top
                      title={<span style={{ fontWeight: 400 }}>{t(`events.${subject}.${kind}.when`)}</span>}
                      sub={t('phone.to', { to: t(`events.${subject}.${kind}.to`) })}
                      below={note && <span style={PHONE_SUB}>{note}</span>}
                    />
                  )
                })}
              </PhoneList>
            </div>
          ))}
          <div style={{ fontSize: textSize(12), lineHeight: 1.6 }}>{t('events.never')}</div>
          <div style={PHONE_SUB}>{t('events.also')}</div>
          <div style={PHONE_SUB}>{`${t('job.title')}${t('common:colonSep')}${t('job.note')}`}</div>
        </div>
      </PhoneSheet>
    </>
  )
}

/** One mail of the 寄送紀錄: what it is about, to whom and when, why it failed or was not sent, and its 狀態 at the end. */
function MailRow({ row, action }: { row: MailLogRow; action: ReactNode }) {
  const { t } = useTranslation('mail')
  const form = mailFormText(t, row)
  const reason = [row.reason && t(`log.reason.${row.reason}`), row.status === 'failed' && !row.can_resend && t('log.gone')].filter(Boolean).join('・')
  return (
    <div className="csa-phone-row" data-testid="mail-row" data-status={row.status} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{[t(`log.kind.${row.kind}`), form].filter(Boolean).join('・')}</span>
        <span style={{ ...PHONE_SUB, ...PHONE_NUM }}>
          {row.flow === 'test' ? t('log.testRecipient') : `${row.recipient_name ?? ''} ${row.recipient_emp_id}`}
          {'　'}
          {dayjs(row.at).format('MM-DD HH:mm')}
        </span>
        {row.step_name && <span style={PHONE_SUB}>{t('phone.step', { step: row.step_name })}</span>}
        {reason && <span style={{ fontSize: textSize(11), lineHeight: 1.45, color: row.status === 'failed' ? INK.red.color : palette.textTertiary }}>{reason}</span>}
      </div>
      <span style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
        <PhoneChip tone={STATUS_INK[row.status]}>{t(`log.status.${row.status}`)}</PhoneChip>
        {action}
      </span>
    </div>
  )
}

function MailLogPhone({ tab, onTab }: { tab: MailLogTab; onTab: (tab: MailLogTab) => void }) {
  const { t } = useTranslation('mail')
  const [days, setDays] = useState<number>(30)
  const [filter, setFilter] = useState<MailLogFilter>(NO_MAIL_LOG_FILTER)
  const [shownCount, setShownCount] = useState(LOG_SHOWN)
  const log = useMailLog(days || null)
  const resend = useResendMail()
  const { holder, messageApi, withToast } = useWriteToast((error) => mailResendError(t, error))
  const [sending, setSending] = useState<string | null>(null)

  const all = log.data ?? []
  const filtered = filterMailLog(all, filter)
  const counts = mailLogCounts(filtered)
  // Newest first as the database gives them; under 全部 the failed ones come before the rest (the sort keeps each group's order).
  const matching = withMailStatus(filtered, tab)
  const ordered = tab === 'all' ? [...matching].sort((a, b) => Number(b.status === 'failed') - Number(a.status === 'failed')) : matching
  const capped = ordered.slice(0, MAIL_LOG_SHOWN)
  const shown = capped.slice(0, shownCount)
  const again = async (r: MailLogRow) => {
    setSending(r.id)
    if (await withToast(resend.run(r.id))) messageApi.success(t('log.resent'))
    setSending(null)
  }
  const narrow = (next: MailLogFilter) => {
    setFilter(next)
    setShownCount(LOG_SHOWN)
  }

  return (
    <>
      {holder}
      <PhoneSection
        extra={
          <Select<number>
            aria-label={t('log.daysFilter')}
            value={days}
            onChange={(d) => {
              setDays(d)
              setShownCount(LOG_SHOWN)
            }}
            variant="borderless"
            popupMatchSelectWidth={false}
            style={{ height: 32, fontSize: textSize(11) }}
            data-testid="mail-days"
            options={DAYS.map((d) => ({ value: d, label: t(`log.days.${d || 'all'}`) }))}
          />
        }
      >
        {t('log.title')}
      </PhoneSection>
      <PhonePicks<MailLogTab>
        label={t('log.statusFilter')}
        value={tab}
        onChange={(next) => {
          onTab(next)
          setShownCount(LOG_SHOWN)
        }}
        // No count before the list is in: 0 would read as none.
        items={MAIL_LOG_TABS.map((s) => ({ key: s, label: t(`log.status.${s}`), count: log.isSuccess ? counts[s] : undefined, testId: `mail-tab-${s}` }))}
      />
      <div style={{ display: 'flex', gap: 8 }}>
        <Input
          allowClear
          aria-label={t('log.search')}
          placeholder={t('log.search')}
          prefix={<SearchOutlined style={{ color: palette.textTertiary }} />}
          onChange={(e) => narrow({ ...filter, query: e.target.value })}
          style={{ ...CONTROL, flex: 1, minWidth: 0 }}
          data-testid="mail-search"
        />
        <Select<MailLogKind | typeof ALL_KINDS>
          aria-label={t('log.kindFilter')}
          value={filter.kind ?? ALL_KINDS}
          onChange={(kind) => narrow({ ...filter, kind: kind === ALL_KINDS ? null : kind })}
          popupMatchSelectWidth={false}
          style={{ ...CONTROL, flex: 'none', width: 124 }}
          data-testid="mail-kind"
          options={[{ value: ALL_KINDS, label: t('log.allKinds') }, ...MAIL_LOG_KINDS.map((k) => ({ value: k, label: t(`log.kind.${k}`) }))]}
        />
      </div>
      {log.isError ? (
        <Alert type="warning" showIcon title={errorText(log.error)} />
      ) : log.isPending ? (
        <Spin style={{ alignSelf: 'center', margin: 24 }} />
      ) : (
        <div className="csa-phone-list" style={{ ...phoneCard(), padding: `2px ${PHONE_UI.cardPad}px`, '--csa-phone-line': palette.rowLine } as CSSProperties} data-testid="mail-log">
          {shown.length === 0 && <div style={{ ...PHONE_SUB, textAlign: 'center', padding: '14px 0' }}>{t(all.length ? 'log.empty' : 'log.emptyAll')}</div>}
          {shown.map((r) => (
            <MailRow
              key={r.id}
              row={r}
              action={
                r.can_resend && (
                  <Button style={PHONE_BUTTON_SMALL} loading={sending === r.id} onClick={() => void again(r)} data-testid="mail-resend">
                    {t('log.resend')}
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}
      {log.isSuccess && capped.length > shown.length && (
        <PhoneMore onClick={() => setShownCount(shownCount + LOG_SHOWN)} testId="mail-log-more">
          {t('phone.more', { count: capped.length - shown.length })}
        </PhoneMore>
      )}
      <div style={{ ...PHONE_SUB, textAlign: 'center' }}>
        <div data-testid="mail-log-count">
          {log.isSuccess && (matching.length > capped.length ? t('log.capped', { count: matching.length, shown: capped.length }) : t('log.count', { count: matching.length }))}
        </div>
        {t('log.sentNote')}
      </div>
    </>
  )
}
