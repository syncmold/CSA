import { useQuery } from '@tanstack/react-query'
import {
  approveVersion, copyVersion, createTemplate, deleteVersion, fetchCategories, fetchEvents, fetchRejectionEvents, fetchLaunches, fetchLaunchYears, fetchPlantElementUnits, fetchPlantNextTemplates, fetchPlantPerPoint, fetchPlantUnits,
  fetchSelection, fetchSelectionYears, fetchTemplateRows, fetchVersionContent, rejectVersion, saveVersion, setPlantElementUnit, setPlantPerPoint, setPlantUnits, setPlantUnitsMany, setSelection, submitVersion,
} from '../api/templateVersions'
import { useWrite } from './useWrite'

/** Every query of 自評範本管理 starts with this, so a write can refresh them all at once: the page is small. */
const ROOT = 'tpl'
const ALL = [ROOT]

export function useCategories() {
  return useQuery({ queryKey: [ROOT, 'categories'], queryFn: fetchCategories, staleTime: 10 * 60_000 })
}

export function useTemplateRows() {
  return useQuery({ queryKey: [ROOT, 'templates'], queryFn: fetchTemplateRows })
}

export function useVersionContent(versionId: string | undefined) {
  return useQuery({ queryKey: [ROOT, 'content', versionId], queryFn: () => fetchVersionContent(versionId!), enabled: !!versionId })
}

export function useEvents(templateId: string | undefined) {
  return useQuery({ queryKey: [ROOT, 'events', templateId], queryFn: () => fetchEvents(templateId!), enabled: !!templateId })
}

/** The history 我的待辦 reads for 退回 versions, of the templates that have one 編修中 (none: no query). */
export function useRejectionEvents(templateIds: readonly string[], enabled: boolean) {
  return useQuery({
    queryKey: [ROOT, 'rejection-events', [...templateIds].sort()],
    queryFn: () => fetchRejectionEvents(templateIds),
    enabled: enabled && templateIds.length > 0,
  })
}

export function useSelectionYears() {
  return useQuery({ queryKey: [ROOT, 'selection-years'], queryFn: fetchSelectionYears })
}

export function useSelection(year: number | null) {
  return useQuery({ queryKey: [ROOT, 'selection', year], queryFn: () => fetchSelection(year!), enabled: year !== null })
}

export function useLaunches(year: number | null) {
  return useQuery({ queryKey: [ROOT, 'launches', year], queryFn: () => fetchLaunches(year!), enabled: year !== null })
}

/** The years each version was launched in. Empty while on trial (nothing launches yet). */
export function useLaunchYears() {
  return useQuery({ queryKey: [ROOT, 'launch-years'], queryFn: fetchLaunchYears })
}

/** The 自評範本 the next launch issues to a plant: 簽核設定's list (Q165). A change of 範本選用 refreshes it with the rest. */
export function usePlantNextTemplates(plantId: string) {
  return useQuery({ queryKey: [ROOT, 'plant-next-templates', plantId], queryFn: () => fetchPlantNextTemplates(plantId) })
}

/** A template's 廠區自評單位 (Q160): every plant's own units, for the 自評單位 tab and the 範本明細's notes. */
export function usePlantUnits(templateId: string | undefined) {
  return useQuery({ queryKey: [ROOT, 'plant-units', templateId], queryFn: () => fetchPlantUnits(templateId!), enabled: !!templateId })
}

/** The same for a 要素類 template: each plant's one unit for the whole template (Q160 (7)). */
export function usePlantElementUnits(templateId: string | undefined) {
  return useQuery({ queryKey: [ROOT, 'plant-units', 'element', templateId], queryFn: () => fetchPlantElementUnits(templateId!), enabled: !!templateId })
}

/** The plants that set this 要素類 template's units per 控制要點 (Q170). */
export function usePlantPerPoint(templateId: string | undefined) {
  return useQuery({ queryKey: [ROOT, 'plant-units', 'per-point', templateId], queryFn: () => fetchPlantPerPoint(templateId!), enabled: !!templateId })
}

/**
 * The writes. A save of content refreshes the template rows (their updated_at) and the content in the background: the
 * open editor keeps its own draft and the updated_at it got back, and a version opened again starts from what was saved.
 * Every other write refreshes the whole page's queries.
 */
export function useTemplateVersionWrites() {
  return {
    create: useWrite(createTemplate, [ALL]),
    save: useWrite(saveVersion, [[ROOT, 'templates'], [ROOT, 'content']]),
    copy: useWrite(copyVersion, [ALL]),
    submit: useWrite(submitVersion, [ALL]),
    approve: useWrite(approveVersion, [ALL]),
    reject: useWrite(rejectVersion, [ALL]),
    remove: useWrite(deleteVersion, [ALL]),
    select: useWrite(setSelection, [ALL]),
    plantUnits: useWrite(setPlantUnits, [[ROOT, 'plant-units']]),
    plantElementUnit: useWrite(setPlantElementUnit, [[ROOT, 'plant-units']]),
    plantPerPoint: useWrite(setPlantPerPoint, [[ROOT, 'plant-units']]),
    plantUnitsMany: useWrite(setPlantUnitsMany, [[ROOT, 'plant-units']]),
  }
}
