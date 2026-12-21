import { Affix, Alert, Button, Card, Flex, Form, Input, Modal, Select, Typography, type message } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../hooks/useContentText'
import type { Violation } from '../api/answerModel'
import type { AssessmentView } from '../api/assessments'
import { WriteError } from '../api/writeError'
import { errorText } from '../domain/errors'
import { advanceMessageKey, myAnswerStep, mySignStep, returnTargets, stepLabel, stepLabelAt } from '../domain/signoff'
import { usePhone } from '../hooks/useMediaQuery'
import { useSignoffActions } from '../hooks/useSignoff'
import { SignPhonePanel } from './phone/SignSheets'

type Notify = ReturnType<typeof message.useMessage>[0]

/**
 * 核准／退回 (#6) for the signer of a 主管 or 稽核 關卡 whose turn it is. The page shows it only when the
 * database says so (`can_approve`); which 關卡 a return may target and what it voids is checked again there.
 * Someone whose turn it is in two 分流 at once signs them one after the other (mySignStep, Q116). A 部門主管 who may
 * change answers 暫存 them here and cannot sign while some are not saved (`unsaved`, Q155); a 核准 the database refuses
 * because a changed answer breaks the rules goes back to the answer sheet (`onIncomplete`), which lists the rows.
 * On a phone, for someone who is not also answering here, it is a bar at the bottom and a sheet that slides up
 * (SignPhonePanel, mockups 08 and 09); the 部門主管 opens the answers for changing from that bar (`onRevisingChange`).
 */
export function SignoffPanel({
  assessment: a,
  notify,
  unsaved = false,
  onIncomplete,
  onSave,
  revising,
  onRevisingChange,
}: {
  assessment: AssessmentView
  notify: Notify
  unsaved?: boolean
  onIncomplete?: (violations: Violation[]) => void
  /** The answer sheet's 暫存, for a 部門主管 who may change answers (Q155); the panel then shows a 暫存 button. */
  onSave?: () => Promise<boolean>
  /** On a phone: whether the answers are open for changing, and the bar's button that opens and closes them (Q155). */
  revising?: boolean
  onRevisingChange?: (revising: boolean) => void
}) {
  const { t } = useTranslation('signoff')
  const tContent = useContentText()
  const { approve, returnToStep } = useSignoffActions(a.id)
  const [approving, setApproving] = useState(false)
  const [returning, setReturning] = useState(false)
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [returnForm] = Form.useForm<{ toPosition: number; reason: string }>()
  const phone = usePhone()

  const step = mySignStep(a)
  if (!step) return null
  const isLast = step.closes
  const earlierSteps = returnTargets(a, step)
  const labelAt = (position: number | null) => stepLabelAt(a.assessment_step, position) ?? ''

  const writeFailure = (error: unknown) =>
    error instanceof WriteError && error.reason === 'forbidden' ? t('errors.forbidden') : errorText(error)

  const sendApprove = async (comment: string) => {
    try {
      const result = await approve.mutateAsync({ stepPosition: step.position, comment })
      if (!result.ok) {
        if (result.error === 'incomplete') {
          setApproving(false)
          onIncomplete?.(result.violations)
        }
        void notify.error(t(`errors.${result.error}`))
        return
      }
      setApproving(false)
      void notify.success(
        result.closed ? t('closed') : t(advanceMessageKey('approved', a, result.current_step_position), { name: labelAt(result.current_step_position) }),
      )
    } catch (error) {
      void notify.error(writeFailure(error))
    }
  }
  const onApprove = () => sendApprove(comment)

  const sendReturn = async (values: { toPosition: number; reason: string }) => {
    try {
      const result = await returnToStep.mutateAsync({ stepPosition: step.position, ...values })
      if (!result.ok) {
        void notify.error(t(`errors.${result.error}`))
        return
      }
      setReturning(false)
      void notify.success(t('returned', { name: labelAt(values.toPosition), voided: result.voided }))
    } catch (error) {
      void notify.error(writeFailure(error))
    }
  }
  const onReturn = async () => {
    let values: { toPosition: number; reason: string }
    try {
      values = await returnForm.validateFields()
    } catch {
      return // the form already shows which field is missing
    }
    await sendReturn(values)
  }
  const save = async () => {
    if (!onSave) return
    setSaving(true)
    try {
      await onSave()
    } finally {
      setSaving(false)
    }
  }

  // Someone also answering here keeps the panel as it was: their own bar is already at the bottom of the screen.
  if (phone && myAnswerStep(a) === null) {
    return (
      <SignPhonePanel
        assessment={a}
        step={step}
        targets={earlierSteps}
        unsaved={unsaved}
        saving={saving}
        onSave={onSave && save}
        revising={revising}
        onRevisingChange={onRevisingChange}
        approving={approving}
        onApprovingChange={setApproving}
        approvePending={approve.isPending}
        onApprove={sendApprove}
        returning={returning}
        onReturningChange={setReturning}
        returnPending={returnToStep.isPending}
        onReturn={sendReturn}
      />
    )
  }

  return (
    <>
      <Affix offsetBottom={0}>
        <Card size="small" data-testid="signoff-panel">
          <Flex gap={8} align="center" justify="space-between" wrap>
            <Typography.Text>
              {step.revisable_unit_name
                ? t('panelNoteRevise', { name: stepLabel(step), unit: tContent(step.revisable_unit_name) })
                : t('panelNote', { name: stepLabel(step) })}
            </Typography.Text>
            <Flex gap={8} align="center" wrap>
              {unsaved && (
                <Typography.Text type="warning" data-testid="signoff-unsaved">
                  {t('unsavedAnswers')}
                </Typography.Text>
              )}
              {onSave && (
                <Button
                  disabled={!unsaved}
                  loading={saving}
                  onClick={save}
                  data-testid="save-answers"
                >
                  {t('save')}
                </Button>
              )}
              <Button danger disabled={unsaved || earlierSteps.length === 0} onClick={() => setReturning(true)} data-testid="open-return">
                {t('return')}
              </Button>
              <Button
                type="primary"
                disabled={unsaved}
                onClick={() => {
                  setComment('')
                  setApproving(true)
                }}
                data-testid="open-approve"
              >
                {t('approve')}
              </Button>
            </Flex>
          </Flex>
        </Card>
      </Affix>

      <Modal
        open={approving}
        title={t('approveTitle', { name: stepLabel(step) })}
        okText={t('approve')}
        onOk={onApprove}
        confirmLoading={approve.isPending}
        onCancel={() => setApproving(false)}
        destroyOnHidden
        okButtonProps={{ 'data-testid': 'confirm-approve' }}
      >
        <Flex vertical gap={12}>
          {isLast && <Alert type="warning" showIcon title={t('approveLastNote')} data-testid="approve-last-note" />}
          <Input.TextArea
            autoSize={{ minRows: 3 }}
            placeholder={t('comment')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            data-testid="approve-comment"
          />
        </Flex>
      </Modal>

      <Modal
        open={returning}
        title={t('returnTitle')}
        okText={t('return')}
        okButtonProps={{ danger: true, 'data-testid': 'confirm-return' }}
        onOk={onReturn}
        confirmLoading={returnToStep.isPending}
        onCancel={() => setReturning(false)}
        destroyOnHidden
      >
        <Flex vertical gap={12}>
          <Alert type="info" showIcon title={t('returnNote')} />
          <Form form={returnForm} layout="vertical" preserve={false}>
            <Form.Item name="toPosition" label={t('returnTo')} rules={[{ required: true, message: t('returnToRequired') }]}>
              <Select
                options={earlierSteps.map((s) => ({ value: s.position, label: stepLabel(s) }))}
                data-testid="return-target"
              />
            </Form.Item>
            <Form.Item
              name="reason"
              label={t('reason')}
              rules={[{ required: true, whitespace: true, message: t('reasonRequired') }]}
            >
              <Input.TextArea autoSize={{ minRows: 3 }} data-testid="return-reason" />
            </Form.Item>
          </Form>
        </Flex>
      </Modal>
    </>
  )
}
