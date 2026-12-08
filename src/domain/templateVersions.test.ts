import { describe, expect, it } from 'vitest'
import type { EventRow, SectionRow, TemplateRow, VersionRow } from '../api/templateVersions'
import {
  chineseNumber, defaultVersion, rowTints, diffVersions, launchYearsIndex, levelChoices, nextLaunchFollows, nextVersionNo, plantElementUnitIndex, plantsChoosing, plantUnitIndex, removeSection, sameUnits, selectionYearOptions, setSectionLevel, standingRejection, toDraft, toSectionInput, withShownLevels, type Draft, type DraftSection,
} from './templateVersions'

const version = (no: number, status: VersionRow['status']) => ({ no, status }) as VersionRow
const template = (...vers: VersionRow[]) => ({ tpl_version: vers }) as TemplateRow

describe('which version a template page opens on', () => {
  it('the open one first, then the effective one, then the latest', () => {
    expect(defaultVersion(template(version(1, 'retired'), version(2, 'effective'), version(3, 'pending')))?.no).toBe(3)
    expect(defaultVersion(template(version(1, 'retired'), version(2, 'effective')))?.no).toBe(2)
    expect(defaultVersion(template(version(1, 'editing')))?.no).toBe(1)
    expect(nextVersionNo(template(version(1, 'retired'), version(2, 'effective')))).toBe(3)
  })
})

describe('the yearly 選用', () => {
  const plants = [{ id: 'p1' }, { id: 'p2' }]
  const selection = [
    { plant_id: 'p1', category_id: 'c1', template_id: 't1', not_applicable: false, source_year: 2027 },
    { plant_id: 'p2', category_id: 'c1', template_id: null, not_applicable: true, source_year: 2027 },
  ]

  it('lists the plants that chose a template, in the plants order', () => {
    expect(plantsChoosing('t1', selection, plants)).toEqual([{ id: 'p1' }])
  })

  it('tints a row\'s templates, the most used first, ties in order of appearance, starting over past the last tint', () => {
    expect(rowTints(['b', 'a', undefined, 'a', 'c', 'b', 'a'], 2)).toEqual(new Map([['a', 0], ['b', 1], ['c', 0]]))
  })

  it('says whether a change to an earlier year reaches the next launch (Q160 (8))', () => {
    // 2026 has no 選用 of its own: it follows 2025, changed or about to be
    expect(nextLaunchFollows(2025, 2026, [2025])).toBe(true)
    expect(nextLaunchFollows(2025, 2026, [])).toBe(true)
    expect(nextLaunchFollows(2024, 2026, [2024, 2025])).toBe(false)
    expect(nextLaunchFollows(2025, 2026, [2025, 2026])).toBe(false)
    // the next launch's own year and later ones need no reminder
    expect(nextLaunchFollows(2026, 2026, [2025])).toBeNull()
    expect(nextLaunchFollows(2027, 2026, [2025])).toBeNull()
  })

  it('offers the year before to two after, and the years with their own 選用, newest first', () => {
    expect(selectionYearOptions(2027, [2020, 2027])).toEqual([2029, 2028, 2027, 2026, 2020])
  })
})

describe('Chinese numerals for new 章節', () => {
  it('writes 1–99', () => {
    expect([1, 9, 10, 11, 20, 23].map(chineseNumber)).toEqual(['一', '九', '十', '十一', '二十', '二十三'])
  })
})

describe('章節 層級 while editing', () => {
  const sec = (key: string, level: number): DraftSection => ({ key, name: key, level, code: null, points: [] })
  const levels = (sections: DraftSection[]) => sections.map((s) => `${s.key}${s.level}`).join(' ')
  // 新產品導入 > RFQ, DVT > 開模通知; then 工程變更
  const sections = [sec('npi', 1), sec('rfq', 2), sec('dvt', 2), sec('mold', 3), sec('ecn', 1)]

  it('keeps the levels as drawn: the first is 1, none more than one deeper than the one before', () => {
    expect(levels(withShownLevels([sec('a', 2), sec('b', 3), sec('c', 1), sec('d', 3)]))).toBe('a1 b2 c1 d2')
    expect(withShownLevels(sections)).toEqual(sections)
  })

  it('offers each 章節 the levels down to one deeper than the one before', () => {
    const choices = levelChoices(sections)
    expect(choices.get('npi')).toEqual([1])
    expect(choices.get('rfq')).toEqual([1, 2])
    expect(choices.get('mold')).toEqual([1, 2, 3])
    expect(choices.get('ecn')).toEqual([1, 2, 3])
  })

  it('moves one 章節 and brings up the ones that would jump', () => {
    expect(levels(setSectionLevel(sections, 'ecn', 2))).toBe('npi1 rfq2 dvt2 mold3 ecn2')
    expect(levels(setSectionLevel(sections, 'dvt', 1))).toBe('npi1 rfq2 dvt1 mold2 ecn1')
  })

  it('saves the levels as drawn, whatever was read', () => {
    const jumped = [sec('a', 2), sec('b', 3), sec('c', 1), sec('d', 3)]
    expect(toSectionInput({ elementUnitId: null, sections: jumped }).map((s) => s.level)).toEqual([1, 2, 1, 2])
  })

  it('deleting a heading brings its 分段 up one level', () => {
    expect(levels(removeSection(sections, 'npi'))).toBe('rfq1 dvt1 mold2 ecn1')
    expect(levels(removeSection(sections, 'dvt'))).toBe('npi1 rfq2 mold2 ecn1')
    expect(levels(removeSection(sections, 'ecn'))).toBe('npi1 rfq2 dvt2 mold3')
  })
})

describe('the diff against the version copied from', () => {
  const row = (key: string, name: string, points: [string, string, string[]][]): SectionRow => ({
    id: key, key, position: 1, name, level: 1, code: null,
    tpl_control_point: points.map(([k, text, units], i) => ({
      id: k, key: k, position: i + 1, text, code: null, is_reverse: false,
      tpl_control_point_unit: units.map((u, j) => ({ position: j + 1, assessing_unit_id: u })),
    })),
  })
  const base: Draft = toDraft([row('s1', '一、請購', [['a', '甲？', ['u1']], ['b', '乙？', ['u1']]]), row('s2', '二、驗收', [['c', '丙？', ['u2']]])], null)

  it('marks added, reworded and re-united points, renamed and removed sections and points', () => {
    const current: Draft = toDraft([
      row('s1', '一、請購作業', [['a', '甲改？', ['u1']], ['d', '新？', ['u1']]]),
      row('s3', '三、付款', [['b', '乙？', ['u1', 'u2']]]),
    ], 'u9')
    const diff = diffVersions(current, base)
    expect(diff.sections).toEqual(new Map([['s1', ['renamed']], ['s3', ['added']]]))
    expect(diff.points).toEqual(new Map([['a', ['text']], ['d', ['added']], ['b', ['units']]]))
    expect(diff.removedSections.map((s) => s.key)).toEqual(['s2'])
    // b moved to s3, so it is not removed from s1
    expect(diff.removedPoints).toEqual(new Map())
    expect(diff.elementUnit).toBe(true)
    // The base's words, for the 原文 line under a reworded point and a renamed 章節 (使用者 2026-12-08)
    expect(diff.textBefore).toEqual(new Map([['a', '甲？']]))
    expect(diff.nameBefore).toEqual(new Map([['s1', '一、請購']]))
  })

  it('marks a point turned into a 反向題 (Q148)', () => {
    const turned: Draft = { ...base, sections: base.sections.map((s) => ({ ...s, points: s.points.map((p) => (p.key === 'c' ? { ...p, is_reverse: true } : p)) })) }
    expect(diffVersions(turned, base).points).toEqual(new Map([['c', ['reverse']]]))
  })

  it('marks a 章節 moved to another 層級 or given another 題號, and a 控制要點 given another 題號 (Q161)', () => {
    const current: Draft = {
      ...base,
      sections: base.sections.map((s) => (s.key === 's2' ? { ...s, level: 2, code: '2.1', points: s.points.map((p) => ({ ...p, code: '2.1.1' })) } : s)),
    }
    const diff = diffVersions(current, base)
    expect(diff.sections).toEqual(new Map([['s2', ['level', 'code']]]))
    expect(diff.points).toEqual(new Map([['c', ['code']]]))
  })

  it('compares 層級 as drawn: a stored jump the page never showed is not a change', () => {
    const stored: Draft = { ...base, sections: base.sections.map((s) => (s.key === 's2' ? { ...s, level: 3 } : s)) }
    const drawn: Draft = { ...base, sections: base.sections.map((s) => (s.key === 's2' ? { ...s, level: 2 } : s)) }
    expect(diffVersions(drawn, stored).sections.size).toBe(0)
  })

  it('finds nothing in an unchanged copy', () => {
    const diff = diffVersions(base, base)
    expect([diff.sections.size, diff.points.size, diff.removedSections.length, diff.removedPoints.size, diff.elementUnit]).toEqual([0, 0, 0, 0, false])
  })
})

describe("a plant's own 自評單位 (Q160)", () => {
  const point = { key: 'k1', unitIds: ['sales'] }
  const row = (plant: string, key: string, position: number, unit: string) => ({ plant_id: plant, point_key: key, position, assessing_unit_id: unit })

  it('the same units in another order are the same set', () => {
    expect(sameUnits(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameUnits(['a'], ['a', 'b'])).toBe(false)
  })

  it("gives the plant's units in their order, and nothing for a plant that follows the default", () => {
    const at = plantUnitIndex([row('ks', 'k1', 2, 'plastic'), row('ks', 'k1', 1, 'stamping'), row('gh', 'k2', 1, 'mould')])
    expect(at('ks', point)).toEqual(['stamping', 'plastic'])
    expect(at('gh', point)).toBeUndefined()
    expect(at('sy', point)).toBeUndefined()
  })

  it('a stored set equal to the default counts as following it', () => {
    const at = plantUnitIndex([row('ks', 'k1', 1, 'sales')])
    expect(at('ks', point)).toBeUndefined()
    expect(at('ks', { key: 'k1', unitIds: ['sales', 'finance'] })).toEqual(['sales'])
  })
})

describe("a plant's own unit for a whole 要素類 template (Q160)", () => {
  it('gives the plant its unit, and nothing when it has none or the same as the default', () => {
    const at = plantElementUnitIndex([{ plant_id: 'vn', assessing_unit_id: 'finance' }, { plant_id: 'sy', assessing_unit_id: 'admin' }], 'admin')
    expect(at('vn')).toBe('finance')
    expect(at('sy')).toBeUndefined()
    expect(at('ks')).toBeUndefined()
  })
})

describe('the years a version was launched in', () => {
  it('gives each version its years, oldest first, with how many 自評表; a year can be under two versions', () => {
    const at = launchYearsIndex([
      { year: 2028, template_id: 't1', version_no: 2, forms: 1 },
      { year: 2027, template_id: 't1', version_no: 1, forms: 2 },
      { year: 2027, template_id: 't1', version_no: 2, forms: 1 },
      { year: 2027, template_id: 't2', version_no: 1, forms: 1 },
    ])
    expect(at('t1', 1)).toEqual([{ year: 2027, count: 2 }])
    expect(at('t1', 2)).toEqual([{ year: 2027, count: 1 }, { year: 2028, count: 1 }])
    expect(at('t1', 3)).toEqual([])
  })
})

describe('standingRejection', () => {
  const ev = (id: number, version_no: number, kind: EventRow['kind'], by = 'A') => ({ id, version_no, kind, by })

  it('finds a 退回 with who sent it', () => {
    const r = standingRejection([ev(1, 2, 'copied'), ev(2, 2, 'submitted', 'S1'), ev(3, 2, 'rejected', 'BOSS')], 2)
    expect([r?.rejected.id, r?.submitted?.by]).toEqual([3, 'S1'])
  })

  it('is gone once sent again', () => {
    expect(standingRejection([ev(1, 2, 'copied'), ev(2, 2, 'submitted'), ev(3, 2, 'rejected'), ev(4, 2, 'submitted')], 2)).toBeUndefined()
  })

  it('ignores a deleted earlier version with the same number, in any order', () => {
    expect(standingRejection([ev(5, 2, 'copied'), ev(3, 2, 'rejected'), ev(1, 2, 'copied'), ev(2, 2, 'submitted')], 2)).toBeUndefined()
  })

  it('looks only at its own version', () => {
    expect(standingRejection([ev(1, 1, 'created'), ev(2, 1, 'submitted'), ev(3, 1, 'rejected')], 2)).toBeUndefined()
  })
})
