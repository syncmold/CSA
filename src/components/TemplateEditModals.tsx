import { Alert, Flex, Form, Modal } from 'antd'
import type { Rule } from 'antd/es/form'
import type { TFunction } from 'i18next'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { describeWriteError, type DescribeError } from './useWriteToast'

/** A required text field: blank or spaces-only is refused before anything is sent. */
export function requiredText(t: TFunction): Rule[] {
  return [{ required: true, whitespace: true, message: t('templates.required') }]
}

/**
 * A modal with one antd form: OK submits, a failed save shows the database's refusal inside the
 * modal and keeps it open. Callers mount it only while open, so every opening starts fresh.
 * Shared by the 簽核流程 dialogs (#11) and 權限管理.
 */
export function FormModal<V extends object>({
  title,
  initialValues,
  onSave,
  onClose,
  errorOverrides,
  children,
  testId,
  okText,
  footerStart,
}: {
  title: string
  initialValues: Partial<V>
  onSave: (values: V) => Promise<unknown>
  onClose: () => void
  errorOverrides?: DescribeError
  children: ReactNode
  testId: string
  /** Defaults to 儲存. */
  okText?: string
  /** Something at the left end of the footer, across from 取消 and 儲存 (權限管理's 從名單移除, #215). */
  footerStart?: ReactNode
}) {
  const { t } = useTranslation()
  const [form] = Form.useForm<V>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (values: V) => {
    setSaving(true)
    setError(null)
    try {
      await onSave(values)
      onClose()
    } catch (e) {
      setError(describeWriteError(t, e, errorOverrides))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={title}
      okText={okText ?? t('templates.save')}
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={onClose}
      width={640}
      data-testid={testId}
      footer={
        footerStart
          ? (_, { OkBtn, CancelBtn }) => (
              <Flex justify="space-between" align="center" gap={8}>
                {footerStart}
                <Flex gap={8}>
                  <CancelBtn />
                  <OkBtn />
                </Flex>
              </Flex>
            )
          : undefined
      }
    >
      <Form form={form} layout="vertical" initialValues={initialValues} onFinish={submit} requiredMark>
        {children}
      </Form>
      {error && <Alert type="error" showIcon title={error} />}
    </Modal>
  )
}
