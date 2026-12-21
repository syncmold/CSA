import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { hasContentTranslation, loadContentDictionary, translateContent } from '../i18n/content'

/**
 * `tContent(text)`: a 範本 name, 控制要點, 自評單位 or 關卡 name from the database in the page's language (越南文 and 泰文 so far);
 * the 中文 while the dictionary loads and wherever there is no translation. Display only: never send it back.
 */
export function useContentText(): (text: string) => string {
  const { i18n } = useTranslation()
  const language = i18n.language
  const { data } = useQuery({
    queryKey: ['content-dictionary', language],
    queryFn: () => loadContentDictionary(language),
    enabled: hasContentTranslation(language),
    staleTime: Infinity,
    gcTime: Infinity,
  })
  const dictionary = hasContentTranslation(language) ? data : undefined
  return useCallback((text: string) => translateContent(text, dictionary), [dictionary])
}
