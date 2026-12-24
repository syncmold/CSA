// 先選廠區的清單頁（簽核設定）共用的廠區選項、選擇與寫法（#84、#85）。

/**
 * CSA 自己的廠區「其他公司」（Q139）：OMS 沒有的單位（samoa）掛在這裡。OMS 沒有屬於它的員工：分派和別的廠區一樣，從表上
 * 排過的人選或輸入工號（#218），匯入分派表的比對在這個廠區找得到的在職人員都算對得上。代碼寫在這裡、20261208000000 的
 * migration、exchange/omsChannel.ts 的 ANY_PLANT_CODES 與 mailer/compose.ts 的 OTHER_PLANT（exchange 與寄信程式不引用 app 的
 * 程式），改名要四處一起改。
 */
export const OTHER_PLANT = 'OTHER'
/** 它在 2026-12-24 改名「其他公司」之前的名稱（Q196）：改名前下載的指派表第 1 列還這樣寫。 */
export const OTHER_PLANT_FORMER_NAME = '其他廠區'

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

/**
 * 廠區在畫面、PDF 與檔名上的寫法：「GT 敬得(觀音)」；沒有名稱的只寫代碼，沒有代碼的只寫名稱。其他公司只寫名稱：它的
 * 代碼 OTHER 是 CSA 自己編的，不給人看（使用者 2026-12-10）。每一處都用這個寫法，不要自己拼。
 */
export function plantCodeName(code: string, name: string): string {
  if (code === OTHER_PLANT && name) return name
  return [code, name].filter(Boolean).join(' ')
}

/** 代碼和名稱分開擺的地方（粗體代碼＋名稱）要不要寫代碼：其他公司不寫，回空字串。 */
export const shownPlantCode = (code: string, name: string): string => (code === OTHER_PLANT && name ? '' : code)

/** 句子或檔名裡只用代碼稱呼廠區的地方（「匯入到 SY」、`SY_指派表_2026.xlsx`）：其他公司用名稱。 */
export const plantShort = (code: string, name: string): string => shownPlantCode(code, name) || name

export function plantLabel(option: PlantOption): string {
  return plantCodeName(option.code, option.name)
}
