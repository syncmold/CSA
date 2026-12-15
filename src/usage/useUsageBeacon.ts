import { useEffect } from 'react'
import { useMatches } from 'react-router'
import { BEAT_MS, routePattern, trackBeat, trackPage, trackSignedOut } from './tracker'

/**
 * 使用紀錄 (Q163): says which page the signed-in person is on, and every 5 minutes that the tab is still in front
 * (同時在線). A tab in the background says nothing; coming back to it says so at once.
 */
export function useUsageBeacon(signedIn: boolean) {
  const match = useMatches().at(-1)
  // An old address that only sends on to a page (handle.redirect) is not a page someone used.
  const pattern = match && !(match.handle as { redirect?: boolean } | undefined)?.redirect ? routePattern(match.pathname, match.params) : null
  const path = match?.pathname
  useEffect(() => {
    // Only the pattern is sent; the path tells one 自評表 from the next, so each counts as a visit.
    if (signedIn && pattern && path) trackPage(pattern, path)
    // The next person to sign in on this tab starts over, even on the same page.
    if (!signedIn) trackSignedOut()
  }, [signedIn, pattern, path])
  useEffect(() => {
    if (!signedIn) return
    const beat = () => {
      if (document.visibilityState === 'visible') trackBeat()
    }
    const timer = window.setInterval(beat, BEAT_MS)
    document.addEventListener('visibilitychange', beat)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', beat)
    }
  }, [signedIn])
}
