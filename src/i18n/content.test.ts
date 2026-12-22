import { describe, expect, it } from 'vitest'
import { storedText, translateContent } from './content'

const dictionary = { 財會單位: 'Bộ phận Tài chính Kế toán', 自行檢查人員: 'Người tự đánh giá', 控制環境: 'Môi trường kiểm soát' }

describe('translateContent', () => {
  it('looks a text up by its 中文 original', () => {
    expect(translateContent('控制環境', dictionary)).toBe('Môi trường kiểm soát')
    expect(translateContent(' 控制環境 ', dictionary)).toBe('Môi trường kiểm soát')
  })

  it('keeps the 中文 when there is no translation or no dictionary', () => {
    expect(translateContent('監督', dictionary)).toBe('監督')
    expect(translateContent('控制環境', undefined)).toBe('控制環境')
    expect(translateContent('', dictionary)).toBe('')
  })

  it('translates a 關卡 name part by part', () => {
    expect(translateContent('自行檢查人員－財會單位', dictionary)).toBe('Người tự đánh giá – Bộ phận Tài chính Kế toán')
    expect(translateContent('部門主管－財會單位', dictionary)).toBe('部門主管 – Bộ phận Tài chính Kế toán')
    expect(translateContent('甲－乙', dictionary)).toBe('甲－乙')
  })
})

describe('storedText', () => {
  const tContent = (text: string) => translateContent(text, { 廠區經理人: 'Giám đốc nhà máy' })

  it('saves the 中文 a field left as it was stands for, never its translation', () => {
    expect(storedText('Giám đốc nhà máy', '廠區經理人', tContent)).toBe('廠區經理人')
    expect(storedText('Phó giám đốc nhà máy', '廠區經理人', tContent)).toBe('Phó giám đốc nhà máy')
    expect(storedText('廠長', '廠區經理人', (text) => text)).toBe('廠長')
  })
})
