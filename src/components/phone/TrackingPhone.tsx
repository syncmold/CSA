import { CheckOutlined, DownOutlined, RightOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useContentText } from '../../hooks/useContentText'
import type { TrackingRow, TrackingTemplate } from '../../api/trackingQuery'
import { plantCodeName, plantShort, shownPlantCode } from '../../domain/plantChoice'
import {
  assessmentLines, cellLines, cellRows, closedCount, columnHeader, currentStepLabel, daysAtStep, DWELL_THRESHOLDS, dwellLabel, dwellLevel, heatLevel,
  plantOptionLabel, rowLevel, singleAssessment, taipeiDate, templateLabel, trackingQueue,
  type HeatLevel, type PlantOption, type PlantQueue, type PlantRow, type StatusFilter, type TrackingCell, type TrackingColumn, type TrackingFilter,
  type TrackingMatrix, type TrackingSummary,
} from '../../domain/tracking'
import type { ComponentKey } from '../../domain/templates'
import { HEAT_SHADES, palette, textSize, TRACKING } from '../../theme'
import {
  PHONE_BUTTON, PHONE_ELLIPSIS, PHONE_KPI_GRID, PHONE_LABEL, PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneCard, PhoneChip, PhoneFold, PhoneKpi, PhoneList, PhoneMore, PhoneRow,
  PhoneSection, PhoneSheet,
} from './kit'

export type TrackingView = 'heatmap' | 'queue'
const VIEWS: readonly TrackingView[] = ['heatmap', 'queue']
const STATUSES: readonly StatusFilter[] = ['all', 'in_progress', 'closed']

/** 熱度矩陣｜待處理優先 as two halves of one grey track, the open one white (mockups 13 and 14). */
export function TrackingPhoneSwitch({ view, onChange }: { view: TrackingView; onChange: (view: TrackingView) => void }) {
  const { t } = useTranslation('tracking')
  return (
    <div
      role="radiogroup"
      aria-label={t('title')}
      data-testid="tracking-view"
      style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3, padding: 3, borderRadius: 10, background: palette.rowLine }}
    >
      {VIEWS.map((v) => {
        const on = v === view
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(v)}
            data-testid={`tracking-view-${v}`}
            style={{
              height: 36, borderRadius: PHONE_UI.controlRadius, border: `1px solid ${on ? palette.border : 'transparent'}`, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: textSize(12), background: on ? palette.surface : 'transparent', color: on ? palette.selectedText : palette.textSecondary, fontWeight: on ? 700 : 400,
            }}
          >
            {t(`views.${v}`)}
          </button>
        )
      })}
    </div>
  )
}

/** The four counts as tiles, two to a row (mockup 13): the same numbers as the desktop's strip, their detail a line under each. */
export function TrackingPhoneKpis({ summary }: { summary: TrackingSummary }) {
  const { t } = useTranslation('tracking')
  return (
    <div style={PHONE_KPI_GRID} data-testid="tracking-summary">
      <PhoneKpi
        value={summary.total}
        name={t('phone.kpi.total')}
        sub={t('phone.kpi.totalSub', { plants: summary.plants, count: summary.notLaunched })}
        testId="tracking-kpi-total"
      />
      <PhoneKpi value={summary.inProgress} name={t('kpi.inProgress')} testId="tracking-kpi-in-progress" />
      <PhoneKpi value={summary.closed} name={t('heat.closed')} sub={t('phone.kpi.closedSub', { percent: summary.closedPercent })} color={TRACKING.closed.text} testId="tracking-kpi-closed" />
      <PhoneKpi
        value={summary.long}
        name={t('phone.kpi.long', { long: DWELL_THRESHOLDS.long })}
        sub={t('phone.kpi.longSub', { veryLong: DWELL_THRESHOLDS.veryLong, count: summary.veryLong })}
        color={TRACKING.veryLong.text}
        testId="tracking-kpi-long"
      />
    </div>
  )
}

type FilterKind = 'year' | 'plant' | 'status'

/**
 * The three filters as a row of small buttons, each saying its choice (mockups 13 and 14); tapping one slides up a
 * sheet to choose from. 年度 and 狀態 take one and close; 廠區 takes several, the list behind already following.
 */
export function TrackingPhoneFilters({
  years,
  year,
  onYear,
  plants,
  filter,
  onFilter,
}: {
  years: number[]
  year: number
  onYear: (year: number) => void
  plants: PlantOption[]
  filter: TrackingFilter
  onFilter: (filter: TrackingFilter) => void
}) {
  const { t } = useTranslation('tracking')
  const [sheet, setSheet] = useState<FilterKind | null>(null)
  const close = () => setSheet(null)
  const chosen = plants.filter((p) => filter.plantIds.includes(p.id))
  const plantText = chosen.length === 0 ? t('filters.allPlants') : chosen.length === 1 ? plantOptionLabel(chosen[0]!) : t('phone.filters.plantCount', { count: chosen.length })
  const statusText = filter.status === 'all' ? t('phone.filters.allStatus') : t(`status.${filter.status}`)
  const togglePlant = (id: string) => onFilter({ ...filter, plantIds: filter.plantIds.includes(id) ? filter.plantIds.filter((x) => x !== id) : [...filter.plantIds, id] })

  return (
    <>
      <div className="csa-phone-strip" style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
        <FilterButton kind="year" onOpen={setSheet}>
          {t('phone.filters.year', { year })}
        </FilterButton>
        <FilterButton kind="plant" on={chosen.length > 0} onOpen={setSheet}>
          {plantText}
        </FilterButton>
        <FilterButton kind="status" on={filter.status !== 'all'} onOpen={setSheet}>
          {statusText}
        </FilterButton>
      </div>
      <PhoneSheet open={sheet === 'year'} onClose={close} title={t('filters.year')} closeLabel={t('phone.filters.close')} testId="tracking-year-sheet">
        <Options label={t('filters.year')}>
          {years.map((y) => (
            <Option
              key={y}
              on={y === year}
              testId={`tracking-year-${y}`}
              onClick={() => {
                onYear(y)
                close()
              }}
            >
              {t('phone.filters.year', { year: y })}
            </Option>
          ))}
        </Options>
      </PhoneSheet>
      <PhoneSheet
        open={sheet === 'plant'}
        onClose={close}
        title={t('filters.plant')}
        closeLabel={t('phone.filters.close')}
        testId="tracking-plant-sheet"
        footer={
          <Button type="primary" block onClick={close} style={PHONE_BUTTON} data-testid="tracking-plant-done">
            {t('phone.filters.done')}
          </Button>
        }
      >
        <Options label={t('filters.plant')} several>
          <Option several on={chosen.length === 0} testId="tracking-plant-all" onClick={() => onFilter({ ...filter, plantIds: [] })}>
            {t('filters.allPlants')}
          </Option>
          {plants.map((p) => (
            <Option key={p.id} several on={filter.plantIds.includes(p.id)} testId={`tracking-plant-option-${p.factory_code}`} onClick={() => togglePlant(p.id)}>
              {plantOptionLabel(p)}
            </Option>
          ))}
        </Options>
      </PhoneSheet>
      <PhoneSheet open={sheet === 'status'} onClose={close} title={t('filters.status')} closeLabel={t('phone.filters.close')} testId="tracking-status-sheet">
        <Options label={t('filters.status')}>
          {STATUSES.map((s) => (
            <Option
              key={s}
              on={s === filter.status}
              testId={`tracking-status-${s}`}
              onClick={() => {
                onFilter({ ...filter, status: s })
                close()
              }}
            >
              {s === 'all' ? t('phone.filters.allStatus') : t(`status.${s}`)}
            </Option>
          ))}
        </Options>
      </PhoneSheet>
    </>
  )
}

/** A filter's button: its choice and a small arrow; purple once it narrows the list. */
function FilterButton({ kind, on, onOpen, children }: { kind: FilterKind; on?: boolean; onOpen: (kind: FilterKind) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => onOpen(kind)}
      data-testid={`tracking-${kind}`}
      style={{
        flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, height: 34, minWidth: 44, maxWidth: '100%', padding: '0 10px', borderRadius: 6, cursor: 'pointer',
        border: `1px solid ${on ? palette.primary : palette.border}`, background: palette.surface, color: on ? palette.selectedText : palette.textSecondary,
        fontFamily: 'inherit', fontSize: textSize(12), fontWeight: on ? 700 : 500, whiteSpace: 'nowrap',
      }}
    >
      <span style={PHONE_ELLIPSIS}>{children}</span>
      <DownOutlined aria-hidden style={{ flex: 'none', fontSize: textSize(9), color: palette.textTertiary }} />
    </button>
  )
}

/** A sheet's choices, scrolling by themselves so the sheet's button stays in reach. */
function Options({ label, several, children }: { label: string; several?: boolean; children: ReactNode }) {
  return (
    <div role={several ? 'group' : 'radiogroup'} aria-label={label} style={{ display: 'flex', flexDirection: 'column', overflowY: 'auto', maxHeight: '56vh', marginInline: -4 }}>
      {children}
    </div>
  )
}

function Option({ on, several, onClick, testId, children }: { on: boolean; several?: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      role={several ? 'checkbox' : 'radio'}
      aria-checked={on}
      onClick={onClick}
      data-testid={testId}
      style={{
        flex: 'none', display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: PHONE_UI.controlHeight, padding: '0 12px', border: 0,
        borderRadius: PHONE_UI.controlRadius, background: on ? palette.selectedBg : 'none', color: on ? palette.selectedText : palette.text, fontWeight: on ? 700 : 400,
        fontFamily: 'inherit', fontSize: textSize(13), textAlign: 'start', cursor: 'pointer',
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {on && <CheckOutlined aria-hidden style={{ flex: 'none', color: palette.primary }} />}
    </button>
  )
}

/** A matrix cell: as tall as its row lets a fingertip be, its number bold. */
const CELL: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, boxSizing: 'border-box', width: '100%', height: 36, padding: 0, border: 0,
  borderRadius: 6, fontFamily: 'inherit', fontSize: textSize(11), fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textDecoration: 'none',
  ...PHONE_NUM,
}
const OPENED: CSSProperties = { outline: `2px solid ${palette.primary}`, outlineOffset: 1 }

/**
 * 熱度矩陣 on a phone (mockup 13): one row per 廠區, one cell per 組成要素, as wide as the screen with nothing to scroll
 * sideways. A cell of one 自評表 shows its 停留天數 and opens it; a cell of several (控制作業 above all) shows 已結案/張數
 * and, tapped, opens under its row a box with every one of them, a tile each: the form's short name and its 停留天數,
 * shaded like the cell, and tapped the 自評表 opens. The shades and the cells' full text (their accessible names) are the
 * desktop's (HEAT_SHADES, cellLines).
 */
export function TrackingPhoneHeat({ matrix }: { matrix: TrackingMatrix }) {
  const { t } = useTranslation('tracking')
  const tContent = useContentText()
  /** The cell whose 自評表 are listed under its row. */
  const [opened, setOpened] = useState<{ plant: string; column: string } | null>(null)
  const columns = matrix.columns.flatMap((column, i) => (column.kind === 'form' ? [] : [{ column, i }]))
  const forms = matrix.columns.flatMap((column, i) => (column.kind === 'form' ? [{ column, i }] : []))
  // Five 組成要素 fit at 44px; with 未分類 beside them each gives up a little.
  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: `minmax(0, 1fr) repeat(${columns.length}, ${columns.length > 5 ? 38 : 44}px)`, gap: 4, alignItems: 'center' }
  const legend: { level: HeatLevel; label: string }[] = [
    { level: 'closed', label: t('heat.closed') },
    { level: 'short', label: dwellLabel('short', t) },
    { level: 'long', label: t('phone.legend.long', { long: DWELL_THRESHOLDS.long, last: DWELL_THRESHOLDS.veryLong - 1 }) },
    { level: 'veryLong', label: t('phone.legend.veryLong', { veryLong: DWELL_THRESHOLDS.veryLong }) },
    { level: 'not_launched', label: t('cell.notLaunched') },
    { level: 'not_applicable', label: t('cell.notApplicable') },
  ]

  return (
    <PhoneCard testId="tracking-matrix">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px' }} data-testid="tracking-legend">
        {legend.map(({ level, label }) => (
          <span key={level} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: textSize(10), color: palette.textSecondary }}>
            <i
              aria-hidden
              style={{ ...HEAT_SHADES[level], display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', width: 14, height: 14, borderRadius: 3, fontSize: textSize(8), fontStyle: 'normal' }}
            >
              {level === 'not_applicable' && '—'}
            </i>
            {label}
          </span>
        ))}
      </div>
      <div>
        <div style={{ ...grid, paddingBottom: 6 }}>
          <span style={{ ...PHONE_LABEL, fontWeight: 500 }}>{t('phone.columns.plant')}</span>
          {columns.map(({ column }) => (
            <span key={column.key} title={columnHeader(column, t, tContent)} style={{ ...PHONE_LABEL, fontWeight: 500, textAlign: 'center' }} data-testid={`tracking-col-${column.key}`}>
              {/* Not a form, so its key is a 組成要素's (or 未分類). */}
              {t(`phone.columns.${column.key as ComponentKey}`)}
            </span>
          ))}
        </div>
        {matrix.plants.map((p) => {
          const code = shownPlantCode(p.factory_code, p.plant_name)
          const open = opened?.plant === p.id ? columns.find(({ column }) => column.key === opened.column) : undefined
          return (
            <div key={p.id} data-testid={`tracking-row-${p.factory_code}`}>
              <div style={{ ...grid, padding: '8px 0', borderTop: `1px solid ${palette.rowLine}` }}>
                <div style={{ minWidth: 0 }}>
                  <b style={{ display: 'block', fontSize: textSize(13), ...PHONE_ELLIPSIS }}>{code || p.plant_name}</b>
                  {code && <span style={{ ...PHONE_SUB, display: 'block', fontSize: textSize(10), ...PHONE_ELLIPSIS }}>{p.plant_name}</span>}
                </div>
                {columns.map(({ column, i }) => {
                  const isOpen = open?.column.key === column.key
                  return (
                    <HeatCell
                      key={column.key}
                      cell={p.cells[i]!}
                      open={isOpen}
                      onToggle={() => setOpened(isOpen ? null : { plant: p.id, column: column.key })}
                      label={t('phone.forms.open', { plant: plantShort(p.factory_code, p.plant_name), column: columnHeader(column, t, tContent), share: cellLines(p.cells[i]!, t)[0] ?? '' })}
                      testId={`tracking-cell-${p.factory_code}-${column.key}`}
                    />
                  )
                })}
              </div>
              {open && <CellSheets plant={p} column={open.column} tiles={tilesOf(p, open, forms, (c) => columnHeader(c, t, tContent))} />}
            </div>
          )
        })}
      </div>
    </PhoneCard>
  )
}

function HeatCell({ cell, open, onToggle, label, testId }: { cell: TrackingCell; open: boolean; onToggle: () => void; label: string; testId: string }) {
  const { t } = useTranslation('tracking')
  const text = cellLines(cell, t).join('\n')
  const level = heatLevel(cell)
  const style: CSSProperties = { ...CELL, ...HEAT_SHADES[level] }
  const only = singleAssessment(cell)
  if (only) {
    return (
      <Link data-testid={testId} to={`/assessments/${only.assessment_id}`} aria-label={text} style={style}>
        {only.status === 'closed' ? t('heat.closedCountNarrow', { closed: 1, total: 1 }) : daysAtStep(only)}
      </Link>
    )
  }
  if (cell.kind !== 'assessments') {
    return (
      <span data-testid={testId} role={text ? 'img' : undefined} aria-label={text || undefined} style={{ ...style, fontWeight: 400 }}>
        {level === 'not_applicable' && '—'}
      </span>
    )
  }
  return (
    <button type="button" data-testid={testId} aria-label={label} aria-expanded={open} onClick={onToggle} style={{ ...style, cursor: 'pointer', ...(open && OPENED) }}>
      {t('heat.closedCountNarrow', { ...closedCount(cell.rows) })}
    </button>
  )
}

/** A 自評表 of an opened cell, or a 範本 of it not yet launched, under the name its tile carries. */
type Tile = { key: string; name: string } & ({ row: TrackingRow } | { missing: TrackingTemplate })

/** What a 廠區's own distinction between two 範本 of one form is: the brackets at the end of the name (研發循環（沖壓）). */
const distinction = (templateName: string) => /[（(]([^（）()]*)[）)]\s*$/.exec(templateName.normalize('NFC'))?.[1]

/**
 * The tiles of an opened cell, the 自評表 first and after them the 範本 not yet launched: 控制作業 lists each form the 廠區
 * has, in column order, under the form's short name; where a form (or a 組成要素) has several, each goes by what sets it
 * apart, or failing that its 編號.
 */
function tilesOf(plant: PlantRow, opened: { column: TrackingColumn; i: number }, forms: { column: TrackingColumn; i: number }[], header: (c: TrackingColumn) => string): Tile[] {
  const cells = (opened.column.kind === 'controls' ? forms : [opened]).map((c) => ({ cell: plant.cells[c.i]!, name: header(c.column) }))
  const named = <T extends { template_code: string; template_name: string }>(items: T[], name: string) =>
    items.map((item) => ({ item, name: items.length === 1 ? name : (distinction(item.template_name) ?? item.template_code) }))
  const launched = cells.flatMap(({ cell, name }) => named(cellRows(cell), name).map(({ item, name }): Tile => ({ key: item.assessment_id, name, row: item })))
  const missing = cells.flatMap(({ cell, name }) => named('missing' in cell ? cell.missing : [], name).map(({ item, name }): Tile => ({ key: item.template_id, name, missing: item })))
  return [...launched, ...missing]
}

/** The box under a 廠區's row: the opened cell's 自評表, four tiles to a row. */
function CellSheets({ plant, column, tiles }: { plant: PlantRow; column: TrackingColumn; tiles: Tile[] }) {
  const { t } = useTranslation('tracking')
  const tContent = useContentText()
  return (
    <div
      data-testid={`tracking-forms-${plant.factory_code}`}
      style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8, padding: 10, borderRadius: 10, background: palette.selectedFaint }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <b style={{ flex: 1, minWidth: 0, fontSize: textSize(11) }}>
          {t('phone.forms.title', { plant: plantShort(plant.factory_code, plant.plant_name), column: columnHeader(column, t, tContent), count: tiles.filter((x) => 'row' in x).length })}
        </b>
        <span style={{ ...PHONE_SUB, flex: 'none', fontSize: textSize(10) }}>{t('phone.forms.hint')}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
        {tiles.map((tile) =>
          'row' in tile ? (
            <Link
              key={tile.key}
              to={`/assessments/${tile.row.assessment_id}`}
              aria-label={[templateLabel(tile.row), ...assessmentLines(tile.row, t).filter(Boolean)].join(' ')}
              data-testid={`tracking-form-${tile.row.template_code}`}
              style={{ ...CELL, ...HEAT_SHADES[rowLevel(tile.row)], fontWeight: 700 }}
            >
              <span style={PHONE_ELLIPSIS}>{tile.name}</span>
              {tile.row.status !== 'closed' && <span>{daysAtStep(tile.row)}</span>}
            </Link>
          ) : (
            <span
              key={tile.key}
              role="img"
              aria-label={`${tile.missing.template_code} ${tile.missing.template_name} ${t('cell.notLaunched')}`}
              style={{ ...CELL, ...HEAT_SHADES.not_launched, fontWeight: 400, color: palette.textTertiary }}
            >
              <span style={PHONE_ELLIPSIS}>{tile.name}</span>
            </span>
          ),
        )}
      </div>
    </div>
  )
}

/** How many 簽核中 ones of a 廠區 show before 「再看 n 張」 (the desktop's). */
const PREVIEW_ROWS = 10

/**
 * 待處理優先 on a phone (mockup 14): the same queue as the desktop's (trackingQueue), 廠區 by 廠區, the longest 停留 first.
 * An open 廠區 is a heading over a card of rows: a block with the 停留天數 in its 熱度矩陣 shade, the 自評表, 逾期 when its
 * 截止日 has passed, then the 關卡 it waits at and who signs; the row opens the 自評表. Folded 廠區 that follow one another
 * share a card, a row each with how many wait and the longest. The first 廠區 starts open. A 廠區's 已結案 ones open from
 * a line under its rows.
 */
export function TrackingPhoneQueue({ matrix }: { matrix: TrackingMatrix }) {
  const { t } = useTranslation('tracking')
  const queue = trackingQueue(matrix)
  /** The 廠區 opened or folded by hand; the others as at first. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [whole, setWhole] = useState<Record<string, boolean>>({})
  const [closedOpen, setClosedOpen] = useState<Record<string, boolean>>({})
  const isOpen = (id: string, i: number) => toggled[id] ?? i === 0
  const toggle = (id: string, i: number) => setToggled({ ...toggled, [id]: !isOpen(id, i) })

  const blocks: ({ kind: 'open'; plant: PlantQueue; i: number } | { kind: 'folded'; plants: { plant: PlantQueue; i: number }[] })[] = []
  queue.plants.forEach((plant, i) => {
    const last = blocks.at(-1)
    if (isOpen(plant.plant.id, i)) blocks.push({ kind: 'open', plant, i })
    else if (last?.kind === 'folded') last.plants.push({ plant, i })
    else blocks.push({ kind: 'folded', plants: [{ plant, i }] })
  })
  const waiting = (p: PlantQueue) => t('phone.queue.inProgress', { count: p.inProgress.length })
  const foldedMeta = (p: PlantQueue) =>
    p.inProgress.length
      ? [waiting(p), t('phone.queue.longest', { days: daysAtStep(p.inProgress[0]!.row) })].join(t('phone.queue.separator'))
      : t('queue.closedShare', { ...closedCount(p.plant.rows) })

  return (
    <div data-testid="tracking-queue" style={{ display: 'contents' }}>
      {blocks.map((block) => {
        if (block.kind === 'folded') {
          return (
            <PhoneList key={block.plants[0]!.plant.plant.id}>
              {block.plants.map(({ plant: p, i }) => (
                <button
                  key={p.plant.id}
                  type="button"
                  className="csa-phone-row"
                  aria-expanded={false}
                  onClick={() => toggle(p.plant.id, i)}
                  data-testid={`tracking-plant-${p.plant.factory_code}-fold`}
                  style={FOLDED_ROW}
                >
                  <RightOutlined aria-hidden style={FOLD_ARROW} />
                  <b style={{ flex: 1, minWidth: 0, fontSize: textSize(13), ...PHONE_ELLIPSIS }}>{plantCodeName(p.plant.factory_code, p.plant.plant_name)}</b>
                  <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{foldedMeta(p)}</span>
                </button>
              ))}
            </PhoneList>
          )
        }
        const { plant: p, i } = block
        const id = p.plant.id
        const code = p.plant.factory_code
        const shown = whole[id] ? p.inProgress : p.inProgress.slice(0, PREVIEW_ROWS)
        const more = p.inProgress.length - shown.length
        // With nothing waiting, the 已結案 ones are all there is to show.
        const closedShown = p.closed.length > 0 && (closedOpen[id] || p.inProgress.length === 0)
        return (
          <section key={id} data-testid={`tracking-plant-${code}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <PhoneFold open onToggle={() => toggle(id, i)} title={plantCodeName(code, p.plant.plant_name)} meta={waiting(p)} testId={`tracking-plant-${code}-fold`} />
            {shown.length > 0 && (
              <PhoneList>
                {shown.map(({ row }) => (
                  <PhoneRow
                    key={row.assessment_id}
                    to={`/assessments/${row.assessment_id}`}
                    testId={`tracking-queue-${code}-${row.template_code}`}
                    lead={<DayBlock level={dwellLevel(daysAtStep(row))}>{daysAtStep(row)}</DayBlock>}
                    title={
                      <>
                        {templateLabel(row)}
                        {row.due_in_days < 0 && (
                          <PhoneChip tone="red" style={{ marginInlineStart: 6, verticalAlign: 'middle' }}>
                            {t('phone.queue.overdue')}
                          </PhoneChip>
                        )}
                      </>
                    }
                    sub={[currentStepLabel(row), signerName(row) ?? t('unassigned')].join(t('phone.queue.separator'))}
                  />
                ))}
              </PhoneList>
            )}
            {more > 0 && (
              <PhoneMore onClick={() => setWhole({ ...whole, [id]: true })} testId={`tracking-plant-${code}-more`}>
                {t('phone.queue.more', { count: more })}
              </PhoneMore>
            )}
            {p.closed.length > 0 && !closedShown && (
              <PhoneMore onClick={() => setClosedOpen({ ...closedOpen, [id]: true })} testId={`tracking-plant-${code}-closed`}>
                {t('phone.queue.closed', { count: p.closed.length })}
              </PhoneMore>
            )}
            {closedShown && (
              <>
                {p.inProgress.length > 0 && <PhoneSection>{t('phone.queue.closed', { count: p.closed.length })}</PhoneSection>}
                <PhoneList testId={`tracking-plant-${code}-closed-list`}>
                  {p.closed.map(({ row }) => (
                    <PhoneRow
                      key={row.assessment_id}
                      to={`/assessments/${row.assessment_id}`}
                      testId={`tracking-queue-${code}-${row.template_code}`}
                      lead={
                        <DayBlock level="closed">
                          <CheckOutlined aria-hidden />
                        </DayBlock>
                      }
                      title={templateLabel(row)}
                      sub={row.closed_at ? t('phone.queue.closedOn', { date: taipeiDate(row.closed_at) }) : t('cell.closed')}
                    />
                  ))}
                </PhoneList>
              </>
            )}
          </section>
        )
      })}
    </div>
  )
}

const FOLD_ARROW: CSSProperties = { flex: 'none', color: palette.textTertiary, fontSize: textSize(11) }
const FOLDED_ROW: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: PHONE_UI.controlHeight + 4, padding: '10px 0', border: 0, background: 'none',
  color: palette.text, fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer',
}

/** Who signs now, by name alone (the row is narrow); the 工號 for someone CSA has no name for, null while 待指派. */
const signerName = (r: TrackingRow) => (r.current_signer_emp_id ? r.current_signer_name || r.current_signer_emp_id : null)

/** The block that leads a row: the 停留天數 over 「天」 in its 熱度矩陣 shade, or a tick for a 結案 one. */
function DayBlock({ level, children }: { level: HeatLevel; children: ReactNode }) {
  const { t } = useTranslation('tracking')
  return (
    <span
      style={{
        ...HEAT_SHADES[level], flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: 44, height: 44,
        borderRadius: 10, lineHeight: 1.1, ...PHONE_NUM,
      }}
    >
      <b style={{ fontSize: textSize(15) }}>{children}</b>
      {level !== 'closed' && <span style={{ fontSize: textSize(8) }}>{t('phone.queue.day')}</span>}
    </span>
  )
}
