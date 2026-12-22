import { EditOutlined, UndoOutlined } from '@ant-design/icons'
import { Button, Input } from 'antd'
import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssessmentStep, AssessmentView, MyCurrentStep } from '../../api/assessments'
import { routeSteps, stepLabel } from '../../domain/signoff'
import { useSignerNames } from '../../hooks/useEmployeeSearch'
import { useSignoffHistory } from '../../hooks/useSignoff'
import { INK, palette, textSize } from '../../theme'
import { PHONE_BUTTON, PHONE_SUB, PhoneField, PhoneFoot, PhoneNote, PhoneSheet } from './kit'

/** A button of the bar that shares the row's width evenly. */
const WIDE: CSSProperties = { ...PHONE_BUTTON, flex: 1, minWidth: 0 }
/** Text boxes of a sheet: 16px, so a phone does not zoom in when one is tapped. */
const TEXT_BOX: CSSProperties = {
  fontSize: textSize(14),
  borderRadius: 10,
  padding: '10px 12px',
}
const ERROR_TEXT: CSSProperties = {
  fontSize: textSize(11),
  color: INK.red.color,
}

/**
 * 核准／退回 on a phone (mockups 08 and 09): a bar that stays at the bottom with 退回, 改答案 (a 部門主管 who may change
 * the unit's answers, Q155) and 核准, and a sheet that slides up for each: 退回 picks the 關卡 to go back to and asks for
 * the reason, 核准 takes an optional 意見. While answers are not 暫存 the bar offers 暫存 in 核准's place. What is
 * written, and whether it may be, is SignoffPanel's and the database's; this only draws and collects.
 */
export function SignPhonePanel({
  assessment: a,
  step,
  targets,
  unsaved,
  saving,
  onSave,
  revising,
  onRevisingChange,
  approving,
  onApprovingChange,
  approvePending,
  onApprove,
  returning,
  onReturningChange,
  returnPending,
  onReturn,
}: {
  assessment: AssessmentView
  step: MyCurrentStep
  /** The 關卡 a 退回 may go back to. */
  targets: readonly AssessmentStep[]
  unsaved: boolean
  saving: boolean
  onSave?: () => void
  /** Whether the answers are open for changing; undefined where this 關卡 may not change any. */
  revising?: boolean
  onRevisingChange?: (revising: boolean) => void
  approving: boolean
  onApprovingChange: (open: boolean) => void
  approvePending: boolean
  onApprove: (comment: string) => void
  returning: boolean
  onReturningChange: (open: boolean) => void
  returnPending: boolean
  onReturn: (values: { toPosition: number; reason: string }) => void
}) {
  const { t } = useTranslation('signoff')
  const history = useSignoffHistory(a.id)
  const signerNames = useSignerNames(a)
  const signerOf = new Map(routeSteps({ ...a, signerNames }, history.data ?? []).map((r) => [r.step.position, r.signerName]))

  const [comment, setComment] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  // Only after 確認退回 was pressed with something missing, as the form on a wide screen does.
  const [checked, setChecked] = useState(false)

  const openReturn = () => {
    // One place to go back to is chosen already; with several the signer picks.
    setTarget(targets.length === 1 ? targets[0]!.position : null)
    setReason('')
    setChecked(false)
    onReturningChange(true)
  }
  const confirmReturn = () => {
    if (target === null || !reason.trim()) {
      setChecked(true)
      return
    }
    onReturn({ toPosition: target, reason })
  }

  return (
    <>
      <PhoneFoot
        testId="signoff-panel"
        note={
          unsaved && (
            <span style={{ color: INK.orange.color }} data-testid="signoff-unsaved">
              {t('unsavedAnswers')}
            </span>
          )
        }
      >
        <Button style={PHONE_BUTTON} icon={<UndoOutlined />} disabled={unsaved || targets.length === 0} onClick={openReturn} data-testid="open-return">
          {t('return')}
        </Button>
        {onRevisingChange && (
          <Button
            style={
              revising
                ? {
                    ...PHONE_BUTTON,
                    borderColor: palette.primary,
                    color: palette.selectedText,
                    background: palette.selectedBg,
                  }
                : PHONE_BUTTON
            }
            icon={<EditOutlined />}
            aria-pressed={!!revising}
            onClick={() => onRevisingChange(!revising)}
            data-testid="toggle-revise"
          >
            {t(revising ? 'phone.reviseDone' : 'phone.revise')}
          </Button>
        )}
        {unsaved && onSave ? (
          <Button type="primary" style={{ ...WIDE, fontWeight: 700 }} loading={saving} onClick={onSave} data-testid="save-answers">
            {t('save')}
          </Button>
        ) : (
          <Button
            type="primary"
            style={{ ...WIDE, fontWeight: 700 }}
            disabled={unsaved}
            onClick={() => {
              setComment('')
              onApprovingChange(true)
            }}
            data-testid="open-approve"
          >
            {t('approve')}
          </Button>
        )}
      </PhoneFoot>

      <PhoneSheet
        open={approving}
        onClose={() => onApprovingChange(false)}
        title={t('approveTitle', { name: stepLabel(step) })}
        closeLabel={t('phone.close')}
        testId="approve-sheet"
        footer={
          <>
            <Button style={WIDE} onClick={() => onApprovingChange(false)}>
              {t('phone.cancel')}
            </Button>
            <Button type="primary" style={{ ...WIDE, fontWeight: 700 }} loading={approvePending} onClick={() => onApprove(comment)} data-testid="confirm-approve">
              {t('phone.confirmApprove')}
            </Button>
          </>
        }
      >
        {step.closes && (
          <PhoneNote tone="orange" testId="approve-last-note">
            {t('approveLastNote')}
          </PhoneNote>
        )}
        <PhoneField label={`${t('phone.commentLabel')}${t('common:inParens', { text: t('phone.optional') })}`}>
          <Input.TextArea
            autoSize={{ minRows: 3, maxRows: 8 }}
            style={TEXT_BOX}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            aria-label={t('comment')}
            data-testid="approve-comment"
          />
        </PhoneField>
      </PhoneSheet>

      <PhoneSheet
        open={returning}
        onClose={() => onReturningChange(false)}
        title={t('phone.returnTitle')}
        closeLabel={t('phone.close')}
        testId="return-sheet"
        footer={
          <>
            <Button style={WIDE} onClick={() => onReturningChange(false)}>
              {t('phone.cancel')}
            </Button>
            <Button type="primary" style={{ ...WIDE, fontWeight: 700 }} loading={returnPending} onClick={confirmReturn} data-testid="confirm-return">
              {t('phone.confirmReturn')}
            </Button>
          </>
        }
      >
        <PhoneField label={t('returnTo')}>
          <div role="radiogroup" aria-label={t('returnTo')} style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="return-target">
            {targets.map((s) => {
              const on = s.position === target
              const who = s.signer_emp_id ? (signerOf.get(s.position) ?? s.signer_emp_id) : t('route.unassigned')
              return (
                <button
                  key={s.position}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTarget(s.position)}
                  data-testid={`return-target-${s.position}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    minHeight: 52,
                    padding: '8px 14px',
                    borderRadius: 10,
                    cursor: 'pointer',
                    textAlign: 'start',
                    fontFamily: 'inherit',
                    color: palette.text,
                    border: `1px solid ${on ? palette.primary : palette.controlBorder}`,
                    boxShadow: on ? `inset 0 0 0 1px ${palette.primary}` : undefined,
                    background: on ? palette.selectedBg : palette.surface,
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      flex: 'none',
                      width: 20,
                      height: 20,
                      boxSizing: 'border-box',
                      borderRadius: '50%',
                      background: palette.surface,
                      border: on ? `6px solid ${palette.primary}` : `1.5px solid ${palette.controlBorder}`,
                    }}
                  />
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <b
                      style={{
                        fontSize: textSize(13),
                        lineHeight: 1.4,
                        overflowWrap: 'anywhere',
                        color: on ? palette.selectedText : undefined,
                      }}
                    >
                      {stepLabel(s)}
                    </b>
                    <span style={PHONE_SUB}>
                      {who}・{t(s.editable_unit_name ? 'phone.redoAnswer' : 'phone.redoSign')}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          {checked && target === null && (
            <span style={ERROR_TEXT} data-testid="return-target-error">
              {t('returnToRequired')}
            </span>
          )}
        </PhoneField>
        <PhoneField label={t('reason')} required={t('phone.required')}>
          <Input.TextArea
            autoSize={{ minRows: 4, maxRows: 8 }}
            style={TEXT_BOX}
            status={checked && !reason.trim() ? 'error' : undefined}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-label={t('reason')}
            data-testid="return-reason"
          />
          {checked && !reason.trim() && (
            <span style={ERROR_TEXT} data-testid="return-reason-error">
              {t('reasonRequired')}
            </span>
          )}
          <span style={PHONE_SUB}>{t('phone.reasonHint')}</span>
        </PhoneField>
      </PhoneSheet>
    </>
  )
}
