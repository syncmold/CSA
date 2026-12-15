import { Button, Result } from 'antd'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useRouteError } from 'react-router'
import { reportError } from '../usage/tracker'

/**
 * What a page that threw while rendering leaves on screen, instead of the router's own stack trace: a line saying so and
 * a way to load it again. React keeps such an error from the window's handlers, so it goes to the 使用紀錄 from here
 * (Q163).
 */
export function RouteCrash() {
  const { t } = useTranslation()
  const error = useRouteError()
  useEffect(() => reportError('crash', error), [error])
  return (
    <Result
      status="error"
      title={t('app.crashed')}
      subTitle={t('app.crashedHint')}
      extra={<Button type="primary" onClick={() => window.location.reload()} data-testid="crash-reload">{t('app.reload')}</Button>}
      data-testid="route-crash"
    />
  )
}
