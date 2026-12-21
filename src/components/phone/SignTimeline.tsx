import { CheckOutlined, StopOutlined, UndoOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import type { AssessmentStep } from '../../api/assessments'
import type { Signoff } from '../../api/signoffModel'
import { formatSigner, inSignedOrder, signedStepLabel, stepLabel, stepLabelAt } from '../../domain/signoff'
import { INK, palette, textSize } from '../../theme'
import { PHONE_H2, PHONE_NUM, PHONE_SUB, PhoneCard, PhoneChip, PhoneMark } from './kit'

const TITLE = {
  fontSize: textSize(13),
  lineHeight: 1.4,
  overflowWrap: 'anywhere',
} as const
const boxed = ({ background, color }: { background: string; color: string }) =>
  ({
    background,
    color,
    padding: '8px 10px',
    borderRadius: 8,
    fontSize: textSize(12),
    lineHeight: 1.5,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  }) as const

function Entry({
  mark,
  title,
  sub,
  trail,
  children,
  attrs,
}: {
  mark: ReactNode
  title: ReactNode
  sub: ReactNode
  trail?: ReactNode
  children?: ReactNode
  attrs?: Record<string, string>
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }} {...attrs}>
      {mark}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div>
          {title}
          <div style={{ ...PHONE_SUB, ...PHONE_NUM, overflowWrap: 'anywhere' }}>{sub}</div>
        </div>
        {children}
      </div>
      {trail}
    </div>
  )
}

/**
 * 簽核歷程 on a phone (mockup 10): a timeline, the newest on top. First the 關卡 whose turn it is and how long each has
 * waited (since the last record of its 分流, or of the whole 自評表 after the 匯流), then every 送出, 核准 and 退回 with who
 * and when and its 簽核記錄編號; a 退回 says where it went and why, a voided sign-off stays, greyed and marked 作廢.
 */
export function SignTimeline({
  steps,
  signoffs,
  signerName,
  closed,
  note,
  empty,
}: {
  steps: readonly AssessmentStep[]
  signoffs: readonly Signoff[]
  /** The 簽核人 of a 關卡 as the 簽核流程 names them. */
  signerName: (step: AssessmentStep) => string | null
  closed: boolean
  note: ReactNode
  empty: ReactNode
}) {
  const { t } = useTranslation('signoff')
  const tContent = useContentText()
  const records = inSignedOrder([...signoffs])
  const unitOf = new Map(steps.map((s) => [s.position, s.branch_unit_name]))
  const current = closed ? [] : steps.filter((s) => s.state === 'current')
  const waitingSince = (step: AssessmentStep) =>
    (step.branch_unit_name ? records.filter((r) => unitOf.get(r.step_position) === step.branch_unit_name) : records).at(-1)?.signed_at

  return (
    <PhoneCard gap={14} testId="signoff-history">
      <h2 style={PHONE_H2}>{t('history.title')}</h2>
      {current.map((step) => {
        const since = waitingSince(step)
        const days = since ? dayjs().startOf('day').diff(dayjs(since).startOf('day'), 'day') : null
        return (
          <Entry
            key={`current-${step.id}`}
            attrs={{
              'data-testid': 'signoff-current',
              'data-position': String(step.position),
            }}
            mark={
              <span
                aria-hidden
                style={{
                  flex: 'none',
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: palette.primary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: palette.surface,
                  }}
                />
              </span>
            }
            title={<div style={{ ...TITLE, fontWeight: 700 }}>{stepLabel(step)}</div>}
            sub={`${signerName(step) ?? t('route.unassigned')}　${days !== null && days > 0 ? t('phone.waitingDays', { count: days }) : t('phone.waiting')}`}
            trail={<PhoneChip tone="purple">{t('phone.currentChip')}</PhoneChip>}
          />
        )
      })}
      {[...records].reverse().map((r) => {
        const voided = r.voided_at !== null
        const returned = r.action === 'return'
        return (
          <Entry
            key={r.serial_no}
            attrs={{
              'data-testid': 'signoff-row',
              'data-action': r.action,
              'data-voided': voided ? 'true' : 'false',
            }}
            mark={
              <PhoneMark tone={voided ? undefined : returned ? 'orange' : 'green'}>
                {voided ? <StopOutlined /> : returned ? <UndoOutlined /> : <CheckOutlined />}
              </PhoneMark>
            }
            title={
              <div
                style={{
                  ...TITLE,
                  fontWeight: 500,
                  color: voided ? palette.textTertiary : palette.text,
                }}
              >
                {`${signedStepLabel(steps, r.step_position, tContent(r.step_name))}　${t(`history.actions.${r.action}`)}`}
                {returned && (
                  <span style={{ fontWeight: 400 }}>{`　${t('history.returnTo', { step: stepLabelAt(steps, r.return_to_position) ?? String(r.return_to_position) })}`}</span>
                )}
              </div>
            }
            sub={`${formatSigner(r.signer_name, r.signer_emp_id)}　${dayjs(r.signed_at).format('YYYY-MM-DD HH:mm')}　${t('phone.serial', { no: r.serial_no })}`}
            trail={voided && <PhoneChip tone="red">{t('history.voided')}</PhoneChip>}
          >
            {r.comment && (
              <div
                style={boxed(
                  returned
                    ? INK.orange
                    : {
                        background: palette.faintBg,
                        color: palette.textSecondary,
                      },
                )}
                data-testid="signoff-comment"
              >
                {r.comment}
              </div>
            )}
          </Entry>
        )
      })}
      {records.length === 0 && <div style={PHONE_SUB}>{empty}</div>}
      <div
        style={{
          ...PHONE_SUB,
          paddingTop: 10,
          borderTop: `1px solid ${palette.rowLine}`,
        }}
      >
        {note}
      </div>
    </PhoneCard>
  )
}
