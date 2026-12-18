import { CloseOutlined, DownOutlined, RightOutlined } from '@ant-design/icons'
import { Drawer } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { INK, PAGE_CHROME_Z, palette, textSize, type Ink } from '../../theme'

/**
 * The parts every phone screen is built from, after the mockups the user accepted on 2026-12-17 (「全部都按照 mockup
 * 做」): cards with round corners, lists of rows as tall as a fingertip, tinted number tiles, chips, a strip of buttons
 * that scrolls sideways, a bar that stays at the bottom and a sheet that slides up from it. They only draw; each page
 * decides what goes in them. A page uses them inside `usePhone()` and keeps its desktop layout as it was.
 */

/** The phone screens' own measures: rounder and taller than the desktop's, sized for a thumb. */
export const PHONE_UI = { cardRadius: 14, controlRadius: 8, controlHeight: 44, cardPad: 16, gap: 10 } as const

const card = (edge: string): CSSProperties => ({ background: palette.surface, border: `1px solid ${edge}`, borderRadius: PHONE_UI.cardRadius, overflow: 'hidden' })
/** A card of the page: white, or (`open`) the one being worked on with a purple edge, or (`muted`) one that is only read. */
export function phoneCard(kind: 'plain' | 'open' | 'muted' = 'plain'): CSSProperties {
  if (kind === 'open') return { ...card(palette.selectedBorder), boxShadow: `0 2px 10px ${palette.selectedBg}` }
  if (kind === 'muted') return { ...card(palette.border), background: palette.bg }
  return card(palette.border)
}
/** The small grey words above a group of options or a text box. */
export const PHONE_LABEL: CSSProperties = { fontSize: textSize(11), color: palette.textTertiary, lineHeight: 1.4 }
/** A line of facts under a title. */
export const PHONE_SUB: CSSProperties = { fontSize: textSize(11), color: palette.textTertiary, lineHeight: 1.45 }
/** A card's or a group's own title. */
export const PHONE_H2: CSSProperties = { margin: 0, fontSize: textSize(14), fontWeight: 700, lineHeight: 1.4, color: palette.text }
export const PHONE_ELLIPSIS: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
export const PHONE_CLAMP_2: CSSProperties = { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
export const PHONE_NUM: CSSProperties = { fontVariantNumeric: 'tabular-nums' }
/** An antd button made as tall as a fingertip. */
export const PHONE_BUTTON: CSSProperties = { height: PHONE_UI.controlHeight, borderRadius: 10, fontSize: textSize(13) }
/** The smaller button inside a row. */
export const PHONE_BUTTON_SMALL: CSSProperties = { height: 36, borderRadius: PHONE_UI.controlRadius, fontSize: textSize(12), paddingInline: 12 }

export type PhoneTone = Ink | 'purple'
export const phoneInk = (tone: PhoneTone | undefined): { background: string; color: string } =>
  tone === 'purple'
    ? { background: palette.selectedBg, color: palette.selectedText }
    : tone && tone !== 'grey'
      ? { background: INK[tone].background, color: INK[tone].color }
      : { background: palette.tableHeaderBg, color: palette.textSecondary }

/** A short word on a tinted square-cornered patch: what was chosen, whose turn, how many days are left. */
export function PhoneChip({ tone, icon, children, testId, style }: { tone?: PhoneTone; icon?: ReactNode; children: ReactNode; testId?: string; style?: CSSProperties }) {
  return (
    <span
      style={{
        ...phoneInk(tone), display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none', minHeight: 24, padding: '0 8px',
        borderRadius: 6, fontSize: textSize(11), fontWeight: 500, lineHeight: 1.3, whiteSpace: 'nowrap', ...style,
      }}
      data-testid={testId}
    >
      {icon}
      {children}
    </span>
  )
}

/** A card with its parts stacked: 14px above and below, 16px at the sides, 10px between. `flush` for a list of rows. */
export function PhoneCard({
  kind,
  gap = PHONE_UI.gap,
  children,
  style,
  testId,
}: {
  kind?: 'plain' | 'open' | 'muted'
  gap?: number
  children: ReactNode
  style?: CSSProperties
  testId?: string
}) {
  return (
    <div style={{ ...phoneCard(kind), display: 'flex', flexDirection: 'column', gap, padding: `14px ${PHONE_UI.cardPad}px`, ...style }} data-testid={testId}>
      {children}
    </div>
  )
}

/** A card of rows with a thin line between them (global.css, `.csa-phone-list`). */
export function PhoneList({ children, testId, style }: { children: ReactNode; testId?: string; style?: CSSProperties }) {
  return (
    <div className="csa-phone-list" style={{ ...phoneCard(), padding: `2px ${PHONE_UI.cardPad}px`, '--csa-phone-line': palette.rowLine, ...style } as CSSProperties} data-testid={testId}>
      {children}
    </div>
  )
}

/**
 * A row of a PhoneList: what leads it (an avatar, a day count), a title over a line of facts, what trails it (a chip, a
 * button) and, when the whole row goes somewhere, an arrow. With `to` it is a link, with `onClick` a button.
 */
export function PhoneRow({
  to,
  onClick,
  lead,
  title,
  sub,
  below,
  trail,
  arrow,
  top,
  label,
  testId,
}: {
  to?: string
  onClick?: () => void
  lead?: ReactNode
  title: ReactNode
  sub?: ReactNode
  /** More under the facts: a warning, a bar. */
  below?: ReactNode
  trail?: ReactNode
  /** The arrow at the end; by default when the row is a link or a button. */
  arrow?: boolean
  /** Line the parts up at the top (a row of several lines) instead of the middle. */
  top?: boolean
  label?: string
  testId?: string
}) {
  const goes = Boolean(to || onClick)
  const style: CSSProperties = {
    display: 'flex', alignItems: top ? 'flex-start' : 'center', gap: 12, minHeight: PHONE_UI.controlHeight, padding: '10px 0', width: '100%',
    boxSizing: 'border-box', color: palette.text, textAlign: 'start', font: 'inherit', background: 'none', border: 0, cursor: goes ? 'pointer' : undefined,
  }
  const body = (
    <>
      {lead}
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{title}</span>
        {sub && <span style={PHONE_SUB}>{sub}</span>}
        {below}
      </span>
      {trail}
      {(arrow ?? goes) && <RightOutlined aria-hidden style={{ flex: 'none', color: palette.dashed, fontSize: textSize(10) }} />}
    </>
  )
  if (to)
    return (
      <Link to={to} className="csa-phone-row" style={style} aria-label={label} data-testid={testId}>
        {body}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" className="csa-phone-row" style={style} onClick={onClick} aria-label={label} data-testid={testId}>
        {body}
      </button>
    )
  return (
    <div className="csa-phone-row" style={style} data-testid={testId}>
      {body}
    </div>
  )
}

/** The small bold heading over a card or a list, with what stands at its end (a count, a link). */
export function PhoneSection({ children, extra, testId }: { children: ReactNode; extra?: ReactNode; testId?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '6px 2px -4px', minHeight: 24 }}>
      <h2 style={{ flex: 1, minWidth: 0, margin: 0, fontSize: textSize(11), fontWeight: 700, color: palette.textTertiary }} data-testid={testId}>
        {children}
      </h2>
      {extra}
    </div>
  )
}

/** A number over its name on its meaning's tint; several stand side by side in a PhoneTiles. */
export function PhoneTile({ value, name, tone, outlined, testId }: { value: ReactNode; name: ReactNode; tone?: PhoneTone; outlined?: boolean; testId?: string }) {
  const ink = tone ? phoneInk(tone) : { background: outlined ? palette.surface : palette.bg, color: palette.text }
  return (
    <div
      style={{
        ...ink, flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 2,
        border: outlined && !tone ? `1px solid ${palette.rowLine}` : undefined, boxSizing: 'border-box',
      }}
      data-testid={testId}
    >
      <b style={{ fontSize: textSize(22), lineHeight: 1.15, ...PHONE_NUM }}>{value}</b>
      <span style={{ fontSize: textSize(11), lineHeight: 1.35, color: tone ? ink.color : palette.textTertiary }}>{name}</span>
    </div>
  )
}
export function PhoneTiles({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div style={{ display: 'flex', gap: 10 }} data-testid={testId}>
      {children}
    </div>
  )
}

/** A white tile of a two-column grid: a big number, what it counts, and a line of detail. */
export function PhoneKpi({ value, name, sub, color, testId }: { value: ReactNode; name: ReactNode; sub?: ReactNode; color?: string; testId?: string }) {
  return (
    <div style={{ ...phoneCard(), borderRadius: 12, padding: '10px 14px', minWidth: 0 }} data-testid={testId}>
      <b style={{ display: 'block', fontSize: textSize(24), lineHeight: 1.15, color: color ?? palette.text, ...PHONE_NUM }}>{value}</b>
      <span style={{ display: 'block', fontSize: textSize(11), fontWeight: 500 }}>{name}</span>
      {sub && <span style={{ display: 'block', fontSize: textSize(10), color: palette.textTertiary }}>{sub}</span>}
    </div>
  )
}
export const PHONE_KPI_GRID: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }

/** A bar of coloured parts over a grey track; `label` says the same in words for a screen reader. */
export function PhoneMeter({ parts, total, height = 6, label }: { parts: readonly { value: number; color: string }[]; total: number; height?: number; label?: string }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ flex: 1, minWidth: 0, display: 'flex', height, borderRadius: height / 2, background: palette.rowLine, overflow: 'hidden' }}
    >
      {total > 0 && parts.map((p, i) => (p.value > 0 ? <span key={i} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} /> : null))}
    </span>
  )
}

/** A person's first character in a circle. */
export function PhoneAvatar({ name, tone = 'purple', size = 36 }: { name: string; tone?: PhoneTone; size?: number }) {
  return (
    <span
      aria-hidden
      style={{ ...phoneInk(tone), flex: 'none', width: size, height: size, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: textSize(13) }}
    >
      {name.slice(0, 1)}
    </span>
  )
}

/** A small round mark at the start of a row: a tick, a number, a pencil, on its meaning's tint. */
export function PhoneMark({ tone, children, size = 24 }: { tone?: PhoneTone; children?: ReactNode; size?: number }) {
  return (
    <span
      aria-hidden
      style={{ ...phoneInk(tone), flex: 'none', width: size, height: size, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: textSize(10), fontWeight: 700, ...PHONE_NUM }}
    >
      {children}
    </span>
  )
}

/** A dot of a colour: a legend's key, a state's light. */
export function PhoneDot({ color }: { color: string }) {
  return <span aria-hidden style={{ flex: 'none', width: 8, height: 8, borderRadius: '50%', background: color, display: 'inline-block' }} />
}

export interface PhonePick<K extends string> {
  key: K
  label: ReactNode
  /** Shown after the name, in the same button. */
  count?: number
  testId?: string
}

/**
 * A row of square-cornered buttons that scrolls sideways, one of them chosen: the counts that filter a list (全部 41、
 * 生效 29), the plants. `band` puts it on a grey band that runs to the window's edges (the plant picker).
 */
export function PhonePicks<K extends string>({
  items,
  value,
  onChange,
  label,
  band,
  testId,
}: {
  items: readonly PhonePick<K>[]
  value: K
  onChange: (key: K) => void
  label: string
  band?: boolean
  testId?: string
}) {
  const row = (
    <div role="radiogroup" aria-label={label} className="csa-phone-strip" style={{ display: 'flex', gap: 6, overflowX: 'auto', ...(band ? {} : BLEED_SCROLL) }} data-testid={testId}>
      {items.map((it) => {
        const on = it.key === value
        return (
          <button
            key={it.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(it.key)}
            data-testid={it.testId}
            style={{
              flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, height: band ? 36 : 34, minWidth: 44, padding: '0 10px', justifyContent: 'center',
              borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', fontSize: textSize(12), whiteSpace: 'nowrap',
              border: `1px solid ${on ? palette.primary : band ? 'transparent' : palette.border}`,
              background: on || !band ? palette.surface : 'transparent',
              color: on ? palette.selectedText : palette.textSecondary, fontWeight: on ? 700 : 500,
            }}
          >
            {it.label}
            {it.count !== undefined && <span style={PHONE_NUM}>{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
  if (!band) return row
  return <div style={{ ...BLEED, padding: '8px var(--csa-gutter)', background: palette.tableHeaderBg }}>{row}</div>
}

/** Out to the window's edges, over the page's side padding. */
export const BLEED: CSSProperties = { marginInline: 'calc(-1 * var(--csa-gutter))' }
/** A sideways-scrolling row that runs to the window's edges and starts in line with the page. */
const BLEED_SCROLL: CSSProperties = { ...BLEED, paddingInline: 'var(--csa-gutter)' }

/**
 * The white block under the top bar, edge to edge: the page's greeting or its filters. `sticky` keeps it under the top
 * bar while the list scrolls.
 */
export function PhoneHero({ children, sticky, testId, style }: { children: ReactNode; sticky?: boolean; testId?: string; style?: CSSProperties }) {
  return (
    <div
      style={{
        ...BLEED, marginTop: 'calc(-1 * var(--csa-content-pad))', padding: '12px var(--csa-gutter)', display: 'flex', flexDirection: 'column', gap: 10,
        background: palette.surface, borderBottom: `1px solid ${palette.border}`,
        ...(sticky ? { position: 'sticky', top: 'var(--csa-top-bar)', zIndex: PAGE_CHROME_Z - 1 } : {}),
        ...style,
      }}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

export interface PhoneTab<K extends string> {
  key: K
  label: ReactNode
  count?: number
  testId?: string
}

/** The page's tabs as a white row under the top bar, edge to edge, the chosen one underlined in purple. */
export function PhoneTabs<K extends string>({ items, value, onChange, label, flush }: { items: readonly PhoneTab<K>[]; value: K; onChange: (key: K) => void; label: string; flush?: boolean }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="csa-phone-strip"
      style={{
        ...BLEED, marginTop: flush ? 0 : 'calc(-1 * var(--csa-content-pad))', padding: '0 var(--csa-gutter)', display: 'flex', gap: 22, overflowX: 'auto',
        background: palette.surface, borderBottom: `1px solid ${palette.border}`,
      }}
    >
      {items.map((it) => {
        const on = it.key === value
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(it.key)}
            data-testid={it.testId}
            style={{
              flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, height: PHONE_UI.controlHeight, padding: 0, background: 'none', cursor: 'pointer',
              border: 0, borderBottom: `2px solid ${on ? palette.primary : 'transparent'}`, fontFamily: 'inherit', fontSize: textSize(13), whiteSpace: 'nowrap',
              color: on ? palette.primary : palette.textTertiary, fontWeight: on ? 700 : 400,
            }}
          >
            {it.label}
            {it.count !== undefined && <span style={{ ...PHONE_NUM, fontSize: textSize(11), fontWeight: 400, color: palette.textTertiary }}>{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The bar that stays at the bottom of the screen with the page's main buttons; its place in the page is after the last
 * card, where it rests once scrolled to. `note` is a line above the buttons.
 */
export function PhoneFoot({ children, note, testId }: { children: ReactNode; note?: ReactNode; testId?: string }) {
  return (
    <div
      style={{
        ...BLEED, position: 'sticky', bottom: 0, zIndex: PAGE_CHROME_Z, marginBottom: 'calc(-1 * var(--csa-content-pad))',
        padding: '10px var(--csa-gutter) calc(12px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 8,
        background: palette.surface, borderTop: `1px solid ${palette.border}`,
      }}
      data-testid={testId}
    >
      {note && <div style={PHONE_SUB}>{note}</div>}
      <div style={{ display: 'flex', gap: 8 }}>{children}</div>
    </div>
  )
}

/** A panel that slides up from the bottom over the page: a choice to make or a form to fill in, its buttons at the bottom. */
export function PhoneSheet({
  open,
  onClose,
  title,
  children,
  footer,
  closeLabel,
  testId,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  closeLabel: string
  testId?: string
}) {
  return (
    <Drawer
      placement="bottom"
      open={open}
      onClose={onClose}
      closable={false}
      size="auto"
      destroyOnHidden
      styles={{
        section: { borderRadius: '18px 18px 0 0', maxHeight: '88vh' },
        body: { padding: '8px 16px calc(18px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 12 },
      }}
    >
      <div data-testid={testId} style={{ display: 'contents' }}>
        <span aria-hidden style={{ alignSelf: 'center', flex: 'none', width: 36, height: 4, borderRadius: 2, background: palette.controlBorder }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 style={{ ...PHONE_H2, flex: 1, minWidth: 0 }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} style={ICON_BUTTON}>
            <CloseOutlined />
          </button>
        </div>
        {children}
        {footer && <div style={{ display: 'flex', gap: 8 }}>{footer}</div>}
      </div>
    </Drawer>
  )
}

/** A button that is only an icon, as big as a fingertip: the top bar's, a sheet's close. */
export const ICON_BUTTON: CSSProperties = {
  flex: 'none', width: 40, height: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, border: 0, borderRadius: 10,
  background: 'none', color: palette.textSecondary, fontSize: textSize(16), cursor: 'pointer',
}

/** 「再看 12 張 ↓」 under a list cut short. */
export function PhoneMore({ children, onClick, testId }: { children: ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      style={{ alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 8px', border: 0, background: 'none', color: palette.primary, fontFamily: 'inherit', fontSize: textSize(12), fontWeight: 500, cursor: 'pointer' }}
    >
      {children}
      <DownOutlined style={{ fontSize: textSize(10) }} />
    </button>
  )
}

/** The heading of a group that folds: an arrow, its name, and a line of counts. The rows it opens follow it. */
export function PhoneFold({ open, onToggle, title, meta, extra, testId }: { open: boolean; onToggle: () => void; title: ReactNode; meta?: ReactNode; extra?: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      data-testid={testId}
      style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: PHONE_UI.controlHeight, padding: 0, border: 0, background: 'none', color: palette.text, fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer' }}
    >
      {open ? <DownOutlined style={FOLD_ARROW} /> : <RightOutlined style={FOLD_ARROW} />}
      <span style={{ ...PHONE_H2, flex: meta ? 'none' : 1, minWidth: 0 }}>{title}</span>
      {meta && <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 1, minWidth: 0, ...PHONE_ELLIPSIS }}>{meta}</span>}
      {extra}
    </button>
  )
}
const FOLD_ARROW: CSSProperties = { flex: 'none', color: palette.textTertiary, fontSize: textSize(11) }

/** A note on a tint: what is missing (orange), what is locked (grey). */
export function PhoneNote({ tone, icon, children, action, testId }: { tone?: PhoneTone; icon?: ReactNode; children: ReactNode; action?: ReactNode; testId?: string }) {
  const ink = tone ? phoneInk(tone) : { background: palette.faintBg, color: palette.textTertiary }
  return (
    <div style={{ ...ink, display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 12px', borderRadius: 10, fontSize: textSize(12), lineHeight: 1.5 }} data-testid={testId}>
      {icon && <span style={{ flex: 'none', marginTop: 1 }}>{icon}</span>}
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {action}
    </div>
  )
}

/** A label over a control, as the mockups' forms. */
export function PhoneField({ label, required, children }: { label: ReactNode; required?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ ...PHONE_LABEL, fontWeight: 500 }}>{label}</span>
        {required && <PhoneChip tone="orange">{required}</PhoneChip>}
      </div>
      {children}
    </div>
  )
}
