import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import type { PickerRow } from '../../../exchange/core'
import type { AssignableStep } from '../../api/assignment'
import { assignmentLayout, assignmentWriteError, missingSteps, type BranchStatus, type Entry } from '../../domain/assignment'
import { formatSigner, nameInBranch } from '../../domain/signoff'
import { useAssignStep } from '../../hooks/useAssignment'
import { useEmployees } from '../../hooks/useEmployeeSearch'
import { useUrlParam } from '../../hooks/useUrlParam'
import { INK, type Ink } from '../../theme'
import { AssignmentSheetActions } from '../AssignmentSheetActions'
import { warnPickNotes } from '../pickNotes'
import type { PickNote } from '../PlantEmployeeSelect'
import { useWriteToast } from '../useWriteToast'
import { PHONE_NUM, PHONE_SUB, PhoneChip, PhoneFoot, PhoneList, PhoneMore, PhoneNote, PhonePicks, PhoneRow } from './kit'
import { SignoffPlantHeading } from './SignoffListPhone'
import { SignoffBar, useSignoffLink, useStartAtTop, type SheetRun } from './SignoffPhoneBar'
import { SignoffFootLink, SignoffMergeLine, SignoffPickButton, SignoffPickSheet, SignoffStepRow, SignoffStepsCard, SignoffUnitHead, STEP_MISSING } from './SignoffStepsPhone'
import { useContentText } from '../../hooks/useContentText'

// 簽核設定's issued 年度 on a phone: the same two levels as 下次發出 (mockups 17, 18), for that year's 自評表. The list says
// which still lack someone; a 自評表 shows its 關卡 as the route does, where only a 稽核主管 or 系統維護員 replaces anyone.

type Tab = 'todo' | 'all'

/** How many 自評表 the list shows before 「再看 n 張」. */
const FIRST_ROWS = 8

/** As on the desktop's cards: 待指派 orange, 已開始 blue, 已指派 and 已核准 green. */
const STATUS_INKS: Record<BranchStatus, Ink> = { unassigned: 'orange', assigned: 'green', started: 'blue', approved: 'green' }

/** The 自評表 on screen is `?form=` (its id), so the way back and a reload keep the level. */
export const ISSUED_FORM_PARAM = 'form'

export function SignoffIssuedPhone({
  plantLabel,
  named,
  factoryCode,
  year,
  entries,
  canChange,
  lead,
  note,
  listBar,
  sheet,
}: {
  /** 「SY 台北總公司」. */
  plantLabel: string
  /** The plant has no strip above to say which it is. */
  named: boolean
  factoryCode: string
  year: number
  entries: Entry[]
  /** Whether 換人 is offered: once the forms are out, only to a 稽核主管 or 系統維護員. */
  canChange: boolean
  lead: string
  /** Under the heading (其他廠區's 年度備註). */
  note?: ReactNode
  /** The list's top bar, with the 指派表's two rows in its 「⋯」 when there is one to hand it. */
  listBar: (sheet?: SheetRun) => ReactNode
  sheet: Omit<Parameters<typeof AssignmentSheetActions>[0], 'trigger'> | null
}) {
  const { t } = useTranslation('signoffSettings')
  const tAssign = useTranslation('assignment').t
  const tContent = useContentText()
  const [formId] = useUrlParam(ISSUED_FORM_PARAM)
  const link = useSignoffLink()
  const navigate = useNavigate()
  const todo = entries.filter((e) => missingSteps(e.steps) > 0)
  const [chosenTab, setTab] = useState<Tab>(todo.length ? 'todo' : 'all')
  const [whole, setWhole] = useState(false)
  // 全部指派好了，待指派這一頁空了，就看全部。
  const tab = chosenTab === 'todo' && todo.length === 0 ? 'all' : chosenTab
  const toForm = (id: string) => link((p) => p.set(ISSUED_FORM_PARAM, id))
  const chosen = entries.find((e) => e.id === formId)

  if (chosen) {
    const after = todo.filter((e) => e.id !== chosen.id)
    // The next one still to assign after this one in the list's order, from the top again at its end.
    const next = after.find((e) => entries.indexOf(e) > entries.indexOf(chosen)) ?? after[0]
    return (
      <IssuedForm
        key={chosen.id}
        entry={chosen}
        factoryCode={factoryCode}
        subtitle={t('phone.formSubtitle', { plant: plantLabel, year })}
        canChange={canChange}
        backTo={link((p) => p.delete(ISSUED_FORM_PARAM))}
        next={next ? { code: next.template_code, to: toForm(next.id) } : null}
      />
    )
  }

  const listed = tab === 'todo' ? todo : entries
  const shown = whole ? listed : listed.slice(0, FIRST_ROWS)
  return (
    <>
      {sheet ? <AssignmentSheetActions {...sheet} trigger={listBar} /> : listBar()}
      <SignoffPlantHeading plant={plantLabel} count={t('phone.forms', { count: entries.length })} named={named} />
      <div style={PHONE_SUB} data-testid="signoff-lead">
        {lead}
      </div>
      {note}
      <PhonePicks
        label={tAssign('forms')}
        value={tab}
        onChange={setTab}
        items={[
          { key: 'todo', label: tAssign('tabs.todo', { count: todo.length }), testId: 'assignment-tab-todo' },
          { key: 'all', label: tAssign('tabs.all', { count: entries.length }), testId: 'assignment-tab-all' },
        ]}
      />
      <PhoneList testId="assignment-forms">
        {shown.map((entry) => {
          const missing = missingSteps(entry.steps)
          return (
            <PhoneRow
              key={entry.id}
              onClick={() => void navigate(toForm(entry.id))}
              title={<b style={PHONE_NUM}>{entry.template_code}</b>}
              sub={tContent(entry.template_name)}
              trail={<PhoneChip tone={missing > 0 ? 'orange' : 'green'}>{missing > 0 ? tAssign('missing', { count: missing }) : tAssign('allAssigned')}</PhoneChip>}
              testId={`assignment-form-${entry.template_code}`}
            />
          )
        })}
      </PhoneList>
      {listed.length > shown.length && (
        <PhoneMore onClick={() => setWhole(true)} testId="assignment-forms-more">
          {t('phone.moreForms', { count: listed.length - shown.length })}
        </PhoneMore>
      )}
    </>
  )
}

/** One issued 自評表's 關卡, assigned with assign_step_signer as on the desktop (AssignmentEntries). */
function IssuedForm({
  entry,
  factoryCode,
  subtitle,
  canChange,
  backTo,
  next,
}: {
  entry: Entry
  factoryCode: string
  subtitle: string
  canChange: boolean
  backTo: string
  next: { code: string; to: string } | null
}) {
  const { t } = useTranslation('signoffSettings')
  const tAssign = useTranslation('assignment').t
  const tContent = useContentText()
  const { branches, merged } = assignmentLayout(entry.steps)
  const assignIssued = useAssignStep()
  const { holder, withToast, messageApi } = useWriteToast((error) => assignmentWriteError(tAssign, error))
  const people = useEmployees(entry.steps.flatMap((s) => s.signer_emp_id ?? []))
  const person = (empId: string) => formatSigner(people.data?.get(empId)?.name, empId)
  const [picking, setPicking] = useState<AssignableStep | null>(null)
  useStartAtTop()

  const assign = async (step: AssignableStep, row: PickerRow, notes: PickNote[]) => {
    const assigned = await withToast(assignIssued.run(step.id, row.emp_id, row.name))
    if (assigned) warnPickNotes(messageApi, tAssign, row, notes, factoryCode)
  }

  const who = (s: AssignableStep): ReactNode => {
    if (s.signer_emp_id) return <span style={PHONE_SUB}>{person(s.signer_emp_id)}</span>
    return (
      <>
        <span style={STEP_MISSING} data-testid={canChange ? undefined : 'step-unassigned'}>
          {t('phone.noSigner')}
        </span>
        {s.vacated_emp_id && (
          <span style={{ ...PHONE_SUB, color: INK.red.color }} data-testid="step-vacant">
            {tAssign('vacant')}　{tAssign('vacatedFrom', { person: s.vacated_name ?? s.vacated_emp_id })}
          </span>
        )}
      </>
    )
  }
  const trail = (s: AssignableStep): ReactNode =>
    s.state === 'done' ? (
      <PhoneChip tone="green" testId="step-signed">
        {tAssign('signed')}
      </PhoneChip>
    ) : (
      canChange && <SignoffPickButton has={s.signer_emp_id !== null} onClick={() => setPicking(s)} />
    )
  const mergedFrom = Math.max(0, ...branches.map((b) => b.steps.length))

  return (
    <>
      <SignoffBar title={`${entry.template_code} ${tContent(entry.template_name)}`} subtitle={subtitle} backTo={backTo} backLabel={t('phone.back')} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="assignment-detail">
        {holder}
        <PhoneNote testId="assignment-hint">{tAssign(canChange ? 'hint' : 'hintReadOnly')}</PhoneNote>
        {entry.open && (
          <PhoneList>
            <PhoneRow to={entry.open.to} title={entry.open.label} testId="assignment-open" />
          </PhoneList>
        )}
        {branches.map((branch) => (
          <SignoffStepsCard
            key={branch.unit}
            testId={`assign-branch-${branch.unit}`}
            head={
              <SignoffUnitHead unit={tContent(branch.unit)}>
                <span style={{ color: INK[STATUS_INKS[branch.status]].color }}>{tAssign(`branch.${branch.status}`)}</span>
              </SignoffUnitHead>
            }
          >
            {branch.steps.map((s, i) => (
              <SignoffStepRow key={s.id} n={i + 1} name={tContent(nameInBranch(s))} has={s.signer_emp_id !== null} sub={who(s)} trail={trail(s)} testId="assign-step" />
            ))}
          </SignoffStepsCard>
        ))}
        {branches.length > 0 && merged.length > 0 && (
          <SignoffMergeLine>{branches.length === 1 ? t('phone.mergeOne') : t('phone.merge', { count: branches.length })}</SignoffMergeLine>
        )}
        {merged.length > 0 && (
          <SignoffStepsCard testId="assign-merged-steps">
            {merged.map((s, i) => (
              <SignoffStepRow
                key={s.id}
                first={i === 0}
                n={mergedFrom + i + 1}
                name={tContent(nameInBranch(s))}
                has={s.signer_emp_id !== null}
                sub={who(s)}
                trail={trail(s)}
                testId="assign-merged"
              />
            ))}
          </SignoffStepsCard>
        )}
      </div>
      <PhoneFoot testId="signoff-foot">
        <SignoffFootLink to={backTo} primary={!next} testId="signoff-back">
          {t('phone.back')}
        </SignoffFootLink>
        {next && (
          <SignoffFootLink to={next.to} primary onward testId="signoff-next">
            {t('phone.nextTodo', { code: next.code })}
          </SignoffFootLink>
        )}
      </PhoneFoot>
      <SignoffPickSheet
        target={picking && { name: tContent(nameInBranch(picking)), current: picking.signer_emp_id ? person(picking.signer_emp_id) : null }}
        factoryCode={factoryCode}
        onClose={() => setPicking(null)}
        onPick={(row, notes) => {
          if (picking) void assign(picking, row, notes)
        }}
      />
    </>
  )
}
