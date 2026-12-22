import { App, Button, Checkbox, Input, Popover } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { plantLanguage } from '../../i18n/chooseLanguage'
import { CONTENT_LANGUAGES, contentKey, hasContentTranslation, type ContentDictionary, type ContentLanguage } from '../../i18n/content'
import { errorText } from '../../domain/errors'
import { useContentDictionary, useSaveContentTranslation } from '../../hooks/useContentText'
import { useUrlParam } from '../../hooks/useUrlParam'
import { INK, palette, textSize } from '../../theme'

/**
 * 資料譯文 in 自評範本管理 (Q186): which language's translations show under the 中文, whether a missing one is flagged, and who
 * may change them. Translations are shared by every 範本 (keyed by the 中文) and take effect when saved, without 核定.
 */
export interface TranslationView {
  /** The language shown beside the 中文; null shows none. */
  lang: ContentLanguage | null
  dictionary: ContentDictionary | undefined
  /** The page is in that language: the translation stands in for the 中文 (使用者 2026-12-22); 不顯示 shows the 中文. */
  first: boolean
  /** A plant that reads that language uses this 範本 (the next launch's 選用): a missing translation is flagged. */
  needed: boolean
  canEdit: boolean
  /** Only the lines still without a translation. */
  onlyMissing: boolean
}

/** The page's language when it is 越南文 or 泰文 (then that one shows first), else none until chosen. */
export function useTranslationView(plantCodes: readonly string[], canEdit: boolean): {
  view: TranslationView
  needed: ReadonlySet<ContentLanguage>
  dictionaries: Partial<Record<ContentLanguage, ContentDictionary>>
  setLang: (lang: ContentLanguage | null) => void
  setOnlyMissing: (on: boolean) => void
} {
  const { i18n } = useTranslation()
  const ui = hasContentTranslation(i18n.language) ? i18n.language : null
  const [param, setParam] = useUrlParam('tr')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const lang: ContentLanguage | null = param === 'none' ? null : param && hasContentTranslation(param) ? param : ui
  const dictionaries = { vi: useContentDictionary('vi'), th: useContentDictionary('th') }
  const needed = new Set(plantCodes.map(plantLanguage).filter((l): l is ContentLanguage => !!l && hasContentTranslation(l)))
  return {
    view: { lang, dictionary: lang ? dictionaries[lang] : undefined, first: !!lang && lang === ui, needed: !!lang && needed.has(lang), canEdit, onlyMissing: !!lang && onlyMissing },
    needed,
    dictionaries,
    setLang: (next) => {
      setOnlyMissing(false)
      setParam(next === ui ? null : (next ?? 'none'))
    },
    setOnlyMissing,
  }
}

/** This 中文 still has no translation in a loaded dictionary. Empty text needs none; a dictionary still loading misses nothing. */
export const lacksTranslation = (dictionary: ContentDictionary | undefined, text: string): boolean => {
  const key = contentKey(text)
  return !!dictionary && !!key && !dictionary[key]
}

/** Has this 中文 a translation in the view's language? */
export const translated = (view: TranslationView, text: string): boolean => !view.lang || !lacksTranslation(view.dictionary, text)

/** What a line of 資料 reads as in this view: the translation while the page is in that language, else the 中文. */
export const viewText = (view: TranslationView, text: string): string => (view.first && view.dictionary?.[contentKey(text)]) || text

/** How many of these 中文 lines have no translation in a dictionary yet. */
export function missingCount(texts: readonly string[], dictionary: ContentDictionary | undefined): number {
  return new Set(texts.filter((x) => lacksTranslation(dictionary, x)).map(contentKey)).size
}

/** Still in 中文: what the database refuses as a translation (still_chinese). */
const HAS_CHINESE = /[㐀-䶿一-鿿]/

const ORANGE = INK.orange
/** A missing translation nobody reads yet: no plant in that language uses the 範本. */
const GREY = { color: palette.textTertiary, background: palette.tableHeaderBg, border: `1px solid ${palette.border}` }
const TAG = { fontSize: textSize(12), lineHeight: '18px', padding: '0 6px', borderRadius: palette.radius, whiteSpace: 'nowrap', flex: 'none' } as const

/**
 * 顯示譯文: 不顯示｜越南文｜泰文, how many lines still lack the chosen one, 只看缺譯文, and the full note on how
 * translations work. One row, the site's 32 high controls.
 */
export function TranslationBar({ view, plantCodes, missing, setLang, setOnlyMissing }: {
  view: TranslationView
  plantCodes: readonly string[]
  missing: Partial<Record<ContentLanguage, number>>
  setLang: (lang: ContentLanguage | null) => void
  setOnlyMissing: (on: boolean) => void
}) {
  const { t } = useTranslation('tplmgmt')
  const codesOf = (lang: ContentLanguage) => plantCodes.filter((c) => plantLanguage(c) === lang)
  const choice = (lang: ContentLanguage | null, label: string) => {
    const on = view.lang === lang
    return (
      <button
        key={lang ?? 'none'}
        type="button"
        aria-pressed={on}
        onClick={() => setLang(lang)}
        style={{ border: 0, borderLeft: lang ? `1px solid ${palette.controlBorder}` : 0, padding: '0 12px', height: 30, cursor: 'pointer', font: 'inherit', background: on ? palette.selectedBg : palette.surface, color: on ? palette.selectedText : palette.text, fontWeight: on ? 600 : 400 }}
        data-testid={`tpl-tr-${lang ?? 'none'}`}
      >
        {label}
      </button>
    )
  }
  const count = view.lang ? (missing[view.lang] ?? 0) : 0
  const langName = view.lang ? t(`translation.lang.${view.lang}`) : ''
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '8px 14px', border: `1px solid ${palette.selectedBorder}`, borderRadius: palette.radiusLG, background: palette.surface }}
      data-testid="tpl-translation-bar"
    >
      <b style={{ color: palette.textSecondary }}>{t('translation.show')}</b>
      <div role="group" aria-label={t('translation.show')} style={{ display: 'flex', border: `1px solid ${palette.controlBorder}`, borderRadius: palette.radius, overflow: 'hidden' }}>
        {choice(null, t('translation.none'))}
        {CONTENT_LANGUAGES.map((lang) => {
          const codes = codesOf(lang)
          return choice(lang, codes.length ? t('translation.langPlants', { lang: t(`translation.lang.${lang}`), codes: codes.join(t('listSep')) }) : t(`translation.lang.${lang}`))
        })}
      </div>
      {view.lang && view.dictionary && (
        count > 0 ? (
          <span style={{ ...TAG, lineHeight: '24px', padding: '0 10px', ...(view.needed ? { color: ORANGE.color, background: ORANGE.background, border: `1px solid ${ORANGE.border}` } : GREY) }} data-testid="tpl-tr-missing">
            {t('translation.missingCount', { lang: langName, count })}
          </span>
        ) : (
          <span style={{ ...TAG, lineHeight: '24px', padding: '0 10px', color: INK.green.color, background: INK.green.background, border: `1px solid ${INK.green.border}` }} data-testid="tpl-tr-complete">
            {t('translation.complete', { lang: langName })}
          </span>
        )
      )}
      {view.lang && count > 0 && (
        <Checkbox checked={view.onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} data-testid="tpl-tr-only-missing">
          {t('translation.onlyMissing')}
        </Checkbox>
      )}
      <span style={{ flex: 1 }} />
      <span style={{ fontSize: textSize(12), color: palette.textTertiary }}>{t('translation.hint')}</span>
      <Popover trigger="click" placement="bottomRight" content={<div style={{ maxWidth: 420, whiteSpace: 'pre-line' }}>{t('translation.fullNote')}</div>}>
        <Button type="link" size="small" style={{ padding: 0 }}>{t('translation.full')}</Button>
      </Popover>
    </div>
  )
}

/**
 * One line of 資料 with its translation. While the page is in the view's language, only the translation shows; otherwise
 * the 中文 stays first and the translation goes under it.
 * A missing translation is flagged orange where a plant reading that language uses the 範本, grey elsewhere.
 */
export function TranslatedText({ view, source, shown, editingZh = false, inline = false }: {
  view: TranslationView
  /** The 中文 itself: the dictionary's key. */
  source: string
  /** The text as the caller draws it (marked changes and all): what `viewText` gives, so the translation when the page is in that language. */
  shown: ReactNode
  /** The 中文 is an input above (編修中): only the translation line is drawn here. */
  editingZh?: boolean
  /** Side by side rather than one under the other: a page title. */
  inline?: boolean
}) {
  const { lang, dictionary } = view
  if (!lang || !source.trim()) return editingZh ? null : <>{shown}</>
  const text = dictionary?.[contentKey(source)]
  if (view.first && text && !editingZh) {
    return (
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span data-testid="tpl-tr-main">{shown}</span>
        <TranslationLine view={view} lang={lang} source={source} text={text} editOnly />
      </span>
    )
  }
  return (
    <span style={inline ? { display: 'inline-flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' } : { display: 'flex', flexDirection: 'column', gap: 4 }}>
      {!editingZh && <span>{shown}</span>}
      <TranslationLine view={view} lang={lang} source={source} text={text} />
    </span>
  )
}

/**
 * The translation under a line, its 改譯文／補譯文, and the box that edits it. `editOnly`: the text is drawn above already;
 * `bare`: in a column of its own language, so without the language tag.
 */
export function TranslationLine({ view, lang, source, text, editOnly = false, bare = false }: { view: TranslationView; lang: ContentLanguage; source: string; text: string | undefined; editOnly?: boolean; bare?: boolean }) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const save = useSaveContentTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const langName = t(`translation.lang.${lang}`)
  if (!view.dictionary) return null
  const editButton = view.canEdit && (
    <Button type="link" size="small" style={{ padding: 0, height: 'auto', flex: 'none' }} onClick={() => setDraft(text ?? '')} data-testid="tpl-tr-edit">
      {text ? t('translation.edit') : t('translation.add')}
    </Button>
  )
  if (draft !== null) {
    const submit = async () => {
      const text = draft.trim()
      if (HAS_CHINESE.test(text)) {
        void message.error(t('translation.stillChinese', { lang: langName }))
        return
      }
      try {
        await save.mutateAsync({ language: lang, source: contentKey(source), text })
        void message.success(t('translation.saved'))
        setDraft(null)
      } catch (error) {
        void message.error(errorText(error))
      }
    }
    return (
      <span style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2, fontWeight: 400, width: '100%' }} data-testid="tpl-tr-editor">
        <Input.TextArea
          autoFocus
          value={draft}
          autoSize={{ minRows: 1, maxRows: 6 }}
          aria-label={t('translation.fieldLabel', { lang: langName })}
          onChange={(e) => setDraft(e.target.value)}
          data-testid="tpl-tr-input"
        />
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Button type="primary" size="small" loading={save.isPending} onClick={() => void submit()} data-testid="tpl-tr-save">{t('translation.save')}</Button>
          <Button size="small" onClick={() => setDraft(null)}>{t('translation.cancel')}</Button>
          <span style={{ fontSize: textSize(12), color: palette.textTertiary }}>{t('translation.sharedNote')}</span>
        </span>
      </span>
    )
  }
  if (editOnly) return editButton ? <span style={{ fontWeight: 400 }}>{editButton}</span> : null
  if (text) {
    return (
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontWeight: 400 }} data-testid="tpl-tr-line">
        {!bare && <span style={{ ...TAG, color: palette.selectedText, background: palette.selectedBg }}>{t(`translation.tag.${lang}`)}</span>}
        <span style={{ fontSize: textSize(bare ? 14 : 13), color: bare ? palette.text : palette.textSecondary, minWidth: 0 }}>{text}</span>
        {editButton}
      </span>
    )
  }
  const flagged = view.needed
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400 }} data-testid={flagged ? 'tpl-tr-missing-line' : 'tpl-tr-none-line'}>
      <span style={{ ...TAG, ...(flagged ? { color: ORANGE.color, background: ORANGE.background, border: `1px solid ${ORANGE.border}` } : GREY) }}>
        {t(flagged ? 'translation.missing' : 'translation.noneYet', { lang: langName })}
      </span>
      {editButton}
    </span>
  )
}
