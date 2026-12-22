import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { plantShort, type PlantOption } from '../../domain/plantChoice'
import { countStates, settingsGroups, type SettingsRow, type SettingsState } from '../../domain/signoffSettings'
import { componentKey } from '../../domain/templates'
import { STATE_INK } from '../signoff/layout'
import { PHONE_H2, PHONE_NUM, PHONE_SUB, PhoneChip, PhoneFold, PhoneList, PhoneMore, PhoneNote, PhonePicks, PhoneRow, PhoneTile, PhoneTiles } from './kit'
import { useContentText } from '../../hooks/useContentText'

// 簽核設定's first level on a phone (mockup 17): the plants as a strip of buttons, then the chosen plant's 自評範本 by
// 評估類別, each group folded to one line until opened, each 自評範本 with what is still to do on it.

/** How many rows an opened group shows before 「再看 n 份」. */
const FIRST_ROWS = 5

/**
 * The plants as a strip under the top bar that scrolls sideways (never a dropdown on a phone); the chosen one is
 * brought into view when the strip opens, since it may be far along it.
 */
export function SignoffPlantStrip({ options, value, onChange, label }: { options: readonly PlantOption[]; value: string; onChange: (plant: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
    // Only where it opens: a tap on a plant is already on screen.
  }, [])
  return (
    <div ref={box} style={{ marginTop: 'calc(-1 * var(--csa-content-pad))' }}>
      <PhonePicks
        band
        label={label}
        value={value}
        onChange={onChange}
        items={options.map((o) => ({ key: o.key, label: plantShort(o.code, o.name), testId: `signoff-plant-${o.key}` }))}
        testId="signoff-plant"
      />
    </div>
  )
}

/** The level's first line: the plant by name, and how many it lists. `named`: the plant has no strip to say it. */
export function SignoffPlantHeading({ plant, count, named }: { plant: string; count: ReactNode; named?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
      <h2 style={{ ...PHONE_H2, flex: 1, minWidth: 0 }} data-testid={named ? 'signoff-plant' : 'signoff-plant-name'}>
        {plant}
      </h2>
      <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }} data-testid="signoff-count">
        {count}
      </span>
    </div>
  )
}

/** Which groups are open and which show all their rows; kept by the page, so coming back from a route finds the list as it was left. */
export interface SignoffFolds {
  open: ReadonlySet<string>
  whole: ReadonlySet<string>
  toggle: (key: string) => void
  showWhole: (key: string) => void
}

/** Until a group is tapped, the first one with something still to do is open (mockup 17); with nothing to do, none. */
export function useSignoffFolds(rows: readonly SettingsRow[]): SignoffFolds {
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null)
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set())
  const first = settingsGroups(rows).find((g) => g.rows.some((r) => r.state.kind !== 'ready'))
  const open = chosen ?? new Set(first ? [componentKey(first.component)] : [])
  return {
    open,
    whole,
    toggle: (key) => {
      const next = new Set(open)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      setChosen(next)
    },
    showWhole: (key) => setWhole(new Set([...whole, key])),
  }
}

/** A 自評範本's state as a chip: 已就緒, 待指派 n 關, 尚未建立流程 or 流程異常. */
function StateChip({ state }: { state: SettingsState }) {
  const { t } = useTranslation('signoffSettings')
  const words =
    state.kind === 'assign' ? t('state.assignCount', { count: state.missing }) : state.kind === 'broken' && state.noRoute ? t('phone.noRoute') : t(`state.${state.kind}`)
  return <PhoneChip tone={STATE_INK[state.kind]}>{words}</PhoneChip>
}

/**
 * The plant's 自評範本: how many are in each state, then the 評估類別. Folded groups share one card, a line each with what
 * is left in them; an open one is a heading over its rows, the first five until 「再看 n 份」. A row goes to its route.
 */
export function SignoffListPhone({
  rows,
  emptyText,
  folds,
  onOpen,
}: {
  rows: SettingsRow[]
  emptyText: string
  folds: SignoffFolds
  onOpen: (templateId: string) => void
}) {
  const { t } = useTranslation('signoffSettings')
  if (rows.length === 0) return <PhoneNote testId="signoff-no-templates">{emptyText}</PhoneNote>

  const counts = countStates(rows)
  const groups = settingsGroups(rows).map((g) => ({ ...g, key: componentKey(g.component), counts: countStates(g.rows) }))
  type Group = (typeof groups)[number]
  // Folded groups next to each other share a card; an open one stands on its own.
  const blocks: ({ folded: Group[] } | { open: Group })[] = []
  for (const g of groups) {
    const last = blocks[blocks.length - 1]
    if (folds.open.has(g.key)) blocks.push({ open: g })
    else if (last && 'folded' in last) last.folded.push(g)
    else blocks.push({ folded: [g] })
  }
  const heading = (g: Group) => t(`common:templates.componentHeadings.${g.key}`)
  const size = (g: Group) => t('groupCount', { count: g.rows.length })

  return (
    <>
      <PhoneTiles testId="signoff-legend">
        <PhoneTile value={counts.ready} name={t('state.ready')} tone="green" testId="signoff-count-ready" />
        <PhoneTile value={counts.assign} name={t('state.assign')} tone="orange" testId="signoff-count-assign" />
        <PhoneTile value={counts.broken} name={t('state.broken')} tone={counts.broken > 0 ? 'red' : undefined} outlined testId="signoff-count-broken" />
      </PhoneTiles>
      {blocks.map((block) =>
        'folded' in block ? (
          <PhoneList key={block.folded[0]!.key}>
            {block.folded.map((g) => (
              <div key={g.key} className="csa-phone-row">
                <PhoneFold
                  open={false}
                  onToggle={() => folds.toggle(g.key)}
                  title={heading(g)}
                  extra={
                    <>
                      <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{size(g)}</span>
                      {g.counts.broken > 0 && (
                        <PhoneChip tone="red">
                          {t('state.broken')} {g.counts.broken}
                        </PhoneChip>
                      )}
                      {g.counts.assign > 0 && (
                        <PhoneChip tone="orange">
                          {t('state.assign')} {g.counts.assign}
                        </PhoneChip>
                      )}
                      {g.counts.broken + g.counts.assign === 0 && <PhoneChip tone="green">{t('state.ready')}</PhoneChip>}
                    </>
                  }
                  testId={`signoff-group-${g.key}`}
                />
              </div>
            ))}
          </PhoneList>
        ) : (
          <OpenGroup
            key={block.open.key}
            heading={heading(block.open)}
            meta={[
              size(block.open),
              block.open.counts.assign > 0 && `${t('state.assign')} ${block.open.counts.assign}`,
              block.open.counts.broken > 0 && `${t('state.broken')} ${block.open.counts.broken}`,
              block.open.counts.assign + block.open.counts.broken === 0 && t('state.ready'),
            ]
              .filter(Boolean)
              .join('・')}
            rows={block.open.rows}
            whole={folds.whole.has(block.open.key)}
            onToggle={() => folds.toggle(block.open.key)}
            onWhole={() => folds.showWhole(block.open.key)}
            onOpen={onOpen}
            testId={`signoff-group-${block.open.key}`}
          />
        ),
      )}
    </>
  )
}

function OpenGroup({
  heading,
  meta,
  rows,
  whole,
  onToggle,
  onWhole,
  onOpen,
  testId,
}: {
  heading: string
  meta: string
  rows: SettingsRow[]
  whole: boolean
  onToggle: () => void
  onWhole: () => void
  onOpen: (templateId: string) => void
  testId: string
}) {
  const { t } = useTranslation('signoffSettings')
  const tContent = useContentText()
  const shown = whole ? rows : rows.slice(0, FIRST_ROWS)
  const more = rows.length - shown.length
  return (
    <Fragment>
      <PhoneFold open onToggle={onToggle} title={heading} extra={<span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{meta}</span>} testId={testId} />
      <PhoneList>
        {shown.map((row) => (
          <PhoneRow
            key={row.template.id}
            onClick={() => onOpen(row.template.id)}
            title={<b style={PHONE_NUM}>{row.template.code}</b>}
            sub={tContent(row.template.name)}
            trail={<StateChip state={row.state} />}
            testId={`signoff-row-${row.template.code}`}
          />
        ))}
      </PhoneList>
      {more > 0 && (
        <PhoneMore onClick={onWhole} testId={`${testId}-more`}>
          {t('phone.moreRows', { count: more })}
        </PhoneMore>
      )}
    </Fragment>
  )
}
