import { useQuery } from '@tanstack/react-query'
import { CaretDownOutlined, CaretRightOutlined } from '@ant-design/icons'
import { Select } from 'antd'
import dayjs from 'dayjs'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchLaunchedYears } from '../../api/issued'
import type { VersionStatus } from '../../api/templateVersions'
import { selectionYearOptions, STATUS_INK, whoDid } from '../../domain/templateVersions'
import { nextLaunchYear } from '../../domain/years'
import { LAUNCHED_YEARS } from '../../hooks/useYearChoice'
import { useSelectionYears } from '../../hooks/useTemplateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { INK, palette, textSize } from '../../theme'
import { InkDot } from '../InkDot'
import './tplmgmt.css'

/** The theme's colours for tplmgmt.css, set once on the page's frame. */
export const TPL_VARS = {
  '--tpl-line': palette.border,
  '--tpl-row-line': palette.rowLine,
  '--tpl-control': palette.controlBorder,
  '--tpl-head': palette.tableHeaderBg,
  '--tpl-faint': palette.faintBg,
  '--tpl-surface': palette.surface,
  '--tpl-ink': palette.text,
  '--tpl-ink2': palette.textSecondary,
  '--tpl-ink3': palette.textTertiary,
  '--tpl-sel-bg': palette.selectedBg,
  '--tpl-sel-line': palette.selectedBorder,
  '--tpl-sel-ink': palette.selectedText,
  '--tpl-primary': palette.primary,
  '--tpl-sel-faint': palette.selectedFaint,
  '--tpl-orange': INK.orange.color,
  '--tpl-orange-bg': INK.orange.background,
  '--tpl-orange-line': INK.orange.border,
  '--tpl-red': INK.red.color,
  '--tpl-red-bg': INK.red.background,
  '--tpl-red-line': INK.red.border,
  '--tpl-radius': `${palette.radius}px`,
  '--tpl-radius-lg': `${palette.radiusLG}px`,
} as CSSProperties

/** A version's state: a dot and the words in the colour of their meaning (#118, as TemplateStatusTag). */
export function StatusTag({ status }: { status: VersionStatus }) {
  const { t } = useTranslation('tplmgmt')
  return (
    <span data-testid={`tpl-status-${status}`}>
      <InkDot ink={STATUS_INK[status]} strong>
        {t(`status.${status}`)}
      </InkDot>
    </span>
  )
}

/** A 自評單位 as a small blue chip (#118: blue for 範圍). */
export function UnitChip({ children }: { children: ReactNode }) {
  const ink = INK.blue
  return (
    <span style={{ fontSize: textSize(12), lineHeight: '20px', padding: '0 7px', borderRadius: palette.radius, color: ink.color, background: ink.background, border: `1px solid ${ink.border}`, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

/** The paper forms' own marks before a 章節, by 層級 (Q161, 使用者 2026-12-03): ◆ first, ☆ second, － third. */
/** By 層級 as outline shows it, always 1–3. */
const LEVEL_MARKS: Record<number, string> = { 1: '◆', 2: '☆', 3: '－' }

/**
 * The mark before a 章節's name where a template is read: drawn from its 層級, never part of the name (the conversion
 * takes the paper's marks out). In the system's purple, not the paper's red: red here says wrong or overdue (#118).
 */
export function LevelMark({ level }: { level: number }) {
  return (
    <span className={`tpl-mark tpl-mark-${level}`} aria-hidden data-testid="tpl-level-mark">
      {LEVEL_MARKS[level]}
    </span>
  )
}

/** Who did it, the 管理員帳號 by its own words (whoDid). */
export function useWho() {
  const { t } = useTranslation('access')
  return (empId: string | null, name: string | null) => whoDid(empId, name, t('byAdminAccount'))
}

/** A dialog's field label. */
export const FIELD_LABEL: CSSProperties = { display: 'block', fontWeight: 600, marginBottom: 6 }

/**
 * The 年度 of 範本選用: `?year=` when it is one of the menu's, else the year the current 自評表發起 would launch next.
 * Only 範本選用 follows the menu (使用者 2026-12-02): 範本版本庫, 自評單位 and 範本明細 hold nothing yearly, and
 * where they list a template's plants they take `nextYear`, the next launch's, whatever the menu says.
 */
/** The year the current 自評表發起 would launch next, for the places that hold nothing yearly; null while it loads. */
export function useNextLaunchYear(): number | null {
  const launched = useQuery({ queryKey: LAUNCHED_YEARS, queryFn: fetchLaunchedYears })
  return launched.data ? nextLaunchYear(launched.data, dayjs().year()) : null
}

export function useTplYear() {
  const launched = useQuery({ queryKey: LAUNCHED_YEARS, queryFn: fetchLaunchedYears })
  const own = useSelectionYears()
  const [param, setParam] = useUrlParam('year')
  if (!launched.data) return { year: null, nextYear: null, options: [] as number[], setYear: (_: number) => {}, ownYears: undefined }
  const fallback = nextLaunchYear(launched.data, dayjs().year())
  const options = selectionYearOptions(fallback, own.data ?? [])
  const year = param && options.includes(Number(param)) ? Number(param) : fallback
  // ownYears stays undefined until read: what follows which year cannot be said from a list not loaded yet.
  return { year, nextYear: fallback, options, setYear: (y: number) => setParam(String(y)), ownYears: own.data }
}

export function YearSelect({ year, options, onChange }: { year: number; options: number[]; onChange: (year: number) => void }) {
  const { t } = useTranslation('tplmgmt')
  return (
    <Select<number>
      aria-label={t('year')}
      value={year}
      onChange={onChange}
      style={{ minWidth: 120 }}
      data-testid="tpl-year"
      options={options.map((y) => ({ value: y, label: t('yearOption', { year: y }) }))}
    />
  )
}

/** The bar at the bottom of each tab: the legend on the left, a count or a note on the right. */
export function StatusBar({ left, right, rightTestId }: { left: ReactNode; right: ReactNode; rightTestId?: string }) {
  return (
    <div className="tpl-statusbar" style={{ fontSize: textSize(13) }}>
      <div className="tpl-sb-left">{left}</div>
      <div data-testid={rightTestId} style={{ fontVariantNumeric: 'tabular-nums' }}>{right}</div>
    </div>
  )
}

/** The small grey caret a 組成要素 folds and unfolds by (使用者 2026-12-01), on 範本選用 and 範本版本庫. */
export const FOLD_CARET = { fontSize: textSize(8), color: palette.textTertiary } as const

/** Which 組成要素 are folded, for the moment only (使用者 2026-12-01): 範本選用 and 範本版本庫 each keep their own. */
export function useFolded() {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (component: string) =>
    setFolded((f) => {
      const next = new Set(f)
      if (next.has(component)) next.delete(component)
      else next.add(component)
      return next
    })
  return { folded, toggle }
}

/** A 組成要素's heading that folds and unfolds its rows: the small grey caret, the name, and `extra` after it. */
export function FoldHead({ component, folded, onToggle, testId, extra }: { component: string; folded: boolean; onToggle: () => void; testId: string; extra?: ReactNode }) {
  const { t } = useTranslation('tplmgmt')
  return (
    <button type="button" className="tpl-fold" aria-expanded={!folded} onClick={onToggle} title={t(folded ? 'unfold' : 'fold')} data-testid={testId}>
      {folded ? <CaretRightOutlined style={FOLD_CARET} /> : <CaretDownOutlined style={FOLD_CARET} />}
      {t(`common:templates.componentHeadings.${component}`)}
      {extra}
    </button>
  )
}

/** Small type inside the tables: a cell's version, a plant's name, a version card's lines. */
export const SMALL = { fontSize: textSize(12) } as const

/** The chevron of the 範本版本庫 rows. */
export const CHEVRON = (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3.5l4.5 4.5L6 12.5" />
  </svg>
)

export const formatDate = (iso: string | null) => (iso ? dayjs(iso).format('YYYY-MM-DD') : '')
export const formatTime = (iso: string | null) => (iso ? dayjs(iso).format('YYYY-MM-DD HH:mm') : '')
