import { expect, type Locator, type Page } from '@playwright/test'

/** The page's bottom bar is on screen whole, its last line on the window's bottom edge. */
export async function expectWholeAtBottom(page: Page, bar: Locator) {
  await expect
    .poll(async () => {
      const box = (await bar.boundingBox())!
      return Math.round(box.y + box.height - page.viewportSize()!.height)
    })
    .toBe(0)
}

export const heightOf = async (bar: Locator) => (await bar.boundingBox())!.height
