import { ExclamationCircleFilled, InfoCircleOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { plantCodeName, shownPlantCode } from '../../domain/plantChoice'
import { Alert, App, Button, Checkbox, Drawer, Flex, Popover, Segmented, Select, Spin } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { AssessingUnit } from '../../api/assessingUnits'
import type { Plant } from '../../api/plants'
import type { Category, PlantElementUnitRow, PlantPerPointRow, PlantUnitRow, SectionRow, SelectionRow, TemplateRow } from '../../api/templateVersions'
import { formUnitIds } from '../../domain/blankForm'
import { errorText } from '../../domain/errors'
import { outline, pointNumbers, sectionLabel } from '../../domain/outline'
import { elementUnitOptions, noUnitId, pickUnits } from '../../domain/reservedUnits'
import {
  effectiveVersion, latestVersion, plantElementUnitIndex, plantsChoosing, plantUnitIndex, sameUnits, tplErrorMessage, type UnitPoint,
} from '../../domain/templateVersions'
import { useAssessingUnits } from '../../hooks/useAssessingUnits'
import { usePlantElementUnits, usePlantPerPoint, usePlantUnits, useTemplateVersionWrites, useVersionContent } from '../../hooks/useTemplateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { textSize } from '../../theme'
import { AssessingUnitList } from '../AssessingUnitList'
import { LevelMark, SMALL, StatusBar, StatusTag, TPL_VARS } from './shared'

interface Props {
  year: number
  plants: Plant[]
  categories: Category[]
  templates: TemplateRow[]
  selection: SelectionRow[]
  /** Whether to offer this plant's units for changing; for showing only, the database decides (tpl_can_select). */
  canSelect: (plantId: string) => boolean
}

type View = 'one' | 'all'
/** The four sentences behind 「完整說明」 (使用者 2026-12-02): what follows the version and what follows the plant. */
const RULES = ['questions', 'units', 'noVersion', 'launch'] as const

/**
 * 自評單位 (Q160 (3)(4)): the questions stay on the 範本版本, the 自評單位 are each plant's own. A 控制作業 template's
 * 控制要點 with their 預設單位, and beside them one plant's own units where it differs (to change, or to put back), or
 * every plant that uses the template side by side with only the differing cells written out. A template of the other
 * four 組成要素 has one unit for the whole of it, so it lists its plants instead, each with its own unit where it
 * differs (Q160 (7)); a plant can switch such a template to 逐題指定 and then sets its 控制要點 one by one, or several
 * ticked ones at once (Q170). Changing a plant's units takes effect at once and makes no new version. The group's 自評單位清單
 * itself (adding, renaming, deleting a unit) opens beside it in a drawer, the list 題庫管理 had as its own page (使用者 2026-12-03).
 */
export function UnitsTab({ year, plants, categories, templates, selection, canSelect }: Props) {
  const { t } = useTranslation('tplmgmt')
  // 自評單位清單's own wording (the common namespace: it was 題庫管理's page before Q165).
  const { t: tc } = useTranslation()
  const [listOpen, setListOpen] = useState(false)
  const [templateParam, setTemplate] = useUrlParam('template')
  const [plantParam, setPlant] = useUrlParam('plant')
  const [viewParam, setView] = useUrlParam('view')
  const view: View = viewParam === 'all' ? 'all' : 'one'
  const categoryOf = new Map(categories.map((c) => [c.id, c]))
  // Every template, in 範本版本庫's order (使用者 2026-12-02): by 評估類別, then by 編號 as the templates come.
  const positionOf = (tpl: TemplateRow) => categoryOf.get(tpl.category_id)?.position ?? 0
  const ordered = [...templates].sort((a, b) => positionOf(a) - positionOf(b))
  const tpl = ordered.find((x) => x.id === templateParam) ?? ordered[0]
  // 控制作業 has units on each 控制要點; the other four 組成要素 have one for the whole template (Q158 (6)).
  const perPoint = tpl ? categoryOf.get(tpl.category_id)?.component === 'control_activities' : false
  // What a launch would use, else the newest: a template that was never approved still shows its one version.
  const version = tpl ? effectiveVersion(tpl) ?? latestVersion(tpl) : undefined
  // A 要素類 template reads the 控制要點 and the plants' own units too, for the plants on 逐題指定 (Q170).
  const content = useVersionContent(version?.id)
  const stored = usePlantUnits(tpl?.id)
  const elementStored = usePlantElementUnits(tpl && !perPoint ? tpl.id : undefined)
  const perPointStored = usePlantPerPoint(tpl && !perPoint ? tpl.id : undefined)
  const units = useAssessingUnits()
  const using = tpl ? plantsChoosing(tpl.id, selection, plants) : []
  const plant = using.find((p) => p.id === plantParam) ?? using[0]

  if (!tpl || !version) return <p className="tpl-units-empty">{t('units.noTemplates')}</p>

  const at = plantUnitIndex(stored.data ?? [])
  const sections = content.data ?? []
  const points = sections.flatMap((s) => s.tpl_control_point.map(toPoint))
  const ownCount = (plantId: string) => points.filter((p) => at(plantId, p)).length
  const total = using.reduce((n, p) => n + ownCount(p.id), 0)
  const elementAt = plantElementUnitIndex(elementStored.data ?? [], version.element_unit_id)
  const ready = units.data && content.data && stored.data && (perPoint || (elementStored.data && perPointStored.data))
  // The plants are the next launch's; what is changed here is not yearly (使用者 2026-12-02).
  const notYearly = <span className="tpl-sb-note">{t('units.notYearly')}</span>
  const failed = (perPoint ? [content, stored, units] : [content, stored, elementStored, perPointStored, units]).find((q) => q.isError)

  return (
    <div className="tpl-pane">
      {/*
        One line on top (使用者 2026-12-03, option 己): what a first visitor needs before daring to change a unit, that
        nothing here touches the template. As high as the rows below it; the four sentences open from 「完整說明」.
        The list's button ends the line (the user's own layout, 2026-12-03): it is the group's list, not this template's.
      */}
      <Flex gap={12} align="stretch" wrap>
        <div className="tpl-note-line" style={{ ...SMALL, flex: 1, minWidth: 280 }} data-testid="tpl-units-note">
          <b className="tpl-note-lead">
            <InfoCircleOutlined /> {t('units.note.lead')}
          </b>
          <span>{t('units.note.text')}</span>
          <Popover
            trigger="click"
            placement="bottomRight"
            content={
              // Outside the card, so the tab's colours come along.
              <div className="tpl-rules" style={TPL_VARS} data-testid="tpl-units-rules">
                {RULES.map((k) => (
                  <div key={k}>
                    <div className="tpl-rule-title">{t(`units.rules.${k}.title`)}</div>
                    <div style={SMALL}>{t(`units.rules.${k}.text`)}</div>
                  </div>
                ))}
              </div>
            }
          >
            <Button type="link" size="small" className="tpl-note-more" style={SMALL} data-testid="tpl-units-more">
              {t('units.note.more')}
            </Button>
          </Popover>
        </div>
        <Button type="primary" icon={<UnorderedListOutlined />} onClick={() => setListOpen(true)} data-testid="tpl-units-list">
          {tc('templates.units.title')}
        </Button>
      </Flex>
      {/* The template and the version its 預設單位 come from; a 要素類 template says here that it has one unit for the whole of it. */}
      <Flex align="center" gap={14} wrap>
        <Select<string>
          aria-label={t('units.template')}
          value={tpl.id}
          onChange={(id) => setTemplate(id)}
          showSearch
          optionFilterProp="label"
          style={{ minWidth: 320 }}
          data-testid="tpl-units-template"
          options={ordered.map((x) => ({ value: x.id, label: `${x.code}　${x.name}` }))}
        />
        <Flex align="center" gap={8} style={SMALL}>
          <Link to={`/admin/template-mgmt/${tpl.id}?no=${version.no}`}>{t(perPoint ? 'units.versionShown' : 'units.versionShownElement', { no: version.no })}</Link>
          <StatusTag status={version.status} />
        </Flex>
        {!perPoint && <span className="tpl-usame" style={SMALL} data-testid="tpl-units-whole">{t('units.wholeTemplate')}</span>}
      </Flex>
      {/* How the plants are shown, and whose plants they are; the plants themselves follow on the next row. */}
      {perPoint && (
        <Flex align="center" gap={14} wrap>
          <Segmented<View>
            value={view}
            onChange={(v) => setView(v === 'one' ? null : v)}
            options={[{ value: 'one', label: t('units.viewOne') }, { value: 'all', label: t('units.viewAll') }]}
            data-testid="tpl-units-view"
          />
          {using.length > 0 && (
            <span className="tpl-usame" style={SMALL}>
              {/* The plants are the next launch's, not this year's: a small mark so the year gets read (使用者 2026-12-03). */}
              <ExclamationCircleFilled className="tpl-year-mark" aria-hidden /> {t('detail.plantsOfYear', { year })}
            </span>
          )}
        </Flex>
      )}
      <Drawer title={tc('templates.units.title')} open={listOpen} onClose={() => setListOpen(false)} size={520} destroyOnHidden>
        <p className="tpl-usame" style={{ ...SMALL, marginTop: 0 }}>{tc('templates.units.hint')}</p>
        <AssessingUnitList />
      </Drawer>
      {using.length === 0 ? (
        <p className="tpl-units-empty" data-testid="tpl-units-noplants">{t('units.noPlants', { year })}</p>
      ) : failed ? (
        <Alert type="warning" showIcon title={errorText(failed.error)} />
      ) : !ready ? (
        <Spin style={{ margin: 40 }} />
      ) : !perPoint ? (
        <ElementTemplate
          key={tpl.id}
          templateId={tpl.id}
          year={year}
          plants={using}
          units={units.data!}
          sections={sections}
          stored={stored.data!}
          elementStored={elementStored.data!}
          perPointStored={perPointStored.data!}
          defaultUnitId={version.element_unit_id}
          own={elementAt}
          shownPlantId={plantParam}
          onShow={setPlant}
          canSelect={canSelect}
          notYearly={notYearly}
        />
      ) : (
        <>
          {view === 'one' && (
            <div className="tpl-pills" role="group" aria-label={t('selection.plant')}>
              {using.map((p) => {
                const n = ownCount(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={n > 0 ? 'tpl-pill tpl-plant-pill tpl-has-own' : 'tpl-pill tpl-plant-pill'}
                    aria-pressed={p.id === plant!.id}
                    title={n > 0 ? t('units.ownTitle', { plant: plantCodeName(p.factory_code, p.name), n }) : plantCodeName(p.factory_code, p.name)}
                    onClick={() => setPlant(p.id)}
                    data-testid={`tpl-units-plant-${p.factory_code}`}
                  >
                    {p.factory_code}
                    {/* 「4改動」 says what the number is without a legend, and the whole button is tinted so the plants that differ stand out (使用者 2026-12-02, option F1). */}
                    {n > 0 && <span className="tpl-own-num" style={SMALL}>{t('units.ownBadge', { n })}</span>}
                  </button>
                )
              })}
            </div>
          )}
          <div className="tpl-scroll">
            {view === 'one' ? (
              <OnePlant
                key={`${tpl.id}|${plant!.id}`}
                templateId={tpl.id}
                plant={plant!}
                sections={sections}
                units={units.data!}
                own={(p) => at(plant!.id, p)}
                editable={canSelect(plant!.id)}
              />
            ) : (
              <AllPlants sections={sections} plants={using} units={units.data!} own={at} />
            )}
          </div>
          <StatusBar
            left={<>{t(view === 'one' ? 'units.legendOne' : 'units.legendAll')}{notYearly}</>}
            right={view === 'one' ? t('units.countOne', { plant: plant!.factory_code, own: ownCount(plant!.id), total: points.length }) : t('units.countAll', { count: total })}
            rightTestId="tpl-units-count"
          />
        </>
      )}
    </div>
  )
}

/** The small 「改」 and 「恢復預設」 beside a plant's units. */
const LINK_BUTTON = { padding: '0 4px', fontSize: textSize(12) } as const

const toPoint = (p: SectionRow['tpl_control_point'][number]): UnitPoint => ({ key: p.key, unitIds: p.tpl_control_point_unit.map((u) => u.assessing_unit_id) })

function Chips({ ids, units, own }: { ids: readonly string[]; units: AssessingUnit[]; own?: boolean }) {
  return (
    <>
      {ids.map((id) => (
        <span key={id} className={own ? 'tpl-uchip tpl-own' : 'tpl-uchip'} style={SMALL}>
          {units.find((u) => u.id === id)?.name ?? '—'}
        </span>
      ))}
    </>
  )
}

/**
 * A 章節's heading row; an upper 章節 without 控制要點 of its own reads as a heading above the ones under it. `check`
 * is the first cell of a table whose rows are ticked (the 章節's own tick, or nothing), outside `span`.
 */
function SectionHead({ section, level, span, check }: { section: SectionRow; level: number; span: number; check?: ReactNode }) {
  return (
    <tr className={level === 1 ? 'tpl-usec' : 'tpl-usec tpl-usec-sub'}>
      {check !== undefined && <td className="tpl-ucheck">{check}</td>}
      <td colSpan={span} style={{ paddingLeft: 12 + (level - 1) * 16 }}>
        <LevelMark level={level} />
        {sectionLabel(section)}
      </td>
    </tr>
  )
}

/** The 層級 each 章節 is shown at, by key: outline's, as 範本明細 and the numbering below read them. */
const shownLevelsOf = (sections: SectionRow[]) => new Map(outline(sections).flatMap((card) => card.parts.map((p) => [p.section.key, p.level] as const)))

/** The # of every 控制要點 by id, as 範本明細 and the 自評表 number them: the paper's 題號, else its place in the card. */
const pointNumbersOf = (sections: SectionRow[]) => new Map(outline(sections).flatMap((card) => [...pointNumbers(card, (s) => s.tpl_control_point)]))

interface OneProps {
  templateId: string
  plant: Plant
  sections: SectionRow[]
  units: AssessingUnit[]
  own: (point: UnitPoint) => string[] | undefined
  editable: boolean
  /**
   * A 要素類 template on 逐題指定 (Q170): the one unit every 控制要點 starts from. There is no 預設單位 column then, and
   * a 控制要點 that follows it shows the unit itself instead of 「同預設」.
   */
  whole?: readonly string[]
  /** The ticked 控制要點 (by key) and how to tick them, for a table that sets several at once; none: no tick column. */
  picked?: ReadonlySet<string>
  onPick?: (keys: string[], on: boolean) => void
}

function OnePlant({ templateId, plant, sections, units, own, editable, whole, picked, onPick }: OneProps) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  // One 控制要點 is being changed at a time: its key and the units picked so far.
  const [editing, setEditing] = useState<{ key: string; ids: string[] } | null>(null)
  const numbers = pointNumbersOf(sections)
  const levels = shownLevelsOf(sections)
  const pointOf = (cp: SectionRow['tpl_control_point'][number]): UnitPoint => (whole ? { key: cp.key, unitIds: whole } : toPoint(cp))
  const ticks = picked && onPick && editable
  const allKeys = sections.flatMap((s) => s.tpl_control_point.map((cp) => cp.key))
  const pickedOf = (keys: string[]) => keys.filter((k) => picked?.has(k)).length
  const columns = 3 + (whole ? 0 : 1)

  const write = async (point: UnitPoint, unitIds: string[]) => {
    // None, or the same set as the 預設單位, is no difference: the database keeps nothing and the plant follows the default.
    const restored = unitIds.length === 0 || sameUnits(unitIds, point.unitIds)
    try {
      await writes.plantUnits.run({ plantId: plant.id, templateId, pointKey: point.key, unitIds })
      void message.success(t(restored ? 'units.restored' : 'units.saved', { plant: plant.factory_code }))
      setEditing(null)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  return (
    <table className="tpl-table tpl-utable" data-testid="tpl-units-one">
      <thead>
        <tr>
          {ticks && (
            <th className="tpl-ucheck">
              <Checkbox
                aria-label={t('units.bulk.checkAll')}
                checked={allKeys.length > 0 && pickedOf(allKeys) === allKeys.length}
                indeterminate={pickedOf(allKeys) > 0 && pickedOf(allKeys) < allKeys.length}
                onChange={(e) => onPick(allKeys, e.target.checked)}
                data-testid="tpl-units-check-all"
              />
            </th>
          )}
          {/* A 要素類 template's 題號 are long (「1.1.1-1」). */}
          <th style={{ width: whole ? 84 : 44 }}>#</th>
          <th>{t('units.point')}</th>
          {!whole && <th style={{ width: 220 }}>{t('units.default')}</th>}
          <th style={{ width: 340 }}>{t('units.ofPlant', { plant: plant.factory_code })}</th>
        </tr>
      </thead>
      <tbody>
        {sections.map((s) => {
          const keys = s.tpl_control_point.map((cp) => cp.key)
          return [
          <SectionHead
            key={s.key}
            section={s}
            level={levels.get(s.key)!}
            span={columns}
            check={
              !ticks ? undefined : keys.length === 0 ? null : (
                <Checkbox
                  aria-label={t('units.bulk.checkSection')}
                  checked={pickedOf(keys) === keys.length}
                  indeterminate={pickedOf(keys) > 0 && pickedOf(keys) < keys.length}
                  onChange={(e) => onPick(keys, e.target.checked)}
                  data-testid="tpl-units-check-section"
                />
              )
            }
          />,
          ...s.tpl_control_point.map((cp) => {
            const point = pointOf(cp)
            const mine = own(point)
            const isEditing = editing?.key === cp.key
            return (
              <tr key={cp.key} className={ticks && picked.has(cp.key) ? 'tpl-upicked' : undefined} data-testid="tpl-units-row">
                {ticks && (
                  <td className="tpl-ucheck">
                    <Checkbox
                      aria-label={t('units.bulk.checkPoint', { no: numbers.get(cp.id) })}
                      checked={picked.has(cp.key)}
                      onChange={(e) => onPick([cp.key], e.target.checked)}
                      data-testid="tpl-units-check"
                    />
                  </td>
                )}
                <td className="tpl-num-cell tpl-uno">{numbers.get(cp.id)}</td>
                <td className="tpl-utext">{cp.text}</td>
                {!whole && <td><Chips ids={point.unitIds} units={units} /></td>}
                <td data-testid="tpl-units-own">
                  {isEditing ? (
                    <Flex vertical gap={6}>
                      <Select<string[]>
                        mode="multiple"
                        autoFocus
                        defaultOpen
                        size="small"
                        aria-label={t('units.ofPlant', { plant: plant.factory_code })}
                        value={editing.ids}
                        // 無自評單位 stands alone (Q166): picking it, or another unit beside it, keeps only the newer.
                        onChange={(ids) => setEditing({ key: cp.key, ids: pickUnits(editing.ids, ids, noUnitId(units)) })}
                        optionFilterProp="label"
                        style={{ width: '100%' }}
                        // A 要素類 template cannot take 無自評單位 (Q166), 逐題指定 or not.
                        options={whole ? elementUnitOptions(units) : units.map((u) => ({ value: u.id, label: u.name }))}
                        data-testid="tpl-units-pick"
                      />
                      <Flex gap={8}>
                        <Button
                          type="primary"
                          size="small"
                          disabled={editing.ids.length === 0}
                          loading={writes.plantUnits.isPending}
                          onClick={() => void write(point, editing.ids)}
                          data-testid="tpl-units-apply"
                        >
                          {t('units.apply', { plant: plant.factory_code })}
                        </Button>
                        <Button size="small" onClick={() => setEditing(null)}>{t('units.cancel')}</Button>
                      </Flex>
                    </Flex>
                  ) : (
                    <Flex align="center" gap={4} wrap>
                      {mine ? <Chips ids={mine} units={units} own /> : whole ? <Chips ids={whole} units={units} /> : <span className="tpl-usame" style={SMALL}>{t('units.same')}</span>}
                      {editable && (
                        <>
                          <Button
                            type="link"
                            size="small"
                            style={LINK_BUTTON}
                            onClick={() => setEditing({ key: cp.key, ids: [...(mine ?? point.unitIds)] })}
                            data-testid="tpl-units-change"
                          >
                            {t('units.change')}
                          </Button>
                          {mine && (
                            <Button
                              type="link"
                              size="small"
                              style={LINK_BUTTON}
                              onClick={() => void write(point, [])}
                              data-testid="tpl-units-restore"
                            >
                              {t('units.restore')}
                            </Button>
                          )}
                        </>
                      )}
                    </Flex>
                  )}
                </td>
              </tr>
            )
          }),
          ]
        })}
      </tbody>
    </table>
  )
}

interface AllProps {
  sections: SectionRow[]
  plants: Plant[]
  units: AssessingUnit[]
  own: (plantId: string, point: UnitPoint) => string[] | undefined
}

/** Every plant that uses the template, side by side: only the cells that differ from the 預設單位 are written out. */
function AllPlants({ sections, plants, units, own }: AllProps) {
  const { t } = useTranslation('tplmgmt')
  const name = (id: string) => units.find((u) => u.id === id)?.name ?? '—'
  // 「單位」 is on every name; without it a column stays narrow.
  const short = (ids: readonly string[]) => ids.map((id) => name(id).replace(/單位$/, '')).join('、')
  const numbers = pointNumbersOf(sections)
  const levels = shownLevelsOf(sections)
  return (
    <table className="tpl-table tpl-utable" data-testid="tpl-units-all">
      <thead>
        <tr>
          <th style={{ width: 44 }}>#</th>
          <th style={{ minWidth: 360 }}>{t('units.point')}</th>
          <th style={{ minWidth: 120 }}>{t('units.default')}</th>
          {plants.map((p) => (
            <th key={p.id} className="tpl-ucol" title={p.name}>{p.factory_code}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sections.map((s) => [
          <SectionHead key={s.key} section={s} level={levels.get(s.key)!} span={3 + plants.length} />,
          ...s.tpl_control_point.map((cp) => {
            const point = toPoint(cp)
            return (
              <tr key={cp.key}>
                <td className="tpl-num-cell tpl-uno">{numbers.get(cp.id)}</td>
                <td className="tpl-utext">{cp.text}</td>
                <td><Chips ids={point.unitIds} units={units} /></td>
                {plants.map((p) => {
                  const mine = own(p.id, point)
                  return (
                    <td
                      key={p.id}
                      className={mine ? 'tpl-ucol tpl-udiff' : 'tpl-ucol'}
                      title={`${p.factory_code}：${mine ? mine.map(name).join('、') : t('units.same')}`}
                    >
                      {mine ? <span className="tpl-uchip tpl-own" style={SMALL}>{short(mine)}</span> : <span className="tpl-udot" aria-hidden>·</span>}
                    </td>
                  )
                })}
              </tr>
            )
          }),
        ])}
      </tbody>
    </table>
  )
}

interface ElementProps {
  templateId: string
  year: number
  plants: Plant[]
  units: AssessingUnit[]
  /** The version's one unit for the whole template; null while it has none yet. */
  defaultUnitId: string | null
  own: (plantId: string) => string | undefined
  canSelect: (plantId: string) => boolean
  /** The plants on 逐題指定 (Q170), what each uses per unit, and the one whose 控制要點 are listed below. */
  perPointPlants: ReadonlySet<string>
  unitCounts: (plantId: string) => { unitId: string; count: number }[]
  /** How many 控制要點 the plant set its own way: what going back to one unit would drop. */
  ownPoints: (plantId: string) => number
  shown: Plant | undefined
  onShow: (plantId: string) => void
}

type Mode = 'whole' | 'point'

interface ElementTemplateProps extends Pick<ElementProps, 'templateId' | 'year' | 'plants' | 'units' | 'defaultUnitId' | 'own' | 'canSelect'> {
  sections: SectionRow[]
  /** Every plant's own units of this template's 控制要點: they count for the plants on 逐題指定. */
  stored: PlantUnitRow[]
  /** Each plant's own unit for the whole template, and the plants on 逐題指定, as stored. */
  elementStored: PlantElementUnitRow[]
  perPointStored: PlantPerPointRow[]
  /** The plant the address names; of the ones on 逐題指定, it or else the first has its 控制要點 listed. */
  shownPlantId: string | null
  onShow: (plantId: string) => void
  notYearly: ReactNode
}

/**
 * A 要素類 template (Q160 (7), Q170): its plants with the one unit each uses, and under them the 控制要點 of one plant
 * that went 逐題指定, to set one by one or several ticked ones at once.
 */
function ElementTemplate({ sections, stored, elementStored, perPointStored, shownPlantId, onShow, notYearly, ...shared }: ElementTemplateProps) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const { templateId, plants, units, defaultUnitId, own, canSelect } = shared
  // The ticks belong to the plant they were made for: another plant's list starts with none.
  const [ticked, setTicked] = useState<{ plantId: string; keys: ReadonlySet<string> } | null>(null)
  const [bulk, setBulk] = useState<string | undefined>()
  const perPointPlants = new Set(perPointStored.map((r) => r.plant_id))
  const onPoint = plants.filter((p) => perPointPlants.has(p.id))
  const shown = onPoint.find((p) => p.id === shownPlantId) ?? onPoint[0]
  const at = plantUnitIndex(stored)
  const keys = sections.flatMap((s) => s.tpl_control_point.map((cp) => cp.key))
  const wholeOf = (plantId: string): string[] => {
    const unit = own(plantId) ?? defaultUnitId
    return unit ? [unit] : []
  }
  /** What each 控制要點 of a plant is answered by, by the rule the launch freezes (formUnitIds, as tpl_form_units). */
  const unitsOf = (plantId: string) => [
    ...formUnitIds({
      content: sections, perPoint: false, elementUnitId: defaultUnitId, plantId, plantUnits: stored, plantElementUnits: elementStored, plantPerPoint: perPointStored,
    }).values(),
  ]
  const unitCounts = (plantId: string) => {
    const counts = new Map<string, number>()
    // The unit for the whole template first, then the others as the 控制要點 come.
    for (const id of wholeOf(plantId)) counts.set(id, 0)
    for (const ids of unitsOf(plantId)) for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    return [...counts].filter(([, count]) => count > 0).map(([unitId, count]) => ({ unitId, count }))
  }
  const ownPoints = (plantId: string) => {
    const whole = wholeOf(plantId)
    return unitsOf(plantId).filter((ids) => !sameUnits(ids, whole)).length
  }
  const picked: ReadonlySet<string> = shown && ticked?.plantId === shown.id ? ticked.keys : new Set()
  const pick = (toggled: string[], on: boolean) => {
    if (!shown) return
    const next = new Set(picked)
    for (const k of toggled) if (on) next.add(k); else next.delete(k)
    setTicked({ plantId: shown.id, keys: next })
  }
  // Only the 控制要點 this version has: a tick is not kept for one that is gone.
  const pickedKeys = keys.filter((k) => picked.has(k))

  const applyBulk = async () => {
    if (!shown) return
    try {
      await writes.plantUnitsMany.run({ plantId: shown.id, templateId, pointKeys: pickedKeys, unitIds: bulk ? [bulk] : [] })
      void message.success(t('units.bulk.saved', { plant: shown.factory_code, count: pickedKeys.length }))
      setTicked(null)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  const used = shown ? unitCounts(shown.id).map((c) => c.unitId) : []
  const name = (id: string) => units.find((u) => u.id === id)?.name ?? '—'
  const editable = shown ? canSelect(shown.id) : false
  const special = plants.filter((p) => own(p.id) || perPointPlants.has(p.id)).length

  return (
    <>
      {/* With a plant's 控制要點 listed below, the plants keep to their own height and the 控制要點 take the room. */}
      <div className={shown ? 'tpl-scroll tpl-scroll-fit' : 'tpl-scroll'}>
        <ElementPlants {...shared} perPointPlants={perPointPlants} unitCounts={unitCounts} ownPoints={ownPoints} shown={shown} onShow={onShow} />
      </div>
      {shown && (
        <>
          {editable && (
            <Flex align="center" gap={12} wrap style={SMALL} data-testid="tpl-units-bulk">
              <b className="tpl-note-lead">{t('units.bulk.lead', { plant: shown.factory_code })}</b>
              <span>{t('units.bulk.hint')}</span>
              <span className="tpl-usame" data-testid="tpl-units-picked">
                {pickedKeys.length > 0 ? t('units.bulk.picked', { count: pickedKeys.length }) : t('units.bulk.none')}
              </span>
              {/* One unit for the ticked ones; a 控制要點 that needs several is set on its own row. No 無自評單位 on 要素類 (Q166). */}
              <Select<string>
                showSearch
                aria-label={t('units.bulk.pick')}
                placeholder={t('units.bulk.pick')}
                value={bulk}
                onChange={setBulk}
                optionFilterProp="label"
                style={{ minWidth: 240 }}
                options={elementUnitOptions(units)}
                data-testid="tpl-units-bulk-pick"
              />
              <Button
                type="primary"
                disabled={pickedKeys.length === 0 || !bulk}
                loading={writes.plantUnitsMany.isPending}
                onClick={() => void applyBulk()}
                data-testid="tpl-units-bulk-apply"
              >
                {t('units.bulk.apply')}
              </Button>
              <Button type="link" style={{ padding: 0 }} disabled={pickedKeys.length === 0} onClick={() => setTicked(null)} data-testid="tpl-units-bulk-clear">
                {t('units.bulk.clear')}
              </Button>
            </Flex>
          )}
          <div className="tpl-route-hint" style={SMALL} data-testid="tpl-units-route-hint">
            <b>
              <ExclamationCircleFilled aria-hidden /> {t('units.routeHint.lead')}
            </b>
            <span>{t('units.routeHint.text', { plant: shown.factory_code, count: used.length, names: used.map(name).join('、') })}</span>
          </div>
          <div className="tpl-scroll">
            <OnePlant
              key={shown.id}
              templateId={templateId}
              plant={shown}
              sections={sections}
              units={units}
              own={(p) => at(shown.id, p)}
              editable={editable}
              whole={wholeOf(shown.id)}
              picked={picked}
              onPick={pick}
            />
          </div>
        </>
      )}
      <StatusBar
        left={<>{t(shown ? 'units.legendElementPoints' : 'units.legendElement')}{notYearly}</>}
        right={
          shown
            ? t('units.countElementPoints', { plant: shown.factory_code, own: ownPoints(shown.id), total: keys.length })
            : t('units.countElement', { own: special, total: plants.length })
        }
        rightTestId="tpl-units-count"
      />
    </>
  )
}

/**
 * A 要素類 template's plants: the one unit each uses for the whole template where it differs, and whether it sets its
 * 控制要點 one by one instead (Q170).
 */
function ElementPlants({ templateId, year, plants, units, defaultUnitId, own, canSelect, perPointPlants, unitCounts, ownPoints, shown, onShow }: ElementProps) {
  const { t } = useTranslation('tplmgmt')
  const { message, modal } = App.useApp()
  const writes = useTemplateVersionWrites()
  // One plant is being changed at a time: its id and the unit picked so far.
  const [editing, setEditing] = useState<{ plantId: string; unitId: string | null } | null>(null)

  const setMode = async (plant: Plant, mode: Mode) => {
    try {
      await writes.plantPerPoint.run({ plantId: plant.id, templateId, on: mode === 'point' })
      void message.success(t(mode === 'point' ? 'units.toPoint' : 'units.toWhole', { plant: plant.factory_code }))
      setEditing(null)
      if (mode === 'point') onShow(plant.id)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  const changeMode = (plant: Plant, mode: Mode) => {
    const dropped = mode === 'whole' ? ownPoints(plant.id) : 0
    if (dropped === 0) return void setMode(plant, mode)
    // Going back drops what the plant set per 控制要點: say how much before doing it.
    const unit = units.find((u) => u.id === (own(plant.id) ?? defaultUnitId))?.name
    modal.confirm({
      title: t('units.confirmWhole.title'),
      content: t(unit ? 'units.confirmWhole.text' : 'units.confirmWhole.textNoUnit', { plant: plant.factory_code, count: dropped, unit }),
      okText: t('units.confirmWhole.ok'),
      cancelText: t('units.cancel'),
      onOk: () => setMode(plant, mode),
    })
  }

  const write = async (plant: Plant, unitId: string | null) => {
    // None, or the 預設單位 itself, is no difference: the database keeps nothing and the plant follows the default.
    const restored = unitId === null || unitId === defaultUnitId
    try {
      await writes.plantElementUnit.run({ plantId: plant.id, templateId, unitId })
      void message.success(t(restored ? 'units.restoredElement' : 'units.savedElement', { plant: plant.factory_code }))
      setEditing(null)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  return (
    <table className="tpl-table tpl-utable" data-testid="tpl-units-element">
      <thead>
        <tr>
          <th style={{ width: 260 }}>{t('detail.plantsOfYear', { year })}</th>
          <th style={{ width: 180 }}>{t('units.default')}</th>
          <th style={{ width: 270 }}>{t('units.mode')}</th>
          <th>{t('units.ofThePlant')}</th>
        </tr>
      </thead>
      <tbody>
        {plants.map((p) => {
          const mine = own(p.id)
          const isEditing = editing?.plantId === p.id
          const editable = canSelect(p.id)
          const onPoint = perPointPlants.has(p.id)
          return (
            <tr key={p.id} data-testid="tpl-units-plant-row">
              <td>
                {shownPlantCode(p.factory_code, p.name) && <><b>{p.factory_code}</b>{' '}</>}
                {p.name}
              </td>
              <td>{defaultUnitId ? <Chips ids={[defaultUnitId]} units={units} /> : <span className="tpl-usame" style={SMALL}>{t('detail.elementUnitNone')}</span>}</td>
              <td>
                <Segmented<Mode>
                  size="small"
                  aria-label={t('units.modeOf', { plant: p.factory_code })}
                  value={onPoint ? 'point' : 'whole'}
                  disabled={!editable || writes.plantPerPoint.isPending}
                  onChange={(mode) => changeMode(p, mode)}
                  options={[{ value: 'whole', label: t('units.modeWhole') }, { value: 'point', label: t('units.modePoint') }]}
                  data-testid={`tpl-units-mode-${p.factory_code}`}
                />
              </td>
              <td data-testid="tpl-units-own">
                {onPoint ? (
                  <Flex align="center" gap={4} wrap>
                    {unitCounts(p.id).map(({ unitId, count }) => (
                      <span key={unitId} className={unitId === (own(p.id) ?? defaultUnitId) ? 'tpl-uchip' : 'tpl-uchip tpl-own'} style={SMALL}>
                        {t('units.perPointCount', { unit: units.find((u) => u.id === unitId)?.name ?? '—', count })}
                      </span>
                    ))}
                    {shown?.id === p.id ? (
                      <span className="tpl-usame" style={SMALL}>{t('units.perPointBelow')}</span>
                    ) : (
                      <Button type="link" size="small" style={LINK_BUTTON} onClick={() => onShow(p.id)} data-testid="tpl-units-show">
                        {t('units.perPointShow')}
                      </Button>
                    )}
                  </Flex>
                ) : isEditing ? (
                  <Flex gap={8} align="center" wrap>
                    <Select<string>
                      autoFocus
                      defaultOpen
                      showSearch
                      size="small"
                      aria-label={t('units.ofPlant', { plant: p.factory_code })}
                      value={editing.unitId ?? undefined}
                      onChange={(unitId) => setEditing({ plantId: p.id, unitId })}
                      optionFilterProp="label"
                      style={{ minWidth: 200 }}
                      options={elementUnitOptions(units)}
                      data-testid="tpl-units-pick"
                    />
                    <Button
                      type="primary"
                      size="small"
                      disabled={!editing.unitId}
                      loading={writes.plantElementUnit.isPending}
                      onClick={() => void write(p, editing.unitId)}
                      data-testid="tpl-units-apply"
                    >
                      {t('units.apply', { plant: p.factory_code })}
                    </Button>
                    <Button size="small" onClick={() => setEditing(null)}>{t('units.cancel')}</Button>
                  </Flex>
                ) : (
                  <Flex align="center" gap={4} wrap>
                    {mine ? <Chips ids={[mine]} units={units} own /> : <span className="tpl-usame" style={SMALL}>{t('units.same')}</span>}
                    {editable && (
                      <>
                        <Button type="link" size="small" style={LINK_BUTTON} onClick={() => setEditing({ plantId: p.id, unitId: mine ?? defaultUnitId })} data-testid="tpl-units-change">
                          {t('units.change')}
                        </Button>
                        {mine && (
                          <Button type="link" size="small" style={LINK_BUTTON} onClick={() => void write(p, null)} data-testid="tpl-units-restore">
                            {t('units.restore')}
                          </Button>
                        )}
                      </>
                    )}
                  </Flex>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
