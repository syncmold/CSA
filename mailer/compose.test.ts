import { describe, expect, it } from 'vitest'
import { composeMail, type MailFacts } from './compose.ts'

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
    // 其他廠區只寫名稱，不帶代碼 OTHER（Q175）。
    expect(composeMail({ ...FACTS, factoryCode: 'OTHER', plantName: '其他廠區' }, 'https://x').html).not.toContain('OTHER')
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
