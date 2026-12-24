import { describe, expect, it } from 'vitest'
import { composeMail as compose, type ContentDictionaries, type MailFacts } from './compose.ts'

/** 資料庫譯文表（content_translation）裡這幾個名稱的譯文。 */
const DICTIONARIES: ContentDictionaries = {
  vi: { 監督: 'Giám sát', 自行檢查人員: 'Người tự đánh giá', 財會單位: 'Bộ phận Tài chính Kế toán' },
  th: { 監督: 'กิจกรรมการกำกับดูแล', 自行檢查人員: 'ผู้ประเมิน', 財會單位: 'หน่วยงานบัญชีและการเงิน' },
}
const composeMail = (m: MailFacts, site: string) => compose(m, site, DICTIONARIES)

const FACTS: MailFacts = {
  kind: 'turn', recipientName: '王小明', assessmentId: 'a1', year: 2026, dueDate: '2026-12-31',
  factoryCode: 'SY', plantName: '台北總公司', templateCode: 'CA-01', templateName: '採購及付款循環', stepName: '部門主管', returnComment: null,
}

describe('通知信的主旨與內文', () => {
  it.each([
    ['turn', '【CSA 內控自評系統通知】待辦自評表'],
    ['returned', '【CSA 內控自評系統通知】退回自評表'],
    ['reminder', '【CSA 內控自評系統通知】催辦自評表'],
    ['test', '【CSA 內控自評系統通知】測試信'],
  ] as const)('%s 的主旨是「%s」', (kind, subject) => {
    expect(composeMail({ ...FACTS, kind }, 'https://x').subject).toBe(subject)
  })

  it('輪到簽核：內文有廠區、範本與關卡、自評表連結與請勿回覆', () => {
    const { html } = composeMail(FACTS, 'https://csa.example.com/')
    expect(html).toContain('SY 台北總公司')
    // 其他公司只寫名稱，不帶代碼 OTHER（Q175）。
    expect(composeMail({ ...FACTS, factoryCode: 'OTHER', plantName: '其他公司' }, 'https://x').html).not.toContain('OTHER')
    expect(html).toContain('CA-01 採購及付款循環')
    expect(html).toContain('部門主管')
    expect(html).toContain('請前往 <a href="https://csa.example.com/assessments/a1">https://csa.example.com</a> 查看。')
    expect(html).toContain('王小明 您好')
    expect(html).toContain('請勿直接回覆')
  })

  it('退回信附退回原因；催辦信說等了 5 天', () => {
    const returned = composeMail({ ...FACTS, kind: 'returned', returnComment: '請補充' }, 'https://x').html
    expect(returned.indexOf('退回原因：')).toBeLessThan(returned.indexOf('<table'))
    expect(composeMail({ ...FACTS, kind: 'returned', returnComment: '第 3 題\n請補充' }, 'https://x').html).toContain('退回原因：</b>第 3 題<br>請補充')
    expect(composeMail({ ...FACTS, kind: 'reminder' }, 'https://x').html).toContain('等候您處理已滿 5 天')
  })

  it('資料庫來的字都跳脫', () => {
    const { html } = composeMail({ ...FACTS, kind: 'returned', recipientName: '<b>x</b>', returnComment: '<script>alert(1)</script>' }, 'https://x')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; 您好')
  })
})

describe('自評彙整、範本核定與截止日提醒（Q176）', () => {
  const SUMMARY: MailFacts = {
    ...FACTS, flow: 'summary', assessmentId: null, templateCode: null, templateName: null, stepName: null, dueDate: null,
    conclusion: 'satisfied_except', actorName: '周主管',
  }
  const TEMPLATE: MailFacts = {
    ...FACTS, flow: 'template', assessmentId: null, year: null, factoryCode: null, plantName: null, stepName: null, dueDate: null,
    tplTemplateId: 't1', versionNo: 2, categoryComponent: 'control_activities', categoryCycle: '採購及付款循環', actorName: '許稽核',
  }

  it('全廠區的彙整沒有勾選的結論：信裡不印「整體結論」那一列', () => {
    expect(composeMail(SUMMARY, 'https://x').html).toContain('整體結論')
    expect(composeMail({ ...SUMMARY, allPlants: true, conclusion: null }, 'https://x').html).not.toContain('整體結論')
  })

  it.each([
    ['assessment', 'deadline', '自評表即將截止'],
    ['summary', 'turn', '待簽核自評彙整'],
    ['summary', 'returned', '退回自評彙整'],
    ['summary', 'reminder', '催辦自評彙整'],
    ['template', 'turn', '待核定自評範本'],
    ['template', 'returned', '退回自評範本'],
    ['template', 'reminder', '催辦自評範本'],
  ] as const)('%s 的 %s 主旨是「%s」', (flow, kind, subject) => {
    expect(composeMail({ ...FACTS, flow, kind }, 'https://x').subject).toBe(`【CSA 內控自評系統通知】${subject}`)
  })

  it('截止日提醒：自評表的表格，說幾天後截止（補寄的照實際天數），不加底色', () => {
    const deadline = (daysLeft?: number | null) => composeMail({ ...FACTS, kind: 'deadline', dueDate: '2026-12-15', daysLeft }, 'https://x').html
    const html = deadline(5)
    expect(html).toContain('下面這份內控自評表將於 5 天後截止，目前仍在等候您處理')
    expect(deadline(2)).toContain('將於 2 天後截止')
    expect(deadline(0)).toContain('下面這份內控自評表今天截止，')
    expect(deadline()).toContain('下面這份內控自評表即將截止，')
    expect(html).toContain('2026-12-15')
    expect(html).not.toContain('background:#ffdcdc')
  })

  it('催辦的那一句整句淡紅底，三種對象都一樣；其他種類沒有', () => {
    for (const facts of [FACTS, SUMMARY, TEMPLATE]) {
      expect(composeMail({ ...facts, kind: 'reminder' }, 'https://x').html).toMatch(/<p><span style="background:#ffdcdc">下面這份.+已滿 5 天.+<\/span><\/p>/)
      expect(composeMail({ ...facts, kind: 'turn' }, 'https://x').html).not.toContain('#ffdcdc')
    }
  })

  it('自評彙整：年度、廠區、整體結論、發出人，連到那一份；全廠區那一份寫「全廠區」', () => {
    const { html } = composeMail(SUMMARY, 'https://csa.example.com')
    for (const text of ['SY 台北總公司', '除下列事項外，尚屬滿意', '發出人', '周主管']) expect(html).toContain(text)
    expect(html).not.toContain('目前關卡')
    expect(html).toContain('<a href="https://csa.example.com/admin/summary/2026/SY">https://csa.example.com</a>')
    const all = composeMail({ ...SUMMARY, allPlants: true, factoryCode: null, plantName: null }, 'https://csa.example.com').html
    expect(all).toContain('全廠區')
    // 其他公司的彙整也只寫名稱（Q175）。
    expect(composeMail({ ...SUMMARY, factoryCode: 'OTHER', plantName: '其他公司' }, 'https://x').html).not.toContain('>OTHER')
    expect(all).toContain('/admin/summary/2026/ALL"')
  })

  it('自評彙整被退回：退回原因在表格上面，寫退回人；催的是退回後的那一次也寫退回人', () => {
    const { html } = composeMail({ ...SUMMARY, kind: 'returned', returnComment: '請補充', actorName: '林董' }, 'https://x')
    expect(html.indexOf('退回原因：')).toBeLessThan(html.indexOf('<table'))
    expect(html).toContain('退回人')
    expect(html).not.toContain('發出人')
    expect(composeMail({ ...SUMMARY, kind: 'reminder', afterReturn: true }, 'https://x').html).toContain('退回人')
    expect(composeMail({ ...SUMMARY, kind: 'reminder' }, 'https://x').html).toContain('發出人')
  })

  it('範本核定：評估類別、範本、版本、送出人，連到那一版；要素類的評估類別是組成要素的名稱', () => {
    const { html } = composeMail(TEMPLATE, 'https://csa.example.com')
    for (const text of ['評估類別', '採購及付款循環', 'CA-01 採購及付款循環', '第 2 版', '送出人', '許稽核']) expect(html).toContain(text)
    expect(html).toContain('<a href="https://csa.example.com/admin/template-mgmt/t1?no=2">')
    expect(composeMail({ ...TEMPLATE, categoryComponent: 'risk_assessment', categoryCycle: null }, 'https://x').html).toContain('風險評估')
    expect(composeMail({ ...TEMPLATE, kind: 'returned', returnComment: '單位不對' }, 'https://x').html).toContain('退回人')
  })

  it('沒有的組合（自評彙整的截止日提醒）直接丟錯，不寄說不清楚的信', () => {
    expect(() => composeMail({ ...SUMMARY, kind: 'deadline' }, 'https://x')).toThrow('沒有這種通知信')
  })
})

describe('越南廠的自評表寄雙語（2026-12-18）', () => {
  const VN: MailFacts = { ...FACTS, factoryCode: 'VN', plantName: '越南廠', templateCode: 'M00_B00', templateName: '監督', stepName: '自行檢查人員－財會單位' }

  it('主旨：中文的開頭不變，越南文在中文前面', () => {
    expect(composeMail(VN, 'https://x').subject).toBe('【CSA 內控自評系統通知】Bảng tự đánh giá cần xử lý / 待辦自評表')
  })

  it('內文：越南文在上、中文在下；欄名兩種並列；範本與關卡名稱有譯文的越南文一行、中文一行', () => {
    const { html } = composeMail({ ...VN, kind: 'returned', returnComment: '請補充' }, 'https://csa.example.com')
    expect(html.indexOf('Kính gửi 王小明,')).toBeLessThan(html.indexOf('王小明 您好'))
    expect(html.indexOf('Vui lòng truy cập')).toBeLessThan(html.indexOf('請前往'))
    expect(html.indexOf('Thư này do hệ thống')).toBeLessThan(html.indexOf('請勿直接回覆'))
    expect(html).toContain('Lý do trả lại: / 退回原因：</b>請補充')
    expect(html).toContain('Năm / 年度')
    expect(html).toContain('M00_B00 Giám sát<br>M00_B00 監督')
    expect(html).toMatch(/ – .*<br>自行檢查人員－財會單位/)
    expect(html).toContain('href="https://csa.example.com/assessments/a1"')
  })

  it('截止日提醒照天數寫；催辦兩種語言都是淡紅底', () => {
    expect(composeMail({ ...VN, kind: 'deadline', daysLeft: 3 }, 'https://x').html).toContain('sẽ hết hạn sau 3 ngày')
    expect(composeMail({ ...VN, kind: 'deadline', daysLeft: 0 }, 'https://x').html).toContain('sẽ hết hạn hôm nay')
    expect(composeMail({ ...VN, kind: 'reminder' }, 'https://x').html.match(/#ffdcdc/g)).toHaveLength(2)
  })

  it('沒有譯文的名稱只寫中文；其他廠區、測試信照舊只有中文；越南廠的子代碼也寄雙語', () => {
    expect(composeMail({ ...VN, templateName: '沒有這份' }, 'https://x').html).toContain('>M00_B00 沒有這份<')
    // 譯文沒讀到（資料庫暫時讀不到）：信照寄，名稱只寫中文。
    expect(compose(VN, 'https://x').html).toContain('>M00_B00 監督<')
    expect(composeMail(FACTS, 'https://x').html).not.toContain('Kính gửi')
    expect(composeMail({ ...VN, kind: 'test' }, 'https://x').subject).toBe('【CSA 內控自評系統通知】測試信')
    expect(composeMail({ ...VN, factoryCode: 'vn-02' }, 'https://x').html).toContain('Kính gửi')
  })
})

describe('泰國兩廠的自評表寄雙語（泰文＋中文）', () => {
  const TH: MailFacts = { ...FACTS, factoryCode: 'TH', plantName: '泰國廠', templateCode: 'M00_B00', templateName: '監督', stepName: '自行檢查人員－財會單位' }

  it('主旨與內文：泰文在上、中文在下；範本與關卡名稱有譯文的泰文一行、中文一行', () => {
    expect(composeMail(TH, 'https://x').subject).toBe('【CSA 內控自評系統通知】แบบประเมินตนเองรอดำเนินการ / 待辦自評表')
    const { html } = composeMail({ ...TH, kind: 'returned', returnComment: '請補充' }, 'https://x')
    expect(html.indexOf('เรียน คุณ王小明')).toBeLessThan(html.indexOf('王小明 您好'))
    expect(html).toContain('เหตุผลที่ส่งกลับ: / 退回原因：</b>請補充')
    expect(html).toContain('ปี / 年度')
    expect(html).toContain('M00_B00 กิจกรรมการกำกับดูแล<br>M00_B00 監督')
    expect(html).toContain('ผู้ประเมิน – หน่วยงานบัญชีและการเงิน<br>自行檢查人員－財會單位')
  })

  it('陸合（LT）也寄泰文；截止日提醒照天數寫', () => {
    expect(composeMail({ ...TH, factoryCode: 'LT' }, 'https://x').html).toContain('เรียน คุณ')
    expect(composeMail({ ...TH, kind: 'deadline', daysLeft: 3 }, 'https://x').html).toContain('จะครบกำหนดในอีก 3 วัน')
    expect(composeMail({ ...TH, kind: 'deadline', daysLeft: 0 }, 'https://x').html).toContain('ครบกำหนดภายในวันนี้')
    expect(composeMail({ ...TH, kind: 'test' }, 'https://x').subject).toBe('【CSA 內控自評系統通知】測試信')
  })
})
