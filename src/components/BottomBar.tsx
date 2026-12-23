import type { ReactNode } from 'react'
import { Card } from 'antd'
import { PAGE_CHROME_Z } from '../theme'

/**
 * A wide screen's action bar: at the bottom of the window until the page is scrolled to its own place. Held there by CSS
 * and not by antd's Affix, which keeps the height it had when it was fixed: a note that folded the bar onto a second
 * line pushed the buttons below the window.
 */
export function BottomBar({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Card size="small" style={{ position: 'sticky', bottom: 0, zIndex: PAGE_CHROME_Z }} data-testid={testId}>
      {children}
    </Card>
  )
}
