// 保留的自評單位（Q166）：系統靠名稱認它們，資料庫不讓改名或刪除（supabase/migrations/20261231000000_no_assessing_unit.sql，
// 名稱也寫在那裡）。
//   待指定單位  還沒設定好：有它的範本不能送核定、不能發起（Q142、Q160 (5)）。
//   無自評單位  那個廠區本年度沒有這項作業：發起後這題不用填、沒有人負責。只能單獨掛，要素類不能選。

export const PENDING_UNIT = '待指定單位'
export const NO_UNIT = '無自評單位'

const RESERVED = [PENDING_UNIT, NO_UNIT]

/** What the 改善措施／補充說明 of a 無自評單位 row prints (the PDF is in Chinese; the page says answering's noUnit.remark). */
export const NO_UNIT_REMARK = '本年度無該項作業'

export const isReservedUnit = (name: string) => RESERVED.includes(name)

/** 自評單位清單's order: the two reserved units on top (in that order), then the rest as given (by name). */
export function reservedFirst<U extends { name: string }>(units: readonly U[]): U[] {
  const rank = (u: U) => (RESERVED.includes(u.name) ? RESERVED.indexOf(u.name) : RESERVED.length)
  return [...units].sort((a, b) => rank(a) - rank(b))
}

/**
 * A control point's units after a change in its multiple picker: 無自評單位 stands alone, so picking it drops the
 * others, and picking another unit while it is there drops it. `noneId` is its id (noUnitId; undefined if the list lacks it).
 */
export function pickUnits(previous: readonly string[], next: readonly string[], noneId: string | undefined): string[] {
  if (!noneId || !next.includes(noneId) || next.length === 1) return [...next]
  return previous.includes(noneId) ? next.filter((id) => id !== noneId) : [noneId]
}

/** 無自評單位's id in the 自評單位清單 (undefined if the list lacks it). */
export const noUnitId = (units: readonly { id: string; name: string }[]) => units.find((u) => u.name === NO_UNIT)?.id

/** A 要素類 template's whole-template unit cannot be 無自評單位: the options of its picker. */
export const elementUnitOptions = (units: readonly { id: string; name: string }[], content: (name: string) => string = (name) => name) =>
  units.filter((u) => u.name !== NO_UNIT).map((u) => ({ value: u.id, label: content(u.name) }))
