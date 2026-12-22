import { CheckOutlined, ClockCircleOutlined, DownOutlined, EditOutlined } from '@ant-design/icons'
import { memo, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { Answer } from '../api/answers'
import type { ChoiceField } from '../domain/answering'
import { INK, PAGE_CHROME_Z, palette, textSize, type Ink } from '../theme'
import { PHONE_CLAMP_2, PHONE_ELLIPSIS, PHONE_LABEL, PHONE_UI, PhoneChip } from './phone/kit'

// The cards, chips and measures are every phone screen's (phone/kit); AnswerSheet reads them from here as before.
export { PHONE_LABEL, PHONE_UI, phoneCard, PhoneChip } from './phone/kit'

/**
 * The parts the 自評表's answers are drawn with on a phone (AnswerSheet), after the mockups the user accepted on
 * 2026-12-17: a card per control point (the one being answered open, the answered ones folded to a line), a strip under
 * the top bar with the progress and a button per chapter, and 作答摘要 before the 整體結論. They only draw: what is
 * editable, answered or missing is AnswerSheet's to say.
 */

const CLAMP_2 = PHONE_CLAMP_2
const ELLIPSIS = PHONE_ELLIPSIS

/** The colours of the option buttons (global.css, `.csa-phone-choice`), from the theme. */
const CHOICE_VARS = {
  '--csa-pc-border': palette.controlBorder,
  '--csa-pc-bg': palette.surface,
  '--csa-pc-on-border': palette.primary,
  '--csa-pc-on-bg': palette.selectedBg,
  '--csa-pc-on-text': palette.selectedText,
  '--csa-pc-radius': `${PHONE_UI.controlRadius}px`,
  '--csa-pc-height': `${PHONE_UI.controlHeight}px`,
} as CSSProperties
/** An option that cannot be chosen: the grey of the cells a computer greys out. */
const DISABLED_CHOICE: CSSProperties = { background: INK.grey.background, borderColor: palette.border, color: palette.textTertiary }

/**
 * One option of one row: a button as tall as a fingertip with the option's name on it, around a native radio button (one
 * `name` per field and row, so the browser keeps them one group and the arrow keys move between them). The one chosen is
 * purple. `small` for a group of five, whose names would not fit a phone's width otherwise. Memoized: a tap re-renders
 * only the buttons whose `checked` changes.
 */
export const PhoneChoice = memo(function PhoneChoice({
  rowKey,
  field,
  option,
  checked,
  text,
  label,
  small,
  disabled,
  onChange,
}: {
  rowKey: string
  field: ChoiceField['field']
  option: string
  checked: boolean
  text: string
  label: string
  small: boolean
  /** Greyed out: 「不適用」 leaves this group with nothing to choose (Q189). */
  disabled: boolean
  onChange: (key: string, patch: Partial<Answer>) => void
}) {
  return (
    <label
      className={checked ? 'csa-phone-choice csa-phone-choice-on' : 'csa-phone-choice'}
      style={{ ...CHOICE_VARS, fontSize: textSize(small ? 11 : 13), ...(disabled ? DISABLED_CHOICE : {}) }}
    >
      <input
        type="radio"
        name={`${rowKey}:${field}`}
        value={option}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={() => onChange(rowKey, { [field]: option })}
        data-testid={`answer-${field}`}
      />
      {text}
    </label>
  )
})

/** A group of options under its short name: one row of buttons of equal width, however many there are. */
export function PhoneOptions({ name, label, count, children }: { name: ReactNode; label: string; count: number; children: ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={PHONE_LABEL}>{name}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`, gap: count > 4 ? 6 : 8 }}>{children}</div>
    </div>
  )
}

/**
 * A choice of the 整體結論: a row as wide as the card with the radio button drawn at its start, since each is a
 * sentence rather than a word.
 */
export function PhoneRowChoice({
  name,
  value,
  checked,
  text,
  onChange,
  testId,
}: {
  name: string
  value: string
  checked: boolean
  text: string
  onChange: (value: string) => void
  testId: string
}) {
  return (
    <label
      className={checked ? 'csa-phone-choice csa-phone-choice-row csa-phone-choice-on' : 'csa-phone-choice csa-phone-choice-row'}
      style={{ ...CHOICE_VARS, fontSize: textSize(14) }}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)} data-testid={testId} />
      <span
        aria-hidden
        style={{
          flex: 'none', width: 20, height: 20, borderRadius: '50%', boxSizing: 'border-box',
          border: checked ? `6px solid ${palette.primary}` : `1.5px solid ${palette.controlBorder}`, background: palette.surface,
        }}
      />
      {text}
    </label>
  )
}

/** What one row chose, a patch per field; the choices that ask for 改善措施 (`flagged`) in orange. Nothing when nothing is chosen. */
export function AnswerChips({
  fields,
  answer,
  flagged,
  optionText,
}: {
  fields: readonly ChoiceField[]
  answer: Answer | undefined
  flagged: ReadonlySet<ChoiceField['field']>
  optionText: (field: ChoiceField, option: string) => string
}) {
  const chosen = fields.filter((f) => answer?.[f.field])
  if (chosen.length === 0) return null
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }} data-testid="phone-answer">
      {chosen.map((f) => (
        <PhoneChip key={f.field} tone={flagged.has(f.field) ? 'orange' : undefined}>
          {optionText(f, answer![f.field]!)}
        </PhoneChip>
      ))}
    </span>
  )
}

/**
 * An answered control point folded to a line: a mark (a green tick, or an orange pencil when a choice asks for 改善措施),
 * its number and two lines of its text, what was chosen, and an arrow saying it opens. The whole of it is the button.
 */
export function PhoneFolded({
  number,
  text,
  attention,
  chips,
  note,
  extra,
  label,
  onOpen,
}: {
  number: ReactNode
  text: ReactNode
  attention: boolean
  chips: ReactNode
  /** The 改善措施／補充說明 written, cut to a line. */
  note?: string | null
  extra?: ReactNode
  label: string
  onOpen: () => void
}) {
  const ink = attention ? INK.orange : INK.green
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={false}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={(e) => {
        // Only on the card itself: a key pressed on something inside it (the 答案修改紀錄) is that thing's.
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
        e.preventDefault()
        onOpen()
      }}
      style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', cursor: 'pointer' }}
      data-testid="phone-folded"
    >
      <span
        style={{
          flex: 'none', width: 22, height: 22, marginTop: 1, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: ink.background, color: ink.color, fontSize: textSize(10),
        }}
      >
        {attention ? <EditOutlined /> : <CheckOutlined />}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ ...CLAMP_2, fontSize: textSize(12), color: palette.textSecondary, lineHeight: 1.5 }}>
          <b style={{ color: palette.text, fontVariantNumeric: 'tabular-nums', marginInlineEnd: 8 }}>{number}</b>
          {text}
        </span>
        {chips}
        {note && <span style={{ ...ELLIPSIS, fontSize: textSize(11), color: palette.textTertiary }}>{note}</span>}
        {extra}
      </span>
      <DownOutlined style={{ flex: 'none', marginTop: 4, color: palette.textTertiary, fontSize: textSize(10) }} />
    </div>
  )
}

export interface StripChapter {
  key: string
  number: string
  name: string
  /** Every row of the unit being answered is answered; false too for a chapter with none of its rows. */
  done: boolean
}

/**
 * The strip that stays under the top bar while answering: whose answers these are and how far along, how long until
 * the 截止日, a progress bar, and a button per chapter (ticked when done, framed when it is the one on screen) ending
 * with 整體結論, which scroll sideways and jump there on a tap.
 */
export function PhoneStrip({
  ref,
  unit,
  progress,
  percent,
  due,
  chapters,
  conclusion,
  current,
  onPick,
  label,
}: {
  ref: Ref<HTMLDivElement>
  unit: string
  progress: ReactNode
  percent: number
  due: { text: string; tone: Ink } | null
  chapters: readonly StripChapter[]
  conclusion: { key: string; name: string; done: boolean }
  current: string | null
  onPick: (key: string) => void
  label: string
}) {
  const button = (key: string, done: boolean, content: ReactNode) => {
    const on = key === current
    return (
      <button
        key={key}
        type="button"
        onClick={() => onPick(key)}
        aria-current={on ? 'true' : undefined}
        data-chip={key}
        data-testid="chapter-chip"
        style={{
          flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', maxWidth: 200,
          borderRadius: PHONE_UI.controlRadius, cursor: 'pointer', fontSize: textSize(12), fontFamily: 'inherit',
          border: `1.5px solid ${on ? palette.primary : 'transparent'}`,
          background: on ? palette.surface : palette.bg,
          color: on ? palette.selectedText : palette.textSecondary,
          fontWeight: on ? 700 : 400,
        }}
      >
        {done && <CheckOutlined style={{ color: INK.green.color, fontSize: textSize(10) }} />}
        {content}
      </button>
    )
  }
  return (
    <div
      ref={ref}
      style={{
        position: 'sticky', top: 'var(--csa-top-bar)', zIndex: PAGE_CHROME_Z - 1,
        margin: 'calc(-1 * var(--csa-content-pad)) calc(-1 * var(--csa-gutter)) 0',
        padding: '10px var(--csa-gutter)', display: 'flex', flexDirection: 'column', gap: 8,
        background: palette.surface, borderBottom: `1px solid ${palette.border}`,
      }}
      data-testid="answer-strip"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <PhoneChip tone="purple">
          <span style={{ ...ELLIPSIS, maxWidth: 140 }}>{unit}</span>
        </PhoneChip>
        <span style={{ flex: 1, minWidth: 0, ...ELLIPSIS, fontSize: textSize(12) }}>{progress}</span>
        {due && (
          <PhoneChip tone={due.tone} icon={<ClockCircleOutlined />} testId="answer-due">
            {due.text}
          </PhoneChip>
        )}
      </div>
      <div style={{ height: 6, borderRadius: 3, background: palette.rowLine, overflow: 'hidden' }} aria-hidden>
        <div style={{ width: `${percent}%`, height: '100%', background: palette.primary, borderRadius: 3, transition: 'width .2s' }} />
      </div>
      <nav className="csa-phone-strip" aria-label={label} style={{ position: 'relative', display: 'flex', gap: 6, overflowX: 'auto', marginInline: 'calc(-1 * var(--csa-gutter))', paddingInline: 'var(--csa-gutter)' }}>
        {chapters.map((c) =>
          button(
            c.key,
            c.done,
            <>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{c.number}</span>
              <span style={ELLIPSIS}>{c.name}</span>
            </>,
          ),
        )}
        {button(conclusion.key, conclusion.done, conclusion.name)}
      </nav>
    </div>
  )
}

/** A chapter's heading among the cards: its title on as many lines as it takes, and what stands beside it (a count, a switch). */
export function PhoneChapterHead({ title, extra }: { title: ReactNode; extra?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '4px 2px 0' }}>
      <h2 style={{ flex: 1, minWidth: 0, margin: 0, fontSize: textSize(15), fontWeight: 700, lineHeight: 1.4, color: palette.text }} data-testid="chapter-title">
        {title}
      </h2>
      {extra}
    </div>
  )
}

/** One number of 作答摘要 over its name, on its meaning's tint. */
export function SummaryTile({ value, name, tone, testId }: { value: ReactNode; name: ReactNode; tone?: Ink; testId: string }) {
  const ink = tone ? { background: INK[tone].background, color: INK[tone].color } : { background: palette.tableHeaderBg, color: palette.text }
  return (
    <div style={{ ...ink, flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 2 }} data-testid={testId}>
      <b style={{ fontSize: textSize(20), lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{value}</b>
      <span style={{ fontSize: textSize(11), color: tone ? ink.color : palette.textSecondary }}>{name}</span>
    </div>
  )
}
