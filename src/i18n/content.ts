import type { Language } from './chooseLanguage'

/**
 * 資料的譯文：自評範本的名稱與控制要點、章節、自評單位、關卡、廠區、公司的名稱，版本說明、退回原因與年度備註（Q184、Q185、Q186）。控制要點在發起時凍結成
 * 中文文字（Q125），所以譯文以中文原文為鍵，放在資料庫的 content_translation，稽核者在自評範本管理隨時可改；原文改了就找不到
 * 譯文，畫面照舊顯示中文，不會顯示過時的譯文。
 */
export type ContentDictionary = Readonly<Record<string, string>>

/** The languages whose 資料 has translations: the others show the 中文 as it is. */
export const CONTENT_LANGUAGES = ['vi', 'th'] as const satisfies readonly Language[]
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number]

export function hasContentTranslation(language: string): language is ContentLanguage {
  return (CONTENT_LANGUAGES as readonly string[]).includes(language)
}

/** 關卡名稱「自行檢查人員－財會單位」是「角色－自評單位」兩段，各自有譯文。 */
const STEP_NAME_SEPARATOR = '－'

/** The dictionary key of a 中文 text: the whole text, trimmed. */
export const contentKey = (text: string): string => text.trim()

/** The text in the dictionary's language; the 中文 itself when there is none. */
export function translateContent(text: string, dictionary: ContentDictionary | undefined): string {
  if (!dictionary || !text) return text
  const key = contentKey(text)
  const whole = dictionary[key]
  if (whole) return whole
  if (!key.includes(STEP_NAME_SEPARATOR)) return text
  const parts = key.split(STEP_NAME_SEPARATOR)
  return parts.some((part) => dictionary[part.trim()])
    ? parts.map((part) => dictionary[part.trim()] ?? part).join(' – ')
    : text
}

/**
 * What to save for a field that opened with a stored 中文 text shown in the page's language: that 中文 when the field was
 * left as it was, so a translation is never written back; what was typed otherwise.
 */
export const storedText = (typed: string, stored: string, tContent: (text: string) => string): string => (typed === tContent(stored).trim() ? stored : typed)
