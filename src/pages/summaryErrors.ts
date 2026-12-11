import type { TFunction } from 'i18next'
import { errorText } from '../domain/errors'

const KNOWN = new Set(['not_all_closed', 'no_chair', 'chair_not_listed', 'already_issued', 'comment_required', 'plants_not_issued', 'conclusion_required', 'exceptions_required', 'statement_required'])

/**
 * How the 自評彙整 pages word a refusal of the database's summary_* functions: by the hint it sends for a rule
 * (還有自評表沒結案, 已經發出…), 42501 for 沒有權限或狀態已變, anything else with its message.
 */
export function summaryErrorText(t: TFunction<'summary'>, error: unknown): string {
  const { hint, code } = (error ?? {}) as { hint?: string; code?: string }
  if (hint && KNOWN.has(hint)) return t(`errors.${hint}` as 'errors.no_chair')
  if (code === '42501') return t('errors.forbidden')
  return t('errors.other', { error: errorText(error) })
}
