import { CaretDownOutlined, CaretRightOutlined } from '@ant-design/icons'
import { Button, Card, Flex, Tooltip } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { modifiedAt, modifiedBy } from '../../domain/lastModified'
import { countStates, settingsGroups, type SettingsRow, type SettingsState, type StateKind } from '../../domain/signoffSettings'
import { componentKey } from '../../domain/templates'
import { CARD_STYLE, LINK_BUTTON, palette, textSize } from '../../theme'
import { InkDot } from '../InkDot'
import { HEAD_HEIGHT, LIST_MAX_HEIGHT, STATE_INK, STATE_ORDER } from './layout'
import { useContentText } from '../../hooks/useContentText'

/** A 自評範本's state on the plant: 已就緒, 待指派 N 關 or 流程異常. */
export function StateMark({ state }: { state: SettingsState }) {
  const { t } = useTranslation('signoffSettings')
  return (
    <InkDot ink={STATE_INK[state.kind]} strong>
      {state.kind === 'assign' ? t('state.assignCount', { count: state.missing }) : t(`state.${state.kind}`)}
    </InkDot>
  )
}

/**
 * 簽核設定's left column (Q159 (2)): the plant's 自評範本 under their 組成要素, folded until opened, each with its state; the
 * counts of each state at the top. `chosenId` is the 自評範本 whose route the right column shows; its group starts open.
 * `note` goes right under the title (其他廠區's 年度備註).
 */
export function TemplateList({
  title,
  note,
  emptyText,
  rows,
  chosenId,
  onChoose,
}: {
  title: string
  note?: ReactNode
  emptyText: string
  rows: SettingsRow[]
  chosenId: string | null
  onChoose: (templateId: string) => void
}) {
  const { t } = useTranslation('signoffSettings')
  const groups = settingsGroups(rows)
  const chosen = rows.find((r) => r.template.id === chosenId)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(chosen ? [componentKey(chosen.template.component)] : []))
  const allOpen = groups.length > 0 && groups.every((g) => open.has(componentKey(g.component)))
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <Card
      style={CARD_STYLE}
      styles={{ header: { minHeight: HEAD_HEIGHT, paddingInline: 14 }, body: { padding: 0 } }}
      title={title}
      extra={
        groups.length > 0 && (
          <Button
            type="link"
            size="small"
            style={LINK_BUTTON}
            onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => componentKey(g.component))))}
            data-testid="signoff-toggle-all"
          >
            {t(allOpen ? 'collapseAll' : 'expandAll')}
          </Button>
        )
      }
      data-testid="signoff-list"
    >
      {note}
      {rows.length === 0 ? (
        <div style={{ padding: 16, color: palette.textTertiary }} data-testid="signoff-no-templates">
          {emptyText}
        </div>
      ) : (
        <>
          <Legend counts={countStates(rows)} />
          <div style={{ maxHeight: LIST_MAX_HEIGHT, overflowY: 'auto' }}>
            {groups.map((g) => {
              const key = componentKey(g.component)
              const isOpen = open.has(key)
              return (
                <div key={key}>
                  <GroupHeader
                    heading={t(`common:templates.componentHeadings.${key}`)}
                    rows={g.rows}
                    open={isOpen}
                    onToggle={() => toggle(key)}
                    testId={`signoff-group-${key}`}
                  />
                  {isOpen &&
                    g.rows.map((row) => <ListRow key={row.template.id} row={row} chosen={row.template.id === chosenId} onChoose={() => onChoose(row.template.id)} />)}
                </div>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}

/** The plant's counts of each state, at the top of the list: what the colours mean, and how many of each. */
function Legend({ counts }: { counts: Record<StateKind, number> }) {
  const { t } = useTranslation('signoffSettings')
  return (
    <Flex
      wrap
      gap="4px 16px"
      style={{ padding: '8px 14px', borderBottom: `1px solid ${palette.border}`, fontSize: textSize(12), background: palette.bg }}
      aria-label={t('legend')}
      data-testid="signoff-legend"
    >
      {/* All three, 0 included, so the key always explains every colour. */}
      {STATE_ORDER.map((k) => (
        <InkDot key={k} ink={STATE_INK[k]}>
          {t(`state.${k}`)} {counts[k]}
        </InkDot>
      ))}
    </Flex>
  )
}

/** A 組成要素: its heading, how many of its 自評範本 are in each state, and how many it has; folds and unfolds the rows under it. */
function GroupHeader({ heading, rows, open, onToggle, testId }: { heading: string; rows: SettingsRow[]; open: boolean; onToggle: () => void; testId: string }) {
  const { t } = useTranslation('signoffSettings')
  const counts = countStates(rows)
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      data-testid={testId}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '9px 14px', border: 'none', borderBottom: `1px solid ${palette.rowLine}`,
        background: palette.surface, cursor: 'pointer', font: 'inherit', fontWeight: 600, color: palette.text, textAlign: 'start',
      }}
    >
      {open ? <CaretDownOutlined style={{ color: palette.textTertiary }} /> : <CaretRightOutlined style={{ color: palette.textTertiary }} />}
      <span style={{ flex: 1, minWidth: 0 }}>{heading}</span>
      <Flex gap={10} style={{ fontWeight: 400, fontSize: textSize(12) }}>
        {STATE_ORDER.filter((k) => counts[k] > 0).map((k) => (
          <Tooltip key={k} title={t(`state.${k}`)}>
            <span>
              <InkDot ink={STATE_INK[k]}>{counts[k]}</InkDot>
            </span>
          </Tooltip>
        ))}
        <span style={{ color: palette.textTertiary }}>{t('groupCount', { count: rows.length })}</span>
      </Flex>
    </button>
  )
}

/** A 自評範本 in the list, two lines: its name and state, then its code, how many 關卡 and the last change. */
function ListRow({ row, chosen, onChoose }: { row: SettingsRow; chosen: boolean; onChoose: () => void }) {
  const { t } = useTranslation('signoffSettings')
  const tAccess = useTranslation('access').t
  const tContent = useContentText()
  const { template, route } = row
  // The 修改人 only when the write named one (a conversion or 對話寫入 does not).
  const meta = route
    ? t(route.updated_by ? 'metaBy' : 'meta', { code: template.code, steps: route.step_count, at: modifiedAt(route), by: modifiedBy(route, tAccess('byAdminAccount')) })
    : t('metaNoRoute', { code: template.code })
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={chosen}
      data-testid={`signoff-row-${template.code}`}
      style={{
        display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 10px', width: '100%', padding: '8px 14px 8px 36px', textAlign: 'start', border: 'none',
        borderBottom: `1px solid ${palette.rowLine}`, cursor: 'pointer', font: 'inherit', color: palette.text, background: chosen ? palette.selectedBg : palette.surface,
      }}
    >
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={tContent(template.name)}>
        {tContent(template.name)}
      </span>
      <span style={{ fontSize: textSize(12) }}>
        <StateMark state={row.state} />
      </span>
      <span style={{ gridColumn: '1 / -1', fontSize: textSize(12), color: palette.textTertiary, fontVariantNumeric: 'tabular-nums' }}>{meta}</span>
    </button>
  )
}
