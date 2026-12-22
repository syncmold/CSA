import { ExclamationCircleFilled, LockOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, App, Button, Checkbox, Input, Spin } from 'antd'
import { Fragment, useState, type ComponentProps, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import { Link } from 'react-router'
import type { AssessingUnit } from '../../api/assessingUnits'
import type { Plant } from '../../api/plants'
import type { SectionRow, TemplateRow, VersionRow } from '../../api/templateVersions'
import { elementPlantUnits } from '../../domain/blankForm'
import { errorText } from '../../domain/errors'
import { outline, pointNumbers } from '../../domain/outline'
import { plantCodeName, plantShort } from '../../domain/plantChoice'
import { elementUnitOptions, noUnitId, pickUnits } from '../../domain/reservedUnits'
import {
  effectiveVersion, latestVersion, plantsChoosing, plantUnitIndex, sameUnits, tplErrorMessage, type UnitPoint,
} from '../../domain/templateVersions'
import { useAssessingUnits } from '../../hooks/useAssessingUnits'
import { usePlantElementUnits, usePlantPerPoint, usePlantUnits, useTemplateVersionWrites, useVersionContent } from '../../hooks/useTemplateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { palette, textSize } from '../../theme'
import { TPL_VARS } from '../tplmgmt/shared'
import { AllPlants, RULES, type UnitsTab } from '../tplmgmt/UnitsTab'
import {
  PHONE_BUTTON, PHONE_BUTTON_SMALL, PHONE_H2, PHONE_LABEL, PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneCard, PhoneChip, PhoneFoot, PhoneHero, PhoneList, PhoneMore, PhoneNote, PhoneRow,
  PhoneSection, PhoneSheet,
} from './kit'
import { TPL_OPTIONS, TPL_POINT_TEXT, TPL_TEXT_BUTTON, TplOption, TplOutlineHead, TplOutlinePoint, TplSelectButton, TplStatusChip, UNDER_TABS } from './TplParts'

type Props = ComponentProps<typeof UnitsTab>

/** How many plants show before 「再看 N 個廠區」 (mockup 21). */
const FIRST = 6
/** The small 「改」 and 「恢復預設」 after a 控制要點's units: words only, but tall enough for a fingertip. */
const POINT_LINK: CSSProperties = { ...TPL_TEXT_BUTTON, minHeight: 32, padding: '0 6px', fontSize: textSize(12) }

const toPoint = (p: SectionRow['tpl_control_point'][number]): UnitPoint => ({ key: p.key, unitIds: p.tpl_control_point_unit.map((u) => u.assessing_unit_id) })
const unique = (ids: readonly string[]) => [...new Set(ids)]

/**
 * 自評單位 on a phone (mockup 21): a template is chosen first, its 預設單位 stand on a card, and under it a row for each
 * plant of the next launch that uses it, saying whether it follows the default (grey), has its own (purple) or sets its
 * 控制要點 one by one. 「改」 opens what the desktop's table does in place: a 要素類 template's plant in a sheet (整份同一個
 * 單位 or 逐題指定, and which unit), a plant's 控制要點 on a screen of their own (`?detail=` the plant; the page's top bar
 * then goes back to this list). The same reads and writes as UnitsTab.
 */
export function TplUnitsPhone({ year, plants, categories, templates, selection, canSelect }: Props) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const [templateParam, setTemplate] = useUrlParam('template')
  const [detailParam, setDetail] = useUrlParam('detail')
  const [sheet, setSheet] = useState<'template' | 'rules' | 'all' | null>(null)
  const [changing, setChanging] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const categoryOf = new Map(categories.map((c) => [c.id, c]))
  const positionOf = (x: TemplateRow) => categoryOf.get(x.category_id)?.position ?? 0
  const ordered = [...templates].sort((a, b) => positionOf(a) - positionOf(b))
  const tpl = ordered.find((x) => x.id === templateParam) ?? ordered[0]
  const perPoint = tpl ? categoryOf.get(tpl.category_id)?.component === 'control_activities' : false
  const version = tpl ? effectiveVersion(tpl) ?? latestVersion(tpl) : undefined
  const content = useVersionContent(version?.id)
  const stored = usePlantUnits(tpl?.id)
  const elementStored = usePlantElementUnits(tpl && !perPoint ? tpl.id : undefined)
  const perPointStored = usePlantPerPoint(tpl && !perPoint ? tpl.id : undefined)
  const units = useAssessingUnits()

  if (!tpl || !version) return <PhoneNote testId="tpl-units-empty">{t('units.noTemplates')}</PhoneNote>

  const using = plantsChoosing(tpl.id, selection, plants)
  const sections = content.data ?? []
  const points = sections.flatMap((s) => s.tpl_control_point.map(toPoint))
  const at = plantUnitIndex(stored.data ?? [])
  const nameOf = (id: string) => tContent(units.data?.find((u) => u.id === id)?.name ?? '—')
  const names = (ids: readonly string[]) => ids.map(nameOf).join(t('common:listSep'))
  const element = elementPlantUnits(sections, stored.data ?? [], elementStored.data ?? [], perPointStored.data ?? [], version.element_unit_id)
  const ownCount = (plantId: string) => points.filter((p) => at(plantId, p)).length
  const failed = (perPoint ? [content, stored, units] : [content, stored, elementStored, perPointStored, units]).find((q) => q.isError)
  const ready = units.data && content.data && stored.data && (perPoint || (elementStored.data && perPointStored.data))
  const versionLink = `/admin/template-mgmt/${tpl.id}?no=${version.no}`

  // A plant's 控制要點 on their own screen: any plant of a 控制作業 template, a 要素類 one's only while on 逐題指定.
  const detail = ready ? using.find((p) => p.id === detailParam && (perPoint || element.onPoint.has(p.id))) : undefined
  if (detail) {
    const whole = perPoint ? undefined : element.wholeOf(detail.id)
    const used = perPoint ? [] : element.unitCounts(detail.id).map((c) => c.unitId)
    return (
      <PlantPoints
        key={`${tpl.id}|${detail.id}`}
        tpl={tpl}
        version={version}
        plant={detail}
        sections={sections}
        units={units.data!}
        own={(p) => at(detail.id, p)}
        editable={canSelect(detail.id)}
        whole={whole}
        count={
          perPoint
            ? t('units.countOne', { plant: plantShort(detail.factory_code, detail.name), own: ownCount(detail.id), total: points.length })
            : t('units.countElementPoints', { plant: plantShort(detail.factory_code, detail.name), own: element.ownPoints(detail.id), total: points.length })
        }
        routeHint={perPoint ? undefined : t('units.routeHint.text', { plant: plantShort(detail.factory_code, detail.name), count: used.length, names: names(used) })}
      />
    )
  }

  // The template's 預設單位 in a line: a 控制作業 one's are spread over its 控制要點, the others have one for the whole.
  const defaults = perPoint ? unique(points.flatMap((p) => p.unitIds)) : version.element_unit_id ? [version.element_unit_id] : []
  const special = using.filter((p) => (perPoint ? ownCount(p.id) > 0 : element.own(p.id) || element.onPoint.has(p.id))).length
  const shown = showAll || using.length <= FIRST + 2 ? using : using.slice(0, FIRST)
  const changingPlant = using.find((p) => p.id === changing)

  const plantRow = (p: Plant) => {
    const editable = canSelect(p.id)
    const onPoint = !perPoint && element.onPoint.has(p.id)
    const mine = perPoint ? ownCount(p.id) > 0 : Boolean(element.own(p.id))
    const line = perPoint
      ? names(unique(points.flatMap((point) => at(p.id, point) ?? point.unitIds)))
      : onPoint
        ? t('phone.units.eachPoint')
        : names(element.wholeOf(p.id)) || t('detail.elementUnitNone')
    // A 控制作業 template's plant, or one on 逐題指定, is read on its own screen even by whoever cannot change it.
    const opens = perPoint || onPoint
    return (
      <PhoneRow
        key={p.id}
        title={plantCodeName(p.factory_code, p.name)}
        sub={<span style={mine && !onPoint ? { color: palette.selectedText, fontWeight: 700 } : undefined}>{line}</span>}
        arrow={false}
        trail={
          <>
            <PhoneChip tone={onPoint || mine ? 'purple' : undefined} testId="tpl-units-kind">
              {t(onPoint ? 'units.modePoint' : mine ? 'phone.units.own' : 'units.same')}
            </PhoneChip>
            {(editable || opens) && (
              <Button
                style={PHONE_BUTTON_SMALL}
                onClick={() => (perPoint ? setDetail(p.id) : editable ? setChanging(p.id) : setDetail(p.id))}
                aria-label={`${plantShort(p.factory_code, p.name)} ${t(editable ? 'units.change' : 'phone.units.view')}`}
                data-testid={editable ? 'tpl-units-change' : 'tpl-units-view'}
              >
                {t(editable ? 'units.change' : 'phone.units.view')}
              </Button>
            )}
          </>
        }
        testId="tpl-units-plant-row"
      />
    )
  }

  return (
    <>
      <PhoneHero style={UNDER_TABS}>
        <TplSelectButton onClick={() => setSheet('template')} label={t('units.template')} testId="tpl-units-template">
          <b style={PHONE_NUM}>{tpl.code}</b>　{tContent(tpl.name)}
        </TplSelectButton>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} data-testid="tpl-units-note">
          <LockOutlined aria-hidden style={{ flex: 'none', color: palette.textTertiary }} />
          <span style={{ ...PHONE_SUB, flex: 1, minWidth: 0 }}>{t('phone.units.hint')}</span>
          <button type="button" style={{ ...TPL_TEXT_BUTTON, minHeight: 32 }} onClick={() => setSheet('rules')} data-testid="tpl-units-more">
            {t('units.note.more')}
          </button>
        </div>
      </PhoneHero>
      <PhoneCard kind="muted" gap={4} testId="tpl-units-default">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ ...PHONE_SUB, flex: 1, minWidth: 0 }}>{t('phone.units.defaultTitle')}</span>
          <Link to={versionLink} aria-label={t(perPoint ? 'units.versionShown' : 'units.versionShownElement', { no: version.no })} style={{ display: 'inline-flex', padding: '4px 0', margin: '-4px 0' }}>
            <TplStatusChip status={version.status} no={version.no} />
          </Link>
        </div>
        <b style={{ fontSize: textSize(13), lineHeight: 1.45 }}>{!ready ? '…' : defaults.length ? names(defaults) : t('detail.elementUnitNone')}</b>
        <div style={PHONE_SUB}>{perPoint ? t('phone.units.splitBy', { count: defaults.length }) : t('phone.units.whole')}</div>
      </PhoneCard>
      {using.length === 0 ? (
        <PhoneNote testId="tpl-units-noplants">{t('units.noPlants', { year })}</PhoneNote>
      ) : failed ? (
        <Alert type="warning" showIcon title={errorText(failed.error)} />
      ) : !ready ? (
        <Spin style={{ alignSelf: 'center', margin: 24 }} />
      ) : (
        <>
          <PhoneSection extra={special > 0 && <span style={{ ...PHONE_SUB, ...PHONE_NUM }} data-testid="tpl-units-count">{t('phone.units.special', { count: special })}</span>}>
            {t('phone.units.plants', { count: using.length })}
          </PhoneSection>
          <PhoneList testId={perPoint ? 'tpl-units-plants' : 'tpl-units-element'}>{shown.map(plantRow)}</PhoneList>
          {shown.length < using.length && (
            <PhoneMore onClick={() => setShowAll(true)} testId="tpl-units-more-plants">
              {t('phone.units.morePlants', { count: using.length - shown.length })}
            </PhoneMore>
          )}
          {perPoint && (
            <button type="button" style={{ ...TPL_TEXT_BUTTON, alignSelf: 'center', minHeight: 36, fontSize: textSize(12) }} onClick={() => setSheet('all')} data-testid="tpl-units-compare">
              {t('units.viewAll')} ›
            </button>
          )}
          <div style={{ ...PHONE_SUB, textAlign: 'center' }}>{t('phone.units.foot', { year })}</div>
        </>
      )}
      <PhoneSheet open={sheet === 'template'} onClose={() => setSheet(null)} title={t('units.template')} closeLabel={t('phone.close')} testId="tpl-units-template-sheet">
        <TemplateChoices
          templates={ordered}
          value={tpl.id}
          onPick={(id) => {
            setTemplate(id)
            setShowAll(false)
            setSheet(null)
          }}
        />
      </PhoneSheet>
      <PhoneSheet open={sheet === 'rules'} onClose={() => setSheet(null)} title={t('units.note.lead')} closeLabel={t('phone.close')} testId="tpl-units-rules">
        <div style={{ fontSize: textSize(12), lineHeight: 1.55, color: palette.textSecondary }}>{t('units.note.text')}</div>
        {RULES.map((k) => (
          <div key={k}>
            <div style={{ fontSize: textSize(13), fontWeight: 700 }}>{t(`units.rules.${k}.title`)}</div>
            <div style={{ ...PHONE_SUB, fontSize: textSize(12) }}>{t(`units.rules.${k}.text`)}</div>
          </div>
        ))}
      </PhoneSheet>
      <PhoneSheet open={sheet === 'all'} onClose={() => setSheet(null)} title={t('units.viewAll')} closeLabel={t('phone.close')} testId="tpl-units-compare-sheet">
        <div style={PHONE_SUB}>{t('phone.units.compareHint')}</div>
        {/* The desktop's own table, scrolling both ways inside the sheet: a wide read-only grid a phone only peeks into. */}
        <div style={{ ...TPL_VARS, flex: '1 1 auto', minHeight: 0, overflow: 'auto', border: `1px solid ${palette.border}`, borderRadius: PHONE_UI.controlRadius }}>
          {ready && <AllPlants sections={sections} plants={using} units={units.data!} own={at} />}
        </div>
      </PhoneSheet>
      {changingPlant && ready && (
        <ElementSheet
          key={changingPlant.id}
          templateId={tpl.id}
          plant={changingPlant}
          units={units.data!}
          defaultUnitId={version.element_unit_id}
          mine={element.own(changingPlant.id)}
          onPoint={element.onPoint.has(changingPlant.id)}
          counts={element.unitCounts(changingPlant.id)}
          dropped={element.ownPoints(changingPlant.id)}
          onDetail={() => {
            setChanging(null)
            setDetail(changingPlant.id)
          }}
          onClose={() => setChanging(null)}
        />
      )}
    </>
  )
}

/** The templates to choose from, in 範本版本庫's order, with a box to find one by 編號 or name. */
function TemplateChoices({ templates, value, onPick }: { templates: TemplateRow[]; value: string; onPick: (id: string) => void }) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = templates.filter((x) => !q || x.code.toLowerCase().includes(q) || `${tContent(x.name)}\n${x.name}`.toLowerCase().includes(q))
  return (
    <>
      <Input
        allowClear
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        prefix={<SearchOutlined />}
        placeholder={t('phone.library.search')}
        aria-label={t('phone.library.search')}
        style={{ flex: 'none', height: PHONE_UI.controlHeight, borderRadius: PHONE_UI.controlRadius }}
        data-testid="tpl-units-template-search"
      />
      <div role="radiogroup" aria-label={t('units.template')} style={TPL_OPTIONS}>
        {list.map((x) => (
          <TplOption
            key={x.id}
            on={x.id === value}
            onPick={() => onPick(x.id)}
            label={x.code}
            title={
              <>
                <b style={PHONE_NUM}>{x.code}</b>　{tContent(x.name)}
              </>
            }
            testId={`tpl-units-template-${x.code}`}
          />
        ))}
        {list.length === 0 && <div style={PHONE_SUB}>{t('phone.library.none')}</div>}
      </div>
    </>
  )
}

type Mode = 'whole' | 'point'

interface ElementSheetProps {
  templateId: string
  plant: Plant
  units: AssessingUnit[]
  /** The version's one unit for the whole template; null while it has none yet. */
  defaultUnitId: string | null
  /** The plant's own unit for the whole template, where it differs. */
  mine: string | undefined
  onPoint: boolean
  counts: { unitId: string; count: number }[]
  /** How many 控制要點 the plant set its own way: what going back to one unit would drop. */
  dropped: number
  onDetail: () => void
  onClose: () => void
}

/**
 * One plant of a 要素類 template (Q160 (7), Q170): 整份同一個單位 or 逐題指定, and for the first which unit. The same
 * writes, and the same question before dropping what was set per 控制要點, as the desktop's row (ElementPlants).
 */
function ElementSheet({ templateId, plant, units, defaultUnitId, mine, onPoint, counts, dropped, onDetail, onClose }: ElementSheetProps) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const { message, modal } = App.useApp()
  const writes = useTemplateVersionWrites()
  const current = mine ?? defaultUnitId
  const [chosen, setChosen] = useState<string | null>(current)
  const code = plant.factory_code
  // In sentences the plant goes by its code; 其他廠區 has none to show and goes by its name.
  const who = plantShort(plant.factory_code, plant.name)
  const nameOf = (id: string | null) => { const name = units.find((u) => u.id === id)?.name; return name === undefined ? undefined : tContent(name) }

  const setMode = async (mode: Mode) => {
    try {
      await writes.plantPerPoint.run({ plantId: plant.id, templateId, on: mode === 'point' })
      void message.success(t(mode === 'point' ? 'units.toPoint' : 'units.toWhole', { plant: who }))
      if (mode === 'point') onDetail()
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  const changeMode = (mode: Mode) => {
    if (mode === 'point' || dropped === 0) return void setMode(mode)
    const unit = nameOf(current)
    modal.confirm({
      title: t('units.confirmWhole.title'),
      content: t(unit ? 'units.confirmWhole.text' : 'units.confirmWhole.textNoUnit', { plant: who, count: dropped, unit }),
      okText: t('units.confirmWhole.ok'),
      cancelText: t('units.cancel'),
      onOk: () => setMode(mode),
    })
  }
  const write = async (unitId: string | null) => {
    const restored = unitId === null || unitId === defaultUnitId
    try {
      await writes.plantElementUnit.run({ plantId: plant.id, templateId, unitId })
      void message.success(t(restored ? 'units.restoredElement' : 'units.savedElement', { plant: who }))
      onClose()
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  const mode: Mode = onPoint ? 'point' : 'whole'
  const modeButton = (on: boolean): CSSProperties => ({
    flex: 1, minHeight: PHONE_UI.controlHeight, padding: '0 8px', borderRadius: PHONE_UI.controlRadius, fontFamily: 'inherit', fontSize: textSize(12), cursor: 'pointer',
    border: `1px solid ${on ? palette.primary : palette.border}`, background: on ? palette.selectedBg : palette.surface, color: on ? palette.selectedText : palette.textSecondary,
    fontWeight: on ? 700 : 500,
  })

  return (
    <PhoneSheet
      open
      onClose={onClose}
      title={t('units.ofPlant', { plant: plantCodeName(plant.factory_code, plant.name) })}
      closeLabel={t('phone.close')}
      testId="tpl-units-element-sheet"
      footer={
        onPoint ? (
          <Button type="primary" block style={PHONE_BUTTON} onClick={onDetail} data-testid="tpl-units-show">
            {t('units.perPointShow')}
          </Button>
        ) : (
          <>
            <Button
              type="primary"
              style={{ ...PHONE_BUTTON, flex: 1, minWidth: 0 }}
              disabled={!chosen || chosen === current}
              loading={writes.plantElementUnit.isPending}
              onClick={() => void write(chosen)}
              data-testid="tpl-units-apply"
            >
              {t('units.apply', { plant: who })}
            </Button>
            {mine && (
              <Button style={PHONE_BUTTON} disabled={writes.plantElementUnit.isPending} onClick={() => void write(null)} data-testid="tpl-units-restore">
                {t('units.restore')}
              </Button>
            )}
          </>
        )
      }
    >
      <div style={PHONE_LABEL}>{t('units.mode')}</div>
      <div role="radiogroup" aria-label={t('units.modeOf', { plant: who })} style={{ flex: 'none', display: 'flex', gap: 8 }} data-testid={`tpl-units-mode-${code}`}>
        {(['whole', 'point'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            disabled={writes.plantPerPoint.isPending}
            onClick={() => mode !== m && changeMode(m)}
            style={modeButton(mode === m)}
            data-testid={`tpl-units-mode-${code}-${m}`}
          >
            {t(m === 'whole' ? 'units.modeWhole' : 'units.modePoint')}
          </button>
        ))}
      </div>
      {onPoint ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} data-testid="tpl-units-own">
          {counts.map(({ unitId, count }) => (
            <PhoneChip key={unitId} tone={unitId === current ? undefined : 'purple'}>
              {t('units.perPointCount', { unit: nameOf(unitId) ?? '—', count })}
            </PhoneChip>
          ))}
        </div>
      ) : (
        <>
          <div style={PHONE_LABEL}>{t('units.ofThePlant')}</div>
          <div role="radiogroup" aria-label={t('units.ofThePlant')} style={TPL_OPTIONS}>
            {elementUnitOptions(units, tContent).map((o) => (
              <TplOption
                key={o.value}
                on={chosen === o.value}
                onPick={() => setChosen(o.value)}
                title={o.label}
                trail={o.value === defaultUnitId ? <PhoneChip>{t('units.default')}</PhoneChip> : undefined}
                testId="tpl-units-option"
              />
            ))}
          </div>
        </>
      )}
    </PhoneSheet>
  )
}

interface PlantPointsProps {
  tpl: TemplateRow
  version: VersionRow
  plant: Plant
  sections: SectionRow[]
  units: AssessingUnit[]
  own: (point: UnitPoint) => string[] | undefined
  editable: boolean
  /** A 要素類 template on 逐題指定 (Q170): the one unit every 控制要點 starts from; several can then be ticked and set at once. */
  whole?: readonly string[]
  count: string
  /** What the plant's 簽核流程 has to follow, for a 要素類 template on 逐題指定. */
  routeHint?: string
}

/**
 * One plant's 控制要點 with the units that answer each, as the template's outline: the plant's own in purple, the default
 * in grey. 「改」 opens a sheet to tick the units; 「恢復預設」 puts the 控制要點 back. On a 要素類 template the 控制要點
 * can be ticked and given one unit together, from the bar at the bottom (Q170).
 */
function PlantPoints({ tpl, version, plant, sections, units, own, editable, whole, count, routeHint }: PlantPointsProps) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const [editing, setEditing] = useState<{ point: UnitPoint; no: string; text: string; ids: string[] } | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulk, setBulk] = useState<string | undefined>()
  // In sentences the plant goes by its code; 其他廠區 has none to show and goes by its name.
  const who = plantShort(plant.factory_code, plant.name)
  const ticks = Boolean(whole) && editable
  const keys = sections.flatMap((s) => s.tpl_control_point.map((cp) => cp.key))
  const pickedKeys = keys.filter((k) => ticked.has(k))
  const pointOf = (cp: SectionRow['tpl_control_point'][number]): UnitPoint => (whole ? { key: cp.key, unitIds: whole } : toPoint(cp))
  const nameOf = (id: string) => tContent(units.find((u) => u.id === id)?.name ?? '—')
  // A 要素類 template cannot take 無自評單位 (Q166), 逐題指定 or not.
  const options = whole ? elementUnitOptions(units, tContent) : units.map((u) => ({ value: u.id, label: tContent(u.name) }))

  const tick = (toggled: string[], on: boolean) => {
    const next = new Set(ticked)
    for (const k of toggled) if (on) next.add(k); else next.delete(k)
    setTicked(next)
  }
  const write = async (point: UnitPoint, unitIds: string[]) => {
    const restored = unitIds.length === 0 || sameUnits(unitIds, point.unitIds)
    try {
      await writes.plantUnits.run({ plantId: plant.id, templateId: tpl.id, pointKey: point.key, unitIds })
      void message.success(t(restored ? 'units.restored' : 'units.saved', { plant: who }))
      setEditing(null)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  const applyBulk = async () => {
    try {
      await writes.plantUnitsMany.run({ plantId: plant.id, templateId: tpl.id, pointKeys: pickedKeys, unitIds: bulk ? [bulk] : [] })
      void message.success(t('units.bulk.saved', { plant: who, count: pickedKeys.length }))
      setTicked(new Set())
      setBulkOpen(false)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  const toggle = (id: string) => {
    if (!editing) return
    const next = editing.ids.includes(id) ? editing.ids.filter((x) => x !== id) : [...editing.ids, id]
    // 無自評單位 stands alone (Q166): picking it, or another unit beside it, keeps only the newer.
    setEditing({ ...editing, ids: pickUnits(editing.ids, next, noUnitId(units)) })
  }
  // The units the 控制要點 has now come first in the sheet, so they are not looked for down a long list.
  const sheetOptions = editing ? [...options].sort((a, b) => Number(!editing.point.unitIds.includes(a.value)) - Number(!editing.point.unitIds.includes(b.value))) : []

  return (
    <>
      <PhoneCard kind="muted" gap={6} testId="tpl-units-plant-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ ...PHONE_H2, flex: 1, minWidth: 0 }}>
            <span style={PHONE_NUM}>{tpl.code}</span>　{tContent(tpl.name)}
          </span>
          <TplStatusChip status={version.status} no={version.no} />
        </div>
        <div style={{ ...PHONE_SUB, ...PHONE_NUM }} data-testid="tpl-units-count">{count}</div>
        <div style={PHONE_SUB}>{t(whole ? 'units.legendElementPoints' : 'units.legendElement')}</div>
      </PhoneCard>
      {routeHint && (
        <PhoneNote tone="orange" icon={<ExclamationCircleFilled />} testId="tpl-units-route-hint">
          <b>{t('units.routeHint.lead')}</b>　{routeHint}
        </PhoneNote>
      )}
      {!editable && (
        <PhoneNote icon={<LockOutlined />} testId="tpl-units-readonly">
          {t('errors.not_unit_editor')}
        </PhoneNote>
      )}
      {ticks && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 2px' }} data-testid="tpl-units-bulk">
          <Checkbox
            checked={keys.length > 0 && pickedKeys.length === keys.length}
            indeterminate={pickedKeys.length > 0 && pickedKeys.length < keys.length}
            onChange={(e) => tick(keys, e.target.checked)}
            data-testid="tpl-units-check-all"
          >
            {t('units.bulk.checkAll')}
          </Checkbox>
          <span style={{ ...PHONE_SUB, flex: 1, minWidth: 0, textAlign: 'end' }}>{t('phone.units.bulkHint')}</span>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="tpl-units-one">
        {outline(sections).map((card) => {
          const numbers = pointNumbers(card, (s) => s.tpl_control_point)
          return (
            <PhoneCard key={card.parts[0]!.section.key} gap={12}>
              {card.parts.map(({ section: s, level }) => (
                <Fragment key={s.key}>
                  <TplOutlineHead level={level} code={s.code}>{tContent(s.name)}</TplOutlineHead>
                  {s.tpl_control_point.map((cp) => {
                    const point = pointOf(cp)
                    const mine = own(point)
                    const no = numbers.get(cp.id) ?? ''
                    return (
                      <TplOutlinePoint
                        key={cp.key}
                        level={level}
                        no={no}
                        testId="tpl-units-row"
                        lead={
                          ticks ? (
                            <Checkbox
                              aria-label={t('units.bulk.checkPoint', { no })}
                              checked={ticked.has(cp.key)}
                              onChange={(e) => tick([cp.key], e.target.checked)}
                              style={{ marginTop: 1 }}
                              data-testid="tpl-units-check"
                            />
                          ) : undefined
                        }
                      >
                        <span style={TPL_POINT_TEXT}>{tContent(cp.text)}</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }} data-testid="tpl-units-own">
                          {(mine ?? point.unitIds).map((id) => (
                            <PhoneChip key={id} tone={mine ? 'purple' : undefined}>{nameOf(id)}</PhoneChip>
                          ))}
                          {!mine && !whole && <span style={PHONE_SUB}>{t('units.same')}</span>}
                          {editable && (
                            <button
                              type="button"
                              style={POINT_LINK}
                              onClick={() => setEditing({ point, no, text: tContent(cp.text), ids: [...(mine ?? point.unitIds)] })}
                              aria-label={`${no} ${t('units.change')}`}
                              data-testid="tpl-units-change"
                            >
                              {t('units.change')}
                            </button>
                          )}
                          {editable && mine && (
                            <button type="button" style={POINT_LINK} disabled={writes.plantUnits.isPending} onClick={() => void write(point, [])} data-testid="tpl-units-restore">
                              {t('units.restore')}
                            </button>
                          )}
                        </div>
                      </TplOutlinePoint>
                    )
                  })}
                </Fragment>
              ))}
            </PhoneCard>
          )
        })}
      </div>
      <div style={{ ...PHONE_SUB, textAlign: 'center' }}>{t('units.notYearly')}</div>
      {ticks && pickedKeys.length > 0 && (
        <PhoneFoot note={<span data-testid="tpl-units-picked">{t('units.bulk.picked', { count: pickedKeys.length })}</span>} testId="tpl-units-bulk-foot">
          <Button type="primary" style={{ ...PHONE_BUTTON, flex: 1, minWidth: 0 }} onClick={() => setBulkOpen(true)} data-testid="tpl-units-bulk-open">
            {t('phone.units.bulkOpen')}
          </Button>
          <Button style={PHONE_BUTTON} onClick={() => setTicked(new Set())} data-testid="tpl-units-bulk-clear">
            {t('units.bulk.clear')}
          </Button>
        </PhoneFoot>
      )}
      <PhoneSheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? t('phone.units.pointTitle', { no: editing.no }) : ''}
        closeLabel={t('phone.close')}
        testId="tpl-units-point-sheet"
        footer={
          editing && (
            <Button
              type="primary"
              block
              style={PHONE_BUTTON}
              disabled={editing.ids.length === 0}
              loading={writes.plantUnits.isPending}
              onClick={() => void write(editing.point, editing.ids)}
              data-testid="tpl-units-apply"
            >
              {t('units.apply', { plant: who })}
            </Button>
          )
        }
      >
        {editing && (
          <>
            <div style={{ ...TPL_POINT_TEXT, flex: 'none', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{editing.text}</div>
            <div style={PHONE_LABEL}>{t('units.ofPlant', { plant: who })}</div>
            <div role="group" aria-label={t('units.ofPlant', { plant: who })} style={TPL_OPTIONS} data-testid="tpl-units-pick">
              {sheetOptions.map((o) => (
                <TplOption
                  key={o.value}
                  multi
                  on={editing.ids.includes(o.value)}
                  onPick={() => toggle(o.value)}
                  title={o.label}
                  trail={editing.point.unitIds.includes(o.value) ? <PhoneChip>{t(whole ? 'phone.units.wholeUnit' : 'units.default')}</PhoneChip> : undefined}
                  testId="tpl-units-option"
                />
              ))}
            </div>
          </>
        )}
      </PhoneSheet>
      <PhoneSheet
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title={t('units.bulk.picked', { count: pickedKeys.length })}
        closeLabel={t('phone.close')}
        testId="tpl-units-bulk-sheet"
        footer={
          <Button type="primary" block style={PHONE_BUTTON} disabled={pickedKeys.length === 0 || !bulk} loading={writes.plantUnitsMany.isPending} onClick={() => void applyBulk()} data-testid="tpl-units-bulk-apply">
            {t('units.bulk.apply')}
          </Button>
        }
      >
        <div style={PHONE_LABEL}>{t('units.bulk.pick')}</div>
        <div role="radiogroup" aria-label={t('units.bulk.pick')} style={TPL_OPTIONS} data-testid="tpl-units-bulk-pick">
          {elementUnitOptions(units, tContent).map((o) => (
            <TplOption key={o.value} on={bulk === o.value} onPick={() => setBulk(o.value)} title={o.label} testId="tpl-units-option" />
          ))}
        </div>
      </PhoneSheet>
    </>
  )
}
