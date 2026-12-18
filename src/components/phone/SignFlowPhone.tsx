import dayjs from 'dayjs'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { branchColumns, nameInBranch, stepLabel, type RouteBranch, type RouteLayout, type RouteStep } from '../../domain/signoff'
import { INK, palette, STAGE_FILL, textSize } from '../../theme'
import { PHONE_H2, PHONE_LABEL, PHONE_SUB, PhoneCard, PhoneDot } from './kit'

/** Most 分流 side by side on a phone: 「自行檢查人員」 still fits a box on one line. */
const MAX_COLUMNS = 3
const GAP = 8
/** Room at the left of the rows for the line that gathers them, when the 分流 take more than one row. */
const RAIL = 12
const LINE = palette.controlBorder

/** A 關卡's box by where it stands (mockup 10): done green, its turn purple with a thicker edge, not yet dashed, 待指派 dashed orange. */
const BOX: Record<RouteStep['state'], CSSProperties> = {
  done: {
    background: INK.green.background,
    border: `1px solid ${INK.green.border}`,
  },
  current: {
    background: palette.selectedBg,
    border: `1px solid ${palette.primary}`,
    boxShadow: `inset 0 0 0 1px ${palette.primary}`,
  },
  todo: {
    background: palette.surface,
    border: `1px dashed ${palette.controlBorder}`,
  },
  unassigned: {
    background: INK.orange.background,
    border: `1px dashed ${INK.orange.color}`,
  },
}

/** The 關卡 after the 匯流, one under the other in the middle. */
const TAIL: CSSProperties = {
  alignSelf: 'center',
  width: '60%',
  minWidth: 150,
  maxWidth: '100%',
  display: 'flex',
  flexDirection: 'column',
}

const vline = (height: number | 'fill'): CSSProperties => ({
  alignSelf: 'center',
  flex: height === 'fill' ? '1 0 14px' : 'none',
  width: 2,
  height: height === 'fill' ? undefined : height,
  background: LINE,
})

/** Where the middle of the `k`th of `columns` columns is, from the left edge of a row `inset` px in from it. */
const columnCentre = (k: number, columns: number, inset: number) => `${inset + (k - 1) * GAP}px + (100% - ${inset + (columns - 1) * GAP}px) * ${(k - 0.5) / columns}`

/**
 * 簽核流程 drawn for a phone (mockup 10), top to bottom: the 分流 of each 自評單位 as columns, up to three side by side,
 * their lines meeting at the 匯流's diamond, then the 關卡 after it one under the other. More than three 分流 take
 * more rows, gathered by a line down the left side. What a box's colour says is in the legend; who signed and when is in
 * the 簽核歷程 under it. It draws the layout SignoffFlow worked out and decides nothing.
 */
export function SignFlowPhone({ layout, closed }: { layout: RouteLayout; closed: boolean }) {
  const { t } = useTranslation('signoff')

  const box = (r: RouteStep, name: string) => (
    <div
      key={r.step.id}
      data-testid="route-step"
      data-state={r.state}
      data-position={r.step.position}
      title={[stepLabel(r.step), r.signer ?? t('route.unassigned'), ...(r.signoff ? [dayjs(r.signoff.signed_at).format('YYYY-MM-DD HH:mm')] : [])].join('\n')}
      style={{
        ...BOX[r.state],
        borderRadius: 8,
        padding: '6px 4px',
        textAlign: 'center',
        minWidth: 0,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          fontSize: textSize(10),
          fontWeight: 700,
          lineHeight: 1.3,
          overflowWrap: 'anywhere',
          color: r.state === 'todo' ? palette.textSecondary : palette.text,
        }}
      >
        {name}
      </div>
      {r.signerName ? (
        <div
          style={{
            fontSize: textSize(9),
            lineHeight: 1.4,
            overflowWrap: 'anywhere',
            color: palette.textSecondary,
          }}
        >
          {r.signerName}
        </div>
      ) : (
        <div
          style={{
            fontSize: textSize(9),
            lineHeight: 1.4,
            fontWeight: 500,
            color: INK.orange.color,
          }}
        >
          {t('route.unassigned')}
        </div>
      )}
    </div>
  )

  /** 關卡 one under the other with a line between each two. */
  const stack = (steps: readonly RouteStep[], nameOf: (r: RouteStep) => string) =>
    steps.flatMap((r, i) => [...(i > 0 ? [<div key={`line-${r.step.id}`} aria-hidden style={vline(14)} />] : []), box(r, nameOf(r))])

  const branch = (b: RouteBranch) => (
    <div key={b.unit} style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }} data-testid="route-branch" data-unit={b.unit}>
      <div
        style={{
          ...PHONE_LABEL,
          fontWeight: 500,
          overflowWrap: 'anywhere',
          marginBottom: 4,
        }}
      >
        {b.unit}
        {b.returns > 0 && (
          <span
            style={{
              color: INK.red.color,
              marginInlineStart: 6,
              whiteSpace: 'nowrap',
            }}
          >
            {t('route.returns', { count: b.returns })}
          </span>
        )}
      </div>
      {stack(b.steps, (r) => nameInBranch(r.step))}
      {/* Down to the line that gathers the 分流, however much taller the column beside it is. */}
      <div aria-hidden style={vline('fill')} />
    </div>
  )

  const count = layout.branches.length
  const doneCount = layout.branches.filter((b) => b.done).length
  const allDone = count > 0 && doneCount === count
  const columns = branchColumns(count, MAX_COLUMNS)
  const rows: RouteBranch[][] = []
  for (let i = 0; i < count; i += columns) rows.push(layout.branches.slice(i, i + columns))
  const grid = (inset: number): CSSProperties => ({
    display: 'grid',
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gap: GAP,
    paddingInlineStart: inset,
  })
  const bar: CSSProperties = { height: 2, background: LINE }
  const tail = [...layout.merged, ...layout.audit]

  return (
    <PhoneCard gap={12} testId="signoff-route">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 style={{ ...PHONE_H2, flex: 1, minWidth: 0 }}>{t('phone.chart')}</h2>
        <span
          style={{
            ...PHONE_SUB,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
          }}
          data-testid="route-legend"
        >
          {(
            [
              ['done', STAGE_FILL.closed],
              ['current', palette.primary],
              ['todo', palette.controlBorder],
            ] as const
          ).map(([state, color]) => (
            <span key={state} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <PhoneDot color={color} />
              {t(`phone.legend.${state}`)}
            </span>
          ))}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {count > 0 && (
          <>
            {count === 1 ? (
              // One 自評單位: nothing runs side by side and nothing meets, so its 關卡 simply lead on to the next ones.
              <div style={TAIL}>{branch(layout.branches[0]!)}</div>
            ) : rows.length === 1 ? (
              <>
                <div style={grid(0)}>{rows[0]!.map(branch)}</div>
                {/* From the middle of the first column to the middle of the last. */}
                <div
                  aria-hidden
                  style={{
                    ...bar,
                    marginInline: `calc((100% - ${(columns - 1) * GAP}px) / ${columns * 2} - 1px)`,
                  }}
                />
              </>
            ) : (
              <>
                <div style={grid(RAIL)}>{rows[0]!.map(branch)}</div>
                <div
                  aria-hidden
                  style={{
                    ...bar,
                    width: `calc(${columnCentre(rows[0]!.length, columns, RAIL)} + 1px)`,
                  }}
                />
                {/* Its left edge is the line down the side: it starts at the first row's line and ends at the last one's. */}
                <div
                  style={{
                    borderInlineStart: `2px solid ${LINE}`,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {rows.slice(1).map((row, i) => {
                    const reach = `calc(${columnCentre(row.length, columns, RAIL - 2)} + 1px)`
                    return (
                      <div key={row[0]!.unit} style={{ display: 'flex', flexDirection: 'column' }}>
                        <div style={{ ...grid(RAIL - 2), paddingTop: 10 }}>{row.map(branch)}</div>
                        {/* The last row's line runs on to the middle, where the 匯流 hangs (50% of this box is the card's middle less the line's width). */}
                        <div
                          aria-hidden
                          style={{
                            ...bar,
                            width: i === rows.length - 2 ? `max(${reach}, 50%)` : reach,
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            {count > 1 && (
              <>
                <div aria-hidden style={vline(10)} />
                <div
                  aria-hidden
                  style={{
                    alignSelf: 'center',
                    width: 22,
                    height: 22,
                    boxSizing: 'border-box',
                    transform: 'rotate(45deg)',
                    margin: '4px 0',
                    border: `2px solid ${allDone ? INK.green.color : palette.dashed}`,
                    background: allDone ? INK.green.background : palette.surface,
                  }}
                />
                <div
                  style={{
                    ...PHONE_SUB,
                    textAlign: 'center',
                    marginTop: 4,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  data-testid="route-merge"
                  data-done={doneCount}
                  data-total={count}
                >
                  {t('phone.merge', { total: count, done: doneCount })}
                </div>
                {tail.length > 0 && <div aria-hidden style={{ ...vline(10), marginTop: 4 }} />}
              </>
            )}
          </>
        )}
        <div style={TAIL}>
          {stack(tail, (r) => r.step.name)}
          {tail.length > 0 && <div aria-hidden style={vline(14)} />}
          <div
            style={{
              alignSelf: 'center',
              padding: '2px 14px',
              borderRadius: 8,
              fontSize: textSize(10),
              lineHeight: 1.6,
              ...(closed
                ? { ...BOX.done, color: INK.green.color }
                : {
                    border: `1px solid ${palette.controlBorder}`,
                    background: palette.surface,
                    color: palette.textSecondary,
                  }),
            }}
            data-testid="route-closed"
            data-closed={closed ? 'true' : 'false'}
          >
            {t('route.closed')}
          </div>
        </div>
      </div>
    </PhoneCard>
  )
}
