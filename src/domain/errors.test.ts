import { describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { errorText } from './errors'

describe('errorText', () => {
  it('shows a PostgREST error’s message, not 「[object Object]」', () => {
    expect(errorText({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null })).toBe(
      'canceling statement due to statement timeout',
    )
  })

  it('shows a thrown Error’s message and anything else as text', () => {
    expect(errorText(new Error('network down'))).toBe('network down')
    expect(errorText('plain')).toBe('plain')
    expect(errorText(null)).toBe('null')
  })

  it('puts the database’s 中文 refusals in the page’s language, with their code', async () => {
    const refused = { code: '42501', message: '只有系統維護員能重寄通知信' }
    await i18n.changeLanguage('zh-TW')
    expect(errorText(refused)).toBe('只有系統維護員能重寄通知信')
    for (const language of ['vi', 'th', 'en']) {
      await i18n.changeLanguage(language)
      expect(errorText(refused)).toMatch(/^[^㐀-鿿]+ \(42501\)$/)
      expect(errorText(new Error('network down'))).toBe('network down')
    }
    await i18n.changeLanguage('zh-TW')
  })
})
