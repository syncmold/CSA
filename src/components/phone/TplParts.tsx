import { CheckOutlined, DownOutlined } from '@ant-design/icons'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { VersionStatus } from '../../api/templateVersions'
import { STATUS_INK } from '../../domain/templateVersions'
import { palette, textSize } from '../../theme'
import { PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneChip } from './kit'

/**
 * What the phone screens of 自評範本管理 (mockups 19–22) share and the kit has not: the gap between a screen's blocks, a
 * version's state as a chip, a choice in a sheet, a button that reads as a menu, and the rows of a template's outline.
 */

/** The gap between a screen's blocks; a block right under the tabs pulls itself up over it (UNDER_TABS). */
export const TPL_GAP = 12
export const TPL_SCREEN: CSSProperties = { display: 'flex', flexDirection: 'column', gap: TPL_GAP, minWidth: 0 }
export const UNDER_TABS: CSSProperties = { marginTop: -TPL_GAP }

/** 「第 1 版 生效」 on its state's tint (the desktop's colours, STATUS_INK). */
export function TplStatusChip({ status, no, testId }: { status: VersionStatus; no?: number; testId?: string }) {
  const { t } = useTranslation('tplmgmt')
  return (
    <PhoneChip tone={STATUS_INK[status]} testId={testId}>
      {no !== undefined && <span style={PHONE_NUM}>{t('versionNo', { no })}</span>}
      {t(`status.${status}`)}
    </PhoneChip>
  )
}

/** The choices of a sheet, one under another; the list scrolls on its own so the sheet's buttons stay in view. */
export const TPL_OPTIONS: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', minHeight: 0, flex: '1 1 auto' }

/** One choice in a sheet: a round mark (square when several can be ticked), its name over a line of facts, and what trails it. */
export function TplOption({
  on,
  multi,
  onPick,
  title,
  sub,
  trail,
  label,
  testId,
}: {
  on: boolean
  multi?: boolean
  onPick: () => void
  title: ReactNode
  sub?: ReactNode
  trail?: ReactNode
  label?: string
  testId?: string
}) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    onPick()
  }
  return (
    <div
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={on}
      aria-label={label}
      tabIndex={0}
      onClick={onPick}
      onKeyDown={onKey}
      data-testid={testId}
      style={{
        flex: 'none', display: 'flex', alignItems: 'center', gap: 10, minHeight: PHONE_UI.controlHeight, padding: '8px 12px', boxSizing: 'border-box', borderRadius: 10,
        cursor: 'pointer', border: `1px solid ${on ? palette.primary : palette.border}`, background: on ? palette.selectedBg : palette.surface,
      }}
    >
      <span
        aria-hidden
        style={{
          flex: 'none', width: 20, height: 20, borderRadius: multi ? 6 : '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
          border: `1.5px solid ${on ? palette.primary : palette.controlBorder}`, background: on ? palette.primary : palette.surface, color: palette.surface, fontSize: textSize(9),
        }}
      >
        {on && <CheckOutlined />}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{title}</span>
        {sub && <span style={PHONE_SUB}>{sub}</span>}
      </span>
      {trail}
    </div>
  )
}

/** A button that reads as a menu: what is chosen now and an arrow; a sheet opens from it. */
export function TplSelectButton({ children, onClick, label, testId }: { children: ReactNode; onClick: () => void; label: string; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: PHONE_UI.controlHeight, padding: '0 12px', boxSizing: 'border-box', textAlign: 'start',
        border: `1px solid ${palette.controlBorder}`, borderRadius: PHONE_UI.controlRadius, background: palette.surface, color: palette.text, fontFamily: 'inherit',
        fontSize: textSize(13), cursor: 'pointer',
      }}
    >
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</span>
      <DownOutlined aria-hidden style={{ flex: 'none', color: palette.textTertiary, fontSize: textSize(10) }} />
    </button>
  )
}

/** A small button of words only, in the system's purple: 「完整說明」, 「去指定 ›」. */
export const TPL_TEXT_BUTTON: CSSProperties = {
  flex: 'none', padding: 0, border: 0, background: 'none', color: palette.primary, fontFamily: 'inherit', fontSize: textSize(11), cursor: 'pointer', whiteSpace: 'nowrap',
}

/**
 * A link of a few small words inside a line (「看內容 ›」, 「去指定 ›」): taller to the finger than its text, without moving
 * the line it stands in.
 */
export const TPL_LINK: CSSProperties = { fontSize: textSize(11), padding: '7px 0', margin: '-7px 0', whiteSpace: 'nowrap' }

/** A fact of a card: its name in a fixed column, then what it is. */
export function TplFact({ label, children, top, testId }: { label: ReactNode; children: ReactNode; top?: boolean; testId?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: top ? 'flex-start' : 'center', gap: 8, fontSize: textSize(12), lineHeight: 1.5 }} data-testid={testId}>
      <span style={{ ...PHONE_SUB, flex: 'none', width: 72, lineHeight: 1.65 }}>{label}</span>
      {children}
    </div>
  )
}

/** The paper forms' marks before a 章節, by 層級 (Q161): ◆ and ☆ in the system's purple, － in grey. */
const MARKS: Record<number, string> = { 1: '◆', 2: '☆', 3: '－' }
/** How far each 層級 steps in. */
const STEP = 14

/** A 章節 of the outline: its mark and 題號 in purple, its name in bold; `level` is 1–3 as outline shows it. */
export function TplOutlineHead({ level, code, children, lead, testId }: { level: number; code: string | null; children: ReactNode; lead?: ReactNode; testId?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, paddingInlineStart: (level - 1) * STEP }} data-testid={testId} data-level={level}>
      {lead}
      <span aria-hidden={!code} style={{ flex: 'none', fontWeight: 700, fontSize: textSize(12), lineHeight: 1.5, color: level < 3 ? palette.primary : palette.textTertiary, ...PHONE_NUM }}>
        {MARKS[level]}
        {code}
      </span>
      <span style={{ flex: 1, minWidth: 0, fontSize: textSize(12), fontWeight: 700, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  )
}

/** A 控制要點 of the outline, under a 章節 of `level`: its 題號 as a grey chip, then its text and whatever follows it. */
export function TplOutlinePoint({ level, no, children, lead, testId }: { level: number; no: ReactNode; children: ReactNode; lead?: ReactNode; testId?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, paddingInlineStart: Math.min(level, 2) * STEP }} data-testid={testId}>
      {lead}
      <PhoneChip style={{ marginTop: 1, minHeight: 22, padding: '0 6px', ...PHONE_NUM }}>{no}</PhoneChip>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>{children}</div>
    </div>
  )
}
/** A 控制要點's own words in the outline. */
export const TPL_POINT_TEXT: CSSProperties = { fontSize: textSize(12), lineHeight: 1.55, color: palette.textSecondary, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }
