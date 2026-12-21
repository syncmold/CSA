import type { Language } from './chooseLanguage'

/**
 * 資料的譯文：自評範本的名稱與控制要點、自評單位、關卡與組成要素的名稱。控制要點在發起時凍結成中文文字（Q125），
 * 所以譯文以中文原文為鍵；原文改了就找不到譯文，畫面照舊顯示中文，不會顯示過時的譯文。
 * 只有介面語言有譯文檔的語言才載入（越南文 ≈ 200 KB，切到那個語言時才下載）。
 */
export type ContentDictionary = Readonly<Record<string, string>>

const LOADERS: Partial<Record<Language, () => Promise<ContentDictionary>>> = {
  vi: async () => (await import('../locales/vi/content.json')).default,
  th: async () => (await import('../locales/th/content.json')).default,
}

export function hasContentTranslation(language: string): boolean {
  return language in LOADERS
}

export function loadContentDictionary(language: string): Promise<ContentDictionary> {
  const load = LOADERS[language as Language]
  return load ? load() : Promise.resolve({})
}

/** 關卡名稱「自行檢查人員－財會單位」是「角色－自評單位」兩段，各自有譯文。 */
const STEP_NAME_SEPARATOR = '－'

/** The text in the dictionary's language; the 中文 itself when there is none. */
export function translateContent(text: string, dictionary: ContentDictionary | undefined): string {
  if (!dictionary || !text) return text
  const key = text.trim()
  const whole = dictionary[key]
  if (whole) return whole
  if (!key.includes(STEP_NAME_SEPARATOR)) return text
  const parts = key.split(STEP_NAME_SEPARATOR)
  return parts.some((part) => dictionary[part.trim()])
    ? parts.map((part) => dictionary[part.trim()] ?? part).join(' – ')
    : text
}
