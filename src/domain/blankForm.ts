// 匯出空白表單 (範本版本庫, 使用者 2026-12-09): one version of a 自評範本 as the 自評表 one plant would get from it,
// with every answer blank, so the plant can check the 自評單位 printed beside each 控制要點 and write corrections on it.
import type { Assessment } from '../api/assessments'
import type { TemplateLayout } from '../api/templates'
import type { PlantElementUnitRow, PlantPerPointRow, PlantUnitRow, SectionRow } from '../api/templateVersions'
import { safeFileName } from './fileName'
import { plantCodeName } from './plantChoice'
import { plantElementUnitIndex, sameUnits } from './templateVersions'

/** What the PDF is made from (the PdfAssessment of the 自評表 PDF), with nothing answered and no 關卡. */
export type BlankAssessment = Pick<
  Assessment,
  'template_name' | 'template_layout' | 'annual_cycle' | 'assessment_section' | 'assessment_step' | 'assessment_conclusion' | 'assessment_section_na'
>

export interface FormUnitsInput {
  content: readonly SectionRow[]
  /** 控制作業: each 控制要點 has its own units; 要素類: one unit answers the whole template (unitsPerPoint). */
  perPoint: boolean
  /** The version's unit for the whole of a 要素類 template. */
  elementUnitId: string | null
  plantId: string
  plantUnits: readonly PlantUnitRow[]
  plantElementUnits: readonly PlantElementUnitRow[]
  /** The plants that set a 要素類 template's units per 控制要點 (Q170). */
  plantPerPoint: readonly PlantPerPointRow[]
}

/**
 * The 自評單位 ids of each 控制要點 (by id) when this plant uses the version, in order: what the plant set for it
 * (Q160 (3)(7)), else the version's 預設單位; 要素類 one unit for every 控制要點, except the ones a plant that went
 * 逐題指定 set its own way (Q170). The same rule as the database's
 * tpl_form_units, which the launch freezes into the 自評表; it is not callable from the web app, so it is repeated here,
 * a listed exception to rules in the database only (docs/前端技術選型說明.md), and tests/db/blank_form_units.test.ts
 * checks that both give the same units.
 */
export function formUnitIds(input: FormUnitsInput): Map<string, string[]> {
  const points = input.content.flatMap((s) => s.tpl_control_point)
  const whole = input.plantElementUnits.find((r) => r.plant_id === input.plantId)?.assessing_unit_id ?? input.elementUnitId
  // The plant's own rows count on a 控制作業 template, and on a 要素類 one only while the plant is on 逐題指定.
  const readsOwn = input.perPoint || input.plantPerPoint.some((r) => r.plant_id === input.plantId)
  const own = new Map<string, PlantUnitRow[]>()
  if (readsOwn) {
    for (const r of input.plantUnits) {
      if (r.plant_id === input.plantId) own.set(r.point_key, [...(own.get(r.point_key) ?? []), r])
    }
  }
  return new Map(
    points.map((p) => {
      const rows = own.get(p.key)
      const ids = rows
        ? [...rows].sort((a, b) => a.position - b.position).map((r) => r.assessing_unit_id)
        : input.perPoint
          ? [...p.tpl_control_point_unit].sort((a, b) => a.position - b.position).map((u) => u.assessing_unit_id)
          : whole ? [whole] : []
      return [p.id, ids] as const
    }),
  )
}

export interface BlankAssessmentInput {
  templateName: string
  layout: TemplateLayout
  /** The year the 版頭 prints: the next launch's. */
  year: number
  content: readonly SectionRow[]
  /** formUnitIds for the plant. */
  unitIds: ReadonlyMap<string, string[]>
  unitName: (id: string) => string
}

/** The version's content as a 自評表 snapshot: its sections and 控制要點 with the plant's units, nothing answered. */
export function blankAssessment(input: BlankAssessmentInput): BlankAssessment {
  return {
    template_name: input.templateName,
    template_layout: input.layout,
    // No 截止日: a blank form is not launched. The PDF prints the year only.
    annual_cycle: { year: input.year, due_date: '' },
    assessment_section: input.content.map((s) => ({
      id: s.id,
      position: s.position,
      level: s.level,
      code: s.code,
      name: s.name,
      assessment_control_point: s.tpl_control_point.map((p) => ({
        id: p.id,
        position: p.position,
        code: p.code,
        text: p.text,
        is_reverse: p.is_reverse,
        assessment_control_point_unit: (input.unitIds.get(p.id) ?? []).map((id, i) => ({
          position: i + 1,
          assessing_unit_name: input.unitName(id),
          assessment_answer: null,
        })),
      })),
    })),
    assessment_step: [],
    assessment_conclusion: [],
    assessment_section_na: [],
  }
}

/**
 * 「2027_ZS 中山富鴻齊_CF_10_研發循環_空白表單.pdf」: one file per plant, named so each can be told apart once
 * downloaded; the plant as the menus write it (「SY 台北總公司」), so 「VN Syncmold Vietnam」 does not run together.
 */
export function blankFormFileName(year: number, plant: { factory_code: string; name: string }, template: { code: string; name: string }): string {
  return safeFileName(`${year}_${plantCodeName(plant.factory_code, plant.name)}_${template.code}_${template.name}_空白表單.pdf`)
}

/**
 * What a 要素類 template's plants use (Q160 (7), Q170), by the rule the launch freezes (formUnitIds): each plant's one
 * unit, the plants on 逐題指定, how many 控制要點 each unit answers at a plant, and how many differ from its one unit.
 * The 自評單位 tab on a wide screen and on a phone both read it.
 */
export function elementPlantUnits(
  sections: SectionRow[],
  stored: PlantUnitRow[],
  elementStored: PlantElementUnitRow[],
  perPointStored: PlantPerPointRow[],
  defaultUnitId: string | null,
) {
  const own = plantElementUnitIndex(elementStored, defaultUnitId)
  const onPoint: ReadonlySet<string> = new Set(perPointStored.map((r) => r.plant_id))
  const wholeOf = (plantId: string): string[] => {
    const unit = own(plantId) ?? defaultUnitId
    return unit ? [unit] : []
  }
  const unitsOf = (plantId: string) => [
    ...formUnitIds({ content: sections, perPoint: false, elementUnitId: defaultUnitId, plantId, plantUnits: stored, plantElementUnits: elementStored, plantPerPoint: perPointStored }).values(),
  ]
  const unitCounts = (plantId: string) => {
    const counts = new Map<string, number>()
    // The unit for the whole template first, then the others as the 控制要點 come.
    for (const id of wholeOf(plantId)) counts.set(id, 0)
    for (const ids of unitsOf(plantId)) for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    return [...counts].filter(([, count]) => count > 0).map(([unitId, count]) => ({ unitId, count }))
  }
  /** How many 控制要點 the plant set its own way: what going back to one unit would drop. */
  const ownPoints = (plantId: string) => {
    const whole = wholeOf(plantId)
    return unitsOf(plantId).filter((ids) => !sameUnits(ids, whole)).length
  }
  return { own, onPoint, wholeOf, unitCounts, ownPoints }
}
