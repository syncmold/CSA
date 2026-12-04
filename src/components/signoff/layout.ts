// 簽核設定's shared measures and marks (Q159, Q164): what its list and its route panel both use.
import type { Plant } from '../../api/plants'
import { plantLabel } from '../../domain/plantChoice'
import type { StateKind } from '../../domain/signoffSettings'
import type { Ink } from '../../theme'

/** Both columns' header bars are one height, so the list and the route start on the same line (使用者 2026-11-30). */
export const HEAD_HEIGHT = 52

/** The list scrolls on its own below the header bar, the page does not grow with an open group. */
export const LIST_MAX_HEIGHT = 'calc(100vh - 300px)'

/** The three states in the colours of their meaning (方向 A): 完成 green, 待處理 orange, 錯誤 red; the words say it too. */
export const STATE_INK: Record<StateKind, Ink> = { ready: 'green', assign: 'orange', broken: 'red' }
export const STATE_ORDER: readonly StateKind[] = ['ready', 'assign', 'broken']

/** 「SY 台北總公司」, as the 廠區 menus write it. */
export const plantText = (plant: Pick<Plant, 'factory_code' | 'name'>) => plantLabel({ key: plant.factory_code, code: plant.factory_code, name: plant.name })
