import { CheckOutlined, DownloadOutlined, EllipsisOutlined, UploadOutlined } from '@ant-design/icons'
import { Dropdown, type MenuProps } from 'antd'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import type { PhoneBar } from '../AppShell'
import { ICON_BUTTON } from './kit'

// 簽核設定 on a phone (mockups 17, 18) is two levels on one address: the plant's list, and one 自評範本's route. The top
// bar belongs to the page (AppShell), but what it says and its 「⋯」 are known further down, by the level on screen: the
// level renders one <SignoffBar>, which hands the words up and draws its menu into the bar.

interface Words {
  title: string
  subtitle?: string
  /** The level one goes back to: with it the bar shows the way back in place of the menu button. */
  backTo?: string
  backLabel?: string
}

interface Host {
  slot: HTMLElement | null
  setWords: (words: Words) => void
}

const HostContext = createContext<Host | null>(null)

/** For the page: the `phoneBar` to give AppShell, and the `host` to wrap the page's contents in (SignoffBarHost). */
export function useSignoffBarHost(title: string): { phoneBar: PhoneBar; host: Host } {
  const [words, setWords] = useState<Words | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const host = useMemo(() => ({ slot, setWords }), [slot])
  const phoneBar: PhoneBar = {
    title: words?.title ?? title,
    subtitle: words?.subtitle,
    backTo: words?.backTo,
    backLabel: words?.backLabel,
    extra: <span ref={setSlot} style={{ display: 'contents' }} />,
  }
  return { phoneBar, host }
}

export const SignoffBarHost = HostContext.Provider

export type SignoffMenu = NonNullable<MenuProps['items']>

/**
 * The top bar of the level on screen: its title over a line of facts, the way back, and what is under 「⋯」. Exactly one
 * is rendered at a time; it draws nothing in its own place.
 */
export function SignoffBar({ title, subtitle, backTo, backLabel, menu, menuLabel }: Words & { menu?: SignoffMenu; menuLabel?: string }) {
  const host = useContext(HostContext)
  const setWords = host?.setWords
  useLayoutEffect(() => {
    setWords?.({ title, subtitle, backTo, backLabel })
  }, [setWords, title, subtitle, backTo, backLabel])
  if (!host?.slot || !menu?.length) return null
  return createPortal(
    <Dropdown menu={{ items: menu }} trigger={['click']} placement="bottomRight">
      <button type="button" style={ICON_BUTTON} aria-label={menuLabel} data-testid="signoff-more">
        <EllipsisOutlined />
      </button>
    </Dropdown>,
    host.slot,
  )
}

/** A menu row's words with a test id: antd's menu items take none of their own. */
export const menuLabel = (testId: string, words: ReactNode) => <span data-testid={testId}>{words}</span>

/** A group of choices in the menu, the chosen one ticked: the 年度. */
export function choiceGroup<K extends string | number>(
  label: string,
  choices: readonly { key: K; label: string; testId: string }[],
  chosen: K,
  onChoose: (key: K) => void,
): SignoffMenu {
  return [
    {
      type: 'group',
      key: `group-${label}`,
      label,
      children: choices.map((c) => ({
        key: `choice-${c.key}`,
        icon: <CheckOutlined style={{ visibility: c.key === chosen ? 'visible' : 'hidden' }} />,
        label: menuLabel(c.testId, c.label),
        onClick: () => onChoose(c.key),
      })),
    },
  ]
}

/** What AssignmentSheetActions hands its `trigger`: 下載 and, for whoever may, choosing a file to 匯入. */
export interface SheetRun {
  download: () => void
  pickFile: (() => void) | null
}

/** 下載指派表／匯入指派表 as rows of the menu, under a line. `t` is the `assignment` namespace. */
export function sheetMenu(t: (key: string) => string, sheet: SheetRun | undefined): SignoffMenu {
  if (!sheet) return []
  return [
    { type: 'divider', key: 'sheet-line' },
    { key: 'sheet-download', icon: <DownloadOutlined />, label: menuLabel('assignment-download', t('sheet.download')), onClick: sheet.download },
    ...(sheet.pickFile ? [{ key: 'sheet-import', icon: <UploadOutlined />, label: menuLabel('assignment-import', t('sheet.import')), onClick: sheet.pickFile }] : []),
  ]
}

/** A level one goes into starts at its top, wherever the list was scrolled to. */
export function useStartAtTop() {
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
}

/** An address on this page: the one on screen with some of its parameters changed. */
export function useSignoffLink(): (change: (params: URLSearchParams) => void) => string {
  const { pathname, search } = useLocation()
  return (change) => {
    const params = new URLSearchParams(search)
    change(params)
    return `${pathname}?${params}`
  }
}
