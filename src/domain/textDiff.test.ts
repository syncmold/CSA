import { describe, expect, it } from 'vitest'
import { afterPieces, beforePieces, textDiff } from './textDiff'

const join = (pieces: { text: string }[]) => pieces.map((p) => p.text).join('')

describe('textDiff', () => {
  it('marks a swapped word and an added word (ERD_B00 第 2 版)', () => {
    const before = '模具盤點是否依規定定期辦理【執行頻率以一年一次（年終）為原則】？'
    const after = '模具盤點是否依規定定期辦理【執行頻率以一年兩次（年中/終）為原則】？'
    expect(textDiff(before, after)).toEqual([
      { kind: 'same', text: '模具盤點是否依規定定期辦理【執行頻率以一年' },
      { kind: 'removed', text: '一' },
      { kind: 'added', text: '兩' },
      { kind: 'same', text: '次（年' },
      { kind: 'added', text: '中/' },
      { kind: 'same', text: '終）為原則】？' },
    ])
  })

  it('marks an inserted clause as one piece', () => {
    const before = '模具是否依規定執行點保養及維修工作，預防使用中之品質異常發生？'
    const after = '模具是否依規定執行點保養及維修工作，並將維修情形與結果作記錄，預防使用中之品質異常發生？'
    expect(textDiff(before, after).filter((p) => p.kind !== 'same')).toEqual([{ kind: 'added', text: '並將維修情形與結果作記錄，' }])
  })

  it('counts a lone kept character between two changes as changed', () => {
    expect(textDiff('甲乙丙', '丁乙戊')).toEqual([
      { kind: 'removed', text: '甲乙丙' },
      { kind: 'added', text: '丁乙戊' },
    ])
  })

  it('always rebuilds both sentences', () => {
    const pairs = [
      ['', '新增的一句'],
      ['刪掉的一句', ''],
      ['相同', '相同'],
      ['abcdef', 'azced'],
      ['是否依規定辦理？', '是否依公司規定按月辦理並留存紀錄？'],
    ]
    for (const [before, after] of pairs) {
      const pieces = textDiff(before!, after!)
      expect(join(beforePieces(pieces))).toBe(before)
      expect(join(afterPieces(pieces))).toBe(after)
    }
  })

  it('goes word by word in a translation, never splitting one', () => {
    expect(textDiff('Công ty có kiểm kê mỗi năm một lần hay không?', 'Công ty có kiểm kê mỗi năm hai lần hay không?').filter((p) => p.kind !== 'same')).toEqual([
      { kind: 'removed', text: 'một' },
      { kind: 'added', text: 'hai' },
    ])
    const thai = textDiff('มีการตรวจนับปีละหนึ่งครั้งหรือไม่', 'มีการตรวจนับปีละสองครั้งหรือไม่').filter((p) => p.kind !== 'same')
    expect(thai).toEqual([{ kind: 'removed', text: 'หนึ่ง' }, { kind: 'added', text: 'สอง' }])
  })

  it('compares very long text whole', () => {
    const before = '甲'.repeat(2001)
    expect(textDiff(before, '乙')).toEqual([
      { kind: 'removed', text: before },
      { kind: 'added', text: '乙' },
    ])
  })
})
