import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchPlants, type Plant } from '../api/plants'
import { useContentText } from './useContentText'

/**
 * A 廠區 as the pages show it: `name` in the page's language (越南文 and 泰文 so far), with the 中文 name beside it for
 * what stays 中文 whatever the language: the 指派表 Excel and the file names of PDFs (Q20).
 */
export type ShownPlant = Plant & { zh_name: string }

/** A query `select` for 廠區 lists: see ShownPlant. */
export function useShownPlants(): (plants: Plant[]) => ShownPlant[] {
  const tContent = useContentText()
  return useCallback((plants: Plant[]) => plants.map((p) => ({ ...p, name: tContent(p.name), zh_name: p.name })), [tContent])
}

export function usePlants() {
  return useQuery({ queryKey: ['plants'], queryFn: fetchPlants, staleTime: 5 * 60_000, select: useShownPlants() })
}
