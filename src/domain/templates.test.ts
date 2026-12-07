import i18next, { type TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import zhTWCommon from '../locales/zh-TW/common.json'
import {
  applyOrder,
  confirmPhraseMatches,
  componentKey,
  moveId,
  writeErrorMessage,
} from './templates'

describe('moveId', () => {
  const ids = ['a', 'b', 'c', 'd']

  it('drops a row onto a later one: it lands after it', () => {
    expect(moveId(ids, 'a', 'c')).toEqual(['b', 'c', 'a', 'd'])
  })

  it('drops a row onto an earlier one: it lands before it', () => {
    expect(moveId(ids, 'd', 'b')).toEqual(['a', 'd', 'b', 'c'])
  })

  it('leaves the order alone when dropped on itself or on something that is not in the list', () => {
    expect(moveId(ids, 'b', 'b')).toEqual(ids)
    expect(moveId(ids, 'b', 'x')).toEqual(ids)
    expect(moveId(ids, 'x', 'b')).toEqual(ids)
  })
})

describe('applyOrder', () => {
  it('reorders rows and renumbers positions from 1', () => {
    const rows = [
      { id: 'a', position: 1, name: '甲' },
      { id: 'b', position: 2, name: '乙' },
      { id: 'c', position: 3, name: '丙' },
    ]
    expect(applyOrder(rows, ['c', 'a', 'b'])).toEqual([
      { id: 'c', position: 1, name: '丙' },
      { id: 'a', position: 2, name: '甲' },
      { id: 'b', position: 3, name: '乙' },
    ])
  })
})

describe('writeErrorMessage', () => {
  const t = ((key: string, options?: { message?: string }) => (options?.message ? `${key}:${options.message}` : key)) as unknown as TFunction

  it('maps the database refusals to a message key', () => {
    expect(writeErrorMessage(t, { code: '23503', message: 'fk' })).toBe('common:templates.errors.inUse')
    expect(writeErrorMessage(t, { code: '42501', message: 'rls' })).toBe('common:templates.errors.forbidden')
  })

  it('lets the caller say what a duplicate means on its page', () => {
    expect(writeErrorMessage(t, { code: '23505' }, { '23505': 'templates.units.duplicate' })).toBe('templates.units.duplicate')
  })

  it('falls back to the raw message', () => {
    expect(writeErrorMessage(t, { code: 'XX000', message: 'boom' })).toBe('common:templates.errors.generic:boom')
    expect(writeErrorMessage(t, new Error('network'))).toBe('common:templates.errors.generic:network')
  })

  it('finds the shared messages even through a page namespace other than common', async () => {
    const i18n = i18next.createInstance()
    await i18n.init({ lng: 'zh-TW', resources: { 'zh-TW': { common: zhTWCommon, flows: {} } }, defaultNS: 'common', interpolation: { escapeValue: false } })
    const flowsT = i18n.getFixedT(null, 'flows')
    expect(writeErrorMessage(flowsT, { code: '42501' })).toBe('你沒有修改這份資料的權限')
    expect(writeErrorMessage(flowsT, { code: 'XX000', message: 'boom' })).toBe('儲存失敗：boom')
  })
})

describe('confirmPhraseMatches', () => {
  it('needs the whole phrase, not just the 編號', () => {
    expect(confirmPhraseMatches('刪除 01.1', '刪除 01.1')).toBe(true)
    expect(confirmPhraseMatches('01.1', '刪除 01.1')).toBe(false)
    expect(confirmPhraseMatches('刪除 01.2', '刪除 01.1')).toBe(false)
    expect(confirmPhraseMatches('', '刪除 01.1')).toBe(false)
  })

  it('ignores surrounding spaces and treats any run of spaces, full-width too, as one', () => {
    expect(confirmPhraseMatches(' 刪除  01.1 ', '刪除 01.1')).toBe(true)
    expect(confirmPhraseMatches('刪除　01.1', '刪除 01.1')).toBe(true)
    expect(confirmPhraseMatches('刪除01.1', '刪除 01.1')).toBe(false)
  })

  it('ignores letter case', () => {
    expect(confirmPhraseMatches('Delete A1', 'delete a1')).toBe(true)
  })
})

describe('componentKey', () => {
  it('names 未分類 for a missing component', () => {
    expect(componentKey(null)).toBe('unclassified')
    expect(componentKey('monitoring')).toBe('monitoring')
  })
})
