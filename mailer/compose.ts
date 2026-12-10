// 通知信的主旨與內文（Q168 (5)）。🟡 暫定的簡單版：正式的字句與版面另外設計，到時只改這個檔。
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

const PREFIX = '[CSA 內控自評]'

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** 廠區照畫面的寫法：「SY 台北總公司」。 */
const plantOf = (m: MailFacts) => [m.factoryCode, m.plantName].filter(Boolean).join(' ')

function subjectOf(m: MailFacts): string {
  const what = [plantOf(m), m.templateName].filter(Boolean).join(' ')
  switch (m.kind) {
    case 'turn':
      return `${PREFIX} 輪到您處理：${what}（${m.stepName ?? ''}）`
    case 'returned':
      return `${PREFIX} 自評表已退回給您：${what}（${m.stepName ?? ''}）`
    case 'reminder':
      return `${PREFIX} 提醒：${what} 等候您處理已滿 5 天`
    case 'test':
      return `${PREFIX} 測試信`
  }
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
  const table = rows.length === 0 ? '' : `<table style="border-collapse:collapse;margin:12px 0">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#666">${k}</td><td style="padding:4px 0">${escapeHtml(String(v ?? ''))}</td></tr>`)
    .join('')}</table>`
  const reason = m.kind === 'returned' && m.returnComment
    ? `<p style="margin:12px 0"><b>退回原因：</b>${escapeHtml(m.returnComment).replace(/\r?\n/g, '<br>')}</p>`
    : ''
  const greeting = m.recipientName ? `${escapeHtml(m.recipientName)} 您好：` : '您好：'
  const html = `<div style="font-family:'Microsoft JhengHei',Arial,sans-serif;font-size:14px;color:#222;line-height:1.6">
<p>${greeting}</p>
<p>${leadOf(m)}</p>
${table}${reason}
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:8px 16px;background:#6444b8;color:#fff;text-decoration:none;border-radius:4px">開啟 CSA 內控自評平台</a></p>
<p style="color:#888;font-size:12px;margin-top:24px">此信由 CSA 內控自評平台自動寄出，請勿直接回覆。</p>
</div>`
  return { subject: subjectOf(m), html }
}
