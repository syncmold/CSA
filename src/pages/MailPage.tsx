import { Alert, Card, Flex, Modal, Skeleton, Switch, Typography } from 'antd'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { ADMIN_EMP_ID } from '../../exchange/adminAccount'
import type { MailSwitch } from '../api/mailSwitch'
import { AppShell } from '../components/AppShell'
import { PageHeader } from '../components/PageHeader'
import { useWriteToast } from '../components/useWriteToast'
import { personLabel, switchesMail } from '../domain/access'
import { errorText } from '../domain/errors'
import { useMailSwitch, useSetMailSwitch } from '../hooks/useMailSwitch'
import { useMyAuditRole } from '../hooks/useMyAuditRole'
import { INK, palette, textSize } from '../theme'

/**
 * Email 通知 (Q173): one switch that stops every automatic notification mail, for a 系統維護員. Turning it off asks
 * first; what would have gone out meanwhile is not sent later. Where the mails go (the 寄信模式) is a deployment
 * setting, not here. Not hidden behind a front-end check: anyone else sees that it is not theirs, and the database
 * refuses them.
 */
export function MailPage() {
  const { t } = useTranslation('mail')
  const role = useMyAuditRole()
  const state = useMailSwitch()
  const error = role.error ?? state.error
  const notMine = role.isSuccess && !switchesMail(role.data)
  return (
    <AppShell>
      <PageHeader title={t('nav')} />
      {error ? (
        <Alert type="error" showIcon title={errorText(error)} />
      ) : notMine ? (
        <Alert type="info" showIcon title={t('maintainerOnly')} data-testid="mail-not-mine" />
      ) : (
        <Card style={{ maxWidth: 760 }}>{state.data ? <SwitchRow state={state.data} refreshing={state.isFetching} /> : <Skeleton active title={false} />}</Card>
      )}
    </AppShell>
  )
}

function SwitchRow({ state, refreshing }: { state: MailSwitch; refreshing: boolean }) {
  const { t } = useTranslation(['mail', 'access'])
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
  const who = state.changed_by_emp_id === ADMIN_EMP_ID
    ? t('access:byAdminAccount')
    : personLabel(state.changed_by_emp_id ?? '', state.changed_by_name)
  return (
    <>
      {holder}
      {modalHolder}
      <Flex justify="space-between" align="center" gap={24}>
        <div style={{ minWidth: 0 }}>
          <Typography.Title level={3} style={{ margin: 0, fontSize: textSize(15), fontWeight: 600 }}>{t('switch')}</Typography.Title>
          <div style={{ marginTop: 4, color: palette.textSecondary, fontSize: textSize(13) }} data-testid="mail-switch-says">
            {state.enabled ? t('onSays') : t('offSays')}
          </div>
        </div>
        <Flex align="center" gap={10} style={{ flex: 'none' }}>
          <span style={{ color: state.enabled ? undefined : INK.orange.color }}>{state.enabled ? t('on') : t('off')}</span>
          <Switch checked={state.enabled} loading={set.isPending || refreshing} onChange={onChange} aria-label={t('switch')} data-testid="mail-switch" />
        </Flex>
      </Flex>
      {state.changed_at && (
        <div
          style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${palette.rowLine}`, color: palette.textTertiary, fontSize: textSize(12) }}
          data-testid="mail-switch-changed"
        >
          {t('changed', { at: dayjs(state.changed_at).format('YYYY-MM-DD HH:mm'), who })}
        </div>
      )}
    </>
  )
}
