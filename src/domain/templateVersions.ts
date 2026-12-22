// 自評範本管理 (Q154, Q158): what the page works out from what it read. The rules (who may change what, the four
// states, the checks before 送核定) are in the database (ADR-0001); these only arrange and compare for showing.
import type { TFunction } from 'i18next'
import type { Category, EventRow, LaunchYearRow, PlantElementUnitRow, PlantUnitRow, SectionInput, SectionRow, SelectionRow, TemplateRow, VersionRow, VersionStatus } from '../api/templateVersions'
import type { TemplateComponent, TemplateLayout } from '../api/templates'
import type { Ink } from '../theme'
import { modifiedBy } from './lastModified'
import { deepestLevelAfter, outline, subsectionsEnd } from './outline'
import { COMPONENTS, writeErrorMessage } from './templates'

/** A 資料 text in the page's language (useContentText); the 中文 as it is when left out. */
type ContentText = (text: string) => string
const asIs: ContentText = (text) => text

/** 評估類別 as the page writes it: 「控制環境」, 「控制作業－採購及付款循環」; the cycle in the page's language through `content` (Q186). */
export function categoryLabel(t: TFunction, category: Pick<Category, 'component' | 'cycle'>, content: ContentText = asIs): string {
  const component = t(`common:templates.components.${category.component}`)
  if (!category.cycle) return component
  const cycle = content(category.cycle)
  // As translateContent joins the two parts of a 關卡 name.
  return cycle === category.cycle ? `${component}－${cycle}` : `${component} – ${cycle}`
}

/** The short form a column head or a cell has room for: the cycle, or the 組成要素. */
export function categoryShort(t: TFunction, category: Pick<Category, 'component' | 'cycle'>, content: ContentText = asIs): string {
  return category.cycle ? content(category.cycle) : t(`common:templates.components.${category.component}`)
}

/** 控制作業 templates set 自評單位 per 控制要點; the other four one for the whole template (Q158 (6)). */
export const unitsPerPoint = (category: Pick<Category, 'component'>) => category.component === 'control_activities'

/** The 版型 a 自評表 from this category has, as the launch sets it: 控制作業 the 控制活動類 one, the others 要素類. */
export const layoutOf = (category: Pick<Category, 'component'>): TemplateLayout => (unitsPerPoint(category) ? 'control_activity' : 'element')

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

/**
 * A version's 退回 that still stands: since the version was made (新增 or 複製), its last 送核定 or 退回 is a 退回;
 * with the 送核定 before it, which says who sent it. Events of an earlier version with the same number, deleted since,
 * do not count. Any order of events.
 */
export function standingRejection<E extends Pick<EventRow, 'id' | 'version_no' | 'kind'>>(events: readonly E[], no: number): { rejected: E; submitted: E | undefined } | undefined {
  const mine = events.filter((e) => e.version_no === no).sort((a, b) => a.id - b.id)
  const made = mine.findLastIndex((e) => e.kind === 'created' || e.kind === 'copied')
  const since = mine.slice(made + 1)
  const last = since.findLast((e) => e.kind === 'submitted' || e.kind === 'rejected')
  if (last?.kind !== 'rejected') return undefined
  return { rejected: last, submitted: since.findLast((e) => e.kind === 'submitted' && e.id < last.id) }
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

/** A year a version was launched in, and how many 自評表 went out with it that year. */
export interface LaunchYear {
  year: number
  count: number
}

/**
 * The years each version was launched in, oldest first (範本版本庫, 使用者 2026-12-02). A year can be under two versions
 * of one template: a launch goes out in batches, and a new version may take effect between two of them.
 */
export function launchYearsIndex(rows: readonly LaunchYearRow[]): (templateId: string, versionNo: number) => LaunchYear[] {
  const map = new Map<string, LaunchYear[]>()
  for (const r of rows) {
    const k = `${r.template_id}|${r.version_no}`
    map.set(k, [...(map.get(k) ?? []), { year: r.year, count: r.forms }])
  }
  return (templateId, versionNo) => [...(map.get(`${templateId}|${versionNo}`) ?? [])].sort((a, b) => a.year - b.year)
}

/** A 控制要點 as 廠區自評單位 know it: its key, the same in every version, and its 預設單位. */
export interface UnitPoint {
  key: string
  unitIds: readonly string[]
}

/** Two sets of 自評單位 are the same whatever their order. */
export function sameUnits(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id))
}

/**
 * A template's 廠區自評單位 as a lookup (Q160 (3)): the units a plant uses for a 控制要點 instead of the 預設單位,
 * in order, or nothing when it follows them. A stored set equal to the default counts as following it.
 */
export function plantUnitIndex(rows: readonly PlantUnitRow[]): (plantId: string, point: UnitPoint) => string[] | undefined {
  const map = new Map<string, PlantUnitRow[]>()
  for (const r of rows) {
    const k = `${r.plant_id}|${r.point_key}`
    map.set(k, [...(map.get(k) ?? []), r])
  }
  return (plantId, point) => {
    const own = map.get(`${plantId}|${point.key}`)
    if (!own) return undefined
    const ids = [...own].sort((a, b) => a.position - b.position).map((r) => r.assessing_unit_id)
    return sameUnits(ids, point.unitIds) ? undefined : ids
  }
}

/**
 * The same for a 要素類 template (Q160 (7)): the one unit a plant uses for the whole template instead of the version's,
 * or nothing when it follows it. A stored unit equal to the default counts as following it.
 */
export function plantElementUnitIndex(rows: readonly PlantElementUnitRow[], defaultUnitId: string | null): (plantId: string) => string | undefined {
  const map = new Map(rows.map((r) => [r.plant_id, r.assessing_unit_id]))
  return (plantId) => {
    const own = map.get(plantId)
    return own && own !== defaultUnitId ? own : undefined
  }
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


/**
 * For a year before the next launch's, whether the next launch's 選用 follows it (Q160 (8): earlier years stay open,
 * with a line saying what a change reaches): no year after it, up to the next launch's, has a 選用 of its own, so a
 * change here (which gives this year its own) is a change there. null for the next launch's year and later.
 */
export function nextLaunchFollows(year: number, nextYear: number, ownYears: readonly number[]): boolean | null {
  if (year >= nextYear) return null
  return !ownYears.some((y) => y > year && y <= nextYear)
}

/** The 年度 menu: the year before the default to two after, and every year that has a 選用 of its own. */
export function selectionYearOptions(defaultYear: number, ownYears: readonly number[]): number[] {
  const years = new Set([defaultYear - 1, defaultYear, defaultYear + 1, defaultYear + 2, ...ownYears])
  return [...years].sort((a, b) => b - a)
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

/** What a save sends: the content with the 層級 the page draws (withShownLevels), so what is kept never jumps a level. */
export const toSectionInput = (draft: Draft): SectionInput[] =>
  withShownLevels(draft.sections).map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) }))

const newKey = () => crypto.randomUUID()

export const newPoint = (): DraftPoint => ({ key: newKey(), text: '', code: null, is_reverse: false, unit_ids: [] })

/** A new 章節, numbered after the ones there (一、二、…), with one empty 控制要點 to start typing in. */
export function newSection(count: number): DraftSection {
  return { key: newKey(), name: `${chineseNumber(count + 1)}、`, level: 1, code: null, points: [newPoint()] }
}

/**
 * The sections with the 層級 the page shows them at (outline's rule: never more than one deeper than the one before,
 * the first always 1). The database asks the same of a version before 送核定 (hint section_level).
 */
export function withShownLevels(sections: readonly DraftSection[]): DraftSection[] {
  return outline(sections).flatMap((card) => card.parts.map(({ section, level }) => (section.level === level ? section : { ...section, level })))
}

/** The 層級 each 章節 may take, by key: 1 to one deeper than the one before it, at most 3. */
export function levelChoices(sections: readonly DraftSection[]): Map<string, number[]> {
  const choices = new Map<string, number[]>()
  let previous = 0
  for (const { section, level } of outline(sections).flatMap((card) => card.parts)) {
    choices.set(section.key, Array.from({ length: deepestLevelAfter(previous) }, (_, i) => i + 1))
    previous = level
  }
  return choices
}

/** A 章節 moved to another 層級; the ones after it that would now jump a level come up with it. */
export function setSectionLevel(sections: readonly DraftSection[], key: string, level: number): DraftSection[] {
  return withShownLevels(sections.map((s) => (s.key === key ? { ...s, level } : s)))
}

/**
 * A 章節 deleted with its 控制要點. The 分段 under it (the deeper ones after it, up to the next that is not) stay and
 * come up one 層級, so they do not fall under the 章節 before.
 */
export function removeSection(sections: readonly DraftSection[], key: string): DraftSection[] {
  const shown = withShownLevels(sections)
  const at = shown.findIndex((s) => s.key === key)
  if (at < 0) return shown
  const end = subsectionsEnd(shown, at)
  return withShownLevels([...shown.slice(0, at), ...shown.slice(at + 1, end).map((s) => ({ ...s, level: s.level - 1 })), ...shown.slice(end)])
}

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 1–99 in Chinese numerals (章節 are never more). */
export function chineseNumber(n: number): string {
  if (n < 10) return DIGITS[n]!
  const tens = Math.floor(n / 10)
  return `${tens === 1 ? '' : DIGITS[tens]}十${DIGITS[n % 10]}`
}

// 兩版之間的差異 ---------------------------------------------------------------------------------------------

export type PointChange = 'added' | 'text' | 'code' | 'units' | 'reverse'

export type SectionChange = 'added' | 'renamed' | 'level' | 'code'

export interface VersionDiff {
  /** By 章節 key: new in this version, or what changed about it (its name, its 層級, its 題號). */
  sections: Map<string, SectionChange[]>
  /** By 控制要點 key. */
  points: Map<string, PointChange[]>
  /** 章節 the base had and this version has not, whole. */
  removedSections: DraftSection[]
  /** By the key of a 章節 both have: 控制要點 the base had there and this version has nowhere. */
  removedPoints: Map<string, DraftPoint[]>
  /** 要素類's one 自評單位 changed. */
  elementUnit: boolean
  /** By 控制要點 key, for those whose text changed: the base's text, drawn under the new one (使用者 2026-12-08). */
  textBefore: Map<string, string>
  /** By 章節 key, for those renamed: the base's name. */
  nameBefore: Map<string, string>
}

/**
 * What changed from the version this one was copied from (Q158 (7)): matched by the keys a copy keeps, so a moved
 * 控制要點 is not new. Units compare in order, as answering does; 層級 compare as the page draws them.
 */
export function diffVersions(current: Draft, base: Draft): VersionDiff {
  const baseSections = new Map(withShownLevels(base.sections).map((s) => [s.key, s]))
  const basePoints = new Map(base.sections.flatMap((s) => s.points.map((p) => [p.key, p] as const)))
  const currentPoints = new Set(current.sections.flatMap((s) => s.points.map((p) => p.key)))
  const sections = new Map<string, SectionChange[]>()
  const points = new Map<string, PointChange[]>()
  const textBefore = new Map<string, string>()
  const nameBefore = new Map<string, string>()
  for (const s of withShownLevels(current.sections)) {
    const b = baseSections.get(s.key)
    const sChanges: SectionChange[] = []
    if (!b) sChanges.push('added')
    else {
      if (b.name !== s.name) {
        sChanges.push('renamed')
        nameBefore.set(s.key, b.name)
      }
      if (b.level !== s.level) sChanges.push('level')
      if (b.code !== s.code) sChanges.push('code')
    }
    if (sChanges.length) sections.set(s.key, sChanges)
    for (const p of s.points) {
      const bp = basePoints.get(p.key)
      const changes: PointChange[] = []
      if (!bp) changes.push('added')
      else {
        if (bp.text !== p.text) {
          changes.push('text')
          textBefore.set(p.key, bp.text)
        }
        if (bp.code !== p.code) changes.push('code')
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
  return { sections, points, removedSections, removedPoints, elementUnit: base.elementUnitId !== current.elementUnitId, textBefore, nameBefore }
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
  'blank_section', 'blank_point', 'unit_missing', 'element_unit_missing', 'unit_pending', 'not_pending', 'reason_required', 'not_template_editor',
  'not_approver', 'not_selector', 'wrong_category', 'launched', 'not_per_point', 'not_unit_editor', 'not_element', 'section_level',
  'no_unit_alone', 'no_unit_element',
])

/** What to tell the person when a write is refused: the hint's own sentence, else the shared 範本管理 one by code. */
export function tplErrorMessage(t: TFunction, error: unknown): string {
  const hint = typeof error === 'object' && error && 'hint' in error ? String(error.hint) : ''
  if (HINTS.has(hint)) return t(`tplmgmt:errors.${hint}`)
  return writeErrorMessage(t, error)
}
