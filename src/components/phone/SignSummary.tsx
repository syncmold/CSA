import { ClockCircleOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import type { AssessmentView } from '../../api/assessments'
import type { Signoff } from '../../api/signoffModel'
import { dueLevel } from '../../domain/home'
import { inSignedOrder, mySignStep, signedStepLabel, stepLabel } from '../../domain/signoff'
import { INK, palette, textSize } from '../../theme'
import { PHONE_NUM, PHONE_SUB, PhoneAvatar, PhoneCard, PhoneChip, type PhoneTone } from './kit'

/** The 動作 in the colour of its meaning, as the 簽核歷程 has it: 送出 blue, 核准 green, 退回 orange. */
const ACTION_TONE: Record<Signoff['action'], PhoneTone> = {
  submit: 'blue',
  approve: 'green',
  return: 'orange',
}

/**
 * The card a phone's 自評表 opens with for someone who is not answering it (mockup 08): whose turn it is and how long
 * is left, what happened to it last and who did that, and the 關卡 the reader signs (「第 2／6 關」 of the way the
 * unit's answers take), or for a reader where the 自評表 stands. It only shows what the page and the 簽核歷程 already know.
 */
export function SignSummary({
  assessment: a,
  signoffs,
  stepText,
  signer,
}: {
  assessment: AssessmentView
  signoffs: readonly Signoff[]
  /** Where the 自評表 stands and who signs now, in the page's words (the line of facts on a wide screen). */
  stepText: ReactNode
  signer: ReactNode
}) {
  const { t } = useTranslation()
  const tContent = useContentText()
  const mine = a.can_approve ? mySignStep(a) : null
  const closed = a.status === 'closed'

  const dueInDays = dayjs(a.annual_cycle.due_date).startOf('day').diff(dayjs().startOf('day'), 'day')
  const due =
    closed || Number.isNaN(dueInDays) ? null : (
      <PhoneChip tone={({ overdue: 'red', soon: 'orange', none: undefined } as const)[dueLevel(dueInDays) ?? 'none']} icon={<ClockCircleOutlined />} style={PHONE_NUM} testId="sign-due">
        {dueInDays < 0
          ? t('answering:phone.overdue', { count: -dueInDays })
          : dueInDays === 0
            ? t('answering:phone.dueToday')
            : t('answering:phone.dueIn', { count: dueInDays })}
      </PhoneChip>
    )

  // What brought the 自評表 here: the last record of the reader's own 分流, or of the whole 自評表 after the 匯流.
  const unitOf = new Map(a.assessment_step.map((s) => [s.position, s.branch_unit_name]))
  const records = inSignedOrder([...signoffs])
  const last = (mine?.branch_unit_name ? records.filter((r) => unitOf.get(r.step_position) === mine.branch_unit_name) : records).at(-1)

  // 「第 2／6 關」: the 關卡 this unit's answers pass, its own 分流 and then the ones after the 匯流.
  const path = mine ? a.assessment_step.filter((s) => s.branch_unit_name === null || s.branch_unit_name === mine.branch_unit_name) : []
  const place = mine ? path.findIndex((s) => s.position === mine.position) + 1 : 0

  return (
    <PhoneCard gap={12} testId="assessment-info">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <PhoneChip tone={mine ? 'purple' : closed ? 'green' : 'blue'} testId="sign-state">
          {mine ? t('signoff:phone.yours') : t(`assessments.statuses.${a.status}`)}
        </PhoneChip>
        <span style={{ flex: 1 }} />
        {due}
      </div>
      {last && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="sign-last">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <PhoneAvatar name={last.signer_name ?? last.signer_emp_id} tone={ACTION_TONE[last.action]} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: textSize(13),
                  fontWeight: 700,
                  lineHeight: 1.4,
                  overflowWrap: 'anywhere',
                }}
              >
                {t('signoff:phone.lastAction', {
                  who: last.signer_name ?? last.signer_emp_id,
                  action: t(`signoff:history.actions.${last.action}`),
                })}
              </div>
              <div style={{ ...PHONE_SUB, ...PHONE_NUM }}>
                {signedStepLabel(a.assessment_step, last.step_position, tContent(last.step_name))}・{dayjs(last.signed_at).format('MM-DD HH:mm')}
              </div>
            </div>
          </div>
          {last.action === 'return' && last.comment && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                fontSize: textSize(12),
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                background: INK.orange.background,
                color: INK.orange.color,
              }}
            >
              {last.comment}
            </div>
          )}
        </div>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: '2px 8px',
          paddingTop: last ? 10 : 0,
          borderTop: last ? `1px solid ${palette.rowLine}` : undefined,
        }}
      >
        {mine ? (
          <>
            <span style={PHONE_SUB}>{t('signoff:phone.yourStep')}</span>
            <b style={{ fontSize: textSize(13), overflowWrap: 'anywhere' }} data-testid="my-step">
              {stepLabel(mine)}
            </b>
            <span style={{ flex: 1 }} />
            {place > 0 && <span style={{ ...PHONE_SUB, ...PHONE_NUM }}>{t('signoff:phone.stepOf', { n: place, total: path.length })}</span>}
          </>
        ) : (
          <>
            <span style={PHONE_SUB}>{t('assessments.currentStep')}</span>
            <b style={{ fontSize: textSize(13), overflowWrap: 'anywhere' }} data-testid="current-step">
              {stepText}
            </b>
            <span
              style={{
                ...PHONE_SUB,
                flexBasis: '100%',
                overflowWrap: 'anywhere',
              }}
              data-testid="current-signer"
            >
              {signer}
            </span>
          </>
        )}
      </div>
    </PhoneCard>
  )
}
