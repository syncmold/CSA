import { describe, expect, it } from 'vitest'
import type { SectionRow, TemplateRow, VersionRow } from '../api/templateVersions'
import {
  chineseNumber, defaultVersion, rowTints, diffVersions, nextVersionNo, plantsChoosing, selectionYearOptions, toDraft, type Draft,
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

  it('offers the year before to two after, and the years with their own 選用, newest first', () => {
    expect(selectionYearOptions(2027, [2020, 2027])).toEqual([2029, 2028, 2027, 2026, 2020])
  })
})

describe('Chinese numerals for new 章節', () => {
  it('writes 1–99', () => {
    expect([1, 9, 10, 11, 20, 23].map(chineseNumber)).toEqual(['一', '九', '十', '十一', '二十', '二十三'])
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
    expect(diff.sections).toEqual(new Map([['s1', 'renamed'], ['s3', 'added']]))
    expect(diff.points).toEqual(new Map([['a', ['text']], ['d', ['added']], ['b', ['units']]]))
    expect(diff.removedSections.map((s) => s.key)).toEqual(['s2'])
    // b moved to s3, so it is not removed from s1
    expect(diff.removedPoints).toEqual(new Map())
    expect(diff.elementUnit).toBe(true)
  })

  it('marks a point turned into a 反向題 (Q148)', () => {
    const turned: Draft = { ...base, sections: base.sections.map((s) => ({ ...s, points: s.points.map((p) => (p.key === 'c' ? { ...p, is_reverse: true } : p)) })) }
    expect(diffVersions(turned, base).points).toEqual(new Map([['c', ['reverse']]]))
  })

  it('finds nothing in an unchanged copy', () => {
    const diff = diffVersions(base, base)
    expect([diff.sections.size, diff.points.size, diff.removedSections.length, diff.removedPoints.size, diff.elementUnit]).toEqual([0, 0, 0, 0, false])
  })
})
