// 通知信的主旨與內文（Q168 (5)、Q176）。主旨與內文由使用者定案（2026-12-10），之後只改這個檔。
// 內文是 HTML，所有來自資料庫的字都先跳脫。不放 Email、不放附件；連結只到網站上的那一張自評表、那一份自評彙整或
// 那一版範本（要登入才看得到內容）。
// 越南廠的自評表寄雙語（2026-12-18 使用者決定）：越南文在上、中文在下，譯文是越南同仁校對過的。
// 範本與關卡名稱的譯文直接讀網站用的那份資料檔（只讀資料，不引用網站的程式）。
import VI_CONTENT from '../src/locales/vi/content.json' with { type: 'json' }

export type MailKind = 'turn' | 'returned' | 'reminder' | 'deadline' | 'test'
/** 這封信講的是哪一種東西：自評表的關卡、自評彙整（Q174）或範本版本的核定（Q158）。 */
export type MailFlow = 'assessment' | 'summary' | 'template'

export interface MailFacts {
  kind: MailKind
  /** 省略＝自評表。 */
  flow?: MailFlow
  recipientName: string | null
  assessmentId: string | null
  year: number | null
  dueDate: string | null
  /** 截止日提醒：今天（台北時間）到截止日還有幾天；補寄時不一定是 5 天。 */
  daysLeft?: number | null
  factoryCode: string | null
  plantName: string | null
  templateCode: string | null
  templateName: string | null
  stepName: string | null
  returnComment: string | null
  /** 自評彙整：是不是全廠區那一份、稽核主管選的整體結論（全廠區的沒有）。 */
  allPlants?: boolean
  conclusion?: string | null
  /** 範本版本：範本的 id（連結用）、第幾版、評估類別（控制作業是循環名稱，其他是組成要素）。 */
  tplTemplateId?: string | null
  versionNo?: number | null
  categoryComponent?: string | null
  categoryCycle?: string | null
  /** 發出、送核定或退回的人。 */
  actorName?: string | null
  /** 催辦信催的那一次是被退回（退回後還沒重新發出或送核定）。 */
  afterReturn?: boolean
}

const PREFIX = '【CSA 內控自評系統通知】'

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** CSA 自己的廠區「其他廠區」的代碼：不給人看（Q175）。同 src/domain/plantChoice.ts 的 OTHER_PLANT（寄信程式不引用 app 的程式）。 */
const OTHER_PLANT = 'OTHER'

/** 廠區照畫面的寫法：「SY 台北總公司」；其他廠區只寫名稱（同 plantCodeName）；自評彙整全廠區那一份是「全廠區」。 */
function plantOf(m: MailFacts): string {
  if (m.allPlants) return '全廠區'
  return m.factoryCode === OTHER_PLANT && m.plantName ? m.plantName : [m.factoryCode, m.plantName].filter(Boolean).join(' ')
}
const templateOf = (m: MailFacts) => [m.templateCode, m.templateName].filter(Boolean).join(' ')

const FONT = "font-family:'Microsoft JhengHei',Arial,sans-serif;font-size:14px;line-height:1.6"
/** 退回原因的柔和黃、催辦那一句的柔和淡紅（2026-12-10 使用者各從三種深淺裡選的）。 */
const RETURN_BG = '#fff3a3'
const REMINDER_BG = '#ffdcdc'

/** 主旨由使用者定案（2026-12-10）：每種通知固定一句，是哪一張表看內文。 */
const SUBJECTS: Record<MailFlow, Partial<Record<MailKind, string>>> = {
  assessment: { turn: '待辦自評表', returned: '退回自評表', reminder: '催辦自評表', deadline: '自評表即將截止' },
  summary: { turn: '待簽核自評彙整', returned: '退回自評彙整', reminder: '催辦自評彙整' },
  template: { turn: '待核定自評範本', returned: '退回自評範本', reminder: '催辦自評範本' },
}

const LEADS: Record<MailFlow, Partial<Record<MailKind, string>>> = {
  assessment: {
    turn: '下面這份內控自評表已輪到您處理，請登入 CSA 內控自評平台填寫或簽核。',
    returned: '下面這份內控自評表已退回到您這一關，請依退回原因修正後再送出。',
    reminder: '下面這份內控自評表等候您處理已滿 5 天，請儘快登入 CSA 內控自評平台處理。',
    deadline: '下面這份內控自評表{截止}，目前仍在等候您處理，請儘快登入 CSA 內控自評平台填寫或簽核。',
  },
  summary: {
    turn: '下面這份年度內控自評彙整已送請您簽核，請登入 CSA 內控自評平台查看後簽核。',
    returned: '下面這份年度內控自評彙整已被退回，請依退回原因修正後重新發出。',
    reminder: '下面這份年度內控自評彙整等候您處理已滿 5 天，請儘快登入 CSA 內控自評平台處理。',
  },
  template: {
    turn: '下面這份自評範本已送請您核定，請登入 CSA 內控自評平台查看內容後核定或退回。',
    returned: '下面這份自評範本已被退回，請依退回原因修改後再送核定。',
    reminder: '下面這份自評範本等候您處理已滿 5 天，請儘快登入 CSA 內控自評平台處理。',
  },
}
/** 截止日提醒那一句的「什麼時候截止」：平常是 5 天後；寄信程式停擺後補寄的照實際天數寫。 */
const closesIn = (days: number | null | undefined) => (days == null ? '即將截止' : days <= 0 ? '今天截止' : `將於 ${days} 天後截止`)
const TEST_LEAD = '這是 CSA 內控自評平台的測試信，收到代表系統可以正常寄出通知信。'

const CONCLUSIONS: Record<string, string> = { satisfied: '尚屬滿意', satisfied_except: '除下列事項外，尚屬滿意' }
const COMPONENTS: Record<string, string> = {
  control_environment: '控制環境', risk_assessment: '風險評估', control_activities: '控制作業', information_communication: '資訊與溝通', monitoring: '監督作業',
}

type Row = [string, string | number | null | undefined]

/** 寄雙語的廠區：越南廠。和 src/i18n/chooseLanguage.ts 一樣看廠區代碼「-」前面那一段，介面是越南文的人收到的就是雙語。 */
const isVietnamesePlant = (code: string | null | undefined) => code?.split('-')[0]?.toUpperCase() === 'VN'

/** 越南文的固定文字（越南同仁校對過的 mail.* 那幾句）。 */
const VI = {
  subjects: {
    turn: 'Bảng tự đánh giá cần xử lý',
    returned: 'Bảng tự đánh giá bị trả lại',
    reminder: 'Nhắc xử lý bảng tự đánh giá',
    deadline: 'Bảng tự đánh giá sắp hết hạn',
  } as Partial<Record<MailKind, string>>,
  leads: {
    turn: 'Bảng tự đánh giá kiểm soát nội bộ dưới đây đã đến lượt Anh/Chị xử lý. Vui lòng đăng nhập hệ thống tự đánh giá kiểm soát nội bộ CSA để điền hoặc phê duyệt.',
    returned: 'Bảng tự đánh giá kiểm soát nội bộ dưới đây đã bị trả lại bước của Anh/Chị. Vui lòng chỉnh sửa theo lý do trả lại rồi gửi lại.',
    reminder: 'Bảng tự đánh giá kiểm soát nội bộ dưới đây đã chờ Anh/Chị xử lý đủ 5 ngày. Vui lòng sớm đăng nhập hệ thống tự đánh giá kiểm soát nội bộ CSA để xử lý.',
  } as Partial<Record<MailKind, string>>,
  /** 截止日提醒：同 closesIn 的三種寫法。 */
  deadline: (days: number | null | undefined) =>
    `Bảng tự đánh giá kiểm soát nội bộ dưới đây ${days == null ? 'sắp hết hạn' : days <= 0 ? 'sẽ hết hạn hôm nay' : `sẽ hết hạn sau ${days} ngày`}`
    + ' và hiện vẫn đang chờ Anh/Chị xử lý. Vui lòng sớm đăng nhập hệ thống tự đánh giá kiểm soát nội bộ CSA để điền hoặc phê duyệt.',
  greeting: (name: string | null) => (name ? `Kính gửi ${name},` : 'Kính gửi Anh/Chị,'),
  reason: 'Lý do trả lại:',
  rows: { 年度: 'Năm', 廠區: 'Nhà máy', 自評範本: 'Mẫu tự đánh giá', 目前關卡: 'Bước hiện tại', 截止日: 'Thời hạn' } as Record<string, string>,
  visit: (link: string) => `Vui lòng truy cập ${link} để xem.`,
  footer: 'Thư này do hệ thống tự động gửi, vui lòng không trả lời trực tiếp.',
}

/**
 * 範本名稱、關卡名稱的越南文（同 src/i18n/content.ts 的 translateContent；寄信程式不引用 app 的程式）：關卡名稱
 * 「自行檢查人員－財會單位」兩段各自翻；沒有譯文就是 null，信裡只寫中文。
 */
function vietnameseOf(text: string | null): string | null {
  const dictionary = VI_CONTENT as Readonly<Record<string, string>>
  const key = text?.trim()
  if (!key) return null
  if (dictionary[key]) return dictionary[key]
  const parts = key.split('－')
  return parts.length > 1 && parts.some((part) => dictionary[part.trim()])
    ? parts.map((part) => dictionary[part.trim()] ?? part).join(' – ')
    : null
}

/** 表格的內容：每種對象各自的幾列。 */
function rowsOf(m: MailFacts, flow: MailFlow): Row[] {
  const returned = m.kind === 'returned' || (m.kind === 'reminder' && m.afterReturn === true)
  switch (flow) {
    case 'assessment':
      return [['年度', m.year], ['廠區', plantOf(m)], ['自評範本', templateOf(m)], ['目前關卡', m.stepName], ['截止日', m.dueDate]]
    case 'summary':
      // 全廠區的沒有勾選的結論（集團整體自評結論是寫出來的說明），那一列不印。
      return [
        ['年度', m.year], ['廠區', plantOf(m)],
        ...(m.conclusion ? [['整體結論', CONCLUSIONS[m.conclusion] ?? m.conclusion] as Row] : []),
        [returned ? '退回人' : '發出人', m.actorName],
      ]
    case 'template':
      return [
        ['評估類別', m.categoryCycle ?? COMPONENTS[m.categoryComponent ?? ''] ?? m.categoryComponent],
        ['自評範本', templateOf(m)],
        ['版本', m.versionNo ? `第 ${m.versionNo} 版` : null],
        [returned ? '退回人' : '送出人', m.actorName],
      ]
  }
}

/** 點下去到的那一頁；資料不夠就到網站首頁。 */
function linkOf(m: MailFacts, flow: MailFlow, site: string): string {
  if (m.kind === 'test') return site
  if (flow === 'assessment' && m.assessmentId) return `${site}/assessments/${encodeURIComponent(m.assessmentId)}`
  const plant = m.allPlants ? 'ALL' : m.factoryCode
  if (flow === 'summary' && m.year && plant) return `${site}/admin/summary/${m.year}/${encodeURIComponent(plant)}`
  if (flow === 'template' && m.tplTemplateId) return `${site}/admin/template-mgmt/${encodeURIComponent(m.tplTemplateId)}${m.versionNo ? `?no=${m.versionNo}` : ''}`
  return site
}

/** 主旨與 HTML 內文；siteUrl 是網站首頁（不含結尾斜線也可以）。 */
export function composeMail(m: MailFacts, siteUrl: string): { subject: string; html: string } {
  const site = siteUrl.replace(/\/$/, '')
  const flow = m.flow ?? 'assessment'
  const test = m.kind === 'test'
  const subject = test ? '測試信' : SUBJECTS[flow][m.kind]
  const lead = test ? TEST_LEAD : LEADS[flow][m.kind]?.replace('{截止}', closesIn(m.daysLeft))
  // 資料庫排了這個檔不認得的組合（例如自評彙整的截止日提醒）：寧可這一封失敗，也不要寄出一封說不清楚的信。
  if (!subject || !lead) throw new Error(`沒有這種通知信：${flow}/${m.kind}`)
  // 像 Excel 的格線（2026-12-10 使用者定案）。格線與底色寫在每一格上：Outlook 不吃 <style>，也不一定吃 table 的邊框。
  // 格子裡的字也要自己寫字體與段落間距：Outlook 的表格不繼承外層的，會變成細明體、每列撐得很高。
  const cell = 'border:1px solid #bfbfbf;padding:6px 12px;text-align:left;vertical-align:top'
  const inCell = (text: string) => `<p style="margin:0;${FONT}">${text}</p>`
  const rows = test ? [] : rowsOf(m, flow)
  // 越南廠的自評表：越南文在上、中文在下；表格的欄名兩種並列，範本與關卡名稱有譯文就越南文一行、中文一行。
  const vi = !test && flow === 'assessment' && isVietnamesePlant(m.factoryCode)
  const viSubject = vi ? VI.subjects[m.kind] : undefined
  const viLead = !vi ? undefined : m.kind === 'deadline' ? VI.deadline(m.daysLeft) : VI.leads[m.kind]
  if (vi && (!viSubject || !viLead)) throw new Error(`沒有這種越南文通知信：${flow}/${m.kind}`)
  const label = (k: string) => (vi && VI.rows[k] ? `${VI.rows[k]} / ${k}` : k)
  const value = (k: string, v: Row[1]) => {
    const zh = escapeHtml(String(v ?? ''))
    if (!vi) return zh
    const translated = k === '自評範本' ? vietnameseOf(m.templateName) : k === '目前關卡' ? vietnameseOf(m.stepName) : null
    if (!translated) return zh
    return `${escapeHtml(k === '自評範本' ? [m.templateCode, translated].filter(Boolean).join(' ') : translated)}<br>${zh}`
  }
  const table = rows.length === 0 ? '' : `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:12px 0">${rows
    .map(([k, v]) => `<tr><td bgcolor="#f2f2f2" style="${cell};background:#f2f2f2;white-space:nowrap">${inCell(label(k))}</td><td style="${cell};min-width:200px">${inCell(value(k, v))}</td></tr>`)
    .join('')}</table>`
  // 退回原因是這封信的重點：放在表格上面、柔和黃底（2026-12-10 使用者決定）。原因是簽核人寫的字，只寫一次。
  const reasonLabel = vi ? `${VI.reason} / 退回原因：` : '退回原因：'
  const reason = m.kind === 'returned' && m.returnComment
    ? `<p style="margin:12px 0"><span style="background:${RETURN_BG}"><b>${reasonLabel}</b>${escapeHtml(m.returnComment).replace(/\r?\n/g, '<br>')}</span></p>`
    : ''
  const greeting = m.recipientName ? `${escapeHtml(m.recipientName)} 您好：` : '您好：'
  // 催辦的那一句整句柔和淡紅底（2026-12-10 使用者決定）；截止日提醒不算催辦，不加。
  const highlight = (text: string) => (m.kind === 'reminder' ? `<span style="background:${REMINDER_BG}">${text}</span>` : text)
  // 用一句文字帶連結，不做按鈕（2026-12-10 使用者決定）：Outlook 會把按鈕和上面的表格黏在一起。
  // 看得到的是網站首頁的網址，點下去直接到那一頁。字比內文（14px）大 5%（使用者決定）。
  const link = `<a href="${escapeHtml(linkOf(m, flow, site))}">${escapeHtml(site)}</a>`
  const visit = `請前往 ${link} 查看。`
  const viTop = vi ? `<p>${escapeHtml(VI.greeting(m.recipientName))}</p>\n<p>${highlight(viLead!)}</p>\n` : ''
  const html = `<div style="${FONT};color:#222">
${viTop}<p>${greeting}</p>
<p>${highlight(lead)}</p>
${reason}${table}
${vi ? `<p style="font-size:14.7px">${VI.visit(link)}</p>\n` : ''}<p style="font-size:14.7px">${visit}</p>
${vi ? `<p>${VI.footer}</p>\n` : ''}<p>本信由系統自動寄出，請勿直接回覆。</p>
</div>`
  // 主旨開頭照舊是中文的【CSA 內控自評系統通知】，收件規則認得；越南文主旨在中文前面。
  return { subject: `${PREFIX}${viSubject ? `${viSubject} / ` : ''}${subject}`, html }
}
