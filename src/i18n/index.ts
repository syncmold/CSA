import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-tw'
import 'dayjs/locale/en'
import 'dayjs/locale/vi'
import 'dayjs/locale/th'
import zhTW from '../locales/zh-TW/common.json'
import en from '../locales/en/common.json'
import zhTWAnswering from '../locales/zh-TW/answering.json'
import enAnswering from '../locales/en/answering.json'
import zhTWSignoff from '../locales/zh-TW/signoff.json'
import enSignoff from '../locales/en/signoff.json'
import zhTWFlows from '../locales/zh-TW/flows.json'
import enFlows from '../locales/en/flows.json'
import zhTWLaunch from '../locales/zh-TW/launch.json'
import enLaunch from '../locales/en/launch.json'
import zhTWPdf from '../locales/zh-TW/pdf.json'
import enPdf from '../locales/en/pdf.json'
import zhTWHome from '../locales/zh-TW/home.json'
import enHome from '../locales/en/home.json'
import zhTWTplmgmt from '../locales/zh-TW/tplmgmt.json'
import enTplmgmt from '../locales/en/tplmgmt.json'
import zhTWTracking from '../locales/zh-TW/tracking.json'
import enTracking from '../locales/en/tracking.json'
import zhTWAccess from '../locales/zh-TW/access.json'
import enAccess from '../locales/en/access.json'
import zhTWAssignment from '../locales/zh-TW/assignment.json'
import enAssignment from '../locales/en/assignment.json'
import zhTWRecords from '../locales/zh-TW/records.json'
import enRecords from '../locales/en/records.json'
import zhTWSignoffSettings from '../locales/zh-TW/signoffSettings.json'
import enSignoffSettings from '../locales/en/signoffSettings.json'
import zhTWSummary from '../locales/zh-TW/summary.json'
import enSummary from '../locales/en/summary.json'
import zhTWMail from '../locales/zh-TW/mail.json'
import enMail from '../locales/en/mail.json'
import zhTWMonitor from '../locales/zh-TW/monitor.json'
import enMonitor from '../locales/en/monitor.json'
// 越南文、泰文：每一頁的每一句都有（使用者 2026-12-22：人員名稱以外不留中文；locales.test.ts 擋漏翻）。
import viCommon from '../locales/vi/common.json'
import viAnswering from '../locales/vi/answering.json'
import viSignoff from '../locales/vi/signoff.json'
import viHome from '../locales/vi/home.json'
import viRecords from '../locales/vi/records.json'
import viTracking from '../locales/vi/tracking.json'
import viPdf from '../locales/vi/pdf.json'
import viAccess from '../locales/vi/access.json'
import viTplmgmt from '../locales/vi/tplmgmt.json'
import viSignoffSettings from '../locales/vi/signoffSettings.json'
import viAssignment from '../locales/vi/assignment.json'
import viFlows from '../locales/vi/flows.json'
import viLaunch from '../locales/vi/launch.json'
import viSummary from '../locales/vi/summary.json'
import viMail from '../locales/vi/mail.json'
import viMonitor from '../locales/vi/monitor.json'
import thCommon from '../locales/th/common.json'
import thAnswering from '../locales/th/answering.json'
import thSignoff from '../locales/th/signoff.json'
import thHome from '../locales/th/home.json'
import thRecords from '../locales/th/records.json'
import thTracking from '../locales/th/tracking.json'
import thPdf from '../locales/th/pdf.json'
import thAccess from '../locales/th/access.json'
import thTplmgmt from '../locales/th/tplmgmt.json'
import thSignoffSettings from '../locales/th/signoffSettings.json'
import thAssignment from '../locales/th/assignment.json'
import thFlows from '../locales/th/flows.json'
import thLaunch from '../locales/th/launch.json'
import thSummary from '../locales/th/summary.json'
import thMail from '../locales/th/mail.json'
import thMonitor from '../locales/th/monitor.json'
import { chooseLanguage, DEFAULT_LANGUAGE, type Language } from './chooseLanguage'

export const LANGUAGE_STORAGE_KEY = 'csa.language'

export function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY)
  } catch {
    return null
  }
}

function persistLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    /* private mode or blocked storage: the choice just does not persist */
  }
}

const DAYJS_LOCALE: Record<Language, string> = { 'zh-TW': 'zh-tw', en: 'en', vi: 'vi', th: 'th' }

function showLanguage(language: Language) {
  void i18n.changeLanguage(language)
  dayjs.locale(DAYJS_LOCALE[language])
  showOnDocument(language)
}

/** The browser tab's title and the page's `lang` follow the language too. */
function showOnDocument(language: Language) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = language === 'zh-TW' ? 'zh-Hant' : language
  document.title = i18n.t('app.tabTitle', { lng: language })
}

/** The user picked a language: it sticks on this browser (Q19). */
export function applyLanguage(language: Language) {
  showLanguage(language)
  persistLanguage(language)
}

/**
 * Once the signed-in employee's 廠區 is known, a user who never picked a language gets the 廠區's (Q19: 越南廠 → 越南文).
 * Not stored, so it follows the 廠區 until the user picks one.
 */
export function applyPlantLanguage(factoryCode: string | null) {
  const language = chooseLanguage({ stored: readStoredLanguage(), factoryCode })
  if (language !== i18n.language) showLanguage(language)
}

void i18n.use(initReactI18next).init({
  resources: {
    'zh-TW': { common: zhTW, answering: zhTWAnswering },
    en: { common: en, answering: enAnswering },
    vi: { common: viCommon, answering: viAnswering },
    th: { common: thCommon, answering: thAnswering },
  },
  lng: chooseLanguage({ stored: readStoredLanguage(), factoryCode: null }),
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS: 'common',
  interpolation: { escapeValue: false },
})
dayjs.locale(DAYJS_LOCALE[i18n.language as Language] ?? 'zh-tw')
showOnDocument(i18n.language as Language)

// 核准、退回與簽核歷程 (#6)
i18n.addResourceBundle('zh-TW', 'signoff', zhTWSignoff)
i18n.addResourceBundle('en', 'signoff', enSignoff)
i18n.addResourceBundle('vi', 'signoff', viSignoff)
i18n.addResourceBundle('th', 'signoff', thSignoff)

// 流程編輯器 (#11) 的介面文字
i18n.addResourceBundle('zh-TW', 'flows', zhTWFlows)
i18n.addResourceBundle('en', 'flows', enFlows)
i18n.addResourceBundle('vi', 'flows', viFlows)
i18n.addResourceBundle('th', 'flows', thFlows)

// 年度發起 (#12) 的介面文字（含導覽列連結）
i18n.addResourceBundle('zh-TW', 'launch', zhTWLaunch)
i18n.addResourceBundle('en', 'launch', enLaunch)
i18n.addResourceBundle('vi', 'launch', viLaunch)
i18n.addResourceBundle('th', 'launch', thLaunch)

// 匯出 PDF (#7) 的介面文字；PDF 本身是繁中正本 (Q20)，不隨介面語言
i18n.addResourceBundle('zh-TW', 'pdf', zhTWPdf)
i18n.addResourceBundle('en', 'pdf', enPdf)
i18n.addResourceBundle('vi', 'pdf', viPdf)
i18n.addResourceBundle('th', 'pdf', thPdf)

// 首頁「我參與的自評表」(#37)
i18n.addResourceBundle('zh-TW', 'home', zhTWHome)
i18n.addResourceBundle('en', 'home', enHome)
i18n.addResourceBundle('vi', 'home', viHome)
i18n.addResourceBundle('th', 'home', thHome)

// 追蹤總覽 (#14)
i18n.addResourceBundle('zh-TW', 'tracking', zhTWTracking)
i18n.addResourceBundle('en', 'tracking', enTracking)
i18n.addResourceBundle('vi', 'tracking', viTracking)
i18n.addResourceBundle('th', 'tracking', thTracking)

// 權限管理 (#58)
i18n.addResourceBundle('zh-TW', 'access', zhTWAccess)
i18n.addResourceBundle('en', 'access', enAccess)
i18n.addResourceBundle('vi', 'access', viAccess)
i18n.addResourceBundle('th', 'access', thAccess)

// 自評表紀錄 (#164)
i18n.addResourceBundle('zh-TW', 'records', zhTWRecords)
i18n.addResourceBundle('en', 'records', enRecords)
i18n.addResourceBundle('vi', 'records', viRecords)
i18n.addResourceBundle('th', 'records', thRecords)

// 分派填寫人 (#101)
i18n.addResourceBundle('zh-TW', 'assignment', zhTWAssignment)
i18n.addResourceBundle('en', 'assignment', enAssignment)
i18n.addResourceBundle('vi', 'assignment', viAssignment)
i18n.addResourceBundle('th', 'assignment', thAssignment)

// 自評範本管理 (Q154, Q158)；越南文、泰文整頁都有（Q186）
i18n.addResourceBundle('zh-TW', 'tplmgmt', zhTWTplmgmt)
i18n.addResourceBundle('en', 'tplmgmt', enTplmgmt)
i18n.addResourceBundle('vi', 'tplmgmt', viTplmgmt)
i18n.addResourceBundle('th', 'tplmgmt', thTplmgmt)

// 簽核設定（簽核流程管理＋指派簽核人合併頁，Q159；Q164 起取代那兩頁）；越南文、泰文跟著介面語言切換
i18n.addResourceBundle('zh-TW', 'signoffSettings', zhTWSignoffSettings)
i18n.addResourceBundle('en', 'signoffSettings', enSignoffSettings)
i18n.addResourceBundle('vi', 'signoffSettings', viSignoffSettings)
i18n.addResourceBundle('th', 'signoffSettings', thSignoffSettings)

// 自評彙整 (Q174)
i18n.addResourceBundle('zh-TW', 'summary', zhTWSummary)
i18n.addResourceBundle('en', 'summary', enSummary)
i18n.addResourceBundle('vi', 'summary', viSummary)
i18n.addResourceBundle('th', 'summary', thSummary)

// Email 通知 (Q173)
i18n.addResourceBundle('zh-TW', 'mail', zhTWMail)
i18n.addResourceBundle('en', 'mail', enMail)
i18n.addResourceBundle('vi', 'mail', viMail)
i18n.addResourceBundle('th', 'mail', thMail)

// 系統監控 (Q163, Q178)
i18n.addResourceBundle('zh-TW', 'monitor', zhTWMonitor)
i18n.addResourceBundle('en', 'monitor', enMonitor)
i18n.addResourceBundle('vi', 'monitor', viMonitor)
i18n.addResourceBundle('th', 'monitor', thMonitor)

export default i18n
