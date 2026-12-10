import { FilePdfOutlined } from '@ant-design/icons'
import { plantCodeName } from '../domain/plantChoice'
import { useIsMutating } from '@tanstack/react-query'
import { Alert, App, Button, Checkbox, Flex, Input, Modal, Radio, Select, Spin } from 'antd'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import type { AssessingUnit } from '../api/assessingUnits'
import type { Plant } from '../api/plants'
import type { Category, EventRow, SectionRow, TemplateRow, VersionRow } from '../api/templateVersions'
import { AppShell } from '../components/AppShell'
import { InkDot } from '../components/InkDot'
import { LastModifiedLine } from '../components/LastModified'
import { PageHeader } from '../components/PageHeader'
import { FIELD_LABEL, formatDate, formatTime, LevelMark, SMALL, StatusTag, TPL_VARS, UnitChip, useWho } from '../components/tplmgmt/shared'
import { actsAsAuditAdmin } from '../domain/access'
import { errorText } from '../domain/errors'
import { elementUnitOptions, noUnitId, pickUnits } from '../domain/reservedUnits'
import { afterPieces, beforePieces, textDiff, type Piece } from '../domain/textDiff'
import { headsSubsections, numberColumnWidth, outline, pointNumbers, sectionLabel } from '../domain/outline'
import {
  categoryLabel, defaultVersion, diffVersions, effectiveVersion, levelChoices, newPoint, newSection, nextVersionNo, openVersion, plantElementUnitIndex, plantsChoosing,
  plantUnitIndex, removeSection, setSectionLevel, standingRejection,
  STATUS_INK, toDraft, toSectionInput, tplErrorMessage, unitsPerPoint, type Draft, type DraftPoint, type DraftSection, type PointChange, type SectionChange,
  type VersionDiff,
} from '../domain/templateVersions'
import { useAssessingUnits } from '../hooks/useAssessingUnits'
import { useExportBlankForms, usePreloadPdfExport, type BlankFormRequest } from '../hooks/useExportPdf'
import { useMyAuditRole } from '../hooks/useMyAuditRole'
import { useNextLaunchYear } from '../hooks/useYearChoice'
import { usePlants } from '../hooks/usePlants'
import { useCategories, useEvents, usePlantElementUnits, usePlantPerPoint, usePlantUnits, useSelection, useTemplateRows, useTemplateVersionWrites, useVersionContent } from '../hooks/useTemplateVersions'
import { useUrlParam } from '../hooks/useUrlParam'
import { INK, palette, POINT_TEXT_STYLE, subheadingStyle, textSize } from '../theme'

/**
 * 範本明細 of 自評範本管理 (Q158 (1)(2)(7)): the template's versions as cards, the chosen one's state with what can be
 * done to it now, and its content, editable while 編修中 by whoever may change the template (saved as you type), with
 * what changed from the version it was copied from. `?no=` picks the version; without it the open one, else the one
 * in effect.
 */
export function TemplateVersionPage() {
  const { t } = useTranslation('tplmgmt')
  const { id } = useParams<{ id: string }>()
  const [noParam, setNo] = useUrlParam('no')
  // The plants of the next launch's 選用, whatever year 範本選用's menu is on (使用者 2026-12-02).
  const nextYear = useNextLaunchYear()
  const templates = useTemplateRows()
  const categories = useCategories()
  const plants = usePlants()
  const selection = useSelection(nextYear)
  const events = useEvents(id)
  const units = useAssessingUnits()
  const role = useMyAuditRole()

  const tpl = templates.data?.find((x) => x.id === id)
  const version = tpl && (tpl.tpl_version.find((v) => String(v.no) === noParam) ?? defaultVersion(tpl))
  const base = tpl && version?.from_no ? tpl.tpl_version.find((v) => v.no === version.from_no) : undefined
  const content = useVersionContent(version?.id)
  const tplCategory = tpl && categories.data?.find((c) => c.id === tpl.category_id)
  const plantUnits = usePlantUnits(tplCategory && unitsPerPoint(tplCategory) ? tpl?.id : undefined)
  const plantElementUnits = usePlantElementUnits(tplCategory && !unitsPerPoint(tplCategory) ? tpl?.id : undefined)
  const plantPerPoint = usePlantPerPoint(tplCategory && !unitsPerPoint(tplCategory) ? tpl?.id : undefined)
  const baseContent = useVersionContent(base?.id)
  // A version's editor starts from what it read, once: wait until no save is on its way and the rows and content
  // it starts from are fresh (a save made when leaving a version refreshes them), then keep it mounted.
  const saving = useIsMutating() > 0
  const settled = !!content.data && !content.isFetching && !templates.isFetching && !saving && (!base || !!baseContent.data)
  const [shownFor, setShownFor] = useState<string | null>(null)
  useEffect(() => {
    if (version && settled && shownFor !== version.id) setShownFor(version.id)
  }, [version, settled, shownFor])
  const category = tpl && categories.data?.find((c) => c.id === tpl.category_id)
  const failed = [templates, categories, plants, units].find((q) => q.isError)

  if (failed) return <AppShell><Alert type="warning" showIcon title={errorText(failed.error)} /></AppShell>
  if (!templates.data || !categories.data || !plants.data || !units.data) return <AppShell><Spin style={{ margin: 40 }} /></AppShell>
  if (!tpl || !version || !category) {
    return (
      <AppShell>
        <Alert type="info" showIcon title={t('detail.notFound')} action={<Link to="/admin/template-mgmt?tab=library">{t('detail.crumbLibrary')}</Link>} />
      </AppShell>
    )
  }

  const eff = effectiveVersion(tpl)
  const using = nextYear !== null && selection.data ? plantsChoosing(tpl.id, selection.data, plants.data) : []
  const chosenBy = using.map((p) => p.factory_code)
  // The plants of this year's 選用 that use other units than a 控制要點's 預設單位 (Q160): a note beside it.
  const ownAt = plantUnitIndex(plantUnits.data ?? [])
  const ownPlants = (point: DraftPoint) => using.filter((p) => ownAt(p.id, { key: point.key, unitIds: point.unit_ids })).map((p) => p.factory_code)
  const elementOwnPlants = (defaultUnitId: string | null) => {
    const at = plantElementUnitIndex(plantElementUnits.data ?? [], defaultUnitId)
    // A plant that sets its 控制要點 one by one (Q170) does not simply follow the version's unit either.
    const perPoint = new Set((plantPerPoint.data ?? []).map((r) => r.plant_id))
    return using.filter((p) => at(p.id) || perPoint.has(p.id)).map((p) => p.factory_code)
  }

  return (
    <AppShell>
      <div style={{ ...TPL_VARS, display: 'flex', flexDirection: 'column', gap: 16 }} className="tpl-frame">
        <nav aria-label="breadcrumb" style={{ fontSize: textSize(13), color: palette.textTertiary }}>
          <Link to="/admin/template-mgmt?tab=selection">{t('title')}</Link>
          {' ／ '}
          <Link to="/admin/template-mgmt?tab=library">{t('detail.crumbLibrary')}</Link>
          {' ／ '}
          {categoryLabel(t, category)}
        </nav>
        <PageHeader
          title={
            <span data-testid="tpl-detail-title">
              {tpl.code}　{tpl.name}
            </span>
          }
          subtitle={
            <>
              <span>
                {t('detail.category')}：<b style={{ color: palette.text }}>{categoryLabel(t, category)}</b>
              </span>
              {nextYear !== null && (
                <span>
                  {t('detail.plantsOfYear', { year: nextYear })}：{chosenBy.length ? <b style={{ color: palette.text }}>{chosenBy.join('、')}</b> : t('detail.noPlants')}{' '}
                  <Link to={`/admin/template-mgmt?tab=selection&year=${nextYear}`}>{t('detail.goSelect')}</Link>
                </span>
              )}
              <span>
                {t('detail.launchUses')}：{eff ? <b style={{ color: palette.text }}>{t('versionNo', { no: eff.no })}</b> : t('detail.noEffective')}
              </span>
            </>
          }
        />
        <div className="tpl-versions" aria-label={t('library.version')}>
          {tpl.tpl_version.map((v) => (
            <VersionCard key={v.id} v={v} current={v.id === version.id} onClick={() => setNo(String(v.no))} />
          ))}
        </div>
        {content.isError && <Alert type="warning" showIcon title={errorText(content.error)} />}
        {shownFor !== version.id || !content.data || (base && !baseContent.data) ? (
          <Spin style={{ margin: 40 }} />
        ) : (
          <VersionBody
            key={version.id}
            tpl={tpl}
            version={version}
            category={category}
            content={content.data!}
            base={base && baseContent.data ? toDraft(baseContent.data, base.element_unit_id) : undefined}
            baseNo={base?.no}
            units={units.data}
            ownPlants={ownPlants}
            elementOwnPlants={elementOwnPlants}
            unitsLink={`/admin/template-mgmt?tab=units&template=${tpl.id}`}
            approves={actsAsAuditAdmin(role.data)}
            events={events.data ?? []}
            year={nextYear}
            plants={using}
            onVersion={(no) => setNo(String(no))}
          />
        )}
        <History events={events.data ?? []} />
      </div>
    </AppShell>
  )
}

function VersionCard({ v, current, onClick }: { v: VersionRow; current: boolean; onClick: () => void }) {
  const { t } = useTranslation('tplmgmt')
  const lines = [
    v.note,
    v.from_no === null ? `${t('detail.baseline')}．${t('detail.created', { date: formatDate(v.created_at) })}` : t('detail.copiedFrom', { no: v.from_no }),
    v.status === 'pending' && v.submitted_at && t('detail.submitted', { date: formatDate(v.submitted_at) }),
    v.approved_at && t('detail.approved', { date: formatDate(v.approved_at) }),
    v.retired_at && t('detail.retired', { date: formatDate(v.retired_at) }),
  ].filter(Boolean)
  return (
    <button type="button" className="tpl-vcard" aria-current={current} onClick={onClick} data-testid={`tpl-vcard-${v.no}`}>
      <Flex align="center" gap={8}>
        <b>{t('versionNo', { no: v.no })}</b>
        <StatusTag status={v.status} />
      </Flex>
      {lines.map((l) => (
        <small key={String(l)} style={{ ...SMALL, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={String(l)}>{l}</small>
      ))}
    </button>
  )
}

interface BodyProps {
  tpl: TemplateRow
  version: VersionRow
  category: Category
  content: SectionRow[]
  base: Draft | undefined
  baseNo: number | undefined
  units: AssessingUnit[]
  /** The codes of the plants that use other 自評單位 than this 控制要點's 預設單位 (Q160). */
  ownPlants: (point: DraftPoint) => string[]
  /** The same for a 要素類 template's one unit for the whole of it, given that unit as it stands (the draft's while editing). */
  elementOwnPlants: (defaultUnitId: string | null) => string[]
  /** Where those are changed: the 自評單位 tab on this template. */
  unitsLink: string
  approves: boolean
  events: EventRow[]
  /** The next launch's year, which a 空白表單 prints; null while it loads. */
  year: number | null
  /** The plants whose 範本選用 for the next launch is this template: the ones a 空白表單 can be made for. */
  plants: Plant[]
  onVersion: (no: number) => void
}

type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string; stale: boolean }

/**
 * One version: the banner with what can be done now, its notes, the 自評單位 of a 要素類 template, and the content.
 * While 編修中 and editable the content is a form that saves itself shortly after each change, one save at a time, each
 * sending the updated_at it last got back (the database refuses a stale one).
 */
function VersionBody({ tpl, version, category, content, base, baseNo, units, ownPlants, elementOwnPlants, unitsLink, approves, events, year, plants, onVersion }: BodyProps) {
  const { t } = useTranslation('tplmgmt')
  const { message, modal } = App.useApp()
  const navigate = useNavigate()
  const writes = useTemplateVersionWrites()
  const editing = version.status === 'editing'
  const editable = editing && tpl.editable
  const perPoint = unitsPerPoint(category)
  const [draft, setDraft] = useState<Draft>(() => toDraft(content, version.element_unit_id))
  // Against the unit as it stands in the editor, so the note follows a change before it is saved.
  const elementOwn = perPoint ? [] : elementOwnPlants(draft.elementUnitId)
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const expected = useRef(version.updated_at)
  const dirty = useRef(false)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef(draft)
  latest.current = draft

  const flush = (): Promise<void> => {
    if (!dirty.current) return chain.current
    dirty.current = false
    setSave({ kind: 'saving' })
    // After a refused save the next one still runs: the chain goes on from a settled promise either way.
    chain.current = chain.current.catch(() => {}).then(async () => {
      try {
        expected.current = await writes.save.run({
          versionId: version.id, expected: expected.current, elementUnitId: latest.current.elementUnitId, sections: toSectionInput(latest.current),
        })
        setSave({ kind: 'saved' })
      } catch (error) {
        const stale = typeof error === 'object' && !!error && 'hint' in error && error.hint === 'stale'
        setSave({ kind: 'failed', message: tplErrorMessage(t, error), stale })
        throw error
      }
    })
    return chain.current
  }

  useEffect(() => {
    if (!dirty.current) return
    const handle = setTimeout(() => void flush().catch(() => {}), 700)
    return () => clearTimeout(handle)
    // flush reads the latest draft through refs, so the timer only restarts on a change.
  }, [draft])

  // Leaving the version (another card, another page) saves what the timer had not yet.
  useEffect(() => () => void flush().catch(() => {}), [])

  const change = (update: (d: Draft) => Draft) => {
    dirty.current = true
    setDraft((d) => update(d))
  }
  const setPoint = (sKey: string, pKey: string, patch: Partial<DraftPoint>) =>
    change((d) => ({ ...d, sections: d.sections.map((s) => (s.key !== sKey ? s : { ...s, points: s.points.map((p) => (p.key === pKey ? { ...p, ...patch } : p)) })) }))

  const run = async (write: () => Promise<unknown>, done: string) => {
    try {
      await write()
      void message.success(done)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  const submit = async () => {
    try {
      await flush()
    } catch {
      return
    }
    await run(() => writes.submit.run(version.id), t('detail.submittedToast', { no: version.no }))
  }

  const approve = () => {
    const eff = effectiveVersion(tpl)
    modal.confirm({
      title: t('detail.approveTitle', { no: version.no }),
      content: (
        <ul style={{ paddingLeft: 18, margin: 0 }}>
          <li>{t('detail.approveNew', { code: tpl.code, no: version.no })}</li>
          <li>{eff ? t('detail.approveRetire', { old: eff.no }) : t('detail.approveFirst')}</li>
          <li>{t('detail.approveLock')}</li>
        </ul>
      ),
      okText: t('detail.approve'),
      onOk: () => run(() => writes.approve.run(version.id), t('detail.approvedToast', { no: version.no })),
    })
  }

  const remove = () => {
    const whole = tpl.tpl_version.length === 1
    modal.confirm({
      title: t('detail.deleteTitle', { no: version.no }),
      content: whole ? t('detail.deleteWhole', { code: tpl.code }) : t('detail.deleteBody'),
      okText: t('detail.deleteOk'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const gone = await writes.remove.run(version.id)
          if (gone) {
            void message.success(t('detail.deletedTemplateToast', { code: tpl.code }))
            navigate('/admin/template-mgmt?tab=library')
          } else {
            void message.success(t('detail.deletedToast', { no: version.no }))
            onVersion(version.from_no ?? 1)
          }
        } catch (error) {
          void message.error(tplErrorMessage(t, error))
        }
      },
    })
  }

  const [rejecting, setRejecting] = useState(false)
  const [copying, setCopying] = useState(false)
  const [blankForm, setBlankForm] = useState(false)
  const open = openVersion(tpl)
  const lastReject = standingRejection(events, version.no)?.rejected
  const rejectedNow = editing && !!lastReject
  const diff = base ? diffVersions(draft, base) : undefined

  // 空白表單 of any version (使用者 2026-12-09), for the plants that use the template: beside the banner, not in it.
  const noBlankForm = year === null || plants.length === 0
  const actions: ReactNode[] = []
  if (editable) {
    actions.push(<Button key="del" danger onClick={remove} data-testid="tpl-delete-version">{t('detail.deleteVersion')}</Button>)
    actions.push(<Button key="submit" type="primary" onClick={() => void submit()} loading={writes.submit.isPending} data-testid="tpl-submit">{t('detail.submit')}</Button>)
  }
  if (version.status === 'pending' && approves) {
    actions.push(<Button key="reject" onClick={() => setRejecting(true)} data-testid="tpl-reject">{t('detail.reject')}</Button>)
    actions.push(<Button key="approve" type="primary" onClick={approve} data-testid="tpl-approve">{t('detail.approve')}</Button>)
  }
  if ((version.status === 'effective' || version.status === 'retired') && tpl.editable) {
    actions.push(
      <Button key="copy" disabled={!!open} title={open ? t('detail.copyBlocked') : undefined} onClick={() => setCopying(true)} data-testid="tpl-copy">
        {t('detail.copy', { no: nextVersionNo(tpl) })}
      </Button>,
    )
  }
  const tone = INK[STATUS_INK[version.status]]
  const who = useWho()

  return (
    <>
      <Flex align="center" justify="space-between" gap={12}>
        {/* As wide as what it says, not the page (使用者 2026-12-09). */}
        <Flex
          align="center"
          gap={24}
          wrap
          style={{ flex: '0 1 auto', minWidth: 0, padding: '10px 16px', borderRadius: palette.radiusLG, background: tone.background, border: `1px solid ${tone.border}` }}
          data-testid="tpl-banner"
        >
          <Flex align="center" gap={10}>
            <StatusTag status={version.status} />
            <span>{t(editing && !editable ? 'detail.banner.editingReadOnly' : `detail.banner.${version.status}`, { no: version.no })}</span>
          </Flex>
          {actions.length > 0 && <Flex gap={8}>{actions}</Flex>}
        </Flex>
        {/* Coloured so it is not missed beside the banner (使用者 2026-12-09). */}
        <Button type="primary" icon={<FilePdfOutlined />} disabled={noBlankForm} title={noBlankForm ? t('detail.blank.noPlants') : undefined} onClick={() => setBlankForm(true)} data-testid="tpl-blank-form">
          {t('detail.blank.button')}
        </Button>
      </Flex>
      {rejectedNow && lastReject && (
        <Alert type="warning" showIcon data-testid="tpl-rejected-note" title={t('detail.rejectedNote', { reason: lastReject.reason, by: who(lastReject.by, lastReject.by_name), date: formatTime(lastReject.at) })} />
      )}
      <Flex vertical gap={2} style={{ color: palette.textTertiary, fontSize: textSize(13) }}>
        {version.note && <span>{t('detail.note', { note: version.note })}</span>}
        <span>
          {t('detail.createdBy', { by: who(version.created_by, version.created_by_name), date: formatDate(version.created_at) })}
          {'　'}
          <LastModifiedLine row={version} />
          {editable && <SaveIndicator state={save} />}
        </span>
      </Flex>
      {save.kind === 'failed' && (
        <Alert type="error" showIcon title={t('detail.saveFailed', { error: save.message })} action={save.stale ? <Button size="small" onClick={() => window.location.reload()}>{t('detail.reload')}</Button> : undefined} />
      )}
      {!perPoint && (
        <Flex align="center" gap={12} wrap style={{ padding: '10px 14px', border: `1px solid ${palette.border}`, borderRadius: palette.radiusLG, background: palette.surface }} data-testid="tpl-element-unit">
          <b style={{ color: palette.textSecondary }}>{t('detail.elementUnit')}</b>
          {editable ? (
            <Select<string>
              value={draft.elementUnitId ?? undefined}
              placeholder={t('detail.pickUnit')}
              status={draft.elementUnitId ? undefined : 'warning'}
              style={{ minWidth: 180 }}
              onChange={(value) => change((d) => ({ ...d, elementUnitId: value }))}
              options={elementUnitOptions(units)}
              data-testid="tpl-element-unit-select"
            />
          ) : draft.elementUnitId ? (
            <UnitChip>{units.find((u) => u.id === draft.elementUnitId)?.name ?? '—'}</UnitChip>
          ) : (
            <span style={{ color: palette.textTertiary }}>{t('detail.elementUnitNone')}</span>
          )}
          <span style={{ color: palette.textTertiary }}>{t('detail.elementUnitHint', { category: categoryLabel(t, category) })}</span>
          {elementOwn.length > 0 && (
            <Link to={unitsLink} style={{ ...SMALL, color: palette.textTertiary }} data-testid="tpl-own-note">
              {t('detail.ownPlants', { codes: elementOwn.join('、') })}
            </Link>
          )}
          {diff?.elementUnit && <DiffTag kind="units" no={version.no} />}
        </Flex>
      )}
      <Content draft={draft} editable={editable} perPoint={perPoint} units={units} ownPlants={ownPlants} unitsLink={unitsLink} diff={diff} no={version.no} baseNo={baseNo} change={change} setPoint={setPoint} />
      {base && baseNo !== undefined && (diff?.removedSections.length || diff?.removedPoints.size) ? (
        <p style={{ margin: 0, fontSize: textSize(12), color: palette.textTertiary }}>{t('detail.removedNote', { no: baseNo })}</p>
      ) : null}
      {rejecting && <RejectDialog version={version} onClose={() => setRejecting(false)} />}
      {copying && <CopyDialog tpl={tpl} source={version} onClose={() => setCopying(false)} onCopied={onVersion} />}
      {blankForm && year !== null && (
        <BlankFormDialog
          request={{ template: tpl, category, versionId: version.id, elementUnitId: draft.elementUnitId, year, plants }}
          versionNo={version.no}
          ownCodes={new Set([...draft.sections.flatMap((s) => s.points.flatMap(ownPlants)), ...elementOwn])}
          // What is on screen while 編修中 is saved first, so the file is what the page shows.
          beforeExport={editable ? flush : undefined}
          onClose={() => setBlankForm(false)}
        />
      )}
    </>
  )
}

interface BlankFormDialogProps {
  request: BlankFormRequest
  versionNo: number
  /** The codes of the plants that set 自評單位 of their own on this template (Q160); only marks them in the list. */
  ownCodes: ReadonlySet<string>
  beforeExport?: () => Promise<void>
  onClose: () => void
}

/** 匯出空白表單: one plant, or every plant that uses the template, each in a PDF of its own (使用者 2026-12-09). */
function BlankFormDialog({ request, versionNo, ownCodes, beforeExport, onClose }: BlankFormDialogProps) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const exportForms = useExportBlankForms()
  usePreloadPdfExport()
  const { plants } = request
  const [scope, setScope] = useState<'one' | 'all'>('one')
  const [picked, setPlantId] = useState(plants[0]?.id)
  // The list follows 範本選用 while the dialog is open: a plant that left it falls back to the first.
  const plantId = plants.some((p) => p.id === picked) ? picked : plants[0]?.id
  const label = (p: Plant) => plantCodeName(p.factory_code, p.name)
  const chosen = scope === 'all' ? plants : plants.filter((p) => p.id === plantId)

  const ok = async () => {
    try {
      await beforeExport?.()
      await exportForms.mutateAsync({ ...request, plants: chosen })
      void message.success(t('detail.blank.done', { count: chosen.length }))
      onClose()
    } catch (error) {
      void message.error(t('detail.blank.failed', { error: errorText(error) }))
    }
  }

  return (
    <Modal
      open
      title={t('detail.blank.title', { code: request.template.code, name: request.template.name, no: versionNo })}
      onCancel={onClose}
      onOk={() => void ok()}
      okText={t('detail.blank.ok', { count: chosen.length })}
      okButtonProps={{ loading: exportForms.isPending, disabled: chosen.length === 0, 'data-testid': 'tpl-blank-ok' }}
    >
      <Radio.Group value={scope} onChange={(e) => setScope(e.target.value as 'one' | 'all')} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <Radio value="one" data-testid="tpl-blank-one">{t('detail.blank.one')}</Radio>
          <Flex vertical gap={4} style={{ margin: '6px 0 0 24px' }}>
            <Select<string>
              value={plantId}
              disabled={scope !== 'one'}
              onChange={setPlantId}
              options={plants.map((p) => ({ value: p.id, label: label(p) }))}
              style={{ width: 240 }}
              aria-label={t('detail.blank.plant')}
              data-testid="tpl-blank-plant"
            />
            <span style={SMALL}>{t('detail.blank.oneHint')}</span>
          </Flex>
        </div>
        <div>
          <Radio value="all" data-testid="tpl-blank-all">{t('detail.blank.all', { count: plants.length })}</Radio>
          <ul style={{ ...SMALL, margin: '6px 0 0 24px', paddingLeft: 18, columns: 2 }}>
            {plants.map((p) => (
              <li key={p.id}>
                {label(p)}
                {ownCodes.has(p.factory_code) && <span style={{ marginLeft: 6, color: INK.orange.color }}>{t('detail.blank.own')}</span>}
              </li>
            ))}
          </ul>
        </div>
      </Radio.Group>
      {scope === 'all' && plants.length > 1 && <Alert type="info" showIcon style={{ marginTop: 12 }} title={t('detail.blank.many', { count: plants.length })} />}
      <p style={{ ...SMALL, margin: '12px 0 0' }}>{t('detail.blank.note', { year: request.year })}</p>
    </Modal>
  )
}

function SaveIndicator({ state }: { state: SaveState }) {
  const { t } = useTranslation('tplmgmt')
  if (state.kind === 'saving') return <span style={{ marginLeft: 12 }} data-testid="tpl-save-state">{t('detail.saving')}</span>
  if (state.kind === 'saved') return <span style={{ marginLeft: 12, color: INK.green.color }} data-testid="tpl-save-state">{t('detail.saved')}</span>
  return null
}

function DiffTag({ kind, no }: { kind: PointChange | SectionChange | 'removed' | 'removedSection'; no: number }) {
  const { t } = useTranslation('tplmgmt')
  const ink = kind === 'added' ? INK.green : kind === 'removed' || kind === 'removedSection' ? INK.red : INK.blue
  return (
    <span style={{ fontSize: textSize(11), padding: '0 6px', borderRadius: palette.radius, color: ink.color, background: ink.background, border: `1px solid ${ink.border}`, whiteSpace: 'nowrap' }} data-testid={`tpl-diff-${kind}`}>
      {t(`detail.diff.${kind}`, { no })}
    </span>
  )
}

/** Text with what changed marked: added as 綠底, taken out as 紅色刪除線 (樣式 C, 使用者 2026-12-08). */
function Marked({ pieces }: { pieces: readonly Piece[] }) {
  return pieces.map((p, k) =>
    p.kind === 'added' ? (
      <ins key={k} style={{ textDecoration: 'none', color: INK.green.color, background: INK.green.background, borderBottom: `1px solid ${INK.green.border}` }}>{p.text}</ins>
    ) : p.kind === 'removed' ? (
      <del key={k} style={{ color: INK.red.color, background: INK.red.background }}>{p.text}</del>
    ) : (
      <Fragment key={k}>{p.text}</Fragment>
    ),
  )
}

/** The base's text under the new one, with what was taken out struck through. */
function BeforeLine({ label, pieces }: { label: string; pieces: readonly Piece[] }) {
  const ink = INK.blue
  return (
    <span style={{ flexBasis: '100%', fontSize: textSize(13), lineHeight: 1.6, color: palette.textTertiary, fontWeight: 400 }} data-testid="tpl-before">
      <span style={{ fontSize: textSize(11), padding: '0 6px', marginRight: 6, borderRadius: palette.radius, color: ink.color, background: ink.background, border: `1px solid ${ink.border}`, whiteSpace: 'nowrap' }}>
        {label}
      </span>
      <Marked pieces={beforePieces(pieces)} />
    </span>
  )
}

interface ContentProps {
  draft: Draft
  editable: boolean
  perPoint: boolean
  units: AssessingUnit[]
  ownPlants: (point: DraftPoint) => string[]
  unitsLink: string
  diff: VersionDiff | undefined
  no: number
  /** The version this one was copied from: the 原文 under a changed sentence is its. */
  baseNo: number | undefined
  change: (update: (d: Draft) => Draft) => void
  setPoint: (sKey: string, pKey: string, patch: Partial<DraftPoint>) => void
}

function Content({ draft, editable, perPoint, units, ownPlants, unitsLink, diff, no, baseNo, change, setPoint }: ContentProps) {
  const { t } = useTranslation('tplmgmt')
  const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? '—'
  const unitChips = (ids: string[]) => ids.map((id) => <UnitChip key={id}>{unitName(id)}</UnitChip>)
  // The plants that use other units for a 控制要點 (Q160 (4)): changed on the 自評單位 tab. Shown while the 預設單位
  // are edited too: that is when it matters which plants will not follow the change.
  const ownNote = (p: DraftPoint) => {
    const codes = ownPlants(p)
    return codes.length > 0 ? (
      <Link to={unitsLink} className="tpl-own-note" style={SMALL} data-testid="tpl-own-note">
        {t('detail.ownPlants', { codes: codes.join('、') })}
      </Link>
    ) : null
  }

  if (!editable && draft.sections.length === 0) return <p style={{ color: palette.textTertiary }}>{t('detail.emptyVersion')}</p>

  // 第 1 層 starts a card and 第 2、3 層 are 分段列 inside it, numbered through the card: as the answer sheet and the
  // PDF lay the same sections out (Q125), so a 題號 here is the one on the 自評表.
  const cards = outline(draft.sections)
  const choices = editable ? levelChoices(draft.sections) : undefined
  const setSection = (key: string, patch: Partial<DraftSection>) =>
    change((d) => ({ ...d, sections: d.sections.map((x) => (x.key === key ? { ...x, ...patch } : x)) }))
  // From the draft as it is when the change lands, not as this render saw it: two quick clicks both count.
  const setPoints = (key: string, update: (points: DraftPoint[]) => DraftPoint[]) =>
    change((d) => ({ ...d, sections: d.sections.map((x) => (x.key === key ? { ...x, points: update(x.points) } : x)) }))

  return (
    <Flex vertical gap={12} data-testid="tpl-content">
      {editable && <p style={{ margin: 0, fontSize: textSize(12), color: palette.textTertiary }}>{t('detail.outlineHint')}</p>}
      {cards.map((card) => {
        const numbers = pointNumbers(card, (s) => s.points.map((p) => ({ id: p.key, code: p.code })))
        const numberWidth = numberColumnWidth(numbers.values(), 32)
        // Each 控制要點's place in the card, whatever 題號 it has: what the 題號 box shows when left empty.
        const places = pointNumbers(card, (s) => s.points.map((p) => ({ id: p.key, code: null })))
        return (
          <div key={card.parts[0]!.section.key} className="tpl-sec" style={{ '--tpl-no-w': `${numberWidth}px` } as CSSProperties} data-testid="tpl-card">
            {card.parts.map(({ section: s, level }, at) => {
              const nameBefore = diff?.nameBefore.get(s.key)
              const namePieces = nameBefore === undefined ? undefined : textDiff(nameBefore, s.name)
              // A renamed 章節 shows its old name under it instead of a tag.
              const sChanges = (diff?.sections.get(s.key) ?? []).filter((c) => !(c === 'renamed' && namePieces))
              const nameLine = namePieces && <BeforeLine label={t('detail.diff.nameBefore', { no: baseNo })} pieces={namePieces} />
              return (
                <Fragment key={s.key}>
                  <div
                    className={level === 1 ? 'tpl-sec-head' : `tpl-sub tpl-sub-${level}`}
                    style={level === 1 ? undefined : subheadingStyle(level)}
                    data-testid="tpl-section"
                    data-level={level}
                  >
                    {editable ? (
                      <Flex align="center" gap={8} wrap style={{ flex: '1 1 260px', minWidth: 0 }}>
                        <Select<number>
                          size="small"
                          value={level}
                          style={{ width: 92 }}
                          onChange={(value) => change((d) => ({ ...d, sections: setSectionLevel(d.sections, s.key, value) }))}
                          options={(choices?.get(s.key) ?? [1]).map((l) => ({ value: l, label: t(`detail.levels.${l}`) }))}
                          aria-label={t('detail.level')}
                          data-testid="tpl-section-level"
                        />
                        <Input
                          value={s.code ?? ''}
                          placeholder={t('detail.code')}
                          aria-label={`${s.name} ${t('detail.code')}`}
                          style={{ width: 76 }}
                          onChange={(e) => setSection(s.key, { code: e.target.value || null })}
                          data-testid="tpl-section-code"
                        />
                        <Input
                          value={s.name}
                          placeholder={t('detail.sectionPlaceholder')}
                          aria-label={t('detail.sectionPlaceholder')}
                          style={{ flex: '1 1 140px', maxWidth: 320, fontWeight: 600 }}
                          status={s.name.trim() ? undefined : 'warning'}
                          onChange={(e) => setSection(s.key, { name: e.target.value })}
                          data-testid="tpl-section-name"
                        />
                        {sChanges.map((c) => <DiffTag key={c} kind={c} no={no} />)}
                        {nameLine}
                      </Flex>
                    ) : (
                      <Flex align="center" gap={8} wrap>
                        <span>
                          <LevelMark level={level} />
                          {namePieces ? (
                            <>
                              {s.code ? `${s.code} ` : ''}
                              <Marked pieces={afterPieces(namePieces)} />
                            </>
                          ) : (
                            sectionLabel(s)
                          )}
                        </span>
                        {sChanges.map((c) => <DiffTag key={c} kind={c} no={no} />)}
                        {nameLine}
                      </Flex>
                    )}
                    {editable && (
                      <Flex gap={6}>
                        <Button size="small" onClick={() => setPoints(s.key, (points) => [...points, newPoint()])} data-testid="tpl-add-point">
                          {t('detail.addPoint')}
                        </Button>
                        <Button size="small" danger onClick={() => change((d) => ({ ...d, sections: removeSection(d.sections, s.key) }))}>
                          {t('detail.deleteSection')}
                        </Button>
                      </Flex>
                    )}
                  </div>
                  {s.points.map((p) => {
                    const textBefore = diff?.textBefore.get(p.key)
                    const textPieces = textBefore === undefined ? undefined : textDiff(textBefore, p.text)
                    // Changed words show as the 原文 line under the text instead of a tag.
                    const pChanges = (diff?.points.get(p.key) ?? []).filter((c) => !(c === 'text' && textPieces))
                    const number = numbers.get(p.key)!
                    const place = places.get(p.key)!
                    return (
                      <div key={p.key} className={`tpl-cp${editable ? ' tpl-edit' : ''}`} data-testid="tpl-point">
                        {editable ? (
                          <Input
                            size="small"
                            value={p.code ?? ''}
                            placeholder={place}
                            aria-label={`${s.name} ${place} ${t('detail.code')}`}
                            onChange={(e) => setPoint(s.key, p.key, { code: e.target.value || null })}
                            data-testid="tpl-point-code"
                          />
                        ) : (
                          <span className="tpl-no" data-testid="tpl-point-no">{number}</span>
                        )}
                        <Flex vertical gap={4}>
                          {editable ? (
                            <Input.TextArea
                              value={p.text}
                              autoSize={{ minRows: 1, maxRows: 6 }}
                              placeholder={t('detail.pointPlaceholder')}
                              aria-label={`${s.name} ${place}`}
                              status={p.text.trim() ? undefined : 'warning'}
                              onChange={(e) => setPoint(s.key, p.key, { text: e.target.value })}
                              data-testid="tpl-point-text"
                            />
                          ) : (
                            <span className="tpl-text" style={POINT_TEXT_STYLE}>
                              {textPieces ? <Marked pieces={afterPieces(textPieces)} /> : p.text}
                            </span>
                          )}
                          {textPieces && <BeforeLine label={t('detail.diff.before', { no: baseNo })} pieces={textPieces} />}
                          {(pChanges.length > 0 || (!editable && p.is_reverse)) && (
                            <Flex gap={4} wrap>
                              {!editable && p.is_reverse && <InkDot ink="orange">{t('detail.reverse')}</InkDot>}
                              {pChanges.map((c) => <DiffTag key={c} kind={c} no={no} />)}
                            </Flex>
                          )}
                        </Flex>
                        <div className="tpl-units">
                          {editable ? (
                            <>
                              {perPoint && ownNote(p)}
                              {perPoint && (
                                <Select<string[]>
                                  mode="multiple"
                                  value={p.unit_ids}
                                  placeholder={t('detail.addUnit')}
                                  status={p.unit_ids.length ? undefined : 'warning'}
                                  style={{ minWidth: 180, flex: 1 }}
                                  // 無自評單位 stands alone (Q166): picking it, or another unit beside it, keeps only the newer.
                                  onChange={(ids) => setPoint(s.key, p.key, { unit_ids: pickUnits(p.unit_ids, ids, noUnitId(units)) })}
                                  options={units.map((u) => ({ value: u.id, label: u.name }))}
                                  optionFilterProp="label"
                                  aria-label={t('detail.addUnit')}
                                  data-testid="tpl-point-units"
                                />
                              )}
                              <Checkbox checked={p.is_reverse} onChange={(e) => setPoint(s.key, p.key, { is_reverse: e.target.checked })}>
                                {t('detail.reverse')}
                              </Checkbox>
                              <Button size="small" danger type="text" onClick={() => setPoints(s.key, (points) => points.filter((y) => y.key !== p.key))}>
                                {t('detail.deletePoint')}
                              </Button>
                            </>
                          ) : (
                            perPoint && (
                              <>
                                {unitChips(p.unit_ids)}
                                {ownNote(p)}
                              </>
                            )
                          )}
                        </div>
                      </div>
                    )
                  })}
                  {diff?.removedPoints.get(s.key)?.map((p) => (
                    <div key={p.key} className="tpl-cp tpl-gone">
                      <span className="tpl-no">—</span>
                      <Flex gap={6} align="center" wrap>
                        <span className="tpl-text">{p.text}</span>
                        <DiffTag kind="removed" no={no} />
                      </Flex>
                      <div className="tpl-units">{perPoint && unitChips(p.unit_ids)}</div>
                    </div>
                  ))}
                  {/* An upper 章節 that only heads the 分段 after it has no 控制要點 of its own: nothing is missing. */}
                  {s.points.length === 0 && !editable && !headsSubsections(card, at) && (
                    <div className="tpl-cp">
                      <span />
                      <span style={{ color: palette.textTertiary }}>{t('detail.emptySection')}</span>
                    </div>
                  )}
                </Fragment>
              )
            })}
          </div>
        )
      })}
      {diff?.removedSections.map((s) => (
        <div key={s.key} className="tpl-sec tpl-gone">
          <div className="tpl-sec-head">
            <span className="tpl-sec-name">{s.name}</span>
            <DiffTag kind="removedSection" no={no} />
          </div>
          {s.points.map((p) => (
            <div key={p.key} className="tpl-cp tpl-gone">
              <span className="tpl-no">—</span>
              <span className="tpl-text">{p.text}</span>
              <div className="tpl-units">{perPoint && unitChips(p.unit_ids)}</div>
            </div>
          ))}
        </div>
      ))}
      {editable && (
        <div>
          <Button onClick={() => change((d) => ({ ...d, sections: [...d.sections, newSection(d.sections.length)] }))} data-testid="tpl-add-section">
            {t('detail.addSection')}
          </Button>
        </div>
      )}
    </Flex>
  )
}

function RejectDialog({ version, onClose }: { version: VersionRow; onClose: () => void }) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const [reason, setReason] = useState('')
  const ok = async () => {
    try {
      await writes.reject.run(version.id, reason)
      void message.success(t('detail.rejectedToast', { no: version.no }))
      onClose()
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  return (
    <Modal open title={t('detail.rejectTitle', { no: version.no })} onCancel={onClose} onOk={ok} okText={t('detail.reject')} okButtonProps={{ disabled: !reason.trim(), loading: writes.reject.isPending }}>
      <label htmlFor="tpl-reject-reason" style={FIELD_LABEL}>{t('detail.rejectReason')}</label>
      <Input.TextArea id="tpl-reject-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('detail.rejectPlaceholder')} data-testid="tpl-reject-reason" />
    </Modal>
  )
}

function CopyDialog({ tpl, source, onClose, onCopied }: { tpl: TemplateRow; source: VersionRow; onClose: () => void; onCopied: (no: number) => void }) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const writes = useTemplateVersionWrites()
  const [note, setNote] = useState('')
  const next = nextVersionNo(tpl)
  const ok = async () => {
    try {
      const no = await writes.copy.run(source.id, note)
      void message.success(t('detail.copiedToast', { no }))
      onClose()
      onCopied(no)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }
  return (
    <Modal open title={t('detail.copyTitle', { no: next })} onCancel={onClose} onOk={ok} okText={t('detail.copyOk', { no: next })} okButtonProps={{ disabled: !note.trim(), loading: writes.copy.isPending }}>
      <p style={{ marginTop: 0 }}>
        {t('detail.copySource', { no: source.no })} <StatusTag status={source.status} />
      </p>
      <label htmlFor="tpl-copy-note" style={FIELD_LABEL}>{t('detail.copyNote')}</label>
      <Input.TextArea id="tpl-copy-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('detail.copyNotePlaceholder')} data-testid="tpl-copy-note" />
      <p style={{ color: palette.textTertiary, fontSize: textSize(12), margin: '4px 0 12px' }}>{t('detail.copyNoteHint')}</p>
      <p style={{ margin: 0 }}>{t('detail.copyIntro', { no: source.no })}</p>
    </Modal>
  )
}

function History({ events }: { events: EventRow[] }) {
  const { t } = useTranslation('tplmgmt')
  const who = useWho()
  if (events.length === 0) return null
  return (
    <section>
      <h3 style={{ fontSize: textSize(15), margin: '8px 0' }}>{t('detail.history')}</h3>
      <div style={{ border: `1px solid ${palette.border}`, borderRadius: palette.radiusLG, overflow: 'hidden' }}>
        <table className="tpl-table" data-testid="tpl-history">
          <thead>
            <tr>
              <th style={{ width: 170, position: 'static' }}>{t('detail.historyDate')}</th>
              <th style={{ width: 140, position: 'static' }}>{t('detail.historyBy')}</th>
              <th style={{ position: 'static' }}>{t('detail.historyWhat')}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="tpl-num-cell">{formatTime(e.at)}</td>
                <td>{who(e.by, e.by_name)}</td>
                <td>{t(`detail.events.${e.kind}`, { no: e.version_no, reason: e.reason ?? '' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
