import { useCallback, useSyncExternalStore } from 'react'

/**
 * Whether a CSS media query matches now, kept current as the window changes. Read synchronously, so the first render
 * already has the right layout (antd's Grid.useBreakpoint reports nothing until after it).
 */
export function useMediaQuery(query: string): boolean {
  // One subscription per query, not one per render.
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** A phone held upright (antd's `md` starts at 768px): the pages that have a phone layout switch to it below this. */
export const PHONE = '(max-width: 767px)'

/** Whether the window is as narrow as a phone; see PHONE. */
export function usePhone(): boolean {
  return useMediaQuery(PHONE)
}
