// 呈現用純函式 (技術選型 §5): errors as text for the pages.
import i18n from 'i18next'

const HAS_CHINESE = /[㐀-䶿一-鿿]/

/**
 * An error as one line for the page: a thrown Error, a PostgREST error (a plain object with
 * `message`, which `String()` turns into 「[object Object]」) or anything else. The database words its refusals in 中文: on a
 * page in another language they read as one general sentence with their code (shownMessage).
 */
export function errorText(error: unknown): string {
  const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown }
  return shownMessage(typeof message === 'string' ? message : String(error), typeof code === 'string' ? code : undefined)
}

/** A system message as the page shows it: a 中文 one on a page in another language is replaced by a general sentence. */
export function shownMessage(message: string, code?: string): string {
  if (!i18n.language || i18n.language === 'zh-TW' || !HAS_CHINESE.test(message)) return message
  return `${i18n.t('common:systemRefused')}${code ? ` (${code})` : ''}`
}
