import { CheckCircleOutlined, ExclamationCircleOutlined, LockOutlined } from '@ant-design/icons'
import { Alert, App, Button, Dropdown, Spin } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PickerRow } from '../../../exchange/core'
import type { LaunchCheck, RouteStepRow } from '../../api/approvalRoutes'
import type { Plant } from '../../api/plants'
import { answerHeir, branchState, canDeleteBranchStep, launchProblems, linkedSignerText, mergeWaitsFor, type Branch } from '../../domain/routes'
import { routeProblemPlaces, type SettingsRow } from '../../domain/signoffSettings'
import { INK, palette, textSize } from '../../theme'
import type { PickNote } from '../PlantEmployeeSelect'
import { plantText } from '../signoff/layout'
import type { RouteDialog } from '../signoff/RoutePanel'
import { PHONE_BUTTON, PHONE_BUTTON_SMALL, PHONE_SUB, PhoneFoot, PhoneNote, PhoneSection } from './kit'
import { menuLabel, SignoffBar, useStartAtTop, type SignoffMenu } from './SignoffPhoneBar'
import { SignoffFootLink, SignoffMergeLine, SignoffPickButton, SignoffPickSheet, SignoffStepRow, SignoffStepsCard, SignoffUnitHead, STEP_MISSING } from './SignoffStepsPhone'
import { useContentText } from '../../hooks/useContentText'

// 簽核設定's second level on a phone (mockup 18): one 自評範本's route from top to bottom, the 分流 a card per 單位, the 匯流,
// then the 關卡 after it; 選人／換人 on each, the 稽核室's 連動關卡 locked. What it writes is the route panel's (RoutePanel),
// which hands it down; this only lays it out.

/** Where the level leads: back to the list, and on to the next 自評範本 with someone still to assign. */
export interface SignoffNav {
  backTo: string
  next: { code: string; to: string } | null
}

/** The level's top bar and bottom bar, around whatever it shows: a route, or that there is none yet. */
export function SignoffRouteFrame({
  row,
  plant,
  nav,
  menu,
  children,
}: {
  row: SettingsRow
  plant: Plant
  nav: SignoffNav
  menu?: SignoffMenu
  children: ReactNode
}) {
  const { t } = useTranslation('signoffSettings')
  const tContent = useContentText()
  useStartAtTop()
  return (
    <>
      <SignoffBar
        title={`${row.template.code} ${tContent(row.template.name)}`}
        subtitle={t('phone.routeSubtitle', { plant: plantText(plant) })}
        backTo={nav.backTo}
        backLabel={t('phone.back')}
        menu={menu}
        menuLabel={t('phone.moreRoute')}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="signoff-detail">
        {children}
      </div>
      <PhoneFoot testId="signoff-foot">
        <SignoffFootLink to={nav.backTo} primary={!nav.next} testId="signoff-back">
          {t('phone.back')}
        </SignoffFootLink>
        {nav.next && (
          <SignoffFootLink to={nav.next.to} primary onward testId="signoff-next">
            {t('phone.nextTodo', { code: nav.next.code })}
          </SignoffFootLink>
        )}
      </PhoneFoot>
    </>
  )
}

/** What the route panel writes without a dialog; each resolves once the write is done or refused (and said so). */
export interface RouteWrites {
  deleteBranchStep: (step: RouteStepRow, heir: RouteStepRow | null) => Promise<unknown>
  setUpBranch: (unitId: string) => Promise<unknown>
  deleteBranch: (unitId: string) => Promise<unknown>
  deleteStep: (stepId: string) => Promise<unknown>
  /** The 關卡 after the 匯流 in their new order. */
  moveMerged: (mergedIds: string[]) => Promise<unknown>
}

export function SignoffRoutePhone({
  row,
  plant,
  nav,
  loading,
  error,
  check,
  branches,
  merged,
  canPick,
  canEdit,
  editing,
  onEditing,
  person,
  onAssign,
  onDialog,
  writes,
  children,
}: {
  row: SettingsRow
  plant: Plant
  nav: SignoffNav
  loading: boolean
  /** Why the route could not be read, or that it is not there. */
  error: string | null
  check: LaunchCheck | undefined
  branches: Branch[]
  merged: RouteStepRow[]
  /** May pick the 簽核人 (a 稽核主管, 系統維護員 or the plant's 廠區管理員). */
  canPick: boolean
  /** May change the route's structure (a 稽核主管, 系統維護員 or the 稽核人員 who runs the plant). */
  canEdit: boolean
  editing: boolean
  onEditing: (editing: boolean) => void
  person: (empId: string) => string
  onAssign: (step: RouteStepRow, picked: PickerRow, notes: PickNote[]) => Promise<unknown>
  onDialog: (dialog: RouteDialog) => void
  writes: RouteWrites
  /** The panel's toasts and dialogs. */
  children: ReactNode
}) {
  const { t } = useTranslation('signoffSettings')
  const tFlows = useTranslation('flows').t
  const tContent = useContentText()
  const { modal } = App.useApp()
  const [picking, setPicking] = useState<RouteStepRow | null>(null)
  const structureOpen = editing && canEdit

  const menu: SignoffMenu = canEdit && !loading && !error
    ? [
        { key: 'edit', label: menuLabel('signoff-edit-structure', t(structureOpen ? 'phone.editDone' : 'phone.editStructure')), onClick: () => onEditing(!structureOpen) },
        { key: 'delete', danger: true, label: menuLabel('signoff-delete-route', t('phone.deleteRoute')), onClick: () => onDialog({ kind: 'deleteRoute' }) },
      ]
    : []

  /** A 連動關卡 that follows 人員管理 is never picked here; one that does not is part of the route, so whoever may change it picks. */
  const follows = (s: RouteStepRow) => Boolean(s.link && s.linked_now)
  const mayPick = (s: RouteStepRow) => !structureOpen && !follows(s) && (s.link ? canEdit : canPick)

  const who = (s: RouteStepRow): ReactNode => {
    const name = s.signer_emp_id ? person(s.signer_emp_id) : null
    if (follows(s)) {
      return (
        <span style={PHONE_SUB} data-testid="step-linked-signer">
          {name && `${name}　・`}
          {t('phone.linked')}
        </span>
      )
    }
    const words = name ? (
      <span style={PHONE_SUB}>{name}</span>
    ) : (
      <span style={STEP_MISSING} data-testid={mayPick(s) || structureOpen ? undefined : 'step-unassigned'}>
        {t('phone.noSigner')}
      </span>
    )
    if (!s.link) return words
    return (
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid="step-unlinked-signer">
        {words}
        <span style={PHONE_SUB}>{linkedSignerText(tFlows, s.link, false)}</span>
      </span>
    )
  }

  const confirmDelete = (title: string, run: () => Promise<unknown>) =>
    modal.confirm({ title, okButtonProps: { danger: true }, okText: tFlows('delete'), onOk: run })

  /** What 修改 on a 關卡 offers while the structure is open. */
  const stepMenu = (name: string, items: SignoffMenu) =>
    items.length > 0 && (
      <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
        <Button style={{ ...PHONE_BUTTON_SMALL, flex: 'none' }} aria-label={t('phone.stepMenu', { step: name })} data-testid="step-edit">
          {tFlows('editLink')}
        </Button>
      </Dropdown>
    )

  const branchStepMenu = (branch: Branch, s: RouteStepRow): SignoffMenu => {
    const heir = answerHeir(branch.steps, s)
    return [
      { key: 'edit', label: menuLabel('step-edit-open', tFlows('editStep')), onClick: () => onDialog({ kind: 'editBranchStep', branch, step: s }) },
      ...(canDeleteBranchStep(branch.steps, s)
        ? [
            {
              key: 'delete',
              danger: true,
              label: menuLabel('step-delete', tFlows('delete')),
              onClick: () =>
                confirmDelete(heir ? tFlows('deleteAnswerStepConfirm', { step: tContent(s.name), heir: tContent(heir.name) }) : tFlows('deleteStepConfirm'), () => writes.deleteBranchStep(s, heir)),
            },
          ]
        : []),
    ]
  }

  const move = (i: number, by: -1 | 1) => {
    const ids = merged.map((s) => s.id)
    const [id] = ids.splice(i, 1)
    ids.splice(i + by, 0, id!)
    return writes.moveMerged(ids)
  }
  const mergedStepMenu = (s: RouteStepRow, i: number): SignoffMenu => [
    // A 連動關卡 that follows 人員管理 cannot be changed, only moved; one that does not only picks its 簽核人 (#190).
    ...(follows(s) ? [] : [{ key: 'edit', label: menuLabel('step-edit-open', tFlows('editStep')), onClick: () => onDialog({ kind: 'edit', step: s }) }]),
    { key: 'up', disabled: i === 0, label: menuLabel('step-up', t('phone.moveUp')), onClick: () => void move(i, -1) },
    { key: 'down', disabled: i === merged.length - 1, label: menuLabel('step-down', t('phone.moveDown')), onClick: () => void move(i, 1) },
    ...(s.link ? [] : [{ key: 'delete', danger: true, label: menuLabel('step-delete', tFlows('delete')), onClick: () => confirmDelete(tFlows('deleteStepConfirm'), () => writes.deleteStep(s.id)) }]),
  ]

  const trail = (s: RouteStepRow, items: SignoffMenu): ReactNode => {
    if (structureOpen) return stepMenu(tContent(s.name), items)
    if (follows(s)) return <LockOutlined role="img" aria-label={tFlows('linkedActionTip')} style={{ flex: 'none', color: palette.dashed, fontSize: textSize(16) }} />
    return mayPick(s) && <SignoffPickButton has={s.signer_emp_id !== null} onClick={() => setPicking(s)} />
  }

  // The 關卡 after the 匯流 count on from the longest 分流, as the route reads from top to bottom.
  const mergedFrom = Math.max(0, ...branches.map((b) => b.steps.length))
  const waits = mergeWaitsFor(branches)

  return (
    <SignoffRouteFrame row={row} plant={plant} nav={nav} menu={menu}>
      {children}
      <RouteStatus row={row} plant={plant} check={check} canPick={canPick} canEdit={canEdit} />
      {structureOpen && (
        <PhoneNote
          tone="purple"
          action={
            <Button style={{ ...PHONE_BUTTON_SMALL, flex: 'none' }} onClick={() => onEditing(false)} data-testid="signoff-edit-done">
              {t('phone.editDone')}
            </Button>
          }
          testId="signoff-editing"
        >
          {t('phone.editing')}
        </PhoneNote>
      )}
      {loading ? (
        <Spin />
      ) : error !== null ? (
        <Alert type="warning" showIcon title={error} />
      ) : (
        <>
          {branches.length > 0 && <PhoneSection testId="signoff-branches-title">{t('phone.branches')}</PhoneSection>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="signoff-branches">
            {branches.map((branch) => {
              const state = branchState(branch)
              const { unit, steps } = branch
              return (
                <SignoffStepsCard
                  key={unit.id}
                  testId={`branch-${unit.name}`}
                  edge={state === 'set' ? undefined : { borderStyle: 'dashed', borderColor: INK.red.color }}
                  head={
                    <SignoffUnitHead unit={tContent(unit.name)}>
                      {state === 'set' ? (
                        tFlows('stepCount', { count: steps.length })
                      ) : (
                        <span style={{ color: INK.red.color }}>{tFlows(state === 'missing' ? 'missingTag' : 'unusedTag')}</span>
                      )}
                    </SignoffUnitHead>
                  }
                  foot={
                    (state !== 'set' || structureOpen) && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: steps.length > 0 ? 4 : 0 }}>
                        {state !== 'set' && <span style={{ ...PHONE_SUB, color: palette.textSecondary }}>{tFlows(state === 'missing' ? 'missingNote' : 'unusedNote')}</span>}
                        {structureOpen && state === 'set' && (
                          <Button type="dashed" block style={PHONE_BUTTON} onClick={() => onDialog({ kind: 'addBranchStep', branch })} data-testid="add-branch-step">
                            {tFlows('addBranchStep')}
                          </Button>
                        )}
                        {structureOpen && state === 'missing' && (
                          <Button type="dashed" block style={PHONE_BUTTON} onClick={() => void writes.setUpBranch(unit.id)} data-testid="set-up-branch">
                            {tFlows('setUpBranch')}
                          </Button>
                        )}
                        {structureOpen && state === 'unused' && steps.length > 0 && (
                          <Button
                            danger
                            block
                            style={PHONE_BUTTON}
                            onClick={() => confirmDelete(tFlows('deleteBranchConfirm', { unit: tContent(unit.name) }), () => writes.deleteBranch(unit.id))}
                            data-testid="delete-branch"
                          >
                            {tFlows('deleteBranch')}
                          </Button>
                        )}
                      </div>
                    )
                  }
                >
                  {steps.map((s, i) => (
                    <SignoffStepRow key={s.id} n={i + 1} name={tContent(s.name)} has={s.signer_emp_id !== null} sub={who(s)} trail={trail(s, branchStepMenu(branch, s))} testId="branch-step" />
                  ))}
                </SignoffStepsCard>
              )
            })}
          </div>
          <SignoffMergeLine>{waits.length === 0 ? tFlows('mergeBandNone') : waits.length === 1 ? t('phone.mergeOne') : t('phone.merge', { count: waits.length })}</SignoffMergeLine>
          <SignoffStepsCard
            testId="signoff-merged-steps"
            foot={
              structureOpen && (
                <Button type="dashed" block style={{ ...PHONE_BUTTON, marginTop: merged.length > 0 ? 4 : 10 }} onClick={() => onDialog({ kind: 'add' })} data-testid="add-step">
                  {tFlows('addMergedStep')}
                </Button>
              )
            }
          >
            {merged.map((s, i) => (
              <SignoffStepRow
                key={s.id}
                first={i === 0}
                n={mergedFrom + i + 1}
                name={tContent(s.name)}
                has={s.signer_emp_id !== null}
                sub={who(s)}
                trail={trail(s, mergedStepMenu(s, i))}
                testId="merged-step"
              />
            ))}
            {merged.length === 0 && !structureOpen && <li style={{ ...PHONE_SUB, padding: '10px 0' }}>{tFlows('noSteps')}</li>}
          </SignoffStepsCard>
        </>
      )}
      <SignoffPickSheet
        target={picking && { name: tContent(picking.name), current: picking.signer_emp_id ? person(picking.signer_emp_id) : null }}
        factoryCode={plant.factory_code}
        onClose={() => setPicking(null)}
        onPick={(picked, notes) => {
          if (picking) void onAssign(picking, picked, notes)
        }}
      />
    </SignoffRouteFrame>
  )
}

/** What the route still needs, at the top: who is missing (orange), what to fix in it (red), or that it passes (green). */
function RouteStatus({ row, plant, check, canPick, canEdit }: { row: SettingsRow; plant: Plant; check: LaunchCheck | undefined; canPick: boolean; canEdit: boolean }) {
  const { t } = useTranslation('signoffSettings')
  const tFlows = useTranslation('flows').t
  const tContent = useContentText()
  if (!check) return null
  if (row.state.kind === 'ready') {
    return (
      <PhoneNote tone="green" icon={<CheckCircleOutlined />} testId="signoff-route-line">
        <b>{t('line.ready')}</b>
      </PhoneNote>
    )
  }
  if (row.state.kind === 'assign') {
    return (
      <PhoneNote tone="orange" icon={<ExclamationCircleOutlined />} testId="signoff-route-line">
        <b style={{ display: 'block' }}>{t('phone.missingTitle', { count: check.unassigned_steps.length })}</b>
        {t(canPick ? 'phone.missingBody' : 'phone.missingBodyReadOnly')}
      </PhoneNote>
    )
  }
  const places = routeProblemPlaces(check)
  return (
    <PhoneNote tone="red" icon={<ExclamationCircleOutlined />} testId="signoff-route-line">
      <b style={{ display: 'block' }}>{t('line.broken')}</b>
      <ul style={{ margin: '2px 0 0', paddingInlineStart: 18 }} data-testid="signoff-problems">
        {launchProblems(tFlows, { ...check, unassigned_steps: [] }, tContent).map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      {/* Control points still on 待指定單位 are given this plant's unit in 自評範本管理, by whoever may change the route. */}
      {places.template && canEdit && (
        <Link to={`/admin/template-mgmt?tab=units&template=${row.template.id}&detail=${plant.id}`} data-testid="signoff-to-template">
          {t('toTemplate')}
        </Link>
      )}
    </PhoneNote>
  )
}

/** A 自評範本 without a route on this plant: that there is none, and 新增流程 for whoever may make one. */
export function SignoffNoRoutePhone({
  row,
  plant,
  nav,
  canCreate,
  creating,
  onCreate,
  children,
}: {
  row: SettingsRow
  plant: Plant
  nav: SignoffNav
  canCreate: boolean
  creating: boolean
  onCreate: () => void
  /** The panel's toast. */
  children: ReactNode
}) {
  const { t } = useTranslation('signoffSettings')
  const tFlows = useTranslation('flows').t
  return (
    <SignoffRouteFrame row={row} plant={plant} nav={nav}>
      {children}
      <PhoneNote tone="red" icon={<ExclamationCircleOutlined />} testId="signoff-route-line">
        <b style={{ display: 'block' }}>{t('phone.noRoute')}</b>
        {canCreate ? t('line.noRoute') : t('line.noRouteReadOnly', { plant: plantText(plant) })}
      </PhoneNote>
      {canCreate && (
        <Button type="primary" block style={PHONE_BUTTON} loading={creating} onClick={onCreate} data-testid="signoff-create-route">
          {tFlows('create')}
        </Button>
      )}
    </SignoffRouteFrame>
  )
}
