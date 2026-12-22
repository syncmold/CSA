import { LockOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { App, Flex, Modal, Radio, Tooltip } from 'antd'
import { useState, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import { Link } from 'react-router'
import type { Plant } from '../../api/plants'
import type { Category, LaunchRow, SelectionRow, TemplateRow } from '../../api/templateVersions'
import { categoriesByComponent, categoryLabel, categoryShort, cellKey, effectiveVersion, latestVersion, nextLaunchFollows, plantsChoosing, rowTints, selectionIndex, tplErrorMessage } from '../../domain/templateVersions'
import { plantOptionLabel } from '../../domain/tracking'
import { useTemplateVersionWrites } from '../../hooks/useTemplateVersions'
import { INK, palette, textSize } from '../../theme'
import { FoldHead, StatusBar, StatusTag, TPL_VARS, useFolded, YearSelect } from './shared'

interface Props {
  year: number
  years: number[]
  onYear: (year: number) => void
  /** The next launch's year: an earlier one gets a line saying whether a change there reaches it (Q160 (8)). */
  nextYear: number
  /** The years with a 選用 of their own; undefined while they load, and the line waits for them. */
  ownYears: number[] | undefined
  plants: Plant[]
  categories: Category[]
  templates: TemplateRow[]
  selection: SelectionRow[]
  /** What the year already launched: those cells are locked (Q158 (4)). */
  launches: LaunchRow[]
  /** Whether to offer this plant's cells for changing; for showing only, the database decides (tpl_can_select). */
  canSelect: (plantId: string) => boolean
  /** The plants a 稽核人員 runs, to say so in the status bar; null for the others. */
  ownCodes: string[] | null
}

interface Picking {
  plant: Plant
  category: Category
}

/**
 * 範本選用 (Q158 (4)(7)): 評估類別 down, plants across (使用者 2026-12-01, as 題庫正規化's 對照表), so a whole year fits
 * on a screen. A cell is the template's 編號 and the version a launch would use, tinted alike for the plants of a row
 * that use the same template; clicking opens a small dialog to choose another. A year without a 選用 of its own
 * shows the one it carries over, and its first change copies that whole year in (the database does).
 */
export function SelectionTab({ year, years, onYear, nextYear, ownYears, plants, categories, templates, selection, launches, canSelect, ownCodes }: Props) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const [picking, setPicking] = useState<Picking | null>(null)
  // The 組成要素 column can be hidden, and a 組成要素 of several 評估類別 folded to one line (使用者 2026-12-01).
  const [hideComponents, setHideComponents] = useState(false)
  const { folded, toggle: toggleFold } = useFolded()
  const at = selectionIndex(selection)
  const launchedAt = new Map(launches.map((l) => [cellKey(l.plant_id, l.category_id), l]))
  const byId = new Map(templates.map((tpl) => [tpl.id, tpl]))
  const source = selection[0]?.source_year
  // An earlier year stays open for changing (Q160 (8)); the line says whether the next launch takes the change.
  const follows = ownYears ? nextLaunchFollows(year, nextYear, ownYears) : null
  const tints = palette.templateTints

  // Two columns on the left (使用者 2026-12-01): the 組成要素, once for all its rows, then the 評估類別's own name.
  const row = (c: Category, i: number, group: Category[]) => {
    // A launched cell shows what was launched, whatever the 選用 says now.
    const ids = plants.map((p) => launchedAt.get(cellKey(p.id, c.id))?.template_id ?? at(p.id, c.id)?.template_id ?? undefined)
    const tintOf = rowTints(ids, tints.length)
    return (
      <tr key={c.id} className={i === 0 ? 'tpl-mx-first' : undefined}>
        {i === 0 && !hideComponents && (
          <th scope="rowgroup" rowSpan={group.length} className="tpl-rowh tpl-comp">
            <ComponentHead component={c.component} foldable={group.length > 1} folded={false} onToggle={() => toggleFold(c.component)} />
          </th>
        )}
        <th scope="row" className="tpl-rowh2" title={categoryLabel(t, c, tContent)} style={{ fontSize: textSize(13) }}>
          {categoryShort(t, c, tContent)}
        </th>
        {plants.map((p, col) => {
          const tpl = byId.get(ids[col] ?? '')
          const key = cellKey(p.id, c.id)
          const testId = `tpl-cell-${p.factory_code}-${c.position}`
          const launched = launchedAt.get(key)
          if (launched) {
            return (
              <td key={p.id} className="tpl-locked">
                <Locked code={tpl?.code ?? '—'} no={launched.version_no} year={year} testId={testId} />
              </td>
            )
          }
          const tint = tpl ? tints[tintOf.get(tpl.id)!]! : undefined
          const editable = canSelect(p.id)
          return (
            <td key={p.id} style={tint ? { background: tint.bg } : undefined}>
              <Cell
                template={tpl}
                notApplicable={at(p.id, c.id)?.not_applicable ?? false}
                // A cell this person cannot change keeps its tint but not the coloured code, so it reads as greyed.
                ink={editable ? tint?.fg : undefined}
                editable={editable}
                label={`${p.factory_code} ${categoryLabel(t, c, tContent)}`}
                onPick={() => setPicking({ plant: p, category: c })}
                testId={testId}
              />
            </td>
          )
        })}
      </tr>
    )
  }

  return (
    <div className="tpl-pane">
      <div className="tpl-toolbar">
        <Flex align="center" gap={14} wrap>
          <YearSelect year={year} options={years} onChange={onYear} />
          <span data-testid="tpl-launched" style={{ fontVariantNumeric: 'tabular-nums', color: palette.textTertiary }}>
            <Trans t={t} i18nKey="selection.launchedCount" values={{ count: launches.length }} components={{ b: <b /> }} />
          </span>
          {follows !== null && (
            // Orange when the change travels on (#118: the colour of its meaning, beside the words); it may wrap.
            <span style={{ fontSize: textSize(13), color: follows ? INK.orange.color : palette.textTertiary }} data-testid="tpl-past-year-note">
              {t(follows ? 'selection.pastFollows' : 'selection.pastOwn', { year, next: nextYear })}
            </span>
          )}
        </Flex>
      </div>
      <div className="tpl-scroll">
        <table className={`tpl-table tpl-mx${hideComponents ? ' tpl-nocomp' : ''}`} data-testid="tpl-matrix">
          <thead>
            <tr>
              {!hideComponents && (
                <th className="tpl-rowh">
                  <Flex align="center" justify="space-between" gap={4}>
                    {t('selection.component')}
                    <button type="button" className="tpl-iconbtn" onClick={() => setHideComponents(true)} aria-label={t('selection.hideComponents')} title={t('selection.hideComponents')} data-testid="tpl-hide-components">
                      <MenuFoldOutlined />
                    </button>
                  </Flex>
                </th>
              )}
              <th className="tpl-rowh2">
                <Flex align="center" gap={6}>
                  {hideComponents && (
                    <button type="button" className="tpl-iconbtn" onClick={() => setHideComponents(false)} aria-label={t('selection.showComponents')} title={t('selection.showComponents')} data-testid="tpl-show-components">
                      <MenuUnfoldOutlined />
                    </button>
                  )}
                  {t('selection.category')}
                </Flex>
              </th>
              {plants.map((p) => (
                <th key={p.id} title={plantOptionLabel(p)}>
                  {p.factory_code}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* 評估類別 in the law's order, grouped under their 組成要素. */}
            {categoriesByComponent(categories).flatMap((g) =>
              // Folded: one line for the 組成要素, saying how many 評估類別 it holds. Without the column nothing is folded.
              folded.has(g.component) && !hideComponents
                ? [
                    <tr key={g.component} className="tpl-mx-first tpl-mx-folded">
                      <th scope="rowgroup" className="tpl-rowh tpl-comp">
                        <ComponentHead component={g.component} foldable folded onToggle={() => toggleFold(g.component)} />
                      </th>
                      <th className="tpl-rowh2" style={{ fontSize: textSize(13) }}>
                        {t('selection.foldedCount', { count: g.categories.length })}
                      </th>
                      <td colSpan={plants.length} />
                    </tr>,
                  ]
                : g.categories.map((c, i) => row(c, i, g.categories)),
            )}
          </tbody>
        </table>
      </div>
      <StatusBar
        left={
          <>
            <span>
              <span className="tpl-cell tpl-demo" style={{ background: tints[0]!.bg, color: tints[0]!.fg, fontSize: textSize(12) }}>C-01</span>
              <span className="tpl-cell tpl-demo" style={{ background: tints[1]!.bg, color: tints[1]!.fg, fontSize: textSize(12) }}>C-00</span> {t('selection.legendTint')}
            </span>
            <span>
              <span className="tpl-cell tpl-demo tpl-locked-demo" style={{ fontSize: textSize(12) }}>
                <LockOutlined style={{ fontSize: textSize(10), marginRight: 4 }} />C-01
              </span>{' '}
              {t('selection.legendLocked')}
            </span>
            <span>
              <span className="tpl-cell tpl-demo tpl-na" style={{ fontSize: textSize(12) }}>{t('selection.na')}</span> {t('selection.legendNa')}
            </span>
            <span>
              <span className="tpl-cell tpl-demo tpl-unset" style={{ fontSize: textSize(12) }}>{t('selection.unsetCell')}</span> {t('selection.legendUnset')}
            </span>
            <span>
              <span className="tpl-cell tpl-demo tpl-noeff" style={{ fontSize: textSize(12) }}>PU-VN {t('selection.noEffectiveShort')}</span> {t('selection.legendNoEffective')}
            </span>
          </>
        }
        rightTestId="tpl-selection-note"
        right={[
          t('selection.legendPick'),
          t('selection.note'),
          source !== undefined && source !== year ? t('selection.carried', { year, from: source }) : null,
          ownCodes ? t('selection.staffOnly', { codes: ownCodes.join(t('common:listSep')) || '—' }) : null,
        ]
          .filter(Boolean)
          .join(t('common:sentenceSep'))}
      />
      {picking && (
        <PickDialog
          year={year}
          picking={picking}
          current={pickValue(at(picking.plant.id, picking.category.id))}
          templates={templates.filter((tpl) => tpl.category_id === picking.category.id)}
          plantsUsing={(templateId) => plantsChoosing(templateId, selection, plants).map((p) => p.factory_code)}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}

/** A 組成要素's heading; one of several 評估類別 folds and unfolds from it. */
function ComponentHead({ component, foldable, folded, onToggle }: { component: string; foldable: boolean; folded: boolean; onToggle: () => void }) {
  const { t } = useTranslation('tplmgmt')
  if (!foldable) return <>{t(`common:templates.componentHeadings.${component}`)}</>
  return <FoldHead component={component} folded={folded} onToggle={onToggle} testId={`tpl-fold-${component}`} />
}

/** A cell the year already launched (Q158 (4)): grey, a lock, what went out; it can no longer be changed. */
function Locked({ code, no, year, testId }: { code: string; no: number; year: number; testId: string }) {
  const { t } = useTranslation('tplmgmt')
  const title = t('selection.lockedTip', { year, code, no })
  return (
    <Tooltip title={title}>
      <span className="tpl-cell tpl-locked-cell" tabIndex={0} aria-label={title} data-testid={testId}>
        <span style={{ fontSize: textSize(13) }}>
          <LockOutlined style={{ fontSize: textSize(10), marginRight: 3 }} />
          {code}
        </span>
        <span style={{ fontSize: textSize(9) }}>{t('versionNo', { no })}</span>
      </span>
    </Tooltip>
  )
}

interface CellProps {
  template: TemplateRow | undefined
  /** The plant has no such 自評項目: a quiet 「無」, apart from 未選用. */
  notApplicable: boolean
  ink?: string
  editable: boolean
  label: string
  onPick: () => void
  testId: string
}

function Cell({ template, notApplicable, ink, editable, label, onPick, testId }: CellProps) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const eff = template && effectiveVersion(template)
  // The code, and under it the version in a pale grey so it does not pull the eye from the code (使用者 2026-12-01).
  const body = template ? (
    <>
      {/* The code in the tint's own dark shade, a size up; the version two sizes down in grey (使用者 2026-12-01).
          Also without a 生效 version: a row of 待核定 templates still tells them apart, and the line under the
          code says 無生效版 in orange (使用者 2026-12-03). */}
      <span style={{ fontSize: textSize(13), fontWeight: 500, color: ink }}>{template.code}</span>
      {eff ? (
        <span style={{ fontSize: textSize(9), color: palette.dashed }}>{t('versionNo', { no: eff.no })}</span>
      ) : (
        <span style={{ fontSize: textSize(9) }}>{t('selection.noEffectiveShort')}</span>
      )}
    </>
  ) : notApplicable ? (
    <span style={{ fontSize: textSize(12) }}>{t('selection.na')}</span>
  ) : (
    // 未選用 in words, so it reads as something still to do (使用者 2026-12-01).
    <span style={{ fontSize: textSize(12) }}>{t('selection.unsetCell')}</span>
  )
  const state = template ? (eff ? '' : ' tpl-noeff') : notApplicable ? ' tpl-na' : ' tpl-unset'
  const cls = `tpl-cell${state}${editable ? '' : ' tpl-ro'}`
  const title = template
    ? `${template.code} ${tContent(template.name)}${t('common:inParens', { text: eff ? t('versionNo', { no: eff.no }) : t('selection.noEffective') })}`
    : notApplicable ? t('selection.naLong') : t('selection.unset')
  if (!editable) return <span className={cls} tabIndex={-1} data-testid={testId} title={title}>{body}</span>
  return (
    <button type="button" className={cls} onClick={onPick} aria-label={`${label}${t('common:colonSep')}${title}`} title={title} data-testid={testId}>
      {body}
    </button>
  )
}

/** The dialog's choices besides the templates: 本廠沒有這份自評項目, and 未選用. */
const NA = 'na'
const UNSET = ''
const pickValue = (row: SelectionRow | undefined) => row?.template_id ?? (row?.not_applicable ? NA : UNSET)

interface PickProps {
  year: number
  picking: Picking
  /** A template id, NA or UNSET. */
  current: string
  templates: TemplateRow[]
  /** The plants (codes) that chose this template for this category in the year. */
  plantsUsing: (templateId: string) => string[]
  onClose: () => void
}

/**
 * Choosing a cell's template (使用者 2026-12-01): which plant, category and year at the top, then the category's
 * templates as a short table (編號 and 名稱, the version a launch would use, the plants that chose it), a click on a row
 * choosing it, 「未選用」 last.
 */
function PickDialog({ year, picking, current, templates, plantsUsing, onClose }: PickProps) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const [chosen, setChosen] = useState<string>(current)
  const category = categoryLabel(t, picking.category, tContent)

  const save = async () => {
    try {
      const templateId = chosen === NA || chosen === UNSET ? null : chosen
      await writes.select.run({ year, plantId: picking.plant.id, categoryId: picking.category.id, templateId, notApplicable: chosen === NA })
      const name = templates.find((tpl) => tpl.id === chosen)?.code ?? t(chosen === NA ? 'selection.naLong' : 'selection.none')
      void message.success(t('selection.saved', { year, plant: picking.plant.factory_code, category, template: name }))
      onClose()
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  const option = (value: string, children: ReactNode, testId: string) => (
    <tr
      key={value || 'none'}
      className={`tpl-pick-row${chosen === value ? ' tpl-picked' : ''}`}
      onClick={() => setChosen(value)}
      data-testid={testId}
    >
      <td style={{ width: 36 }}>
        <Radio checked={chosen === value} onChange={() => setChosen(value)} aria-label={value ? templates.find((x) => x.id === value)?.code : t('selection.none')} />
      </td>
      {children}
    </tr>
  )

  return (
    <Modal
      open
      width={720}
      title={t('selection.pickHeading')}
      onCancel={onClose}
      onOk={save}
      okText={t('selection.pickOk')}
      okButtonProps={{ loading: writes.select.isPending, disabled: chosen === current }}
      styles={{ body: TPL_VARS }}
      destroyOnHidden
    >
      <dl className="tpl-pick-facts" style={{ fontSize: textSize(13) }}>
        <div><dt>{t('year')}</dt><dd>{t('yearOption', { year })}</dd></div>
        <div><dt>{t('selection.plant')}</dt><dd>{plantOptionLabel(picking.plant)}</dd></div>
        <div><dt>{t('selection.category')}</dt><dd>{category}</dd></div>
      </dl>
      <div className="tpl-pick-box">
        <table className="tpl-table tpl-pick">
          <thead>
            <tr>
              <th />
              <th>{t('selection.pickTemplate')}</th>
              <th style={{ width: 120 }}>{t('selection.pickVersion')}</th>
              <th style={{ width: 170 }}>{t('selection.pickPlants', { year })}</th>
              <th style={{ width: 80 }} />
            </tr>
          </thead>
          <tbody>
            {templates.map((tpl) => {
              const eff = effectiveVersion(tpl)
              const using = plantsUsing(tpl.id)
              return option(
                tpl.id,
                <>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      {tpl.code}
                      {tpl.id === current && <span className="tpl-current" style={{ fontSize: textSize(11) }}>{t('selection.pickCurrent')}</span>}
                    </div>
                    <div style={{ fontSize: textSize(12), color: palette.textTertiary }}>{tContent(tpl.name)}</div>
                  </td>
                  <td>{eff ? <StatusTag status="effective" /> : null} {eff ? t('versionNo', { no: eff.no }) : <span style={{ color: INK.orange.color }}>{t('selection.noEffective')}</span>}</td>
                  <td style={{ fontSize: textSize(13) }}>
                    {using.length === 0 ? (
                      <span style={{ color: palette.textTertiary }}>—</span>
                    ) : (
                      <Tooltip title={using.join(t('common:listSep'))}>
                        <span>{t('selection.pickPlantCount', { count: using.length })}</span>
                      </Tooltip>
                    )}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link to={`/admin/template-mgmt/${tpl.id}?no=${(effectiveVersion(tpl) ?? latestVersion(tpl))?.no ?? 1}`}>{t('selection.viewContent')}</Link>
                  </td>
                </>,
                `tpl-pick-${tpl.code}`,
              )
            })}
            {option(
              NA,
              <td colSpan={4}>
                <div>{t('selection.naLong')}</div>
                <div style={{ fontSize: textSize(12), color: palette.textTertiary }}>{t('selection.naHint')}</div>
              </td>,
              'tpl-pick-na',
            )}
            {option(UNSET, <td colSpan={4} style={{ color: palette.textTertiary }}>{t('selection.none')}</td>, 'tpl-pick-none')}
          </tbody>
        </table>
      </div>
      {templates.length === 0 && <p style={{ color: palette.textTertiary }}>{t('selection.noTemplates')}</p>}
      <p style={{ margin: '10px 0 0', fontSize: textSize(12), color: palette.textTertiary }}>{t('selection.pickHint')}</p>
    </Modal>
  )
}
