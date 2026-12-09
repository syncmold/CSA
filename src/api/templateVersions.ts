// 自評範本管理 (Q154, Q158): the new tpl_* tables, apart from 題庫管理's questionnaire_template. Who may read or write,
// the four version states, the 自評單位 checks and the yearly 選用 are decided in the database (ADR-0001,
// supabase/migrations/20261225000000_template_versions.sql); this file only shapes requests.
import type { LastModifiedFields } from '../domain/lastModified'
import type { TemplateComponent } from './templates'
import { check } from './result'
import { supabase } from './supabase'

/** 編修中 → 待核定 → 生效 → 停用 (Q158 (1)). */
export type VersionStatus = 'editing' | 'pending' | 'effective' | 'retired'

/** 評估類別: a 組成要素, and for 控制作業 an 作業循環 (`cycle`). */
export interface Category {
  id: string
  component: TemplateComponent
  cycle: string | null
  position: number
}

/** A 範本版本 without its content: what the cards, the 範本版本庫 and the banner need. */
export interface VersionRow extends LastModifiedFields {
  id: string
  no: number
  status: VersionStatus
  from_no: number | null
  /** 改版說明 (Q158 (2)); empty on 第 1 版. */
  note: string
  /** 要素類's one 自評單位 for the whole template (Q158 (6)); null on 控制作業. */
  element_unit_id: string | null
  created_at: string
  created_by_name: string | null
  created_by: string | null
  submitted_at: string | null
  submitted_by: string | null
  submitted_by_name: string | null
  approved_at: string | null
  approved_by: string | null
  approved_by_name: string | null
  retired_at: string | null
}

export interface TemplateRow extends LastModifiedFields {
  id: string
  code: string
  name: string
  category_id: string
  /** The caller may change its content (copy, edit, submit, delete a version being edited): tpl_can_edit. */
  editable: boolean
  tpl_version: VersionRow[]
}

export interface PointRow {
  id: string
  key: string
  position: number
  text: string
  code: string | null
  is_reverse: boolean
  tpl_control_point_unit: { position: number; assessing_unit_id: string }[]
}

export interface SectionRow {
  id: string
  key: string
  position: number
  name: string
  level: number
  code: string | null
  tpl_control_point: PointRow[]
}

/** One 歷程 line; `reason` is the 退回原因 or the 改版說明 of a copy. */
export interface EventRow {
  id: number
  version_no: number | null
  kind: 'created' | 'copied' | 'submitted' | 'approved' | 'rejected' | 'retired' | 'deleted'
  reason: string | null
  at: string
  by: string | null
  by_name: string | null
}

/** A year's 範本選用 as it applies (tpl_selection_for): `source_year` is the year it was carried over from, or the year itself. */
export interface SelectionRow {
  plant_id: string
  category_id: string
  /** null when the plant has no such 自評項目 (not_applicable). */
  template_id: string | null
  /** The plant has no such 自評項目 (使用者 2026-12-01): not launched, not 未選用. */
  not_applicable: boolean
  source_year: number
}

/** A plant × category the year already launched (Q158 (4)): its 選用 is locked. Written by the launch, after the switchover. */
export interface LaunchRow {
  plant_id: string
  category_id: string
  template_id: string
  version_no: number
  launched_at: string
}

/** The content sent on a save: the version's whole tree in order (tpl_save_version). */
export interface SectionInput {
  key: string
  name: string
  level: number
  code: string | null
  points: { key: string; text: string; code: string | null; is_reverse: boolean; unit_ids: string[] }[]
}

const VERSION =
  'id,no,status,from_no,note,element_unit_id,created_at,created_by,created_by_name,submitted_at,submitted_by,submitted_by_name,approved_at,approved_by,approved_by_name,retired_at,updated_at,updated_by,updated_by_name'
const TEMPLATE = `id,code,name,category_id,editable,updated_at,updated_by,updated_by_name,tpl_version(${VERSION})`

export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from('tpl_category').select('id,component,cycle,position').order('position').returns<Category[]>()
  if (error) throw error
  return data
}

export async function fetchTemplateRows(): Promise<TemplateRow[]> {
  const { data, error } = await supabase.from('tpl_template').select(TEMPLATE).order('code').returns<TemplateRow[]>()
  if (error) throw error
  return data.map((t) => ({ ...t, tpl_version: [...t.tpl_version].sort((a, b) => a.no - b.no) }))
}

export async function fetchVersionContent(versionId: string): Promise<SectionRow[]> {
  const { data, error } = await supabase
    .from('tpl_section')
    .select('id,key,position,name,level,code,tpl_control_point(id,key,position,text,code,is_reverse,tpl_control_point_unit(position,assessing_unit_id))')
    .eq('version_id', versionId)
    .order('position')
    .returns<SectionRow[]>()
  if (error) throw error
  return data.map((s) => ({
    ...s,
    tpl_control_point: [...s.tpl_control_point]
      .sort((a, b) => a.position - b.position)
      .map((p) => ({ ...p, tpl_control_point_unit: [...p.tpl_control_point_unit].sort((a, b) => a.position - b.position) })),
  }))
}

/** The history that says whether a version is 退回 (我的待辦): its making, its 送核定 and its 退回, for these templates. */
export async function fetchRejectionEvents(templateIds: readonly string[]): Promise<(EventRow & { template_id: string })[]> {
  if (templateIds.length === 0) return []
  const { data, error } = await supabase
    .from('tpl_event')
    .select('id,template_id,version_no,kind,reason,at,by,by_name')
    .in('template_id', templateIds)
    .in('kind', ['created', 'copied', 'submitted', 'rejected'])
    .order('id', { ascending: true })
    .returns<(EventRow & { template_id: string })[]>()
  if (error) throw error
  return data
}

export async function fetchEvents(templateId: string): Promise<EventRow[]> {
  const { data, error } = await supabase
    .from('tpl_event')
    .select('id,version_no,kind,reason,at,by,by_name')
    .eq('template_id', templateId)
    .order('id', { ascending: false })
    .returns<EventRow[]>()
  if (error) throw error
  return data
}

/** The years that have a 選用 of their own (the others carry the one before over). */
export async function fetchSelectionYears(): Promise<number[]> {
  const { data, error } = await supabase.from('tpl_selection_year').select('year').order('year').returns<{ year: number }[]>()
  if (error) throw error
  return data.map((r) => r.year)
}

export async function fetchSelection(year: number): Promise<SelectionRow[]> {
  const { data, error } = await supabase.rpc('tpl_selection_for', { p_year: year })
  if (error) throw error
  return (data ?? []) as SelectionRow[]
}

export async function fetchLaunches(year: number): Promise<LaunchRow[]> {
  const { data, error } = await supabase.from('tpl_launch').select('plant_id,category_id,template_id,version_no,launched_at').eq('year', year).returns<LaunchRow[]>()
  if (error) throw error
  return data
}

export async function createTemplate(input: { categoryId: string; code: string; name: string }): Promise<string> {
  const { data, error } = await supabase.rpc('tpl_create_template', { p_category_id: input.categoryId, p_code: input.code, p_name: input.name })
  if (error) throw error
  return data as string
}

/** Saves the whole content of a version being edited; `expected` is the updated_at it was read with. Returns the new one. */
export async function saveVersion(input: { versionId: string; expected: string; elementUnitId: string | null; sections: SectionInput[] }): Promise<string> {
  const { data, error } = await supabase.rpc('tpl_save_version', {
    p_version_id: input.versionId,
    p_expected: input.expected,
    p_element_unit_id: input.elementUnitId,
    p_sections: input.sections,
  })
  if (error) throw error
  return data as string
}

/** Copies an 生效 or 停用 version into the next one (編修中); returns its number. */
export async function copyVersion(versionId: string, note: string): Promise<number> {
  const { data, error } = await supabase.rpc('tpl_copy_version', { p_version_id: versionId, p_note: note })
  if (error) throw error
  return data as number
}

export const submitVersion = (versionId: string) => check(supabase.rpc('tpl_submit_version', { p_version_id: versionId }))
export const approveVersion = (versionId: string) => check(supabase.rpc('tpl_approve_version', { p_version_id: versionId }))
export const rejectVersion = (versionId: string, reason: string) => check(supabase.rpc('tpl_reject_version', { p_version_id: versionId, p_reason: reason }))

/** Deletes a version being edited; true when it was the template's only one and the template went with it. */
export async function deleteVersion(versionId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('tpl_delete_version', { p_version_id: versionId })
  if (error) throw error
  return data as boolean
}

/** One cell's 選用: a template, the plant has no such 自評項目 (`notApplicable`), or neither (未選用). */
export const setSelection = (input: { year: number; plantId: string; categoryId: string; templateId: string | null; notApplicable?: boolean }) =>
  check(supabase.rpc('tpl_set_selection', {
    p_year: input.year, p_plant_id: input.plantId, p_category_id: input.categoryId, p_template_id: input.templateId, p_not_applicable: input.notApplicable ?? false,
  }))

/**
 * 廠區自評單位 (Q160 (3)): the 自評單位 one plant uses for one 控制要點 of a template instead of the 預設單位 on the
 * version, a row per unit. The 控制要點 is known by its `key`, the same in every version of the template.
 */
export interface PlantUnitRow {
  plant_id: string
  point_key: string
  position: number
  assessing_unit_id: string
}

export async function fetchPlantUnits(templateId: string): Promise<PlantUnitRow[]> {
  const { data, error } = await supabase
    .from('tpl_plant_unit')
    .select('plant_id,point_key,position,assessing_unit_id')
    .eq('template_id', templateId)
    .order('position')
    .returns<PlantUnitRow[]>()
  if (error) throw error
  return data
}

/** One plant's 自評單位 for one 控制要點, the whole set; none puts the plant back on the 預設單位. No new version. */
export const setPlantUnits = (input: { plantId: string; templateId: string; pointKey: string; unitIds: string[] }) =>
  check(supabase.rpc('tpl_set_plant_units', {
    p_plant_id: input.plantId, p_template_id: input.templateId, p_point_key: input.pointKey, p_unit_ids: input.unitIds,
  }))

/** 廠區自評單位 of a 要素類 template (Q160 (7)): the one unit a plant uses for the whole template instead of the version's. */
export interface PlantElementUnitRow {
  plant_id: string
  assessing_unit_id: string
}

export async function fetchPlantElementUnits(templateId: string): Promise<PlantElementUnitRow[]> {
  const { data, error } = await supabase.from('tpl_plant_element_unit').select('plant_id,assessing_unit_id').eq('template_id', templateId).returns<PlantElementUnitRow[]>()
  if (error) throw error
  return data
}

/** One plant's 自評單位 for a whole 要素類 template; null puts the plant back on the 預設單位. No new version. */
export const setPlantElementUnit = (input: { plantId: string; templateId: string; unitId: string | null }) =>
  check(supabase.rpc('tpl_set_plant_element_unit', { p_plant_id: input.plantId, p_template_id: input.templateId, p_unit_id: input.unitId }))

/** A plant that sets a 要素類 template's 自評單位 per 控制要點 instead of one for the whole template (Q170). */
export interface PlantPerPointRow {
  plant_id: string
}

export async function fetchPlantPerPoint(templateId: string): Promise<PlantPerPointRow[]> {
  const { data, error } = await supabase.from('tpl_plant_per_point').select('plant_id').eq('template_id', templateId).returns<PlantPerPointRow[]>()
  if (error) throw error
  return data
}

/** Turns 逐題指定 on or off for one plant's 要素類 template; off also drops what the plant set per 控制要點. No new version. */
export const setPlantPerPoint = (input: { plantId: string; templateId: string; on: boolean }) =>
  check(supabase.rpc('tpl_set_plant_per_point', { p_plant_id: input.plantId, p_template_id: input.templateId, p_on: input.on }))

/** The same set of 自評單位 for several 控制要點 of one plant at once (the ticked ones); all of them or none. */
export const setPlantUnitsMany = (input: { plantId: string; templateId: string; pointKeys: string[]; unitIds: string[] }) =>
  check(supabase.rpc('tpl_set_plant_units_many', {
    p_plant_id: input.plantId, p_template_id: input.templateId, p_point_keys: input.pointKeys, p_unit_ids: input.unitIds,
  }))

/** A year a version was launched in, and how many 自評表 went out with it (tpl_launch_years: summed in the database). */
export interface LaunchYearRow {
  template_id: string
  version_no: number
  year: number
  forms: number
}

export async function fetchLaunchYears(): Promise<LaunchYearRow[]> {
  const { data, error } = await supabase.rpc('tpl_launch_years')
  if (error) throw error
  return (data ?? []) as LaunchYearRow[]
}

/** A 自評範本 the next launch issues to one plant (`plant_next_templates`): the plant's 範本選用, in 評估類別 order. */
export interface PlantTemplate {
  id: string
  code: string
  name: string
  component: Category['component']
  /** 循環別 of its 評估類別; null on a 要素類 one. */
  cycle: string | null
  category_position: number
}

/**
 * What 簽核設定 lists for a plant (Q165): the 自評範本 its 範本選用 gives the next launch, with or without a route. The
 * 稽核室 reads them all; a 廠區管理員 only those with a route on their plant (the others are the 稽核室's to make).
 */
export async function fetchPlantNextTemplates(plantId: string): Promise<PlantTemplate[]> {
  const { data, error } = await supabase.rpc('plant_next_templates', { p_plant_id: plantId })
  if (error) throw error
  return (data ?? []) as PlantTemplate[]
}
