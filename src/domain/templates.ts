// 呈現用純函式 the pages share (技術選型 §5): the 組成要素, list ordering, write-error wording and the typed confirmation.
// What only the 題庫管理 pages used went with them (Q165).
import type { TFunction } from 'i18next'
import type { TemplateComponent } from '../api/templates'
import { errorText } from './errors'

/** The five 組成要素 in the order of 處理準則第 6 條 (#62). */
export const COMPONENTS: readonly TemplateComponent[] = [
  'control_environment',
  'risk_assessment',
  'control_activities',
  'information_communication',
  'monitoring',
]

/** A 組成要素 as the screens name it: the key under templates.components and in `?component=`; 未分類 included. */
export type ComponentKey = TemplateComponent | 'unclassified'

/** The key under templates.components / templates.componentHeadings; null is 未分類. */
export function componentKey(component: TemplateComponent | null): ComponentKey {
  return component ?? 'unclassified'
}

/**
 * Drag-and-drop result: `moved` takes the place of `target` and everything in between shifts by one,
 * so dropping onto a later row puts it after that row and onto an earlier row puts it before.
 */
export function moveId(ids: readonly string[], moved: string, target: string): string[] {
  const to = ids.indexOf(target)
  if (moved === target || to < 0 || !ids.includes(moved)) return [...ids]
  const rest = ids.filter((id) => id !== moved)
  rest.splice(to, 0, moved)
  return rest
}

/** Rows put into `ids` order with positions renumbered 1..n, for showing a reorder before the database confirms it. */
export function applyOrder<T extends { id: string; position: number }>(rows: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.flatMap((id, i) => {
    const row = byId.get(id)
    return row ? [{ ...row, position: i + 1 }] : []
  })
}

/**
 * Postgres error codes a write (自評單位, 簽核流程, 自評範本) can come back with, mapped to the message keys under templates.errors.
 * The keys name the common namespace so a page translating with its own namespace (flows, launch…) still finds them.
 */
const ERROR_KEYS: Record<string, string> = {
  '23505': 'common:templates.errors.duplicate',
  '23503': 'common:templates.errors.inUse',
  '23514': 'common:templates.errors.unitRule',
  '42501': 'common:templates.errors.forbidden',
  '22023': 'common:templates.errors.stale',
}

/** What to tell the 稽核管理者 when a write fails; `overrides` gives a more specific key per code. */
export function writeErrorMessage(t: TFunction, error: unknown, overrides: Record<string, string> = {}): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  const key = overrides[code] ?? ERROR_KEYS[code]
  if (key) return t(key)
  return t('common:templates.errors.generic', { message: errorText(error) })
}

/**
 * Deleting (a 簽核流程, a 範本版本) asks for a typed phrase such as 「刪除 02」 first. Runs of spaces
 * (half- or full-width) count as one, surrounding spaces do not count, and neither does letter case
 * (「Delete 02」 matches the English 「delete 02」).
 */
export function confirmPhraseMatches(typed: string, phrase: string): boolean {
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  return normalize(typed) === normalize(phrase)
}
