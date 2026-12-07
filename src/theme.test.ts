// 方向 A 併回 theme.ts（#132）：整站一套樣式，共用元件只有一種畫法。
import { ConfigProvider, theme } from 'antd'
import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { antdTheme, palette, textSize } from './theme'

/** As App has it: the whole app inside the theme, under a router for the buttons' navigate. */
const inApp = (children: ReactNode) => renderToStaticMarkup(h(MemoryRouter, null, h(ConfigProvider, { theme: antdTheme }, children)))

function Tokens() {
  const { token } = theme.useToken()
  return h('span', null, `${token.colorPrimary} ${token.fontSize}px`)
}

describe('antdTheme', () => {
  it('is 方向 A’s purple at the type scale moved by FONT_STEP (Q108)', () => {
    expect(inApp(h(Tokens))).toContain(`${palette.primary} ${textSize(14)}px`)
  })
})
