// 自評彙整的 PDF (Q174): one plant's 自評彙整 of one 年度 in, an A4 portrait page out: every 自評表's 整體結論 by
// 自評單位, then the 整體自評結論, the 董事長意見 and the 簽核欄 (董事長 and 稽核主管). 方案A (🔴 OPEN-1 暫行): the sign-offs are system
// records printed with their time and 簽核記錄編號; there is no digital signature on the file.
import type { Content, TableCell, TableLayout, TDocumentDefinitions } from 'pdfmake/interfaces'
import type { SummaryDetail, SummarySignoff } from '../api/summaryModel'
import { ALL_PLANTS, groupForms, standingSignoffs, summaryPlantLabel } from '../domain/summary'
import { PDF_FONT, type PdfEngine } from './engine'
import { formatSignedAt, HEADER_FONT_SIZE, PAGE_MARGIN, RULE_WIDTH, TABLE_FONT_SIZE } from './print'

export interface SummaryPdfInput {
  detail: Pick<SummaryDetail, 'year' | 'plant' | 'forms' | 'plants' | 'conclusion' | 'signoffs' | 'chair'>
  /** IANA zone the sign-off times are printed in. */
  timeZone: string
  /** Image data URL for the header: the group logo on the left. No company logo: the header is the parent company's. */
  logos?: { group?: string }
}

/** Width between the side margins of an A4 portrait page (595pt wide). */
const CONTENT_WIDTH = 595 - 2 * PAGE_MARGIN
const LOGO_WIDTH = 72
const GROUP_LOGO: [number, number] = [66, 45]
const HEADER_BAR = CONTENT_WIDTH * 0.585
const HEADER_BAR_COLOR = '#cc0000'
const GROUP_FILL = '#eeeeee'
const PADDED: TableLayout = { hLineWidth: () => RULE_WIDTH, vLineWidth: () => RULE_WIDTH, paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 3, paddingBottom: () => 3 }

const LAYOUT_NAME = { element: '要素類', control_activity: '控制活動類' } as const
const CONCLUSION = { satisfied: '尚屬滿意', satisfied_except: '除下列事項外，尚屬滿意' } as const

/** Every 彙總表 is headed by the group's parent company, whichever plant it is of (2026-12-10 使用者指定). */
export const SUMMARY_PDF_COMPANY = '信錦企業股份有限公司'
export const SUMMARY_PDF_TITLE = (year: number) => `${year} 年度內部控制自行評估問卷彙總表`
/** The 全廠區 one. */
export const SUMMARY_PDF_GROUP_TITLE = (year: number) => `${year} 年度集團內部控制自行評估問卷彙總報告`

function header(input: SummaryPdfInput): Content {
  const logo = (image: string | undefined, fit: [number, number], alignment: 'left' | 'right'): Content =>
    (image ? { image, fit, width: LOGO_WIDTH, alignment } : { text: '', width: LOGO_WIDTH }) as Content
  return {
    margin: [PAGE_MARGIN, 14, PAGE_MARGIN, 0],
    stack: [
      {
        columns: [
          logo(input.logos?.group, GROUP_LOGO, 'left'),
          {
            width: '*',
            margin: [0, 8, 0, 0],
            stack: [
              { text: SUMMARY_PDF_COMPANY, alignment: 'center', fontSize: HEADER_FONT_SIZE },
              { text: (input.detail.plant.factory_code === ALL_PLANTS ? SUMMARY_PDF_GROUP_TITLE : SUMMARY_PDF_TITLE)(input.detail.year), alignment: 'center', fontSize: HEADER_FONT_SIZE },
            ],
          },
          // Nothing on the right; the empty column keeps the titles centred on the page.
          logo(undefined, GROUP_LOGO, 'right'),
        ],
      },
      {
        canvas: [
          { type: 'rect', x: 0, y: 2, w: HEADER_BAR, h: 5, color: HEADER_BAR_COLOR },
          { type: 'line', x1: HEADER_BAR, y1: 2.25, x2: CONTENT_WIDTH, y2: 2.25, lineWidth: 0.5, lineColor: HEADER_BAR_COLOR },
        ],
      },
    ],
  }
}

function conclusionTable(input: SummaryPdfInput): Content {
  const head = ['自評項目', '自評單位', '整體結論', '需採行之改善措施'].map((text): TableCell => ({ text, alignment: 'center', fillColor: GROUP_FILL }))
  const body: TableCell[][] = [head]
  for (const group of groupForms(input.detail.forms)) {
    body.push([{ text: LAYOUT_NAME[group.layout], colSpan: 4, fillColor: GROUP_FILL }, {}, {}, {}])
    for (const form of group.forms) {
      const title = `${form.code} ${form.name}`
      // A 自評表 nobody concluded on (none should be, once all are 結案) still prints its row.
      const units = form.units.length ? form.units : [null]
      units.forEach((u, i) => {
        body.push([
          i === 0 ? { text: title, rowSpan: units.length } : {},
          { text: u?.unit ?? '—' },
          { text: u ? CONCLUSION[u.conclusion] : '—' },
          { text: u?.exceptions ?? '' },
        ])
      })
    }
  }
  return { table: { headerRows: 1, dontBreakRows: true, widths: ['30%', '16%', '24%', '*'], body }, layout: PADDED }
}

/** 「尚屬滿意」, or 「除下列事項外，尚屬滿意」 with what the exceptions are under it. */
const concluded = (conclusion: SummaryDetail['conclusion'], note: string | null | undefined): TableCell =>
  conclusion ? { stack: [{ text: CONCLUSION[conclusion] }, ...(note && conclusion === 'satisfied_except' ? [{ text: note }] : [])] } : { text: '—' }

/**
 * The 全廠區 彙整 (集團彙總報告): the 整體結論 the 稽核主管 chose when issuing each company's 彙整, two companies a
 * row (the first half down the left, the rest down the right).
 */
function groupReportTable(input: SummaryPdfInput): Content {
  const { plants } = input.detail
  const head = (text: string): TableCell => ({ text, alignment: 'center', fillColor: GROUP_FILL })
  const pair = (p: (typeof plants)[number] | undefined): TableCell[] =>
    p ? [{ text: summaryPlantLabel(p.factory_code, p.plant_name) }, concluded(p.conclusion, p.exceptions)] : [{ text: '' }, { text: '' }]
  const rows = Math.ceil(plants.length / 2)
  const body: TableCell[][] = [
    [head('公司別'), head('各公司整體自評結論'), head('公司別'), head('各公司整體自評結論')],
    ...Array.from({ length: rows }, (_, i) => [...pair(plants[i]), ...pair(plants[rows + i])]),
  ]
  return { table: { headerRows: 1, dontBreakRows: true, widths: ['19%', '31%', '19%', '*'], body }, layout: PADDED }
}

function signedCell(role: string, name: string | null | undefined, signoff: SummarySignoff | null, timeZone: string): TableCell {
  if (!signoff) return { text: '', margin: [0, 16, 0, 16] }
  return {
    alignment: 'center',
    margin: [0, 8, 0, 8],
    stack: [
      { text: signoff.signer_name ?? name ?? signoff.signer_emp_id, fontSize: HEADER_FONT_SIZE },
      { text: `${formatSignedAt(signoff.signed_at, timeZone)}　簽核記錄 ${signoff.serial_no}`, fontSize: 8, margin: [0, 2, 0, 0] },
    ],
    // For whoever reads the PDF's text: which box this is.
    id: role,
  } as TableCell
}

/**
 * What closes both PDFs, joined to the table above: the 稽核主管's 整體自評結論 (the plant's is the one chosen plus
 * an optional 說明; the 集團's is written out, not chosen), the 董事長意見 (「無」 when he signed without one, empty
 * until he signs), then the two signature boxes: 董事長 on the left, 稽核主管 on the right.
 */
function closingTable(input: SummaryPdfInput): Content {
  const all = input.detail.plant.factory_code === ALL_PLANTS
  const { issue, approve } = standingSignoffs(input.detail.signoffs)
  const { conclusion } = input.detail
  const band = (text: string): TableCell => ({ text, alignment: 'center', fillColor: GROUP_FILL })
  const padded = (cell: TableCell): TableCell => ({ ...(cell as object), margin: [0, 6, 0, 6] }) as TableCell
  const statement = [...(conclusion ? [{ text: CONCLUSION[conclusion] }] : []), ...(issue?.comment ? [{ text: issue.comment }] : [])]
  // Each table sits over the bottom rule of the one above, so they read as one table. The texts may run long and
  // break across pages; the signature boxes stay in one piece.
  const joined: [number, number, number, number] = [0, -RULE_WIDTH, 0, 0]
  return {
    stack: [
      {
        margin: joined,
        table: {
          widths: ['*'],
          body: [
            [band(all ? '集團整體自評結論' : '整體自評結論')],
            [padded(statement.length ? { stack: statement } : { text: ' ' })],
            [band('董事長意見')],
            [padded(approve ? (approve.comment ? { text: approve.comment } : { text: '無', alignment: 'center' }) : { text: ' ' })],
          ],
        },
        layout: PADDED,
      },
      {
        unbreakable: true,
        margin: joined,
        table: {
          widths: ['*', '*'],
          body: [
            [band('董事長'), band('稽核主管')],
            [signedCell('chair', input.detail.chair?.name, approve, input.timeZone), signedCell('issuer', null, issue, input.timeZone)],
          ],
        },
        layout: PADDED,
      },
      { text: '本表由 CSA 內控自評簽核系統產生，簽核以系統紀錄為憑。', fontSize: 8, margin: [0, 6, 0, 0] },
    ],
  }
}

export function summaryDocument(input: SummaryPdfInput): TDocumentDefinitions {
  const { detail } = input
  const plant = summaryPlantLabel(detail.plant.factory_code, detail.plant.name)
  const all = detail.plant.factory_code === ALL_PLANTS
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [PAGE_MARGIN, 74, PAGE_MARGIN, 36],
    defaultStyle: { font: PDF_FONT, fontSize: TABLE_FONT_SIZE },
    header: (): Content => header(input),
    footer: (page: number, pages: number): Content => ({ text: `${page} / ${pages}`, alignment: 'center', margin: [0, 10, 0, 0] }),
    content: [
      ...(all
        ? [groupReportTable(input)]
        : [
            {
              columns: [
                { text: `公司別：${plant}` },
                // Only a 彙整 whose 自評表 are all 結案 is ever issued.
                { text: `自評表：${detail.forms.length} 份（全部結案）`, alignment: 'right' as const },
              ],
              margin: [0, 0, 0, 6] as [number, number, number, number],
            },
            conclusionTable(input),
          ]),
      closingTable(input),
    ],
  }
}

/** The PDF of one 自評彙整 as it stands in `input`. */
export async function renderSummaryPdf(input: SummaryPdfInput, engine: PdfEngine): Promise<Uint8Array> {
  return new Uint8Array(await engine.createPdf(summaryDocument(input)).getBuffer())
}
