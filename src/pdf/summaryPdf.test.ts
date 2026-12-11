// 自評彙整的 PDF (Q174): a fixed 彙整 goes in and the test reads the printed text of the PDF that comes out.
import { describe, expect, it } from 'vitest'
import type { SummaryForm, SummarySignoff } from '../api/summaryModel'
import { renderSummaryPdf, type SummaryPdfInput } from './summaryPdf'
import { nodePdfEngine } from './testing/nodeEngine'
import { allText, readPdf } from './testing/pdfText'

const engine = nodePdfEngine()
/** The reader turns a full-width space into a plain one: compare without spaces. */
const bare = (text: string) => text.replace(/\s/g, '')

const form = (code: string, name: string, layout: SummaryForm['layout'], units: SummaryForm['units']): SummaryForm => ({
  assessment_id: code, code, name, layout, status: 'closed', closed_at: '2026-12-01T02:00:00Z', units,
})
const signoff = (serial_no: number, action: SummarySignoff['action'], name: string, comment: string | null, at: string): SummarySignoff => ({
  serial_no, action, signer_emp_id: `E${serial_no}`, signer_name: name, comment, signed_at: at,
})

const input = (signoffs: SummarySignoff[]): SummaryPdfInput => ({
  timeZone: 'Asia/Taipei',
  detail: {
    year: 2026,
    plant: { id: 'p', factory_code: 'FQ', name: '福清富群' },
    chair: { emp_id: 'E9', name: '董事長甲' },
    forms: [
      form('FQ-A', '控制環境', 'element', [{ unit: '管理單位', conclusion: 'satisfied', exceptions: null }]),
      form('FQ-02', '採購及付款循環', 'control_activity', [
        { unit: '採購單位', conclusion: 'satisfied_except', exceptions: '兩家新供應商評鑑表補簽中' },
        { unit: '財會單位', conclusion: 'satisfied', exceptions: null },
      ]),
    ],
    plants: [],
    conclusion: 'satisfied_except',
    signoffs,
  },
})

describe('自評彙整 PDF', () => {
  it('A4 直式：版頭、每張自評表各單位的整體結論、整體自評結論、董事長意見（沒寫印「無」）、兩格簽核欄', async () => {
    const pages = await readPdf(await renderSummaryPdf(input([
      signoff(11, 'issue', '稽核主管甲', '例外事項已列入追蹤', '2026-12-15T06:20:00Z'),
      signoff(12, 'approve', '董事長甲', null, '2026-12-18T02:05:00Z'),
    ]), engine))
    expect(pages).toHaveLength(1)
    expect([Math.round(pages[0]!.width), Math.round(pages[0]!.height)]).toEqual([595, 842])
    expect(pages[0]!.lines.slice(0, 2).map(bare)).toEqual(['信錦企業股份有限公司', '2026年度內部控制自行評估問卷彙總表'])
    const text = bare(allText(pages))
    for (const part of [
      '公司別：FQ 福清富群', '自評表：2 份（全部結案）', '自評項目', '需採行之改善措施', '要素類', '控制活動類', 'FQ-02 採購及付款循環', '採購單位', '除下列事項外，尚屬滿意',
      '兩家新供應商評鑑表補簽中', '整體自評結論', '例外事項已列入追蹤', '董事長意見', '無', '稽核主管甲', '2026-12-15 14:20　簽核記錄 11', '董事長甲', '2026-12-18 10:05　簽核記錄 12',
      '簽核以系統紀錄為憑',
    ]) expect(text).toContain(bare(part))
    expect(text).not.toContain('意見：')
  }, 30_000)

  it('順序：整體自評結論、董事長意見、簽核欄（董事長在左、稽核主管在右）', async () => {
    const text = bare(allText(await readPdf(await renderSummaryPdf(input([
      signoff(11, 'issue', '稽核主管甲', '例外事項已列入追蹤', '2026-12-15T06:20:00Z'),
      signoff(12, 'approve', '董事長甲', '同意', '2026-12-18T02:05:00Z'),
    ]), engine))))
    const at = (part: string) => text.lastIndexOf(bare(part))
    const order = ['財會單位', '整體自評結論', '例外事項已列入追蹤', '董事長意見', '同意', '董事長稽核主管', '簽核記錄12', '簽核記錄11']
    order.forEach((part) => expect(at(part), part).toBeGreaterThan(-1))
    order.slice(1).forEach((part, i) => expect(at(order[i]!), `${order[i]} → ${part}`).toBeLessThan(at(part)))
  }, 30_000)

  it('全廠區（集團彙總報告）：公司別兩欄並排，集團整體自評結論是稽核主管寫的說明（不印勾選的結論），董事長意見沒寫印「無」', async () => {
    const base = input([
      signoff(21, 'issue', '稽核主管甲', '集團內部控制制度之設計及執行均屬有效', '2026-12-20T02:00:00Z'),
      signoff(22, 'approve', '董事長甲', null, '2026-12-21T02:00:00Z'),
    ])
    const pages = await readPdf(await renderSummaryPdf({
      ...base,
      detail: {
        ...base.detail, plant: { id: null, factory_code: 'ALL', name: '全廠區' }, conclusion: null,
        plants: [
          { factory_code: 'FQ', plant_name: '福清富群', status: 'approved', conclusion: 'satisfied_except', exceptions: '盤點差異追蹤中' },
          { factory_code: 'SY', plant_name: '台北總公司', status: 'signing', conclusion: 'satisfied', exceptions: '只是備註' },
          { factory_code: 'JS', plant_name: '中山富鴻齊', status: 'signing', conclusion: 'satisfied', exceptions: null },
        ],
      },
    }, engine))
    expect(pages[0]!.lines.slice(0, 2).map(bare)).toEqual(['信錦企業股份有限公司', '2026年度集團內部控制自行評估問卷彙總報告'])
    const text = bare(allText(pages))
    for (const part of [
      '公司別各公司整體自評結論公司別各公司整體自評結論', 'FQ 福清富群', '除下列事項外，尚屬滿意', '盤點差異追蹤中', 'SY 台北總公司', 'JS 中山富鴻齊',
      '集團整體自評結論', '集團內部控制制度之設計及執行均屬有效', '董事長意見', '無', '簽核記錄 21', '簽核記錄 22',
    ]) expect(text).toContain(bare(part))
    // 「尚屬滿意」的廠區不印說明。
    expect(text).not.toContain('只是備註')
    expect(text.indexOf(bare('SY 台北總公司'))).toBeLessThan(text.lastIndexOf('集團整體自評結論'))
    expect(text.lastIndexOf('集團整體自評結論')).toBeLessThan(text.indexOf('董事長意見'))
    expect(text).not.toContain('採購及付款循環')
    expect(text).not.toContain('公司別：')
  }, 30_000)

  it('退回後重新發出、董事長還沒簽：只印最後一次發出，董事長意見與簽名空白', async () => {
    const pages = await readPdf(await renderSummaryPdf(input([
      signoff(11, 'issue', '稽核主管甲', '第一次', '2026-12-15T06:20:00Z'),
      signoff(12, 'return', '董事長甲', '請補充', '2026-12-16T02:00:00Z'),
      signoff(13, 'issue', '稽核主管甲', '已補充', '2026-12-17T02:00:00Z'),
    ]), engine))
    const text = bare(allText(pages))
    expect(text).toContain('已補充')
    expect(text).toContain('簽核記錄13')
    expect(text).not.toContain('第一次')
    expect(text).not.toContain('簽核記錄12')
    expect(text).not.toContain('董事長甲')
    expect(text).not.toContain('請補充')
  }, 30_000)
})
