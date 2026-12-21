import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchContentDictionary, saveContentTranslation } from '../api/contentTranslations'
import { hasContentTranslation, translateContent, type ContentDictionary, type ContentLanguage } from '../i18n/content'

const DICTIONARY = 'content-dictionary'

/** One language's dictionary from the database; undefined while it loads (and for a language without one). */
export function useContentDictionary(language: string): ContentDictionary | undefined {
  const wanted = hasContentTranslation(language)
  const { data } = useQuery({
    queryKey: [DICTIONARY, language],
    queryFn: () => fetchContentDictionary(language as ContentLanguage),
    enabled: wanted,
    // Someone else's change shows within minutes; one's own at once (useSaveContentTranslation refreshes it).
    staleTime: 5 * 60_000,
  })
  return wanted ? data : undefined
}

/**
 * `tContent(text)`: a 範本 name, 控制要點, 自評單位 or 關卡 name from the database in the page's language (越南文 and 泰文 so far);
 * the 中文 while the dictionary loads and wherever there is no translation. Display only: never send it back.
 */
export function useContentText(): (text: string) => string {
  const { i18n } = useTranslation()
  const dictionary = useContentDictionary(i18n.language)
  return useCallback((text: string) => translateContent(text, dictionary), [dictionary])
}

/** Save one translation (blank deletes it) and refresh that language's dictionary everywhere on the page. */
export function useSaveContentTranslation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ language, source, text }: { language: ContentLanguage; source: string; text: string }) =>
      saveContentTranslation(language, source, text),
    onSuccess: (_, { language }) => queryClient.invalidateQueries({ queryKey: [DICTIONARY, language] }),
  })
}
