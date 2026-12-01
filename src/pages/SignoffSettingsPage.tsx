import { CaretDownOutlined, CaretRightOutlined, HolderOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Col, Empty, Flex, Popconfirm, Row, Select, Spin, Table, Tag, Tooltip, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PickerRow } from '../../exchange/core'
import type { RouteStepRow } from '../api/approvalRoutes'
import type { AssignableStep } from '../api/assignment'
import type { Plant } from '../api/plants'
import { AppShell } from '../components/AppShell'
import { StepSigner, type AssignContext } from '../components/AssignmentBranchCard'
import { EntriesAndBranches } from '../components/AssignmentEntries'
import { AssignmentSheetActions, importSummaryText, type ImportSummary } from '../components/AssignmentSheetActions'
import { ChoiceBar } from '../components/ChoiceBar'
import { Field } from '../components/Field'
import { InkDot } from '../components/InkDot'
import { PageHeader } from '../components/PageHeader'
import type { PickNote } from '../components/PlantEmployeeSelect'
import { RouteBranchCard } from '../components/RouteBranchCard'
import { MergeBand, SectionHeading } from '../components/RouteSections'
import { BranchStepModal } from '../components/RouteBranchModals'
import { RouteStepModal } from '../components/RouteStepModal'
import { TypeToDeleteModal } from '../components/TypeToDeleteModal'
import { greyHandle, useDragReorder } from '../components/useDragReorder'
import { useWriteToast } from '../components/useWriteToast'
import { actsAsAuditAdmin } from '../domain/access'
import { assignmentWriteError, assignmentYears, formEntry, parseAssignmentYear, type AssignmentYear } from '../domain/assignment'
import { formSheetEntry, routeSheetEntry } from '../domain/assignmentSheet'
import { errorText } from '../domain/errors'
import { plantLabel } from '../domain/plantChoice'
import { launchProblems, linkedSignerText, mergeWaitsFor, reorderMerged, routeLayout, routeWriteError, stepInput, type Branch } from '../domain/routes'
import { formatSigner } from '../domain/signoff'
import { countStates, routeProblemPlaces, settingsGroups, settingsRows, type SettingsRow, type SettingsState, type StateKind } from '../domain/signoffSettings'
import { modifiedAt, modifiedBy } from '../domain/lastModified'
import { componentKey } from '../domain/templates'
import { nextLaunchYear } from '../domain/years'
import { useApprovalRoute, useApprovalRoutes, useCreateRoute, useRouteEditing } from '../hooks/useApprovalRoutes'
import { useAssignmentForms, useAssignmentRoutes, useAssignRouteStep } from '../hooks/useAssignment'
import { useEmployees } from '../hooks/useEmployeeSearch'
import { useMyAuditRole, useSettingsRights } from '../hooks/useMyAuditRole'
import { usePlantChoice } from '../hooks/usePlantChoice'
import { usePlants } from '../hooks/usePlants'
import { useTemplates } from '../hooks/useTemplates'
import { useUrlParam } from '../hooks/useUrlParam'
import { CARD_STYLE, INK, type Ink, LINK_BUTTON, palette, TABLE_MIN_WIDTH, textSize } from '../theme'
import { NO_WRAP } from '../components/tableColumns'

/** The three states in the colours of their meaning (方向 A): 完成 green, 待處理 orange, 錯誤 red; the words say it too. */
const STATE_INK: Record<StateKind, Ink> = { ready: 'green', assign: 'orange', broken: 'red' }
const STATE_ORDER: readonly StateKind[] = ['ready', 'assign', 'broken']

/** Both columns' header bars are one height, so the list and the route start on the same line (使用者 2026-11-30). */
const HEAD_HEIGHT = 52
/** The list scrolls on its own below the header bar, the page does not grow with an open group. */
const LIST_MAX_HEIGHT = 'calc(100vh - 300px)'

type Dialog =
  | { kind: 'add' }
  | { kind: 'edit'; step: RouteStepRow }
  | { kind: 'addBranchStep'; branch: Branch }
  | { kind: 'editBranchStep'; branch: Branch; step: RouteStepRow }
  | { kind: 'deleteRoute' }

/**
 * 簽核設定 (2026-11-30 trial tab): 簽核流程管理 and 指派簽核人 on one page. The 廠區 and 年度 under the title; on 下次發出
 * the plant's 題庫 on the left, grouped by 組成要素 and folded, each with its state (已就緒／待指派／流程異常), and the
 * chosen one's route on the right, where its structure is edited (修改流程) and its 簽核人 picked in place. An issued
 * 年度 shows that year's 自評表 as 指派簽核人 does, where only a 稽核主管 or 系統維護員 replaces anyone (換人 A).
 *
 * During the trial only 稽核主管 and 系統維護員 see it (the menu hides it from everyone else, and so does the page). It
 * reads and writes the same tables through the same functions as the two pages it merges, which stay as they are.
 */
export function SignoffSettingsPage() {
  const { t } = useTranslation('signoffSettings')
  const role = useMyAuditRole()
  return (
    <AppShell>
      <PageHeader title={t('title')} titleTestId="signoff-title" />
      {role.isPending ? (
        <Spin />
      ) : role.isError ? (
        <Alert type="warning" showIcon title={errorText(role.error)} />
      ) : actsAsAuditAdmin(role.data) ? (
        // During the trial only these two roles get here, and both may change every route and 換人 on issued forms.
        <SignoffSettings chief />
      ) : (
        <Alert type="info" showIcon title={t('notForYou')} data-testid="signoff-not-for-you" />
      )}
    </AppShell>
  )
}

/**
 * `chief`: a 稽核主管 or 系統維護員, who 換人 on issued forms and imports a 指派表 (Q159 (3)); everyone else only looks.
 */
function SignoffSettings({ chief }: { chief: boolean }) {
  const { t } = useTranslation('signoffSettings')
  const ta = useTranslation('assignment').t
  const plants = usePlants()
  const options = (plants.data ?? []).map((p) => ({ key: p.factory_code, code: p.factory_code, name: p.name }))
  const [plant, choosePlant] = usePlantChoice(options, plants.isSuccess)
  const chosen = plants.data?.find((p) => p.factory_code === plant)
  const chosenOption = options.find((o) => o.key === plant)
  const forms = useAssignmentForms(chosen?.id)
  const allForms = forms.data ?? []
  const years = assignmentYears(allForms)
  const [yearParam, setYearParam] = useUrlParam('year')
  const asked = parseAssignmentYear(yearParam)
  // 下次發出 unless the URL names a 年度 this plant has forms of.
  const year: AssignmentYear = typeof asked === 'number' && years.includes(asked) ? asked : 'next'
  const next = year === 'next'
  const yearForms = next ? [] : allForms.filter((f) => f.annual_cycle.year === year)
  const nextYear = nextLaunchYear(years, dayjs().year())
  const [imported, setImported] = useState<{ at: string; summary: ImportSummary } | null>(null)
  const here = `${plant}:${year}`

  const yearLabel = (y: AssignmentYear) => {
    if (y === 'next') return t('nextYear', { year: nextYear })
    const open = allForms.some((f) => f.annual_cycle.year === y && f.status !== 'closed')
    return t(open ? 'issuedOpen' : 'issuedClosed', { year: y })
  }

  if (plants.isError) return <Alert type="warning" showIcon title={errorText(plants.error)} />
  if (!chosen || !chosenOption) return plants.isSuccess && !options.length ? <Empty /> : <Spin />

  return (
    <>
      {/* One line under the title: that this is the trial tab, and what a change here reaches. */}
      <Flex align="center" gap={8} wrap style={{ marginTop: -8, color: palette.textTertiary, fontSize: textSize(13) }} data-testid="signoff-trial">
        <Tag color="orange" style={{ marginInlineEnd: 0 }}>
          {t('trialTag')}
        </Tag>
        <span>{next ? t('lead') : t('leadIssued')}</span>
      </Flex>
      <ChoiceBar
        label={t('choice')}
        testId="signoff-choice"
        noteTestId="signoff-choice-note"
        // The menus say what they are; the bar holds only where to look, the 指派表 is with the signers below.
        note={null}
      >
        <Field label={t('plant')}>
          <Select
            value={plant}
            onChange={(p: string) => choosePlant(p, (params) => params.delete('year'))}
            options={options.map((o) => ({ value: o.key, label: plantLabel(o) }))}
            showSearch={{ optionFilterProp: 'label' }}
            popupMatchSelectWidth={false}
            aria-label={t('plant')}
            style={{ minWidth: 200 }}
            data-testid="signoff-plant"
          />
        </Field>
        <Field label={t('year')}>
          <Select
            value={year}
            onChange={(y: AssignmentYear) => setYearParam(y === 'next' ? null : String(y))}
            options={(['next', ...years] as AssignmentYear[]).map((y) => ({ value: y, label: yearLabel(y) }))}
            popupMatchSelectWidth={false}
            aria-label={t('year')}
            style={{ minWidth: 220 }}
            loading={forms.isPending}
            data-testid="signoff-year"
          />
        </Field>
      </ChoiceBar>
      {imported?.at === here && (
        <Alert
          type="success"
          showIcon
          closable={{ onClose: () => setImported(null) }}
          title={importSummaryText(ta, imported.summary, chosen.factory_code)}
          data-testid="signoff-imported"
        />
      )}
      {forms.isError ? (
        <Alert type="warning" showIcon title={errorText(forms.error)} />
      ) : typeof asked === 'number' && forms.isPending ? (
        // A link to an issued 年度 waits for the forms rather than showing 下次發出 first.
        <Spin />
      ) : next ? (
        <NextSettings key={chosen.id} plant={chosen} chief={chief} sheetYear={nextYear} onImported={(summary) => setImported({ at: here, summary })} />
      ) : (
        <EntriesAndBranches
          key={`${chosen.id}:${year}`}
          entries={yearForms.map((f) => formEntry(f, ta('open')))}
          heading={ta('forms')}
          factoryCode={chosen.factory_code}
          onRoute={false}
          canChange={chief}
          headHeight={HEAD_HEIGHT}
          // As on 下次發出: the 指派表 is with the signers it fills in, in the header over them.
          detailActions={
            yearForms.length > 0 && (
              <AssignmentSheetActions
                plant={{ factoryCode: chosen.factory_code, plantName: chosen.name, next: false, year }}
                entries={yearForms.map(formSheetEntry)}
                canImport={chief}
                onImported={(summary) => setImported({ at: here, summary })}
                inHeader
              />
            )
          }
        />
      )}
    </>
  )
}

/** 下次發出: the plant's 題庫 on the left, the chosen one's route on the right. Re-mounted per plant. */
function NextSettings({ plant, chief, sheetYear, onImported }: { plant: Plant; chief: boolean; sheetYear: number; onImported: (summary: ImportSummary) => void }) {
  const { t } = useTranslation('signoffSettings')
  const templates = useTemplates()
  const routes = useApprovalRoutes()
  const sheetRoutes = useAssignmentRoutes(plant)
  const rows = useMemo(() => settingsRows(templates.data ?? [], routes.data ?? [], plant), [templates.data, routes.data, plant])
  const groups = settingsGroups(rows)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [chosenId, setChosenId] = useState<string | null>(null)
  // The 題庫 whose route 新增流程 just made here: it opens with its 分流 ready to change.
  const [createdFor, setCreatedFor] = useState<string | null>(null)
  const chosen = rows.find((r) => r.template.id === chosenId)
  const label = plantText(plant)

  if (templates.isError || routes.isError) return <Alert type="warning" showIcon title={errorText(templates.error ?? routes.error)} />
  if (templates.isPending || routes.isPending) return <Spin />

  const allOpen = groups.length > 0 && groups.every((g) => open.has(componentKey(g.component)))
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const choose = (id: string) => {
    setChosenId(id)
    setCreatedFor(null)
  }
  // The plant's 指派表 (#180): 下載 and 匯入 belong where signers are assigned (使用者 2026-12-01), so they sit in the
  // header of the card that holds the pickers.
  const sheet = sheetRoutes.data && sheetRoutes.data.length > 0 && (
    <AssignmentSheetActions
      plant={{ factoryCode: plant.factory_code, plantName: plant.name, next: true, year: sheetYear }}
      entries={sheetRoutes.data.map(routeSheetEntry)}
      canImport={chief}
      onImported={onImported}
      inHeader
    />
  )

  return (
    <Row gutter={[14, 14]} align="top">
      <Col xs={24} xl={8}>
        <Card style={CARD_STYLE} styles={{ header: { minHeight: HEAD_HEIGHT, paddingInline: 14 }, body: { padding: 0 } }} title={t('listTitle', { plant: label, count: rows.length })}
          extra={
            groups.length > 0 && (
              <Button type="link" size="small" style={LINK_BUTTON} onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => componentKey(g.component))))} data-testid="signoff-toggle-all">
                {t(allOpen ? 'collapseAll' : 'expandAll')}
              </Button>
            )
          }
          data-testid="signoff-list"
        >
          {rows.length === 0 ? (
            <div style={{ padding: 16, color: palette.textTertiary }} data-testid="signoff-no-templates">
              {t('noTemplates', { plant: label })}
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
                      <GroupHeader heading={t(`common:templates.componentHeadings.${key}`)} rows={g.rows} open={isOpen} onToggle={() => toggle(key)} testId={`signoff-group-${key}`} />
                      {isOpen && g.rows.map((row) => <ListRow key={row.template.id} row={row} chosen={row.template.id === chosenId} onChoose={() => choose(row.template.id)} />)}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </Card>
      </Col>
      <Col xs={24} xl={16}>
        {chosen?.route ? (
          <RoutePanel key={chosen.route.id} row={chosen} routeId={chosen.route.id} plant={plant} canPick={chief} startEditing={createdFor === chosen.template.id} sheet={sheet} />
        ) : (
          <NoRoutePanel row={chosen} plant={plant} hasRows={rows.length > 0} onCreated={() => setCreatedFor(chosenId)} sheet={sheet} />
        )}
      </Col>
    </Row>
  )
}

/** 「SY 台北總公司」, as the 廠區 menus write it. */
const plantText = (plant: Plant) => plantLabel({ key: plant.factory_code, code: plant.factory_code, name: plant.name })

function StateMark({ state }: { state: SettingsState }) {
  const { t } = useTranslation('signoffSettings')
  return (
    <InkDot ink={STATE_INK[state.kind]} strong>
      {state.kind === 'assign' ? t('state.assignCount', { count: state.missing }) : t(`state.${state.kind}`)}
    </InkDot>
  )
}

/** The plant's counts of each state, at the top of the list: what the colours mean, and how many of each. */
function Legend({ counts }: { counts: Record<StateKind, number> }) {
  const { t } = useTranslation('signoffSettings')
  return (
    <Flex wrap gap="4px 16px" style={{ padding: '8px 14px', borderBottom: `1px solid ${palette.border}`, fontSize: textSize(12), background: palette.bg }} aria-label={t('legend')} data-testid="signoff-legend">
      {/* All three, 0 included, so the key always explains every colour. */}
      {STATE_ORDER.map((k) => (
        <InkDot key={k} ink={STATE_INK[k]}>
          {t(`state.${k}`)} {counts[k]}
        </InkDot>
      ))}
    </Flex>
  )
}

/** A 組成要素: its heading, how many of its 題庫 are in each state, and how many it has; folds and unfolds the rows under it. */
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

/** A 題庫 in the list, two lines: its name and state, then its code, how many 關卡 and the last change. */
function ListRow({ row, chosen, onChoose }: { row: SettingsRow; chosen: boolean; onChoose: () => void }) {
  const { t } = useTranslation('signoffSettings')
  const { template, route } = row
  const ta = useTranslation('access').t
  // The 修改人 only when the write named one (a conversion or 對話寫入 does not).
  const meta = route
    ? t(route.updated_by ? 'metaBy' : 'meta', { code: template.code, steps: route.step_count, at: modifiedAt(route), by: modifiedBy(route, ta('byAdminAccount')) })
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
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={template.name}>
        {template.name}
      </span>
      <span style={{ fontSize: textSize(12) }}>
        <StateMark state={row.state} />
      </span>
      <span style={{ gridColumn: '1 / -1', fontSize: textSize(12), color: palette.textTertiary, fontVariantNumeric: 'tabular-nums' }}>
        {meta}
      </span>
    </button>
  )
}

/**
 * The right column's card, where signers are assigned: the chosen 題庫's name and state as its header, with the plant's
 * 指派表 (下載, 匯入) at its right end; as tall as the list's header so both columns start on one line. What acts on a
 * part of the route sits with that part, below.
 */
function Panel({ title, actions, children, testId }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <Card
      style={CARD_STYLE}
      styles={{ header: { minHeight: HEAD_HEIGHT, paddingInline: 14 }, body: { padding: 14 } }}
      title={title}
      extra={actions}
      data-testid={testId}
    >
      {children}
    </Card>
  )
}

/** The chosen 題庫's name and state, as the right column's heading. */
function RouteTitle({ row }: { row: SettingsRow }) {
  return (
    <Flex align="center" gap={10} wrap style={{ paddingBlock: 6 }}>
      <span style={{ fontSize: textSize(15), fontWeight: 600 }} data-testid="signoff-route-title">
        {row.template.code} {row.template.name}
      </span>
      <span style={{ fontWeight: 400, fontSize: textSize(13) }}>
        <StateMark state={row.state} />
      </span>
    </Flex>
  )
}

/** One line on what to do next, at the top of the route. */
function RouteLine({ children }: { children: ReactNode }) {
  return (
    <div style={{ color: palette.textSecondary, fontSize: textSize(13), paddingBottom: 12 }} data-testid="signoff-route-line">
      {children}
    </div>
  )
}

/** Nothing chosen yet, or a 題庫 with no route on this plant: 新增流程 for whoever may. */
function NoRoutePanel({ row, plant, hasRows, onCreated, sheet }: { row: SettingsRow | undefined; plant: Plant; hasRows: boolean; onCreated: () => void; sheet: ReactNode }) {
  const { t } = useTranslation('signoffSettings')
  const tf = useTranslation('flows').t
  const rights = useSettingsRights()
  const create = useCreateRoute()
  const { holder, withToast } = useWriteToast((error) => routeWriteError(tf, error))
  if (!row) {
    return (
      <Panel actions={sheet} testId="signoff-detail">
        {/* A plant without 題庫 has nothing to pick: the list says so. */}
        {hasRows && (
          <div
            style={{ padding: '40px 16px', textAlign: 'center', color: palette.textTertiary, border: `1px dashed ${palette.border}`, borderRadius: palette.radius }}
            data-testid="signoff-pick-hint"
          >
            {t('pickHint')}
          </div>
        )}
      </Panel>
    )
  }
  const canCreate = rights.canEditRoute(plant.id)
  const label = plantText(plant)
  return (
    <Panel
      testId="signoff-detail"
      title={<RouteTitle row={row} />}
      actions={sheet}
    >
      {holder}
      <RouteLine>{canCreate ? t('line.noRoute') : t('line.noRouteReadOnly', { plant: label })}</RouteLine>
      {/* The one thing to do here, right under the line that says so. */}
      {canCreate && (
        <Button
          type="primary"
          loading={create.isPending}
          onClick={async () => {
            if (await withToast(create.run(row.template.id, plant.id))) onCreated()
          }}
          data-testid="signoff-create-route"
        >
          {tf('create')}
        </Button>
      )}
    </Panel>
  )
}

/**
 * A 題庫's route on this plant: its 分流 and 匯流後 關卡, each with its 簽核人 picked in place (選了就存, the same
 * assign_route_signer as 指派簽核人). Each of the two parts has its own 修改 at its heading, which opens that part's
 * structure to change (the same writes as 簽核流程管理); 刪除這條流程 shows under them while either is open.
 */
function RoutePanel({
  row,
  routeId,
  plant,
  canPick,
  startEditing,
  sheet,
}: {
  row: SettingsRow
  routeId: string
  plant: Plant
  /** Who may pick signers here, as on 指派簽核人: a 稽核主管 or 系統維護員 during the trial. */
  canPick: boolean
  startEditing: boolean
  sheet: ReactNode
}) {
  const { t } = useTranslation('signoffSettings')
  const tf = useTranslation('flows').t
  const ta = useTranslation('assignment').t
  const rights = useSettingsRights()
  const route = useApprovalRoute(routeId)
  const edit = useRouteEditing(routeId)
  const assign = useAssignRouteStep()
  const canEdit = rights.canEditRoute(plant.id)
  const [branchesOpen, setBranchesOpen] = useState(startEditing)
  const [mergedOpen, setMergedOpen] = useState(false)
  const editBranches = branchesOpen && canEdit
  const editMerged = mergedOpen && canEdit
  const { holder, withToast } = useWriteToast((error) => routeWriteError(tf, error))
  const assignToast = useWriteToast((error) => assignmentWriteError(ta, error, false))
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const data = route.data
  const steps = data?.route_step ?? []
  const { branches, merged } = routeLayout(data?.branch_units ?? [], steps)
  const unitName = new Map((data?.branch_units ?? []).map((u) => [u.id, u.name]))
  const people = useEmployees(steps.flatMap((s) => s.signer_emp_id ?? []))
  const drag = useDragReorder(
    merged.map((s) => s.id),
    (ids) => void withToast(edit.reorderSteps.run(reorderMerged(steps, ids))),
  )
  const person = (empId: string) => formatSigner(people.data?.get(empId)?.name, empId)

  // What OMS pointed out about whoever was picked (or that it could not be asked), said once they are on the 關卡.
  const sayNotes = (picked: PickerRow, notes: PickNote[]) => {
    const who = formatSigner(picked.name, picked.emp_id)
    for (const note of notes) void assignToast.messageApi.warning(ta(`picker.assigned.${note}`, { person: who, plant: plant.factory_code, home: picked.factory_code }), 8)
  }
  const context: AssignContext = {
    factoryCode: plant.factory_code,
    canChange: canPick,
    person,
    onAssign: async (step: AssignableStep, picked: PickerRow, notes: PickNote[]) => {
      const assigned = await assignToast.withToast(assign.run(step.id, picked.emp_id, picked.name))
      if (assigned) sayNotes(picked, notes)
      return assigned
    },
  }
  const assignable = (s: RouteStepRow): AssignableStep => ({
    id: s.id, position: s.position, name: s.name, step_group: s.step_group, link: s.link, signer_emp_id: s.signer_emp_id,
    branch_unit_name: s.branch_unit_id ? (unitName.get(s.branch_unit_id) ?? null) : null,
  })

  // A 連動關卡 that does not follow 人員管理 right now has its 簽核人 chosen here like any other (#190): saved with the
  // step itself, as its 修改 dialog does, since assign_route_signer leaves 連動關卡 alone.
  const unlinkedContext: AssignContext = {
    ...context,
    onAssign: async (step: AssignableStep, picked: PickerRow, notes: PickNote[]) => {
      const original = steps.find((s) => s.id === step.id)
      const saved = original ? await withToast(edit.updateStep.run(original.id, { ...stepInput(original), signer_emp_id: picked.emp_id })) : false
      if (saved) sayNotes(picked, notes)
      return saved
    },
  }

  // Who is on a step: picked in place, except while that part's structure is open (then only who it is) and on a
  // 連動關卡 that follows 人員管理.
  const signer = (s: RouteStepRow, structureOpen: boolean): ReactNode => {
    if (s.link && s.linked_now) {
      return (
        <span data-testid="step-linked-signer">
          {s.signer_emp_id && `${person(s.signer_emp_id)} `}
          {linkedSignerText(tf, s.link, true)}
        </span>
      )
    }
    if (structureOpen) return s.signer_emp_id ? person(s.signer_emp_id) : <InkDot ink="orange">{tf('signerUnassigned')}</InkDot>
    if (s.link) {
      return (
        <div data-testid="step-unlinked-signer">
          <StepSigner step={assignable(s)} context={unlinkedContext} />
          <Typography.Text type="secondary" style={{ fontSize: textSize(12) }}>
            {linkedSignerText(tf, s.link, false)}
          </Typography.Text>
        </div>
      )
    }
    return <StepSigner step={assignable(s)} context={context} />
  }

  // Each part's own 修改, at its heading: solid when what holds the route back is in that part.
  const places = data ? routeProblemPlaces(data.launch_check) : { branches: false, merged: false, template: false }
  const sectionToggle = (open: boolean, setOpen: (open: boolean) => void, needsFixing: boolean, testId: string) =>
    canEdit && (
      <Button size="small" type={open || needsFixing ? 'primary' : 'default'} onClick={() => setOpen(!open)} aria-pressed={open} data-testid={testId}>
        {t(open ? 'sectionDone' : 'sectionEdit')}
      </Button>
    )

  const line = (() => {
    if (!data) return null
    const check = data.launch_check
    // 已就緒 needs no way on: 自評表發起 is the next entry in the side menu (使用者 2026-12-01).
    if (row.state.kind === 'ready') return <span style={{ color: INK.green.color }}>{t('line.ready')}</span>
    // How many, not which: the cards below show every 關卡 still empty.
    if (row.state.kind === 'assign') return t('line.assign', { count: check.unassigned_steps.length })
    const problems = launchProblems(tf, { ...check, unassigned_steps: [] })
    return (
      <span style={{ color: INK.red.color }}>
        {t('line.broken')}
        <ul style={{ margin: '2px 0 0', paddingInlineStart: 20 }} data-testid="signoff-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {/* Control points still on 待指定單位 are fixed in the 題庫, not here: only then the way there. */}
        {places.template && (
          <Link to={`/admin/templates/${row.template.id}`} data-testid="signoff-to-template">
            {t('toTemplate')}
          </Link>
        )}
      </span>
    )
  })()

  const columns: ColumnsType<RouteStepRow> = [
    { title: '#', key: 'n', align: 'right', ...NO_WRAP, render: (_: unknown, _row, i) => i + 1 },
    {
      title: tf('stepName'),
      dataIndex: 'name',
      render: (name: string, s) => (
        <>
          {name}
          {s.link && <Tag style={{ marginInlineStart: 8 }}>{tf('linkedTag')}</Tag>}
        </>
      ),
    },
    { title: tf('group'), dataIndex: 'step_group', ...NO_WRAP, render: (g: RouteStepRow['step_group']) => tf(`groups.${g}`) },
    { title: tf('signer'), key: 'signer', width: 300, render: (_: unknown, s) => signer(s, editMerged) },
  ]
  const editingColumns: ColumnsType<RouteStepRow> = [
    { key: 'drag', width: 32, render: (_: unknown, s) => <HolderOutlined {...greyHandle(drag.handleProps(s.id))} aria-label={tf('dragHandle')} /> },
    ...columns,
    {
      key: 'actions',
      title: tf('actions'),
      width: 100,
      // As on 簽核流程管理: a 連動關卡 that follows 權限管理 cannot be changed; one that does not only picks its 簽核人.
      render: (_: unknown, s) =>
        s.link && s.linked_now ? (
          <Tooltip title={tf('linkedActionTip')}>
            <span style={{ color: palette.textTertiary }}>{tf('linkedAction')}</span>
          </Tooltip>
        ) : (
          <Flex gap={12}>
            <Button type="link" size="small" style={LINK_BUTTON} onClick={() => setDialog({ kind: 'edit', step: s })} aria-label={tf('editStep')}>
              {tf('editLink')}
            </Button>
            {!s.link && (
              <Popconfirm title={tf('deleteStepConfirm')} onConfirm={() => withToast(edit.deleteStep.run(s.id))}>
                <Button type="link" size="small" danger style={LINK_BUTTON}>
                  {tf('delete')}
                </Button>
              </Popconfirm>
            )}
          </Flex>
        ),
    },
  ]

  return (
    <Panel title={<RouteTitle row={row} />} actions={sheet} testId="signoff-detail">
      {/* Two message holders: each needs its own key, or React sees one twice. */}
      <Fragment key="route-toast">{holder}</Fragment>
      <Fragment key="assign-toast">{assignToast.holder}</Fragment>
      <RouteLine>{line}</RouteLine>
      {route.isPending ? (
        <Spin />
      ) : route.isError ? (
        <Alert type="warning" showIcon title={errorText(route.error)} />
      ) : !data ? (
        <Alert type="info" showIcon title={tf('notFound')} />
      ) : (
        <Flex vertical gap={14}>
          <section style={{ border: `1px solid ${palette.border}`, borderRadius: palette.radius, paddingInline: 14 }} data-testid="signoff-branches">
            <SectionHeading title={tf('branchesTitle')} hint={t('branchesHint')} action={sectionToggle(editBranches, setBranchesOpen, places.branches, 'signoff-edit-branches')} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, paddingBlock: 14 }}>
              {branches.map((branch) => (
                <RouteBranchCard
                  key={branch.unit.id}
                  branch={branch}
                  editing={editBranches}
                  signer={(step) => signer(step, editBranches)}
                  onAddStep={() => setDialog({ kind: 'addBranchStep', branch })}
                  onEditStep={(step) => setDialog({ kind: 'editBranchStep', branch, step })}
                  onDeleteStep={(step) => withToast(edit.deleteStep.run(step.id))}
                  onSetUp={() => withToast(edit.addBranch.run(branch.unit.id))}
                  onDeleteBranch={() => withToast(edit.deleteBranch.run(branch.unit.id))}
                />
              ))}
            </div>
            <MergeBand units={mergeWaitsFor(branches)} />
          </section>
          <section style={{ border: `1px solid ${palette.border}`, borderRadius: palette.radius, overflow: 'hidden' }} data-testid="signoff-merged">
            <div style={{ paddingInline: 14 }}>
              <SectionHeading
                title={tf('mergedTitle')}
                hint={editMerged ? tf('dragHint') : tf('mergedHint')}
                action={sectionToggle(editMerged, setMergedOpen, places.merged, 'signoff-edit-merged')}
              />
            </div>
            <Table<RouteStepRow>
              rowKey="id"
              size="small"
              pagination={false}
              scroll={{ x: TABLE_MIN_WIDTH }}
              dataSource={merged}
              locale={{ emptyText: tf('noSteps') }}
              onRow={(s) => (editMerged ? drag.itemProps(s.id) : {})}
              columns={editMerged ? editingColumns : columns}
              data-testid="signoff-merged-steps"
            />
            {editMerged && (
              <div style={{ padding: '10px 14px', borderTop: `1px solid ${palette.rowLine}` }}>
                <Button type="dashed" block onClick={() => setDialog({ kind: 'add' })}>
                  {tf('addMergedStep')}
                </Button>
              </div>
            )}
          </section>
          {editBranches || editMerged ? (
            // The whole route, and rarely: only while its structure is open, under everything else.
            <div>
              <Button type="link" danger size="small" style={LINK_BUTTON} onClick={() => setDialog({ kind: 'deleteRoute' })} data-testid="signoff-delete-route">
                {t('deleteRoute')}
              </Button>
            </div>
          ) : (
            <Typography.Text style={{ color: palette.textTertiary, fontSize: textSize(13) }}>{t('footnote', { plant: plant.factory_code })}</Typography.Text>
          )}
        </Flex>
      )}
      {dialog?.kind === 'add' && <RouteStepModal steps={merged} onSave={edit.createStep.run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && (
        <RouteStepModal initial={stepInput(dialog.step)} link={dialog.step.link} steps={merged} onSave={(input) => edit.updateStep.run(dialog.step.id, input)} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'addBranchStep' && (
        <BranchStepModal
          unitName={dialog.branch.unit.name}
          branch={dialog.branch.steps}
          stepCount={steps.length}
          onSave={(input, before) => edit.createStep.run(input, before, dialog.branch.unit.id)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'editBranchStep' && (
        <BranchStepModal
          unitName={dialog.branch.unit.name}
          branch={dialog.branch.steps}
          stepCount={steps.length}
          step={dialog.step}
          onSave={(input) => edit.updateStep.run(dialog.step.id, input)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'deleteRoute' && data && (
        <TypeToDeleteModal
          title={tf('deleteRoute.title', { code: data.template.code, plant: data.plant.factory_code })}
          warning={tf('deleteRoute.warning')}
          details={tf('deleteRoute.contents', { count: steps.length })}
          code={data.template.code}
          onDelete={() => edit.remove.run(data.template.code)}
          onDeleted={() => setDialog(null)}
          onClose={() => setDialog(null)}
          describeError={(error) => routeWriteError(tf, error)}
          testId="signoff-delete-route"
        />
      )}
    </Panel>
  )
}
