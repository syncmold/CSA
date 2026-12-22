import { CheckOutlined, DownOutlined, LockOutlined } from '@ant-design/icons'
import { App, Button } from 'antd'
import { useState, type ComponentProps, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import { Link } from 'react-router'
import type { Plant } from '../../api/plants'
import type { Category, SelectionRow, TemplateRow } from '../../api/templateVersions'
import { plantCodeName, plantShort } from '../../domain/plantChoice'
import {
  categoriesByComponent, categoryLabel, categoryShort, cellKey, effectiveVersion, latestVersion, nextLaunchFollows, plantsChoosing, rowTints, selectionIndex, tplErrorMessage,
} from '../../domain/templateVersions'
import { useTemplateVersionWrites } from '../../hooks/useTemplateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { INK, palette, textSize } from '../../theme'
import type { SelectionTab } from '../tplmgmt/SelectionTab'
import { PHONE_BUTTON, PHONE_H2, PHONE_NUM, PHONE_SUB, PhoneChip, PhoneList, PhoneMore, PhoneNote, PhonePicks, PhoneRow, PhoneSection, PhoneSheet } from './kit'
import { TPL_LINK, TPL_OPTIONS, TplOption, UNDER_TABS } from './TplParts'

type Props = ComponentProps<typeof SelectionTab>

/** How many 評估類別 show before 「再看 N 個評估類別」 (mockup 19). */
const FIRST = 9
/** The sheet's choices besides the templates: 本廠沒有這份自評項目, and 未選用 (as SelectionTab's dialog). */
const NA = 'na'
const UNSET = ''
const pickValue = (row: SelectionRow | undefined) => row?.template_id ?? (row?.not_applicable ? NA : UNSET)

const YEAR_BUTTON: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4, height: 32, padding: '0 8px', border: `1px solid ${palette.border}`, borderRadius: 6, background: palette.surface,
  color: palette.textSecondary, fontFamily: 'inherit', fontSize: textSize(11), cursor: 'pointer', ...PHONE_NUM,
}

/**
 * 範本選用 on a phone (mockup 19): the desktop's table of 評估類別 × plants does not fit, so a plant is chosen first (a
 * strip of square buttons) and its column is read downwards, one row a 評估類別 with the template on the tint the
 * desktop gives it in that row (rowTints over every plant, so the same template has the same colour on both). A row
 * opens a sheet to choose another; a launched one is locked. The year stays a choice, beside the plant's name.
 */
export function TplSelectionPhone({ year, years, onYear, nextYear, ownYears, plants, categories, templates, selection, launches, canSelect, ownCodes }: Props) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const [plantParam, setPlant] = useUrlParam('plant')
  const [picking, setPicking] = useState<Category | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [yearOpen, setYearOpen] = useState(false)
  const plant = plants.find((p) => p.id === plantParam) ?? plants.find((p) => canSelect(p.id)) ?? plants[0]
  if (!plant) return null

  const at = selectionIndex(selection)
  const launchedAt = new Map(launches.map((l) => [cellKey(l.plant_id, l.category_id), l]))
  const byId = new Map(templates.map((tpl) => [tpl.id, tpl]))
  const tints = palette.templateTints
  const editable = canSelect(plant.id)
  const source = selection[0]?.source_year
  const follows = ownYears ? nextLaunchFollows(year, nextYear, ownYears) : null
  const groups = categoriesByComponent(categories)
  const total = groups.reduce((n, g) => n + g.categories.length, 0)
  // Cut short only when it saves a real scroll.
  let room = showAll || total <= FIRST + 2 ? total : FIRST
  const shown = groups
    .map((g) => {
      const list = g.categories.slice(0, room)
      room -= list.length
      return { component: g.component, categories: list }
    })
    .filter((g) => g.categories.length > 0)
  const hidden = total - shown.reduce((n, g) => n + g.categories.length, 0)

  const row = (c: Category) => {
    // The tint is the row's on the desktop: counted over every plant, a launched cell by what was launched.
    const ids = plants.map((p) => launchedAt.get(cellKey(p.id, c.id))?.template_id ?? at(p.id, c.id)?.template_id ?? undefined)
    const tintOf = rowTints(ids, tints.length)
    const launched = launchedAt.get(cellKey(plant.id, c.id))
    const mine = at(plant.id, c.id)
    const tpl = byId.get(launched?.template_id ?? mine?.template_id ?? '')
    const eff = tpl && effectiveVersion(tpl)
    const tint = tpl ? tints[tintOf.get(tpl.id) ?? 0] : undefined
    const testId = `tpl-cell-${plant.factory_code}-${c.position}`
    const chip: CSSProperties = { minHeight: 28, fontSize: textSize(11), ...PHONE_NUM }
    if (launched) {
      return (
        <PhoneRow
          key={c.id}
          title={categoryShort(t, c, tContent)}
          sub={t('selection.legendLocked')}
          trail={
            <PhoneChip icon={<LockOutlined />} style={chip}>
              {tpl?.code ?? '—'}・{t('versionNo', { no: launched.version_no })}
            </PhoneChip>
          }
          testId={testId}
        />
      )
    }
    const state = tpl ? (
      <PhoneChip style={{ ...chip, ...(tint ? { background: tint.bg, color: tint.fg } : {}) }}>
        {tpl.code}
        {eff && `・${t('versionNo', { no: eff.no })}`}
      </PhoneChip>
    ) : mine?.not_applicable ? (
      <span style={PHONE_SUB}>{t('selection.legendNa')}</span>
    ) : (
      <PhoneChip tone="orange" style={chip}>{t('selection.unsetCell')}</PhoneChip>
    )
    return (
      <PhoneRow
        key={c.id}
        title={categoryShort(t, c, tContent)}
        sub={tpl && !eff ? <span style={{ color: INK.orange.color }}>{t('selection.noEffective')}</span> : undefined}
        trail={state}
        onClick={editable ? () => setPicking(c) : undefined}
        label={editable ? `${plantShort(plant.factory_code, plant.name)} ${categoryLabel(t, c, tContent)}` : undefined}
        testId={testId}
      />
    )
  }

  return (
    <>
      <div style={UNDER_TABS}>
        <PhonePicks
          band
          label={t('selection.plant')}
          value={plant.id}
          onChange={setPlant}
          items={plants.map((p) => ({ key: p.id, label: plantShort(p.factory_code, p.name), testId: `tpl-plant-${p.factory_code}` }))}
          testId="tpl-plants"
        />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h2 style={{ ...PHONE_H2, flex: 1, minWidth: 0 }} data-testid="tpl-plant-name">
          {plantCodeName(plant.factory_code, plant.name)}
        </h2>
        <span style={{ ...PHONE_SUB, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button type="button" style={YEAR_BUTTON} onClick={() => setYearOpen(true)} aria-label={t('year')} data-testid="tpl-year">
            {t('yearOption', { year })}
            <DownOutlined aria-hidden style={{ fontSize: textSize(8) }} />
          </button>
          <span style={PHONE_NUM} data-testid="tpl-launched">
            {t('phone.selection.launched', { count: launches.filter((l) => l.plant_id === plant.id).length })}
          </span>
        </span>
      </div>
      {follows !== null && (
        <PhoneNote tone={follows ? 'orange' : undefined} testId="tpl-past-year-note">
          {t(follows ? 'selection.pastFollows' : 'selection.pastOwn', { year, next: nextYear })}
        </PhoneNote>
      )}
      {!editable && (
        <PhoneNote icon={<LockOutlined />} testId="tpl-selection-readonly">
          {ownCodes ? t('selection.staffOnly', { codes: ownCodes.join(t('common:listSep')) || '—' }) : t('phone.selection.readOnly')}
        </PhoneNote>
      )}
      {shown.map((g) => (
        <section key={g.component} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <PhoneSection>{t(`common:templates.componentHeadings.${g.component}`)}</PhoneSection>
          <PhoneList testId={`tpl-group-${g.component}`}>{g.categories.map(row)}</PhoneList>
        </section>
      ))}
      {hidden > 0 && (
        <PhoneMore onClick={() => setShowAll(true)} testId="tpl-more-categories">
          {t('phone.selection.more', { count: hidden })}
        </PhoneMore>
      )}
      <div style={{ ...PHONE_SUB, textAlign: 'center' }} data-testid="tpl-selection-note">
        {[t('phone.selection.sameTint'), source !== undefined && source !== year ? t('selection.carried', { year, from: source }) : null].filter(Boolean).join(t('common:sentenceSep'))}
      </div>
      <PhoneSheet open={yearOpen} onClose={() => setYearOpen(false)} title={t('year')} closeLabel={t('phone.close')} testId="tpl-year-sheet">
        <div role="radiogroup" aria-label={t('year')} style={TPL_OPTIONS}>
          {years.map((y) => (
            <TplOption
              key={y}
              on={y === year}
              onPick={() => {
                onYear(y)
                setYearOpen(false)
              }}
              title={t('yearOption', { year: y })}
              sub={y === nextYear ? t('phone.selection.nextLaunch') : undefined}
              testId={`tpl-year-${y}`}
            />
          ))}
        </div>
      </PhoneSheet>
      {picking && (
        <PickSheet
          year={year}
          plant={plant}
          category={picking}
          current={pickValue(at(plant.id, picking.id))}
          templates={templates.filter((tpl) => tpl.category_id === picking.id)}
          plantsUsing={(templateId) => plantsChoosing(templateId, selection, plants).length}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  )
}

interface PickProps {
  year: number
  plant: Plant
  category: Category
  /** A template id, NA or UNSET. */
  current: string
  templates: TemplateRow[]
  /** How many plants chose this template for this category in the year. */
  plantsUsing: (templateId: string) => number
  onClose: () => void
}

/** Choosing one 評估類別's template for the plant: the category's templates, then 本廠沒有這份自評項目 and 未選用; the same write as the desktop's dialog. */
function PickSheet({ year, plant, category, current, templates, plantsUsing, onClose }: PickProps) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const [chosen, setChosen] = useState<string>(current)
  const name = categoryLabel(t, category, tContent)

  const save = async () => {
    try {
      const templateId = chosen === NA || chosen === UNSET ? null : chosen
      await writes.select.run({ year, plantId: plant.id, categoryId: category.id, templateId, notApplicable: chosen === NA })
      const picked = templates.find((tpl) => tpl.id === chosen)?.code ?? t(chosen === NA ? 'selection.naLong' : 'selection.none')
      void message.success(t('selection.saved', { year, plant: plantShort(plant.factory_code, plant.name), category: name, template: picked }))
      onClose()
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  return (
    <PhoneSheet
      open
      onClose={onClose}
      title={name}
      closeLabel={t('phone.close')}
      testId="tpl-pick-sheet"
      footer={
        <Button type="primary" block style={PHONE_BUTTON} disabled={chosen === current} loading={writes.select.isPending} onClick={() => void save()} data-testid="tpl-pick-ok">
          {t('selection.pickOk')}
        </Button>
      }
    >
      <div style={PHONE_SUB}>
        {t('yearOption', { year })}・{plantCodeName(plant.factory_code, plant.name)}
      </div>
      <div role="radiogroup" aria-label={t('selection.pickHeading')} style={TPL_OPTIONS}>
        {templates.map((tpl) => {
          const eff = effectiveVersion(tpl)
          const using = plantsUsing(tpl.id)
          return (
            <TplOption
              key={tpl.id}
              on={chosen === tpl.id}
              onPick={() => setChosen(tpl.id)}
              label={tpl.code}
              testId={`tpl-pick-${tpl.code}`}
              title={
                <>
                  <b style={PHONE_NUM}>{tpl.code}</b>　{tContent(tpl.name)}
                </>
              }
              sub={
                <>
                  {eff ? `${t('versionNo', { no: eff.no })} ${t('status.effective')}` : <span style={{ color: INK.orange.color }}>{t('selection.noEffective')}</span>}
                  {using > 0 && `・${t('selection.pickPlantCount', { count: using })}`}
                  {tpl.id === current && (
                    <>
                      ・<CheckOutlined aria-hidden /> {t('selection.pickCurrent')}
                    </>
                  )}
                </>
              }
              trail={
                <Link
                  to={`/admin/template-mgmt/${tpl.id}?no=${(eff ?? latestVersion(tpl))?.no ?? 1}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{ ...TPL_LINK, flex: 'none' }}
                >
                  {t('selection.viewContent')}
                </Link>
              }
            />
          )
        })}
        <TplOption on={chosen === NA} onPick={() => setChosen(NA)} title={t('selection.naLong')} sub={t('selection.naHint')} testId="tpl-pick-na" />
        <TplOption on={chosen === UNSET} onPick={() => setChosen(UNSET)} title={t('selection.none')} testId="tpl-pick-none" />
      </div>
      {templates.length === 0 && <div style={PHONE_SUB}>{t('selection.noTemplates')}</div>}
      <div style={PHONE_SUB}>{t('selection.pickHint')}</div>
    </PhoneSheet>
  )
}
