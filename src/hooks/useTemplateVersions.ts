import { useQuery } from '@tanstack/react-query'
import {
  approveVersion, copyVersion, createTemplate, deleteVersion, fetchCategories, fetchEvents, fetchLaunches, fetchLaunchPreview, fetchSelection,
  fetchSelectionYears, fetchTemplateRows, fetchVersionContent, rejectVersion, saveVersion, setSelection, submitVersion,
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

export function useSelectionYears() {
  return useQuery({ queryKey: [ROOT, 'selection-years'], queryFn: fetchSelectionYears })
}

export function useSelection(year: number | null) {
  return useQuery({ queryKey: [ROOT, 'selection', year], queryFn: () => fetchSelection(year!), enabled: year !== null })
}

export function useLaunches(year: number | null) {
  return useQuery({ queryKey: [ROOT, 'launches', year], queryFn: () => fetchLaunches(year!), enabled: year !== null })
}

export function useLaunchPreview(year: number | null, enabled: boolean) {
  return useQuery({ queryKey: [ROOT, 'preview', year], queryFn: () => fetchLaunchPreview(year!), enabled: enabled && year !== null })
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
  }
}
