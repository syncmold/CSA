import type { Page } from '@playwright/test'

/** Types the two 截止日 of a first launch (Q195) on 自評表發起: the 廠區's, then the 稽核's. */
export async function fillDues(page: Page, plant: string, audit: string): Promise<void> {
  for (const [stage, day] of [['plant', plant], ['audit', audit]]) {
    await page.locator(`[data-testid="launch-${stage}-due"] input, input[data-testid="launch-${stage}-due"]`).fill(day!)
    await page.keyboard.press('Enter')
  }
}
