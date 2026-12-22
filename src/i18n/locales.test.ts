import { describe, expect, it } from 'vitest'

// #16：翻譯檔不能缺鍵。越南文、泰文每一個命名空間、每一句都要有譯文，{{…}} 一個不少，也不留中文（使用者 2026-12-22）。
const zhTW = import.meta.glob<Record<string, unknown>>('../locales/zh-TW/*.json', { eager: true, import: 'default' })
const LANGUAGES = {
  越南文: import.meta.glob<Record<string, unknown>>('../locales/vi/*.json', { eager: true, import: 'default' }),
  泰文: import.meta.glob<Record<string, unknown>>('../locales/th/*.json', { eager: true, import: 'default' }),
}

function flatten(value: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (typeof child === 'string') out.set(prefix + key, child)
    else for (const [k, v] of flatten(child, `${prefix}${key}.`)) out.set(k, v)
  }
  return out
}

const placeholders = (text: string) => [...text.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]).sort()
const namespaceOf = (path: string) => path.split('/').pop()!.replace('.json', '')

describe.each(Object.entries(LANGUAGES))('%s介面文字', (_name, bundles) => {
  it('has every namespace 繁中 has', () => {
    expect(Object.keys(bundles).map(namespaceOf).sort()).toEqual(Object.keys(zhTW).map(namespaceOf).sort())
  })

  it.each(Object.entries(bundles).map(([path, bundle]) => [namespaceOf(path), bundle] as const))('%s matches 繁中', (ns, bundle) => {
    const zh = flatten(zhTW[`../locales/zh-TW/${ns}.json`])
    const ours = flatten(bundle)
    expect([...ours.keys()].sort()).toEqual([...zh.keys()].sort())
    for (const [key, text] of ours) {
      expect({ key, placeholders: placeholders(text) }).toEqual({ key, placeholders: placeholders(zh.get(key)!) })
      expect({ key, chinese: /[一-鿿]/.test(text) }).toEqual({ key, chinese: false })
    }
  })
})
