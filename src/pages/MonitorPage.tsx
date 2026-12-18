import { Alert, Button, Card, Flex, Skeleton, Spin, Tabs } from 'antd'
import dayjs from 'dayjs'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AppShell } from '../components/AppShell'
import { PageHeader } from '../components/PageHeader'
import { PhoneTabs } from '../components/phone/kit'
import { MonitorMailPhone } from '../components/phone/MonitorMailPhone'
import { MonitorUsagePhone, type UsageSheet } from '../components/phone/MonitorUsagePhone'
import { switchesMail } from '../domain/access'
import { errorText } from '../domain/errors'
import { flagIsUrgent, mailAlert, mailFlagText, mailNavFlag, type MailLogTab } from '../domain/mail'
import { monitorAlert, monitorTabOf, usageAlert, type MonitorTab, type UsageAlert } from '../domain/monitor'
import { useMailHealth } from '../hooks/useMailMonitor'
import { useMailSwitch } from '../hooks/useMailSwitch'
import { usePhone } from '../hooks/useMediaQuery'
import { useMyAuditRole } from '../hooks/useMyAuditRole'
import { useUrlParam } from '../hooks/useUrlParam'
import { useUsageAlerts, useUsageOverview } from '../hooks/useUsage'
import { INK, palette, textSize, type Ink } from '../theme'
import { MailAlertBar, MailPanel } from '../components/monitor/MailPanel'
import { UsagePanel } from '../components/monitor/UsagePanel'

/**
 * 系統監控 (Q178), for a 系統維護員: one place to see how CSA is doing, in two tabs: 使用紀錄 (Q163: traffic, errors,
 * suspicious activity, sign-ins) and Email 通知 (Q173, Q176: the switch, the mailer, the 寄送紀錄). One alert above the
 * tabs says the most serious thing of both; each tab's name carries its own state, so nothing is missed on the other
 * one. Not hidden behind a front-end check: anyone else sees that it is not theirs, and the database gives them nothing.
 * On a phone (mockups 24 and 25) the tabs sit under the top bar, which says how fresh the numbers are, and each tab is
 * cards and rows: MonitorUsagePhone, MonitorMailPhone.
 */
export function MonitorPage() {
  const { t } = useTranslation(['monitor', 'mail'])
  const role = useMyAuditRole()
  const mine = switchesMail(role.data)
  const [param, setParam] = useUrlParam('tab')
  const tab = monitorTabOf(param)
  const setTab = (next: MonitorTab) => setParam(next === 'usage' ? null : next)
  const [logTab, setLogTab] = useState<MailLogTab>('all')
  const phone = usePhone()
  /** The phone's 使用紀錄 keeps its lists in sheets; the warning's 查看 opens the one it is about. */
  const [usageSheet, setUsageSheet] = useState<UsageSheet>(null)

  const state = useMailSwitch()
  const health = useMailHealth()
  const alerts = useUsageAlerts()
  const usage = useUsageOverview()

  const alert = monitorAlert(mailAlert(health.data), alerts.data)
  const mailFlag = mailNavFlag(health.data, state.data?.enabled)
  const usageFlag = usageAlert(alerts.data)

  const pending = <Card><Skeleton active title={false} /></Card>
  const failed = (error: unknown) => <Alert type="error" showIcon title={errorText(error)} />
  const mailError = state.error ?? health.error
  const showFailed = () => {
    setTab('mail')
    setLogTab('failed')
  }
  const usageFlagTag = usageFlag && <TabFlag ink="red" testId="monitor-tab-usage-flag">{t(`tabFlag.${usageFlag.kind}`, { count: usageFlag.count })}</TabFlag>
  const mailFlagTag = mailFlag && (
    <TabFlag ink={flagIsUrgent(mailFlag) ? 'red' : mailFlag.kind === 'off' ? 'grey' : 'orange'} testId="monitor-tab-mail-flag">{mailFlagText(t, mailFlag)}</TabFlag>
  )

  if (phone) {
    const loading = <Spin style={{ alignSelf: 'center', margin: 24 }} />
    return (
      <AppShell
        phoneBar={{
          title: t('nav'),
          subtitle: usage.data && (
            <>
              <span data-testid="usage-updated">{t('updated', { at: dayjs(usage.data.now).format('HH:mm') })}</span>
              {`・${t('keep')}`}
            </>
          ),
        }}
      >
        {role.error ? (
          failed(role.error)
        ) : role.isSuccess && !mine ? (
          <Alert type="info" showIcon title={t('maintainerOnly')} data-testid="monitor-not-mine" />
        ) : (
          <>
            <PhoneTabs<MonitorTab>
              label={t('nav')}
              value={tab}
              onChange={setTab}
              items={[
                { key: 'usage', testId: 'monitor-tab-usage', label: <>{t('tabs.usage')}{usageFlagTag}</> },
                { key: 'mail', testId: 'monitor-tab-mail', label: <>{t('tabs.mail')}{mailFlagTag}</> },
              ]}
            />
            {alert?.source === 'mail' && <MailAlertBar alert={alert.alert} onShowFailed={showFailed} />}
            {alert?.source === 'usage' && (
              <UsageAlertBar
                alert={alert.alert}
                onShow={() => {
                  setTab('usage')
                  setUsageSheet(alert.alert.kind === 'surge' ? 'errors' : 'suspicious')
                }}
              />
            )}
            {tab === 'usage' ? (
              usage.error ? failed(usage.error) : usage.data ? <MonitorUsagePhone data={usage.data} sheet={usageSheet} onSheet={setUsageSheet} /> : loading
            ) : mailError ? (
              failed(mailError)
            ) : state.data && health.data ? (
              <MonitorMailPhone state={state.data} refreshing={state.isFetching} health={health.data} tab={logTab} onTab={setLogTab} />
            ) : (
              loading
            )}
          </>
        )}
      </AppShell>
    )
  }

  return (
    <AppShell>
      <PageHeader title={t('nav')} />
      {role.error ? (
        failed(role.error)
      ) : role.isSuccess && !mine ? (
        <Alert type="info" showIcon title={t('maintainerOnly')} data-testid="monitor-not-mine" />
      ) : (
        <Flex vertical gap={12} style={{ marginTop: 12 }}>
          {alert?.source === 'mail' && <MailAlertBar alert={alert.alert} onShowFailed={showFailed} />}
          {alert?.source === 'usage' && <UsageAlertBar alert={alert.alert} onShow={() => setTab('usage')} />}
          <Tabs
            activeKey={tab}
            onChange={(key) => setTab(monitorTabOf(key))}
            destroyOnHidden
            items={[
              {
                key: 'usage',
                label: (
                  <TabName name={t('tabs.usage')} testId="monitor-tab-usage">
                    {usageFlagTag}
                  </TabName>
                ),
                children: usage.error ? failed(usage.error) : usage.data ? <UsagePanel data={usage.data} /> : pending,
              },
              {
                key: 'mail',
                label: (
                  <TabName name={t('tabs.mail')} testId="monitor-tab-mail">
                    {mailFlagTag}
                  </TabName>
                ),
                children: mailError ? failed(mailError) : state.data && health.data ? (
                  <MailPanel state={state.data} refreshing={state.isFetching} health={health.data} tab={logTab} onTab={setLogTab} />
                ) : pending,
              },
            ]}
          />
        </Flex>
      )}
    </AppShell>
  )
}

function TabName({ name, children, testId }: { name: string; children?: ReactNode; testId: string }) {
  return (
    <Flex align="center" gap={8} data-testid={testId}>
      {name}
      {children}
    </Flex>
  )
}

/** A tab's own state beside its name, so what is wrong on the other tab shows from this one. */
function TabFlag({ ink, children, testId }: { ink: Ink; children: ReactNode; testId: string }) {
  const { color, background, border } = INK[ink]
  return (
    <span data-testid={testId} style={{ padding: '0 6px', lineHeight: '18px', borderRadius: palette.radius, border: `1px solid ${border}`, color, background, fontSize: textSize(11), fontWeight: 400 }}>
      {children}
    </span>
  )
}

/** The 使用紀錄's warning, in the mails' shape: what is wrong in bold, then what to do. */
function UsageAlertBar({ alert, onShow }: { alert: UsageAlert; onShow: () => void }) {
  const { t } = useTranslation('monitor')
  const ink = INK.red
  return (
    <Flex
      role="alert"
      align="center"
      gap={12}
      wrap
      data-testid="usage-alert"
      data-kind={alert.kind}
      style={{ padding: '9px 16px', minHeight: 52, borderRadius: palette.radiusLG, border: `1px solid ${ink.border}`, background: ink.background }}
    >
      <span style={{ flex: '1 1 260px', minWidth: 0 }}>
        <b style={{ fontWeight: 600, color: ink.color }}>{t(`alert.${alert.kind}`, { count: alert.count })}</b>
        {t(`alert.${alert.kind}Do`)}
      </span>
      <Button onClick={onShow} data-testid="usage-alert-show">{t('alert.show')}</Button>
    </Flex>
  )
}
