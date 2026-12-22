import { useMutation } from '@tanstack/react-query'
import { useEffect } from 'react'
import { fetchAssessmentPdfSource } from '../api/assessmentPdf'
import { fetchAssessingUnits } from '../api/assessingUnits'
import { fetchPlantCompanies } from '../api/plants'
import { fetchSummary } from '../api/summary'
import { fetchPlantElementUnits, fetchPlantPerPoint, fetchPlantUnits, fetchVersionContent, type Category } from '../api/templateVersions'
import { blankAssessment, blankFormFileName, formUnitIds } from '../domain/blankForm'
import { layoutOf, unitsPerPoint } from '../domain/templateVersions'
import { loadChunk } from '../loadChunk'
import { reportExportError } from '../usage/tracker'
import type { ShownPlant } from './usePlants'

let exporter: Promise<typeof import('../pdf/browserExport')> | null = null

function loadExporter() {
  exporter ??= import('../pdf/browserExport').catch((error: unknown) => {
    exporter = null // a failed fetch must not stick: the click tries again
    throw error
  })
  return exporter
}

/**
 * 匯出 PDF (#7): reads the 自評表 fresh, then builds and downloads the PDF, with or without the sign-off times
 * (Q109). Resolves false when RLS hides it.
 */
export function useExportPdf(assessmentId: string) {
  return useMutation({
    mutationFn: async (withSignedAt: boolean) => {
      const source = await fetchAssessmentPdfSource(assessmentId)
      if (!source) return false
      const { exportAssessmentPdf } = await loadChunk(loadExporter)
      await exportAssessmentPdf(source, withSignedAt)
      return true
    },
    // 使用紀錄 (Q163): a failed export shows on the 系統監控 page; the caller still tells the person.
    onError: (error) => reportExportError('assessment PDF', error),
  })
}

/**
 * 匯出 PDF of a 自評彙整 (Q174): reads it fresh, then builds and downloads the PDF. Resolves false when the database
 * no longer shows it.
 */
export function useExportSummaryPdf(year: number, factoryCode: string) {
  return useMutation({
    mutationFn: async () => {
      const detail = await fetchSummary(year, factoryCode)
      if (!detail) return false
      const { exportSummaryPdf } = await loadChunk(loadExporter)
      await exportSummaryPdf(detail)
      return true
    },
    onError: (error) => reportExportError('summary PDF', error),
  })
}

export interface BlankFormRequest {
  template: { id: string; code: string; name: string }
  category: Pick<Category, 'component'>
  versionId: string
  /** The version's unit for the whole of a 要素類 template. */
  elementUnitId: string | null
  year: number
  /** One file each, in this order. */
  plants: readonly ShownPlant[]
}

/**
 * 匯出空白表單 (範本版本庫, 使用者 2026-12-09): reads the version's content, the plants' own 自評單位, the unit names
 * and the companies fresh, then downloads one blank PDF per plant.
 */
export function useExportBlankForms() {
  return useMutation({
    mutationFn: async (r: BlankFormRequest) => {
      const perPoint = unitsPerPoint(r.category)
      const [content, plantUnits, plantElementUnits, plantPerPoint, units, companies] = await Promise.all([
        fetchVersionContent(r.versionId),
        // A 要素類 template has them too, for the plants on 逐題指定 (Q170).
        fetchPlantUnits(r.template.id),
        perPoint ? [] : fetchPlantElementUnits(r.template.id),
        perPoint ? [] : fetchPlantPerPoint(r.template.id),
        fetchAssessingUnits(),
        fetchPlantCompanies(r.plants.map((p) => p.id)),
      ])
      const names = new Map(units.map((u) => [u.id, u.name]))
      const unitName = (id: string) => names.get(id) ?? '—'
      const files = r.plants.map((plant) => {
        const unitIds = formUnitIds({ content, perPoint, elementUnitId: r.elementUnitId, plantId: plant.id, plantUnits, plantElementUnits, plantPerPoint })
        return {
          assessment: blankAssessment({ templateName: r.template.name, layout: layoutOf(r.category), year: r.year, content, unitIds, unitName }),
          company: companies.get(plant.id) ?? { name: '', logo_path: null },
          fileName: blankFormFileName(r.year, { ...plant, name: plant.zh_name }, r.template),
        }
      })
      const { exportBlankForms } = await loadChunk(loadExporter)
      await exportBlankForms(files)
    },
    onError: (error) => reportExportError('blank forms PDF', error),
  })
}

/**
 * Q135: once a 匯出 PDF button shows, fetches the exporter, pdfmake and the font in the background, so the
 * first export does not wait for them and still works after a deploy under the open tab. Once per tab; a failure is
 * left for the click, which tries again.
 */
export function usePreloadPdfExport() {
  useEffect(() => {
    const preload = () => void loadExporter().then((m) => m.preloadPdfEngine()).catch(() => {})
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 5_000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(preload, 1_000)
    return () => window.clearTimeout(id)
  }, [])
}
