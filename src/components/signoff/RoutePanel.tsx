import { HolderOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Flex, Popconfirm, Spin, Table, Tag, Tooltip, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Fragment, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PickerRow } from '../../../exchange/core'
import type { RouteStepRow } from '../../api/approvalRoutes'
import type { AssignableStep } from '../../api/assignment'
import type { Plant } from '../../api/plants'
import { assignmentWriteError } from '../../domain/assignment'
import { errorText } from '../../domain/errors'
import { launchProblems, linkedSignerText, mergeWaitsFor, reorderMerged, routeLayout, routeWriteError, stepInput, type Branch } from '../../domain/routes'
import { formatSigner } from '../../domain/signoff'
import { routeProblemPlaces, type SettingsRow } from '../../domain/signoffSettings'
import { useApprovalRoute, useCreateRoute, useRouteEditing } from '../../hooks/useApprovalRoutes'
import { useAssignRouteStep } from '../../hooks/useAssignment'
import { useEmployees } from '../../hooks/useEmployeeSearch'
import { usePhone } from '../../hooks/useMediaQuery'
import { CARD_STYLE, INK, LINK_BUTTON, palette, TABLE_MIN_WIDTH, textSize } from '../../theme'
import { StepSigner, type AssignContext } from '../AssignmentBranchCard'
import { InkDot } from '../InkDot'
import { SignoffNoRoutePhone, SignoffRoutePhone, type SignoffNav } from '../phone/SignoffRoutePhone'
import { warnPickNotes } from '../pickNotes'
import type { PickNote } from '../PlantEmployeeSelect'
import { RouteBranchCard } from '../RouteBranchCard'
import { BranchStepModal } from '../RouteBranchModals'
import { MergeBand, SectionHeading } from '../RouteSections'
import { RouteStepModal } from '../RouteStepModal'
import { NO_WRAP } from '../tableColumns'
import { TypeToDeleteModal } from '../TypeToDeleteModal'
import { greyHandle, useDragReorder } from '../useDragReorder'
import { useWriteToast } from '../useWriteToast'
import { HEAD_HEIGHT, plantText } from './layout'
import { StateMark } from './TemplateList'
import { useContentText } from '../../hooks/useContentText'

/** What the route panel asks in a dialog; the phone's layout opens them too. */
export type RouteDialog =
  | { kind: 'add' }
  | { kind: 'edit'; step: RouteStepRow }
  | { kind: 'addBranchStep'; branch: Branch }
  | { kind: 'editBranchStep'; branch: Branch; step: RouteStepRow }
  | { kind: 'deleteRoute' }

/**
 * The right column's card, where signers are assigned: the chosen 自評範本's name and state as its header, with the plant's
 * 指派表 (下載, 匯入) at its right end; as tall as the list's header so both columns start on one line. What acts on a
 * part of the route sits with that part, below.
 */
function Panel({ title, sheetActions, children }: { title?: ReactNode; sheetActions?: ReactNode; children: ReactNode }) {
  return (
    <Card
      style={CARD_STYLE}
      styles={{ header: { minHeight: HEAD_HEIGHT, paddingInline: 14 }, body: { padding: 14 } }}
      title={title}
      extra={sheetActions}
      data-testid="signoff-detail"
    >
      {children}
    </Card>
  )
}

/** The chosen 自評範本's name and state, as the right column's heading. */
function RouteTitle({ row }: { row: SettingsRow }) {
  const tContent = useContentText()
  const name = `${row.template.code} ${tContent(row.template.name)}`
  return (
    <Flex align="center" gap={10} wrap style={{ paddingBlock: 6 }}>
      {/* A translated name is longer than the 中文 and the header cuts it: the whole on hover. */}
      <span style={{ fontSize: textSize(15), fontWeight: 600 }} title={name} data-testid="signoff-route-title">
        {name}
      </span>
      <span style={{ fontWeight: 400, fontSize: textSize(13) }}>
        <StateMark state={row.state} />
      </span>
    </Flex>
  )
}

/** One line on what to do next, at the top of the route. */
function StatusLine({ children }: { children: ReactNode }) {
  return (
    <div style={{ color: palette.textSecondary, fontSize: textSize(13), paddingBottom: 12 }} data-testid="signoff-route-line">
      {children}
    </div>
  )
}

/**
 * Nothing chosen yet, or a 自評範本 with no route on this plant: 新增流程 for whoever may change this plant's routes
 * (`canCreate`: a 稽核主管, 系統維護員, or the 稽核人員 who runs it, Q144). On a phone, with `phoneNav`, a chosen 自評範本
 * is a level of its own (mockup 18).
 */
export function NoRoutePanel({
  row,
  plant,
  hasRows,
  canCreate,
  onCreated,
  sheetActions,
  phoneNav,
}: {
  row: SettingsRow | undefined
  plant: Plant
  hasRows: boolean
  canCreate: boolean
  onCreated: () => void
  sheetActions: ReactNode
  phoneNav?: SignoffNav
}) {
  const { t } = useTranslation('signoffSettings')
  const tFlows = useTranslation('flows').t
  const create = useCreateRoute()
  const { holder, withToast } = useWriteToast((error) => routeWriteError(tFlows, error))
  const phone = usePhone()
  const createRoute = async (templateId: string) => {
    if (await withToast(create.run(templateId, plant.id))) onCreated()
  }
  if (phone && row && phoneNav) {
    return (
      <SignoffNoRoutePhone row={row} plant={plant} nav={phoneNav} canCreate={canCreate} creating={create.isPending} onCreate={() => void createRoute(row.template.id)}>
        {holder}
      </SignoffNoRoutePhone>
    )
  }
  if (!row) {
    return (
      <Panel sheetActions={sheetActions}>
        {/* A plant without 自評範本 has nothing to pick: the list says so. */}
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
  return (
    <Panel title={<RouteTitle row={row} />} sheetActions={sheetActions}>
      {holder}
      <StatusLine>{canCreate ? t('line.noRoute') : t('line.noRouteReadOnly', { plant: plantText(plant) })}</StatusLine>
      {/* The one thing to do here, right under the line that says so. */}
      {canCreate && (
        <Button
          type="primary"
          loading={create.isPending}
          onClick={() => void createRoute(row.template.id)}
          data-testid="signoff-create-route"
        >
          {tFlows('create')}
        </Button>
      )}
    </Panel>
  )
}

/**
 * A 自評範本's route on this plant: its 分流 and 匯流後 關卡, each with its 簽核人 picked in place (選了就存,
 * assign_route_signer). Each of the two parts has its own 修改 at its heading, which opens that part's structure to change;
 * 刪除這條流程 shows under them while either is open.
 *
 * `canPick`: a 稽核主管, 系統維護員 or this plant's 廠區管理員 (Q147); `canEdit`: whoever may change this plant's routes
 * (a 稽核主管, 系統維護員, or the 稽核人員 who runs it, Q144). Anyone else sees who is on each 關卡. The database decides
 * either way.
 *
 * On a phone, with `phoneNav`, the same route is a level of its own laid out from top to bottom (mockup 18,
 * SignoffRoutePhone): what is written and the dialogs are this panel's, only the layout differs.
 */
export function RoutePanel({
  row,
  routeId,
  plant,
  canPick,
  canEdit,
  startEditing,
  sheetActions,
  phoneNav,
}: {
  row: SettingsRow
  routeId: string
  plant: Plant
  canPick: boolean
  canEdit: boolean
  /** Just made with 新增流程: its 分流 open for change. */
  startEditing: boolean
  sheetActions: ReactNode
  phoneNav?: SignoffNav
}) {
  const { t } = useTranslation('signoffSettings')
  const tFlows = useTranslation('flows').t
  const tAssign = useTranslation('assignment').t
  const route = useApprovalRoute(routeId)
  const edit = useRouteEditing(routeId)
  const assign = useAssignRouteStep()
  const tContent = useContentText()
  const phone = usePhone()
  const [branchesOpen, setBranchesOpen] = useState(startEditing)
  const [mergedOpen, setMergedOpen] = useState(false)
  const editBranches = branchesOpen && canEdit
  const editMerged = mergedOpen && canEdit
  const { holder, withToast } = useWriteToast((error) => routeWriteError(tFlows, error))
  const assignToast = useWriteToast((error) => assignmentWriteError(tAssign, error, false))
  const [dialog, setDialog] = useState<RouteDialog | null>(null)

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

  const context: AssignContext = {
    factoryCode: plant.factory_code,
    canChange: canPick,
    person,
    onAssign: async (step: AssignableStep, picked: PickerRow, notes: PickNote[]) => {
      const assigned = await assignToast.withToast(assign.run(step.id, picked.emp_id, picked.name))
      if (assigned) warnPickNotes(assignToast.messageApi, tAssign, picked, notes, plant.factory_code)
      return assigned
    },
  }
  const assignable = (s: RouteStepRow): AssignableStep => ({
    id: s.id, position: s.position, name: s.name, step_group: s.step_group, link: s.link, signer_emp_id: s.signer_emp_id,
    branch_unit_name: s.branch_unit_id ? (unitName.get(s.branch_unit_id) ?? null) : null,
  })

  // A 連動關卡 that does not follow 人員管理 right now has its 簽核人 chosen here like any other (#190): saved with the step
  // itself, as its 修改 dialog does, since assign_route_signer leaves 連動關卡 alone. That is a change to the route, so
  // only whoever may change it picks there.
  const unlinkedContext: AssignContext = {
    ...context,
    canChange: canEdit,
    onAssign: async (step: AssignableStep, picked: PickerRow, notes: PickNote[]) => {
      const original = steps.find((s) => s.id === step.id)
      const saved = original ? await withToast(edit.updateStep.run(original.id, { ...stepInput(original), signer_emp_id: picked.emp_id })) : false
      if (saved) warnPickNotes(assignToast.messageApi, tAssign, picked, notes, plant.factory_code)
      return saved
    },
  }

  // Who is on a step: picked in place, except while that part's structure is open (then only who it is) and on a 連動關卡
  // that follows 人員管理.
  const signer = (s: RouteStepRow, structureOpen: boolean): ReactNode => {
    if (s.link && s.linked_now) {
      return (
        <span data-testid="step-linked-signer">
          {s.signer_emp_id && `${person(s.signer_emp_id)} `}
          {linkedSignerText(tFlows, s.link, true)}
        </span>
      )
    }
    if (structureOpen) return s.signer_emp_id ? person(s.signer_emp_id) : <InkDot ink="orange">{tFlows('signerUnassigned')}</InkDot>
    if (s.link) {
      return (
        <div data-testid="step-unlinked-signer">
          <StepSigner step={assignable(s)} context={unlinkedContext} />
          <Typography.Text type="secondary" style={{ fontSize: textSize(12) }}>
            {linkedSignerText(tFlows, s.link, false)}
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

  const statusLine = (() => {
    if (!data) return null
    const check = data.launch_check
    // 已就緒 needs no way on: 自評表發起 is the next entry in the side menu (使用者 2026-12-01).
    if (row.state.kind === 'ready') return <span style={{ color: INK.green.color }}>{t('line.ready')}</span>
    // How many, not which: the cards below show every 關卡 still empty.
    if (row.state.kind === 'assign') return t(canPick ? 'line.assign' : 'line.assignReadOnly', { count: check.unassigned_steps.length })
    const problems = launchProblems(tFlows, { ...check, unassigned_steps: [] }, tContent)
    return (
      <span style={{ color: INK.red.color }}>
        {t('line.broken')}
        <ul style={{ margin: '2px 0 0', paddingInlineStart: 20 }} data-testid="signoff-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {/*
          Control points still on 待指定單位 are given this plant's unit in 自評範本管理, not here: only then the way there,
          and only for who may set it (the same people as the route's structure; a 廠區管理員 has no such page).
        */}
        {places.template && canEdit && (
          <Link to={`/admin/template-mgmt?tab=units&template=${row.template.id}&plant=${plant.id}`} data-testid="signoff-to-template">
            {t('toTemplate')}
          </Link>
        )}
      </span>
    )
  })()

  const columns: ColumnsType<RouteStepRow> = [
    { title: '#', key: 'n', align: 'right', ...NO_WRAP, render: (_: unknown, _row, i) => i + 1 },
    {
      title: tFlows('stepName'),
      dataIndex: 'name',
      render: (name: string, s) => (
        <>
          {tContent(name)}
          {s.link && <Tag style={{ marginInlineStart: 8 }}>{tFlows('linkedTag')}</Tag>}
        </>
      ),
    },
    { title: tFlows('group'), dataIndex: 'step_group', ...NO_WRAP, render: (g: RouteStepRow['step_group']) => tFlows(`groups.${g}`) },
    { title: tFlows('signer'), key: 'signer', width: 300, render: (_: unknown, s) => signer(s, editMerged) },
  ]
  const editingColumns: ColumnsType<RouteStepRow> = [
    { key: 'drag', width: 32, render: (_: unknown, s) => <HolderOutlined {...greyHandle(drag.handleProps(s.id))} aria-label={tFlows('dragHandle')} data-testid="step-handle" /> },
    ...columns,
    {
      key: 'actions',
      title: tFlows('actions'),
      width: 100,
      // A 連動關卡 that follows 人員管理 cannot be changed; one that does not only picks its 簽核人 (#190).
      render: (_: unknown, s) =>
        s.link && s.linked_now ? (
          <Tooltip title={tFlows('linkedActionTip')}>
            <span style={{ color: palette.textTertiary }} data-testid="step-linked-action">
              {tFlows('linkedAction')}
            </span>
          </Tooltip>
        ) : (
          <Flex gap={12}>
            <Button type="link" size="small" style={LINK_BUTTON} onClick={() => setDialog({ kind: 'edit', step: s })} aria-label={tFlows('editStep')}>
              {tFlows('editLink')}
            </Button>
            {!s.link && (
              <Popconfirm title={tFlows('deleteStepConfirm')} onConfirm={() => withToast(edit.deleteStep.run(s.id))}>
                <Button type="link" size="small" danger style={LINK_BUTTON}>
                  {tFlows('delete')}
                </Button>
              </Popconfirm>
            )}
          </Flex>
        ),
    },
  ]

  const dialogs = (
    <>
      {dialog?.kind === 'add' && <RouteStepModal steps={merged} onSave={edit.createStep.run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && (
        <RouteStepModal
          initial={stepInput(dialog.step)}
          link={dialog.step.link}
          steps={merged}
          onSave={(input) => edit.updateStep.run(dialog.step.id, input)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'addBranchStep' && (
        <BranchStepModal
          unitName={tContent(dialog.branch.unit.name)}
          branch={dialog.branch.steps}
          stepCount={steps.length}
          onSave={(input, before) => edit.createStep.run(input, before, dialog.branch.unit.id)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'editBranchStep' && (
        <BranchStepModal
          unitName={tContent(dialog.branch.unit.name)}
          branch={dialog.branch.steps}
          stepCount={steps.length}
          step={dialog.step}
          onSave={(input) => edit.updateStep.run(dialog.step.id, input)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'deleteRoute' && data && (
        <TypeToDeleteModal
          title={tFlows('deleteRoute.title', { code: data.template.code, plant: data.plant.factory_code })}
          warning={tFlows('deleteRoute.warning')}
          details={tFlows('deleteRoute.contents', { count: steps.length })}
          code={data.template.code}
          onDelete={() => edit.remove.run(data.template.code)}
          onDeleted={() => setDialog(null)}
          onClose={() => setDialog(null)}
          describeError={(error) => routeWriteError(tFlows, error)}
          testId="signoff-delete-route"
        />
      )}
    </>
  )

  if (phone && phoneNav) {
    return (
      <SignoffRoutePhone
        row={row}
        plant={plant}
        nav={phoneNav}
        loading={route.isPending}
        error={route.isError ? errorText(route.error) : !route.isPending && !data ? tFlows('notFound') : null}
        check={data?.launch_check}
        branches={branches}
        merged={merged}
        canPick={canPick}
        canEdit={canEdit}
        // One 修改流程結構 for both parts: a phone shows the route as one column.
        editing={branchesOpen || mergedOpen}
        onEditing={(on) => {
          setBranchesOpen(on)
          setMergedOpen(on)
        }}
        person={person}
        onAssign={(s, picked, notes) => (s.link ? unlinkedContext : context).onAssign(assignable(s), picked, notes)}
        onDialog={setDialog}
        writes={{
          deleteBranchStep: (step, heir) => withToast(edit.deleteBranchStep.run(step, heir)),
          setUpBranch: (unitId) => withToast(edit.addBranch.run(unitId)),
          deleteBranch: (unitId) => withToast(edit.deleteBranch.run(unitId)),
          deleteStep: (stepId) => withToast(edit.deleteStep.run(stepId)),
          moveMerged: (ids) => withToast(edit.reorderSteps.run(reorderMerged(steps, ids))),
        }}
      >
        <Fragment key="route-toast">{holder}</Fragment>
        <Fragment key="assign-toast">{assignToast.holder}</Fragment>
        {dialogs}
      </SignoffRoutePhone>
    )
  }

  return (
    <Panel title={<RouteTitle row={row} />} sheetActions={sheetActions}>
      {/* Two message holders: each needs its own key, or React sees one twice. */}
      <Fragment key="route-toast">{holder}</Fragment>
      <Fragment key="assign-toast">{assignToast.holder}</Fragment>
      <StatusLine>{statusLine}</StatusLine>
      {route.isPending ? (
        <Spin />
      ) : route.isError ? (
        <Alert type="warning" showIcon title={errorText(route.error)} />
      ) : !data ? (
        <Alert type="info" showIcon title={tFlows('notFound')} />
      ) : (
        <Flex vertical gap={14}>
          <section style={{ border: `1px solid ${palette.border}`, borderRadius: palette.radius, paddingInline: 14 }} data-testid="signoff-branches">
            <SectionHeading title={tFlows('branchesTitle')} hint={t('branchesHint')} action={sectionToggle(editBranches, setBranchesOpen, places.branches, 'signoff-edit-branches')} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, paddingBlock: 14 }}>
              {branches.map((branch) => (
                <RouteBranchCard
                  key={branch.unit.id}
                  branch={branch}
                  editing={editBranches}
                  signer={(step) => signer(step, editBranches)}
                  onAddStep={() => setDialog({ kind: 'addBranchStep', branch })}
                  onEditStep={(step) => setDialog({ kind: 'editBranchStep', branch, step })}
                  onDeleteStep={(step, heir) => withToast(edit.deleteBranchStep.run(step, heir))}
                  onSetUp={() => withToast(edit.addBranch.run(branch.unit.id))}
                  onDeleteBranch={() => withToast(edit.deleteBranch.run(branch.unit.id))}
                />
              ))}
            </div>
            <MergeBand units={mergeWaitsFor(branches).map(tContent)} />
          </section>
          <section style={{ border: `1px solid ${palette.border}`, borderRadius: palette.radius, overflow: 'hidden' }} data-testid="signoff-merged">
            <div style={{ paddingInline: 14 }}>
              <SectionHeading
                title={tFlows('mergedTitle')}
                hint={editMerged ? tFlows('dragHint') : tFlows('mergedHint')}
                action={sectionToggle(editMerged, setMergedOpen, places.merged, 'signoff-edit-merged')}
              />
            </div>
            <Table<RouteStepRow>
              rowKey="id"
              size="small"
              pagination={false}
              scroll={{ x: TABLE_MIN_WIDTH }}
              dataSource={merged}
              locale={{ emptyText: tFlows('noSteps') }}
              onRow={(s) => (editMerged ? drag.itemProps(s.id) : {})}
              columns={editMerged ? editingColumns : columns}
              data-testid="signoff-merged-steps"
            />
            {editMerged && (
              <div style={{ padding: '10px 14px', borderTop: `1px solid ${palette.rowLine}` }}>
                <Button type="dashed" block onClick={() => setDialog({ kind: 'add' })} data-testid="add-step">
                  {tFlows('addMergedStep')}
                </Button>
              </div>
            )}
          </section>
          {(editBranches || editMerged) && (
            // The whole route, and rarely: only while its structure is open, under everything else.
            <div>
              <Button type="link" danger size="small" style={LINK_BUTTON} onClick={() => setDialog({ kind: 'deleteRoute' })} data-testid="signoff-delete-route">
                {t('deleteRoute')}
              </Button>
            </div>
          )}
        </Flex>
      )}
      {dialogs}
    </Panel>
  )
}
