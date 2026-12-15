import { createBrowserRouter, Navigate, Outlet } from 'react-router'
import { useAuth } from './auth/AuthContext'
import { AccessPage } from './pages/AccessPage'
import { AssessmentPage } from './pages/AssessmentPage'
import { HomePage } from './pages/HomePage'
import { LaunchPage } from './pages/LaunchPage'
import { LoginPage } from './pages/LoginPage'
import { MonitorPage } from './pages/MonitorPage'
import { RecordsPage } from './pages/RecordsPage'
import { RouteToSignoffSettings, ToSignoffSettings } from './pages/OldSignoffPages'
import { SignoffSettingsPage } from './pages/SignoffSettingsPage'
import { SummaryDetailPage } from './pages/SummaryDetailPage'
import { SummaryPage } from './pages/SummaryPage'
import { TemplateMgmtPage } from './pages/TemplateMgmtPage'
import { TemplateVersionPage } from './pages/TemplateVersionPage'
import { TrackingPage } from './pages/TrackingPage'
import { RouteCrash } from './components/RouteCrash'
import { useUsageBeacon } from './usage/useUsageBeacon'

const REDIRECT = { redirect: true }

/** Front-end gate only; the real permission check is RLS in the database (ADR-0001). */
function RequireSession() {
  const { session } = useAuth()
  useUsageBeacon(session !== null)
  return session ? <Outlet /> : <Navigate to="/login" replace />
}

/** The path the site is served from (VITE_BASE, e.g. /csa/ on GitHub Pages); routes stay relative to it. */
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteCrash /> },
  {
    element: <RequireSession />,
    // A page that throws while rendering says so and is kept in the 使用紀錄 (Q163).
    errorElement: <RouteCrash />,
    children: [
      { path: '/', element: <HomePage /> },
      // 簽核人頁面，不在 /admin/ 下 (Q80)。不在流程裡的人打網址進來，RLS 回空，頁面顯示找不到。
      { path: '/assessments/:id', element: <AssessmentPage /> },
      // 自評表紀錄 (#164)：每個人都有，看得到哪些照自評表的讀取規則（view assessment_record），不另寫規則。
      { path: '/records', element: <RecordsPage /> },
      // 自評範本管理 (Q158; Q165 起取代題庫管理)：不在前端擋角色，沒有權限的人打網址進來，資料庫回空清單；讀寫都由資料庫決定（tpl_*，ADR-0001）。
      { path: '/admin/template-mgmt', element: <TemplateMgmtPage /> },
      { path: '/admin/template-mgmt/:id', element: <TemplateVersionPage /> },
      // 題庫管理與它的自評單位清單已停用 (Q165)：舊網址（連結、書籤）到自評範本管理；自評單位清單在「自評單位」分頁。
      { path: '/admin/templates/*', handle: REDIRECT, element: <Navigate to="/admin/template-mgmt" replace /> },
      { path: '/admin/assessing-units', handle: REDIRECT, element: <Navigate to="/admin/template-mgmt?tab=units" replace /> },
      // 簽核流程管理 and 指派簽核人 are 簽核設定 since Q164: their addresses (links, bookmarks) land there, on the same plant
      // and 年度, a route on its plant and 自評範本.
      { path: '/admin/flows', handle: REDIRECT, element: <ToSignoffSettings /> },
      { path: '/admin/flows/:id', handle: REDIRECT, element: <RouteToSignoffSettings /> },
      { path: '/admin/flows/:id/edit', handle: REDIRECT, element: <RouteToSignoffSettings /> },
      // 年度發起 (#12)：同上，不在前端擋角色；組合清單由資料庫決定，非稽核管理者拿到空清單。
      { path: '/admin/launch', element: <LaunchPage /> },
      { path: '/admin/assignment', handle: REDIRECT, element: <ToSignoffSettings /> },
      // 簽核設定 (Q159, Q164)：簽核流程與指派簽核人；選單只給看得到流程的人與廠區管理員，其他人打網址看到說明，資料照舊由資料庫決定。
      { path: '/admin/signoff-settings', element: <SignoffSettingsPage /> },
      // 自評彙整 (Q174)：清單只給稽核主管與系統維護員（其他人拿到空清單）；一份彙整的頁面董事長也進得來，看得到哪些由資料庫決定。
      { path: '/admin/summary', element: <SummaryPage /> },
      { path: '/admin/summary/:year/:plant', element: <SummaryDetailPage /> },
      // 追蹤總覽 (#14)：同上，不在前端擋角色；view tracking_assessment 回給稽核管理者與有檢視廠區的人（#58、Q153），其他人看到空頁。
      { path: '/admin/tracking', element: <TrackingPage /> },
      // 權限管理 (#58)：同上，不在前端擋角色；名單與異動紀錄只有稽核管理者讀得到，維護函式也只給稽核管理者。
      { path: '/admin/access', element: <AccessPage /> },
      // Email 通知 (Q173)：自動寄信的開關，只有系統維護員讀得到、改得了，由資料庫決定。
      { path: '/admin/monitor', element: <MonitorPage /> },
      // Email 通知 was a page of its own until Q178; its links open the tab.
      { path: '/admin/mail', handle: REDIRECT, element: <Navigate to="/admin/monitor?tab=mail" replace /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
], { basename })
