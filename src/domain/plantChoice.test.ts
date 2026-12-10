import { describe, expect, it } from 'vitest'
import { pickPlant, plantCodeName, plantLabel, plantShort, shownPlantCode } from './plantChoice'

describe('pickPlant', () => {
  const options = [{ key: 'FQ', code: 'FQ', name: '' }, { key: 'GT', code: 'GT', name: '' }]

  it('takes the URL first, then the remembered choice, then the first plant', () => {
    expect(pickPlant(options, 'GT', 'FQ')).toBe('GT')
    expect(pickPlant(options, null, 'GT')).toBe('GT')
    expect(pickPlant(options, 'XX', 'YY')).toBe('FQ')
  })

  it('chooses nothing when there are no plants, so the list is not split', () => {
    expect(pickPlant([], 'GT', 'GT')).toBeNull()
  })
})

describe('plantLabel', () => {
  it('labels a plant by code and name, one without a name by its code, one without a code by its name', () => {
    const options = [{ key: 'GT', code: 'GT', name: '敬得(觀音)' }, { key: 'FQ', code: 'FQ', name: '' }, { key: 'none', code: '', name: '未指定廠區' }]
    expect(options.map(plantLabel)).toEqual(['GT 敬得(觀音)', 'FQ', '未指定廠區'])
  })

  it('writes 其他廠區 by its name alone: its code OTHER is CSA’s own and not shown', () => {
    expect(plantLabel({ key: 'OTHER', code: 'OTHER', name: '其他廠區' })).toBe('其他廠區')
    expect(plantCodeName('OTHER', '')).toBe('OTHER')
    expect([shownPlantCode('OTHER', '其他廠區'), shownPlantCode('SY', '台北總公司')]).toEqual(['', 'SY'])
    expect([plantShort('OTHER', '其他廠區'), plantShort('SY', '台北總公司')]).toEqual(['其他廠區', 'SY'])
  })
})
