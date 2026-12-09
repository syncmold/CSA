import { ExclamationCircleFilled, InfoCircleOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Alert, App, Button, Drawer, Flex, Popover, Segmented, Select, Spin } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { AssessingUnit } from '../../api/assessingUnits'
import type { Plant } from '../../api/plants'
import type { Category, SectionRow, SelectionRow, TemplateRow } from '../../api/templateVersions'
import { errorText } from '../../domain/errors'
import { outline, pointNumbers, sectionLabel } from '../../domain/outline'
import { elementUnitOptions, noUnitId, pickUnits } from '../../domain/reservedUnits'
import {
  effectiveVersion, latestVersion, plantElementUnitIndex, plantsChoosing, plantUnitIndex, sameUnits, tplErrorMessage, type UnitPoint,
} from '../../domain/templateVersions'
import { useAssessingUnits } from '../../hooks/useAssessingUnits'
import { usePlantElementUnits, usePlantUnits, useTemplateVersionWrites, useVersionContent } from '../../hooks/useTemplateVersions'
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
 * differs (Q160 (7)). Changing a plant's units takes effect at once and makes no new version. The group's 自評單位清單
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
  const content = useVersionContent(perPoint ? version?.id : undefined)
  const stored = usePlantUnits(perPoint ? tpl?.id : undefined)
  const elementStored = usePlantElementUnits(tpl && !perPoint ? tpl.id : undefined)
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
  const elementOwn = using.filter((p) => elementAt(p.id)).length
  const ready = units.data && (perPoint ? content.data && stored.data : elementStored.data)
  // The plants are the next launch's; what is changed here is not yearly (使用者 2026-12-02).
  const notYearly = <span className="tpl-sb-note">{t('units.notYearly')}</span>
  const failed = (perPoint ? [content, stored, units] : [elementStored, units]).find((q) => q.isError)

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
        <>
          <div className="tpl-scroll">
            <ElementPlants
              key={tpl.id}
              templateId={tpl.id}
              year={year}
              plants={using}
              units={units.data!}
              defaultUnitId={version.element_unit_id}
              own={elementAt}
              canSelect={canSelect}
            />
          </div>
          <StatusBar left={<>{t('units.legendElement')}{notYearly}</>} right={t('units.countElement', { own: elementOwn, total: using.length })} rightTestId="tpl-units-count" />
        </>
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
                    title={n > 0 ? t('units.ownTitle', { plant: `${p.factory_code} ${p.name}`, n }) : `${p.factory_code} ${p.name}`}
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

/** A 章節's heading row; an upper 章節 without 控制要點 of its own reads as a heading above the ones under it. */
function SectionHead({ section, level, span }: { section: SectionRow; level: number; span: number }) {
  return (
    <tr className={level === 1 ? 'tpl-usec' : 'tpl-usec tpl-usec-sub'}>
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
}

function OnePlant({ templateId, plant, sections, units, own, editable }: OneProps) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  // One 控制要點 is being changed at a time: its key and the units picked so far.
  const [editing, setEditing] = useState<{ key: string; ids: string[] } | null>(null)
  const numbers = pointNumbersOf(sections)
  const levels = shownLevelsOf(sections)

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
          <th style={{ width: 44 }}>#</th>
          <th>{t('units.point')}</th>
          <th style={{ width: 220 }}>{t('units.default')}</th>
          <th style={{ width: 340 }}>{t('units.ofPlant', { plant: plant.factory_code })}</th>
        </tr>
      </thead>
      <tbody>
        {sections.map((s) => [
          <SectionHead key={s.key} section={s} level={levels.get(s.key)!} span={4} />,
          ...s.tpl_control_point.map((cp) => {
            const point = toPoint(cp)
            const mine = own(point)
            const isEditing = editing?.key === cp.key
            return (
              <tr key={cp.key} data-testid="tpl-units-row">
                <td className="tpl-num-cell tpl-uno">{numbers.get(cp.id)}</td>
                <td className="tpl-utext">{cp.text}</td>
                <td><Chips ids={point.unitIds} units={units} /></td>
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
                        options={units.map((u) => ({ value: u.id, label: u.name }))}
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
                      {mine ? <Chips ids={mine} units={units} own /> : <span className="tpl-usame" style={SMALL}>{t('units.same')}</span>}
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
        ])}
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
}

/** A 要素類 template: the plants that use it, each with the one unit it uses for the whole template where it differs. */
function ElementPlants({ templateId, year, plants, units, defaultUnitId, own, canSelect }: ElementProps) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  // One plant is being changed at a time: its id and the unit picked so far.
  const [editing, setEditing] = useState<{ plantId: string; unitId: string | null } | null>(null)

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
          <th style={{ width: 220 }}>{t('units.default')}</th>
          <th>{t('units.ofThePlant')}</th>
        </tr>
      </thead>
      <tbody>
        {plants.map((p) => {
          const mine = own(p.id)
          const isEditing = editing?.plantId === p.id
          const editable = canSelect(p.id)
          return (
            <tr key={p.id} data-testid="tpl-units-row">
              <td>
                <b>{p.factory_code}</b> {p.name}
              </td>
              <td>{defaultUnitId ? <Chips ids={[defaultUnitId]} units={units} /> : <span className="tpl-usame" style={SMALL}>{t('detail.elementUnitNone')}</span>}</td>
              <td data-testid="tpl-units-own">
                {isEditing ? (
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
