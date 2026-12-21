import { describe, expect, it } from 'vitest'
import { chooseLanguage } from './chooseLanguage'

// Q19: manually chosen → inferred from the user's 廠區 code → 繁中.
// zh-TW, en, vi and th are shipped; other codes fall back to 繁中 until they are.
describe('chooseLanguage', () => {
  it('prefers the language the user picked', () => {
    expect(chooseLanguage({ stored: 'en', factoryCode: 'FQ' })).toBe('en')
  })

  it('ignores a stored language that is not shipped', () => {
    expect(chooseLanguage({ stored: 'fr', factoryCode: 'FQ' })).toBe('zh-TW')
  })

  it('falls back to 繁中 for a Taiwanese or unknown 廠區', () => {
    expect(chooseLanguage({ stored: null, factoryCode: 'TP' })).toBe('zh-TW')
    expect(chooseLanguage({ stored: null, factoryCode: null })).toBe('zh-TW')
  })

  it('picks 越南文 for the 越南廠', () => {
    expect(chooseLanguage({ stored: null, factoryCode: 'VN' })).toBe('vi')
    expect(chooseLanguage({ stored: 'zh-TW', factoryCode: 'VN' })).toBe('zh-TW')
  })

  it('picks 泰文 for both 泰國廠 (TH and 陸合 LT)', () => {
    expect(chooseLanguage({ stored: null, factoryCode: 'TH' })).toBe('th')
    expect(chooseLanguage({ stored: null, factoryCode: 'lt-01' })).toBe('th')
    expect(chooseLanguage({ stored: 'en', factoryCode: 'LT' })).toBe('en')
  })
})
