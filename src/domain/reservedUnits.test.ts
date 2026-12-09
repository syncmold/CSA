import { describe, expect, it } from 'vitest'
import { NO_UNIT, PENDING_UNIT, isReservedUnit, pickUnits, reservedFirst } from './reservedUnits'

describe('reservedFirst', () => {
  it('puts 待指定單位 then 無自評單位 on top and keeps the others in their order', () => {
    const units = [{ name: '人事單位' }, { name: NO_UNIT }, { name: '品保單位' }, { name: PENDING_UNIT }, { name: '採購單位' }]
    expect(reservedFirst(units).map((u) => u.name)).toEqual([PENDING_UNIT, NO_UNIT, '人事單位', '品保單位', '採購單位'])
  })
})

describe('isReservedUnit', () => {
  it('knows the two reserved names only', () => {
    expect([PENDING_UNIT, NO_UNIT, '人事單位'].map(isReservedUnit)).toEqual([true, true, false])
  })
})

describe('pickUnits', () => {
  const none = 'none'
  it('picking 無自評單位 drops the other units', () => {
    expect(pickUnits(['a', 'b'], ['a', 'b', none], none)).toEqual([none])
  })
  it('picking another unit while 無自評單位 is there drops it', () => {
    expect(pickUnits([none], [none, 'a'], none)).toEqual(['a'])
  })
  it('leaves other changes alone', () => {
    expect(pickUnits(['a'], ['a', 'b'], none)).toEqual(['a', 'b'])
    expect(pickUnits(['a', 'b'], ['b'], none)).toEqual(['b'])
    expect(pickUnits([], [none], none)).toEqual([none])
    expect(pickUnits(['a'], ['a', 'b'], undefined)).toEqual(['a', 'b'])
  })
})
