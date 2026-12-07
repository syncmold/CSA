// 先選廠區的清單頁（簽核設定）共用的廠區選項、選擇與寫法（#84、#85）。

/**
 * CSA 自己的廠區「其他廠區」（Q139）：OMS 沒有的單位（samoa）掛在這裡。OMS 沒有屬於它的員工：分派和別的廠區一樣，從表上
 * 排過的人選或輸入工號（#218），匯入分派表的比對在這個廠區找得到的在職人員都算對得上。代碼寫在這裡、20261208000000 的
 * migration 與 exchange/omsChannel.ts 的 ANY_PLANT_CODES（exchange 不引用 app 的程式），改名要三處一起改。
 */
export const OTHER_PLANT = 'OTHER'

export interface PlantOption {
  /** OMS 廠區代碼。 */
  key: string
  code: string
  name: string
}

/**
 * 選哪個廠區：網址指定的（清單有的話）、否則這個瀏覽器上次選的、否則第一個。
 * 沒有任何廠區可選時回 null，清單就不分廠區。
 */
export function pickPlant(options: readonly PlantOption[], requested: string | null, remembered: string | null): string | null {
  const has = (key: string | null) => key !== null && options.some((o) => o.key === key)
  if (has(requested)) return requested
  if (has(remembered)) return remembered
  return options[0]?.key ?? null
}

/** 廠區按鈕與清單上方那一行的寫法：「GT 敬得(觀音)」；沒有名稱的只寫代碼，沒有代碼的只寫名稱。 */
export function plantLabel(option: PlantOption): string {
  return [option.code, option.name].filter(Boolean).join(' ')
}
