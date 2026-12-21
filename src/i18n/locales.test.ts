import { describe, expect, it } from 'vitest'

// #16：翻譯檔不能缺鍵。越南文只翻越南廠同仁看得到的頁面；這些頁面的每一句都要有越南文，{{…}} 一個不少，也不留中文。
// 其他頁（後台）照舊顯示繁中，只有選單上的名稱有越南文（menu）。
const zhTW = import.meta.glob<Record<string, unknown>>('../locales/zh-TW/*.json', { eager: true, import: 'default' })
const vi = import.meta.glob<Record<string, unknown>>('../locales/vi/*.json', { eager: true, import: 'default' })

/** Namespaces translated only in part: the keys 越南文 has must exist in 繁中, but 繁中 may have more. */
const PARTIAL = new Set(['access'])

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

describe('越南文介面文字', () => {
  const files = Object.entries(vi).filter(([path]) => !['content', 'menu'].includes(namespaceOf(path)))

  it.each(files.map(([path, bundle]) => [namespaceOf(path), bundle] as const))('%s matches 繁中', (ns, bundle) => {
    const zh = flatten(zhTW[`../locales/zh-TW/${ns}.json`])
    const ours = flatten(bundle)
    if (!PARTIAL.has(ns)) expect([...zh.keys()].filter((k) => !ours.has(k))).toEqual([])
    expect([...ours.keys()].filter((k) => !zh.has(k))).toEqual([])
    for (const [key, text] of ours) {
      expect({ key, placeholders: placeholders(text) }).toEqual({ key, placeholders: placeholders(zh.get(key)!) })
      expect({ key, chinese: /[一-鿿]/.test(text) }).toEqual({ key, chinese: false })
    }
  })

  it('menu: every 「命名空間.鍵」 is a key 繁中 has', () => {
    const menu = flatten(vi['../locales/vi/menu.json'])
    for (const [path, text] of menu) {
      const [ns, ...rest] = path.split('.')
      const zh = flatten(zhTW[`../locales/zh-TW/${ns}.json`] ?? {}).get(rest.join('.'))
      expect({ path, zh: zh !== undefined }).toEqual({ path, zh: true })
      expect({ path, placeholders: placeholders(text) }).toEqual({ path, placeholders: placeholders(zh ?? '') })
      expect({ path, chinese: /[一-鿿]/.test(text) }).toEqual({ path, chinese: false })
    }
  })
})

describe('越南文資料譯文', () => {
  it('has a translation for every entry and no 中文 left in it', async () => {
    const content = (await import('../locales/vi/content.json')).default as Record<string, string>
    const bad = Object.entries(content).filter(([zh, text]) => !zh.trim() || !text.trim() || /[一-鿿]/.test(text))
    expect(bad).toEqual([])
  })
})
