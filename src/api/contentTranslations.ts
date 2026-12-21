import type { ContentDictionary, ContentLanguage } from '../i18n/content'
import { check } from './result'
import { supabase } from './supabase'

/** One language's whole dictionary { 中文原文: 譯文 } (Q186), in one call: the 泰文 one is past PostgREST's 1000-row page. */
export async function fetchContentDictionary(language: ContentLanguage): Promise<ContentDictionary> {
  const { data, error } = await supabase.rpc('content_dictionary', { p_lang: language })
  if (error) throw error
  return (data ?? {}) as ContentDictionary
}

/** Save one translation; a blank text deletes it, so that line shows the 中文 again. Takes effect at once, no 核定. */
export function saveContentTranslation(language: ContentLanguage, source: string, text: string): Promise<void> {
  return check(supabase.rpc('set_content_translation', { p_lang: language, p_source: source, p_text: text }))
}
