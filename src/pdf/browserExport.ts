// 匯出 PDF in the browser (Q45): pdfmake and the 7 MB Chinese font stay out of the main bundle and are fetched in
// the background once a 匯出 PDF button shows (Q135, `usePreloadPdfExport`). The font is embedded (as a subset) so
// the PDF reads the same on a computer without it, and the file is downloaded.
import fontUrl from '@expo-google-fonts/noto-sans-tc/400Regular/NotoSansTC_400Regular.ttf?url'
import type { AssessmentPdfSource } from '../api/assessmentPdf'
import type { PdfCompany } from '../api/plants'
import type { SummaryDetail } from '../api/summaryModel'
import type { BlankAssessment } from '../domain/blankForm'
import { safeFileName } from '../domain/fileName'
import { summaryFileName } from '../domain/summary'
import { renderAssessmentPdf } from './assessmentPdf'
import groupLogoUrl from './assets/group-logo.png'
import { PDF_FONT, type PdfEngine } from './engine'
import { renderSummaryPdf } from './summaryPdf'

let engine: Promise<PdfEngine> | null = null

function browserEngine(): Promise<PdfEngine> {
  engine ??= import('pdfmake')
    .then(({ default: pdfmake }) => {
      const font = new URL(fontUrl, window.location.href).href
      pdfmake.setFonts({ [PDF_FONT]: { normal: font, bold: font, italics: font, bolditalics: font } })
      // Only this app's own files (the font); images arrive as data URLs.
      pdfmake.setUrlAccessPolicy((url) => new URL(url).origin === window.location.origin)
      return pdfmake as unknown as PdfEngine
    })
    .catch((error: unknown) => {
      engine = null // a network blip must not break every later export in this tab
      throw error
    })
  return engine
}

let font: Promise<void> | null = null

/**
 * Q135: pdfmake and the font fetched ahead of the first export. The font lands in the browser's cache, where
 * pdfmake reads it at export time. A failure is not reported: the export fetches them again.
 */
export function preloadPdfEngine(): Promise<void> {
  font ??= fetch(fontUrl)
    .then((response) => {
      if (!response.ok) throw new Error(`font: HTTP ${response.status}`)
      return response.arrayBuffer()
    })
    .then(() => undefined)
    .catch((error: unknown) => {
      font = null
      throw error
    })
  return Promise.all([browserEngine(), font]).then(() => undefined)
}

/** An image the web app serves, as a data URL; undefined (the 版頭 leaves the space blank) when it cannot be read. */
async function dataUrl(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url)
    if (!response.ok) return undefined
    const blob = await response.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return undefined
  }
}

/** "2026_福清富群_02_採購及付款循環.pdf", or "…_不含簽核時間.pdf" for the version without sign-off times (Q109). */
export function pdfFileName(source: AssessmentPdfSource, withSignedAt: boolean): string {
  const a = source.assessment
  const name = `${a.annual_cycle.year}_${a.plant.name}_${a.template_code}_${a.template_name}${withSignedAt ? '' : '_不含簽核時間'}`
  return safeFileName(`${name}.pdf`)
}

/** A company's logo (a path the web app serves), as a data URL. */
const companyLogo = (logoPath: string | null) => (logoPath ? dataUrl(`${import.meta.env.BASE_URL}${logoPath}`) : Promise.resolve(undefined))

function download(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName })
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Builds and downloads the PDF, with or without the sign-off times (Q109). */
export async function exportAssessmentPdf(source: AssessmentPdfSource, withSignedAt: boolean): Promise<void> {
  const [pdfEngine, group, company] = await Promise.all([browserEngine(), dataUrl(groupLogoUrl), companyLogo(source.company.logo_path)])
  const bytes = await renderAssessmentPdf(
    {
      assessment: source.assessment,
      signoffs: source.signoffs,
      changes: source.changes,
      companyName: source.company.name,
      plantNote: source.plantNote,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      withSignedAt,
      logos: { group, company },
    },
    pdfEngine,
  )
  download(bytes, pdfFileName(source, withSignedAt))
}

/** One plant's 空白表單 (範本版本庫): its blank 自評表, its company for the 版頭 and the file it is saved as. */
export interface BlankFormFile {
  assessment: BlankAssessment
  company: PdfCompany
  fileName: string
}

/** A browser may drop a download that comes right after another one; a short pause between them keeps each. */
const BETWEEN_DOWNLOADS_MS = 400

/**
 * Builds and downloads each plant's 空白表單 as a file of its own (使用者 2026-12-09), one after another. With more
 * than one the browser may ask once whether the site may download several files.
 */
export async function exportBlankForms(files: readonly BlankFormFile[]): Promise<void> {
  const [pdfEngine, group] = await Promise.all([browserEngine(), dataUrl(groupLogoUrl)])
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  // Most plants share a company logo: each is read once.
  const logos = new Map<string | null, Promise<string | undefined>>()
  for (const [i, file] of files.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, BETWEEN_DOWNLOADS_MS))
    const path = file.company.logo_path
    if (!logos.has(path)) logos.set(path, companyLogo(path))
    const company = await logos.get(path)
    const bytes = await renderAssessmentPdf(
      { assessment: file.assessment, signoffs: [], changes: [], companyName: file.company.name, timeZone, withSignedAt: false, blank: true, logos: { group, company } },
      pdfEngine,
    )
    download(bytes, file.fileName)
  }
}

/** Builds and downloads one plant's 自評彙整 (Q174) as it stands in `detail`. */
export async function exportSummaryPdf(detail: SummaryDetail): Promise<void> {
  const [pdfEngine, group, company] = await Promise.all([browserEngine(), dataUrl(groupLogoUrl), companyLogo(detail.company.logo_path)])
  const bytes = await renderSummaryPdf(
    { detail, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, logos: { group, company } },
    pdfEngine,
  )
  download(bytes, summaryFileName(detail))
}
