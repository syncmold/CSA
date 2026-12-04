// 簽核設定 (簽核流程管理 and 指派簽核人 on one page, Q159; the only one since Q164): what the page works out from the routes and
// 題庫 it reads. Whether a route may go out is the database's 發起檢查 (launch_check); this only sorts its answer into the
// page's three states.
import type { LaunchCheck, RouteSummary } from '../api/approvalRoutes'
import type { TemplateComponent, TemplateSummary } from '../api/templates'
import { appliesTo } from './plantChoice'
import { COMPONENTS } from './templates'
import { compareTemplateCode } from './tracking'

/**
 * 簽核設定 on one plant (Q164: where 簽核流程管理 and 指派簽核人 led): on 下次發出 unless `year` names an issued 年度, and on
 * one 題庫's route when `template` (its id) is given. What 自評表發起, 題庫管理, the 我的待辦 reminders and the old
 * addresses link to.
 */
export function signoffPath(factoryCode: string, { year = 'next', template }: { year?: number | 'next'; template?: string } = {}): string {
  const params = new URLSearchParams({ plant: factoryCode })
  if (year !== 'next') params.set('year', String(year))
  if (template) params.set('template', template)
  return `${SIGNOFF_SETTINGS}?${params}`
}

/** 簽核設定's address, without a plant. */
export const SIGNOFF_SETTINGS = '/admin/signoff-settings'

/**
 * A 題庫's state on one plant: 已就緒 (the 發起檢查 passes), 待指派 (only 關卡 without a 簽核人 hold it back) or 流程異常
 * (no route yet, or the route itself has something to fix).
 */
export type SettingsState = { kind: 'ready' } | { kind: 'assign'; missing: number } | { kind: 'broken'; noRoute: boolean }

/**
 * Where a route's own problems are (the 發起檢查's fields, sorted once here): in its 廠區端分流, in the 關卡 after the
 * 匯流, or in the 題庫 (control points still on 待指定單位, fixed in 題庫管理). Who is on the 關卡 is not among them.
 */
export function routeProblemPlaces(check: LaunchCheck): { branches: boolean; merged: boolean; template: boolean } {
  return {
    branches: check.no_steps || check.missing_units.length > 0 || check.unused_units.length > 0 || check.branch_first_step_not_editable.length > 0,
    merged: check.no_merge_steps || check.missing_links.length > 0 || check.audit_chief_not_last,
    template: check.pending_unit_points > 0,
  }
}

/** Whether the route itself, not who is on it, keeps it from passing the 發起檢查. */
export function routeBroken(check: LaunchCheck): boolean {
  const places = routeProblemPlaces(check)
  return places.branches || places.merged || places.template
}

export function settingsState(route: Pick<RouteSummary, 'launch_check'> | undefined): SettingsState {
  if (!route) return { kind: 'broken', noRoute: true }
  const check = route.launch_check
  if (routeBroken(check)) return { kind: 'broken', noRoute: false }
  if (check.unassigned_steps.length) return { kind: 'assign', missing: check.unassigned_steps.length }
  // The database's own verdict has the last word: a reason this page does not know of yet is still 流程異常.
  return check.ready ? { kind: 'ready' } : { kind: 'broken', noRoute: false }
}

/** A 題庫 on the page's list: the template and its route on the chosen plant, if there is one. */
export interface SettingsRow {
  template: TemplateSummary
  route: RouteSummary | undefined
  state: SettingsState
}

/**
 * The plant's list: every 啟用 題庫 that applies to it (what a launch there would issue), with or without a route yet,
 * in paper order (01.1 before 02, 要素類 A–D last).
 */
export function settingsRows(templates: readonly TemplateSummary[], routes: readonly RouteSummary[], plant: { id: string; factory_code: string }): SettingsRow[] {
  const routeOf = new Map(routes.filter((r) => r.plant.id === plant.id).map((r) => [r.template.id, r]))
  return templates
    .filter((tpl) => tpl.status === 'active' && appliesTo(tpl, plant.factory_code))
    .sort((a, b) => compareTemplateCode(a.code, b.code))
    .map((template) => {
      const route = routeOf.get(template.id)
      return { template, route, state: settingsState(route) }
    })
}

export type StateKind = SettingsState['kind']

/** How many rows are in each state, for the legend and each group's heading. */
export function countStates(rows: readonly { state: SettingsState }[]): Record<StateKind, number> {
  const counts: Record<StateKind, number> = { ready: 0, assign: 0, broken: 0 }
  for (const row of rows) counts[row.state.kind]++
  return counts
}

/** The groups that have rows, in the 準則's order of the 組成要素, then 未分類. */
export function settingsGroups(rows: readonly SettingsRow[]): { component: TemplateComponent | null; rows: SettingsRow[] }[] {
  const groups = [...COMPONENTS, null].map((component) => ({ component, rows: rows.filter((r) => r.template.component === component) }))
  return groups.filter((g) => g.rows.length > 0)
}
