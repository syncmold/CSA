// 自評範本管理 (Q154, Q158): what the page works out from what it read. The rules (who may change what, the four
// states, the checks before 送核定) are in the database (ADR-0001); these only arrange and compare for showing.
import type { TFunction } from 'i18next'
import type { Category, PreviewRow, SectionInput, SectionRow, SelectionRow, TemplateRow, VersionRow, VersionStatus } from '../api/templateVersions'
import type { TemplateComponent } from '../api/templates'
import type { Ink } from '../theme'
import { modifiedBy } from './lastModified'
import { COMPONENTS, writeErrorMessage } from './templates'

/** 評估類別 as the page writes it: 「控制環境」, 「控制作業－採購及付款循環」. */
export function categoryLabel(t: TFunction, category: Pick<Category, 'component' | 'cycle'>): string {
  const component = t(`common:templates.components.${category.component}`)
  return category.cycle ? `${component}－${category.cycle}` : component
}

/** The short form a column head or a cell has room for: the cycle, or the 組成要素. */
export function categoryShort(t: TFunction, category: Pick<Category, 'component' | 'cycle'>): string {
  return category.cycle ?? t(`common:templates.components.${category.component}`)
}

/** 控制作業 templates set 自評單位 per 控制要點; the other four one for the whole template (Q158 (6)). */
export const unitsPerPoint = (category: Pick<Category, 'component'>) => category.component === 'control_activities'

/** The categories under each 組成要素, in the law's order; a 組成要素 without categories is left out. */
export function categoriesByComponent(categories: readonly Category[]): { component: TemplateComponent; categories: Category[] }[] {
  return COMPONENTS.map((component) => ({ component, categories: categories.filter((c) => c.component === component) })).filter((g) => g.categories.length)
}

export const effectiveVersion = (t: Pick<TemplateRow, 'tpl_version'>): VersionRow | undefined => t.tpl_version.find((v) => v.status === 'effective')

/** The one 編修中 or 待核定 version, if any (the database allows one at a time). */
export const openVersion = (t: Pick<TemplateRow, 'tpl_version'>): VersionRow | undefined =>
  t.tpl_version.find((v) => v.status === 'editing' || v.status === 'pending')

export const latestVersion = (t: Pick<TemplateRow, 'tpl_version'>): VersionRow | undefined => t.tpl_version[t.tpl_version.length - 1]

/** The version a template page opens on: the open one (there is work to do), else the effective one, else the latest. */
export const defaultVersion = (t: Pick<TemplateRow, 'tpl_version'>): VersionRow | undefined => openVersion(t) ?? effectiveVersion(t) ?? latestVersion(t)

export const nextVersionNo = (t: Pick<TemplateRow, 'tpl_version'>): number => (latestVersion(t)?.no ?? 0) + 1

/** Versions waiting for the 稽核主管 (Q158 (2)): the 範本版本庫 tab's badge and its 待核定 filter. */
export function pendingTemplates(templates: readonly TemplateRow[]): TemplateRow[] {
  return templates.filter((t) => t.tpl_version.some((v) => v.status === 'pending'))
}

/** One 範本選用 cell, plant × category: the lookups' key and the `?cell=` a link points at. */
export const cellKey = (plantId: string, categoryId: string) => `${plantId}|${categoryId}`

/** A year's 選用 as a lookup by plant and category: the row (a template, or 本廠沒有), or nothing (未選用). */
export function selectionIndex(rows: readonly SelectionRow[]): (plantId: string, categoryId: string) => SelectionRow | undefined {
  const map = new Map(rows.map((r) => [cellKey(r.plant_id, r.category_id), r]))
  return (plantId, categoryId) => map.get(cellKey(plantId, categoryId))
}

/** The plants (in the given order) that chose this template in the year's 選用. */
export function plantsChoosing<P extends { id: string }>(templateId: string, selection: readonly SelectionRow[], plants: readonly P[]): P[] {
  const chosen = new Set(selection.filter((r) => r.template_id === templateId).map((r) => r.plant_id))
  return plants.filter((p) => chosen.has(p.id))
}

/**
 * The tint of each template in one 評估類別's row of 範本選用 (使用者 2026-12-01): the most used template gets the
 * first, ties in the order they first appear, and past the last tint they start over.
 */
export function rowTints(templateIds: readonly (string | undefined)[], tints: number): Map<string, number> {
  const counts = new Map<string, number>()
  for (const id of templateIds) if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  const order = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
  return new Map(order.map((id, i) => [id, i % tints]))
}


/** The 年度 menu: the year before the default to two after, and every year that has a 選用 of its own. */
export function selectionYearOptions(defaultYear: number, ownYears: readonly number[]): number[] {
  const years = new Set([defaultYear - 1, defaultYear, defaultYear + 1, defaultYear + 2, ...ownYears])
  return [...years].sort((a, b) => b - a)
}

/** 發起預覽's counts: what would be launched, what already was, and what cannot be yet. */
export function previewCounts(rows: readonly PreviewRow[]): { ok: number; launched: number; unset: number; noEffective: number } {
  return {
    ok: rows.filter((r) => !r.problem).length,
    launched: rows.filter((r) => r.problem === 'launched').length,
    unset: rows.filter((r) => r.problem === 'unset').length,
    noEffective: rows.filter((r) => r.problem === 'no_effective').length,
  }
}

// 編修中的內容 ------------------------------------------------------------------------------------------------

export interface DraftPoint {
  key: string
  text: string
  code: string | null
  is_reverse: boolean
  unit_ids: string[]
}

export interface DraftSection {
  key: string
  name: string
  level: number
  code: string | null
  points: DraftPoint[]
}

/** What the editor holds: the version's content in order, plus 要素類's one 自評單位. */
export interface Draft {
  elementUnitId: string | null
  sections: DraftSection[]
}

export function toDraft(sections: readonly SectionRow[], elementUnitId: string | null): Draft {
  return {
    elementUnitId,
    sections: sections.map((s) => ({
      key: s.key,
      name: s.name,
      level: s.level,
      code: s.code,
      points: s.tpl_control_point.map((p) => ({
        key: p.key, text: p.text, code: p.code, is_reverse: p.is_reverse, unit_ids: p.tpl_control_point_unit.map((u) => u.assessing_unit_id),
      })),
    })),
  }
}

export const toSectionInput = (draft: Draft): SectionInput[] => draft.sections.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) }))

const newKey = () => crypto.randomUUID()

export const newPoint = (): DraftPoint => ({ key: newKey(), text: '', code: null, is_reverse: false, unit_ids: [] })

/** A new 章節, numbered after the ones there (一、二、…), with one empty 控制要點 to start typing in. */
export function newSection(count: number): DraftSection {
  return { key: newKey(), name: `${chineseNumber(count + 1)}、`, level: 1, code: null, points: [newPoint()] }
}

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 1–99 in Chinese numerals (章節 are never more). */
export function chineseNumber(n: number): string {
  if (n < 10) return DIGITS[n]!
  const tens = Math.floor(n / 10)
  return `${tens === 1 ? '' : DIGITS[tens]}十${DIGITS[n % 10]}`
}

// 兩版之間的差異 ---------------------------------------------------------------------------------------------

export type PointChange = 'added' | 'text' | 'units' | 'reverse'

export interface VersionDiff {
  /** By 章節 key: new in this version, or renamed. */
  sections: Map<string, 'added' | 'renamed'>
  /** By 控制要點 key. */
  points: Map<string, PointChange[]>
  /** 章節 the base had and this version has not, whole. */
  removedSections: DraftSection[]
  /** By the key of a 章節 both have: 控制要點 the base had there and this version has nowhere. */
  removedPoints: Map<string, DraftPoint[]>
  /** 要素類's one 自評單位 changed. */
  elementUnit: boolean
}

/**
 * What changed from the version this one was copied from (Q158 (7)): matched by the keys a copy keeps, so a moved
 * 控制要點 is not new. Units compare in order, as answering does.
 */
export function diffVersions(current: Draft, base: Draft): VersionDiff {
  const baseSections = new Map(base.sections.map((s) => [s.key, s]))
  const basePoints = new Map(base.sections.flatMap((s) => s.points.map((p) => [p.key, p] as const)))
  const currentPoints = new Set(current.sections.flatMap((s) => s.points.map((p) => p.key)))
  const sections = new Map<string, 'added' | 'renamed'>()
  const points = new Map<string, PointChange[]>()
  for (const s of current.sections) {
    const b = baseSections.get(s.key)
    if (!b) sections.set(s.key, 'added')
    else if (b.name !== s.name) sections.set(s.key, 'renamed')
    for (const p of s.points) {
      const bp = basePoints.get(p.key)
      const changes: PointChange[] = []
      if (!bp) changes.push('added')
      else {
        if (bp.text !== p.text) changes.push('text')
        if (bp.unit_ids.join('|') !== p.unit_ids.join('|')) changes.push('units')
        if (bp.is_reverse !== p.is_reverse) changes.push('reverse')
      }
      if (changes.length) points.set(p.key, changes)
    }
  }
  const currentSectionKeys = new Set(current.sections.map((s) => s.key))
  const removedSections = base.sections.filter((s) => !currentSectionKeys.has(s.key))
  const removedPoints = new Map<string, DraftPoint[]>()
  for (const s of base.sections) {
    if (!currentSectionKeys.has(s.key)) continue
    const gone = s.points.filter((p) => !currentPoints.has(p.key))
    if (gone.length) removedPoints.set(s.key, gone)
  }
  return { sections, points, removedSections, removedPoints, elementUnit: base.elementUnitId !== current.elementUnitId }
}

// 狀態與錯誤 ---------------------------------------------------------------------------------------------------

/** The four states' colours (#118: colour by meaning, always beside the words): the status dots and the banner. */
export const STATUS_INK: Record<VersionStatus, Ink> = {
  editing: 'blue',
  pending: 'orange',
  effective: 'green',
  retired: 'grey',
}

/**
 * Who did it, as 最後修改 says it (#201): the name, else the 工號, else 「—」; the 管理員帳號 by `adminLabel`
 * (管理員帳號, 使用者 2026-11-18).
 */
export const whoDid = (empId: string | null, name: string | null, adminLabel: string) =>
  modifiedBy({ updated_by: empId, updated_by_name: name, updated_at: '' }, adminLabel)

/** The database's hints that have a sentence of their own under tplmgmt:errors. */
const HINTS = new Set([
  'category_required', 'code_taken', 'not_editing', 'stale', 'not_copyable', 'open_version_exists', 'note_required', 'no_points',
  'blank_section', 'blank_point', 'unit_missing', 'element_unit_missing', 'not_pending', 'reason_required', 'not_template_editor',
  'not_approver', 'not_selector', 'wrong_category', 'launched',
])

/** What to tell the person when a write is refused: the hint's own sentence, else the shared 範本管理 one by code. */
export function tplErrorMessage(t: TFunction, error: unknown): string {
  const hint = typeof error === 'object' && error && 'hint' in error ? String(error.hint) : ''
  if (HINTS.has(hint)) return t(`tplmgmt:errors.${hint}`)
  return writeErrorMessage(t, error)
}
