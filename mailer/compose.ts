// 通知信的主旨與內文（Q168 (5)）。主旨已定案；🟡 內文是暫定的簡單版，之後只改這個檔。
// 內文是 HTML，所有來自資料庫的字都先跳脫。不放 Email、不放附件；連結只到網站上的那一張自評表（要登入才看得到內容）。

export type MailKind = 'turn' | 'returned' | 'reminder' | 'test'

export interface MailFacts {
  kind: MailKind
  recipientName: string | null
  assessmentId: string | null
  year: number | null
  dueDate: string | null
  factoryCode: string | null
  plantName: string | null
  templateCode: string | null
  templateName: string | null
  stepName: string | null
  returnComment: string | null
}

const PREFIX = '【CSA 內控自評系統通知】'

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** CSA 自己的廠區「其他廠區」的代碼：不給人看（Q175）。同 src/domain/plantChoice.ts 的 OTHER_PLANT（寄信程式不引用 app 的程式）。 */
const OTHER_PLANT = 'OTHER'

/** 廠區照畫面的寫法：「SY 台北總公司」；其他廠區只寫名稱（同 plantCodeName）。 */
const plantOf = (m: MailFacts) =>
  m.factoryCode === OTHER_PLANT && m.plantName ? m.plantName : [m.factoryCode, m.plantName].filter(Boolean).join(' ')

const FONT = "font-family:'Microsoft JhengHei',Arial,sans-serif;font-size:14px;line-height:1.6"

/** 主旨由使用者定案（2026-12-10）：每種通知固定一句，是哪一張表看內文。 */
const SUBJECTS: Record<MailKind, string> = {
  turn: '待辦自評表',
  returned: '退回自評表',
  reminder: '催辦自評表',
  test: '測試信',
}

function leadOf(m: MailFacts): string {
  switch (m.kind) {
    case 'turn':
      return '下面這份內控自評表已輪到您處理，請登入 CSA 內控自評平台填寫或簽核。'
    case 'returned':
      return '下面這份內控自評表已退回到您這一關，請依退回原因修正後再送出。'
    case 'reminder':
      return '下面這份內控自評表等候您處理已滿 5 天，請儘快登入 CSA 內控自評平台處理。'
    case 'test':
      return '這是 CSA 內控自評平台的測試信，收到代表系統可以正常寄出通知信。'
  }
}

/** 主旨與 HTML 內文；siteUrl 是網站首頁（不含結尾斜線也可以）。 */
export function composeMail(m: MailFacts, siteUrl: string): { subject: string; html: string } {
  const site = siteUrl.replace(/\/$/, '')
  const link = m.assessmentId ? `${site}/assessments/${encodeURIComponent(m.assessmentId)}` : site
  const rows: [string, string | number | null][] = m.kind === 'test' ? [] : [
    ['年度', m.year],
    ['廠區', plantOf(m)],
    ['自評範本', [m.templateCode, m.templateName].filter(Boolean).join(' ')],
    ['目前關卡', m.stepName],
    ['截止日', m.dueDate],
  ]
  // 像 Excel 的格線（2026-12-10 使用者定案）。格線與底色寫在每一格上：Outlook 不吃 <style>，也不一定吃 table 的邊框。
  // 格子裡的字也要自己寫字體與段落間距：Outlook 的表格不繼承外層的，會變成細明體、每列撐得很高。
  const cell = 'border:1px solid #bfbfbf;padding:6px 12px;text-align:left;vertical-align:top'
  const inCell = (text: string) => `<p style="margin:0;${FONT}">${text}</p>`
  const table = rows.length === 0 ? '' : `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:12px 0">${rows
    .map(([k, v]) => `<tr><td bgcolor="#f2f2f2" style="${cell};background:#f2f2f2;white-space:nowrap">${inCell(k)}</td><td style="${cell};min-width:200px">${inCell(escapeHtml(String(v ?? '')))}</td></tr>`)
    .join('')}</table>`
  // 退回原因是這封信的重點：放在表格上面、柔和黃底（2026-12-10 使用者決定）。
  const reason = m.kind === 'returned' && m.returnComment
    ? `<p style="margin:12px 0"><span style="background:#fff3a3"><b>退回原因：</b>${escapeHtml(m.returnComment).replace(/\r?\n/g, '<br>')}</span></p>`
    : ''
  const greeting = m.recipientName ? `${escapeHtml(m.recipientName)} 您好：` : '您好：'
  // 用一句文字帶連結，不做按鈕（2026-12-10 使用者決定）：Outlook 會把按鈕和上面的表格黏在一起。
  // 看得到的是網站首頁的網址，點下去直接到那一張自評表。字比內文（14px）大 5%（使用者決定）。
  const visit = `請前往 <a href="${escapeHtml(link)}">${escapeHtml(site)}</a> 查看。`
  const html = `<div style="${FONT};color:#222">
<p>${greeting}</p>
<p>${leadOf(m)}</p>
${reason}${table}
<p style="font-size:14.7px">${visit}</p>
<p>本信由系統自動寄出，請勿直接回覆。</p>
</div>`
  return { subject: `${PREFIX}${SUBJECTS[m.kind]}`, html }
}
