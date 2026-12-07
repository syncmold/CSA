import { Spin } from 'antd'
import { Navigate, useLocation, useParams } from 'react-router'
import { AppShell } from '../components/AppShell'
import { SIGNOFF_SETTINGS, signoffPath } from '../domain/signoffSettings'
import { useRoutePlace } from '../hooks/useApprovalRoutes'

/**
 * /admin/flows and /admin/assignment, the pages 簽核設定 replaced (Q164): a link or bookmark lands on 簽核設定 with the same
 * `?plant=` and `?year=`.
 */
export function ToSignoffSettings() {
  const { search } = useLocation()
  return <Navigate to={`${SIGNOFF_SETTINGS}${search}`} replace />
}

/**
 * /admin/flows/:id (and /edit): that route's plant and 自評範本 on 簽核設定. A route of the retired 題庫 (Q165: no longer
 * listed) leads to its plant; a route one cannot read leads to the page itself.
 */
export function RouteToSignoffSettings() {
  const { id = '' } = useParams<{ id: string }>()
  const route = useRoutePlace(id)
  if (route.isPending) {
    return (
      <AppShell>
        <Spin />
      </AppShell>
    )
  }
  const found = route.data
  return <Navigate to={found ? signoffPath(found.factoryCode, { template: found.templateId ?? undefined }) : SIGNOFF_SETTINGS} replace />
}
