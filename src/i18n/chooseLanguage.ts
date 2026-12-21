/** Interface languages shipped so far (簡中 later); 越南文 and 泰文 cover the pages 越南廠 and 泰國廠 people use, the rest fall back to 繁中. */
export const SUPPORTED_LANGUAGES = ['zh-TW', 'en', 'vi', 'th'] as const
export type Language = (typeof SUPPORTED_LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = 'zh-TW'
/** Each language's own name, the same whatever language the page is in. */
export const LANGUAGE_LABELS: Record<Language, string> = { 'zh-TW': '繁中', en: 'English', vi: 'Tiếng Việt', th: 'ไทย' }

/**
 * 廠區 code prefix → language, used only when the user has not chosen one.
 * Which OMS plant codes map to 簡中 is not decided yet. mailer/compose.ts (PLANT_TRANSLATION) keeps the same VN/TH/LT list for bilingual mail.
 */
const FACTORY_LANGUAGE: Record<string, string> = {
  VN: 'vi',
  TH: 'th',
  // 陸合（泰國）
  LT: 'th',
}

function isSupported(value: string | null | undefined): value is Language {
  return !!value && (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

/** The language a 廠區's people read by default (越南文 for VN, 泰文 for TH and LT); null for those that read 繁中. */
export function plantLanguage(factoryCode: string | null | undefined): Language | null {
  const prefix = factoryCode?.split('-')[0]?.toUpperCase() ?? ''
  const inferred = FACTORY_LANGUAGE[prefix]
  return isSupported(inferred) ? inferred : null
}

/** Q19 order: the user's stored choice → inferred from 廠區 → 繁中. */
export function chooseLanguage(input: { stored: string | null; factoryCode: string | null }): Language {
  if (isSupported(input.stored)) return input.stored
  return plantLanguage(input.factoryCode) ?? DEFAULT_LANGUAGE
}
