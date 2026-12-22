import { Card, Col, Flex, Row, Typography } from 'antd'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PickerRow } from '../../exchange/core'
import type { AssignableStep } from '../api/assignment'
import { assignmentLayout, assignmentWriteError, missingSteps, type Entry } from '../domain/assignment'
import { formatSigner, nameInBranch } from '../domain/signoff'
import { useAssignStep } from '../hooks/useAssignment'
import { useEmployees } from '../hooks/useEmployeeSearch'
import { INK, palette, textSize } from '../theme'
import { AssignmentBranchCard, StepSigner, type AssignContext } from './AssignmentBranchCard'
import { warnPickNotes } from './pickNotes'
import type { PickNote } from './PlantEmployeeSelect'
import { useWriteToast } from './useWriteToast'
import { useContentText } from '../hooks/useContentText'

// 簽核設定's issued 年度 (Q159, Q164; once 指派簽核人's, #101, Q147): that year's 自評表 and the chosen one's 關卡.

type Tab = 'todo' | 'all'

/** Side padding of the two cards (方向 A, #126, as the mockup): the list's rows and the detail's contents. */
const PAD = { list: 14, detail: 16 }

/**
 * The 年度's 自評表 (待指派 first when there are any) and the chosen one, assigned with assign_step_signer. Re-mounted per
 * plant and 年度. `detailActions`: the 年度's 指派表, at the right of the chosen one's header after 開啟自評表, with the
 * signers it fills in. Both columns' headers are `headHeight` tall, as on 下次發出.
 */
export function EntriesAndBranches({
  entries,
  heading,
  factoryCode,
  canChange,
  detailActions,
  listNote,
  headHeight,
}: {
  entries: Entry[]
  heading: string
  factoryCode: string
  canChange: boolean
  detailActions?: ReactNode
  /** Right under the list's heading (其他廠區's 年度備註). */
  listNote?: ReactNode
  headHeight: number
}) {
  const { t } = useTranslation('assignment')
  const todo = entries.filter((e) => missingSteps(e.steps) > 0)
  const [chosenTab, setTab] = useState<Tab>(todo.length ? 'todo' : 'all')
  const [chosenId, setChosenId] = useState<string | null>(null)
  // 全部指派好了，待指派這一頁空了，就看全部。
  const tab = chosenTab === 'todo' && todo.length === 0 ? 'all' : chosenTab
  const listed = tab === 'todo' ? todo : entries
  const chosen = entries.find((e) => e.id === chosenId) ?? listed[0]
  return (
    <Row gutter={[14, 14]} align="top">
      <Col xs={24} xl={8}>
        <Card style={{ overflow: 'hidden' }} styles={{ body: { padding: 0 } }}>
          {/*
            The heading and the two tabs share one row, underlined like 題庫管理's (#120), and wrap rather than fold
            into 「⋯」 when the column is narrow (English at 1200px); the rows run to the card's edges.
          */}
          <Flex wrap align="center" gap="0 20px" style={{ paddingInline: PAD.list, borderBottom: `1px solid ${palette.border}`, minHeight: headHeight }}>
            <Typography.Title level={3} style={{ margin: 0, fontSize: textSize(14), fontWeight: 600 }}>
              {heading}
            </Typography.Title>
            <TabButton on={tab === 'todo'} onClick={() => setTab('todo')} testId="assignment-tab-todo">
              {t('tabs.todo', { count: todo.length })}
            </TabButton>
            <TabButton on={tab === 'all'} onClick={() => setTab('all')} testId="assignment-tab-all">
              {t('tabs.all', { count: entries.length })}
            </TabButton>
          </Flex>
          {listNote}
          <Flex vertical data-testid="assignment-forms">
            {listed.map((entry, i) => (
              <EntryRow key={entry.id} entry={entry} chosen={entry.id === chosen?.id} last={i === listed.length - 1} onChoose={() => setChosenId(entry.id)} />
            ))}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} xl={16}>
        {chosen && <EntryDetail entry={chosen} factoryCode={factoryCode} canChange={canChange} actions={detailActions} headHeight={headHeight} />}
      </Col>
    </Row>
  )
}

/** 待指派 or 全部: purple and underlined when chosen, as the mockup's tabs. */
function TabButton({ on, onClick, testId, children }: { on: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      data-testid={testId}
      style={{
        padding: '10px 0 8px', border: 'none', borderBottom: `2px solid ${on ? palette.primary : 'transparent'}`, background: 'transparent',
        cursor: 'pointer', font: 'inherit', fontSize: textSize(13), fontWeight: on ? 600 : undefined, color: on ? palette.primary : palette.textSecondary,
      }}
    >
      {children}
    </button>
  )
}

/**
 * A route or 自評表 in the list, one line (~38px): its code and name, cut with … when too long (whole on hover), and
 * 差 n 關 in orange (待處理) or 已指派 in green on the right.
 */
function EntryRow({ entry, chosen, last, onChoose }: { entry: Entry; chosen: boolean; last: boolean; onChoose: () => void }) {
  const { t } = useTranslation('assignment')
  const tContent = useContentText()
  const missing = missingSteps(entry.steps)
  const [ink, status] = missing > 0 ? [INK.orange, t('missing', { count: missing })] : [INK.green, t('allAssigned')]
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={chosen}
      data-testid={`assignment-form-${entry.template_code}`}
      style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, width: '100%', padding: `8px ${PAD.list}px`, textAlign: 'start',
        border: 'none', borderBottom: last ? 'none' : `1px solid ${palette.rowLine}`, cursor: 'pointer', font: 'inherit', color: palette.text,
        background: chosen ? palette.selectedBg : palette.surface,
      }}
    >
      <span
        style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        title={`${entry.template_code} ${tContent(entry.template_name)}`}
      >
        <span style={{ fontSize: textSize(12), color: palette.textTertiary, fontVariantNumeric: 'tabular-nums', marginInlineEnd: 8 }}>{entry.template_code}</span>
        {tContent(entry.template_name)}
      </span>
      <span style={{ flex: 'none', fontSize: textSize(12), color: ink.color }}>{status}</span>
    </button>
  )
}

/**
 * The 分流 cards: four to a row, each a quarter of the width whatever the count (auto-fill keeps the empty tracks);
 * fewer to a row once a quarter is under 170px (a name with its 工號 still fits), one on a phone.
 */
const BRANCH_GRID: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, max(170px, calc((100% - 3 * 12px) / 4))), 1fr))',
  gap: 12,
  alignItems: 'start',
}

/** What the detail says above the 分流: how 指派 works here, or that once the forms are out only a 稽核主管 or 系統維護員 replaces anyone. */
const hintKey = (canChange: boolean) => (canChange ? 'hint' : 'hintReadOnly')

function EntryDetail({
  entry,
  factoryCode,
  canChange,
  actions,
  headHeight,
}: {
  entry: Entry
  factoryCode: string
  canChange: boolean
  actions?: ReactNode
  headHeight: number
}) {
  const { t } = useTranslation('assignment')
  const tContent = useContentText()
  const { branches, merged } = assignmentLayout(entry.steps)
  const assignIssued = useAssignStep()
  const { holder, withToast, messageApi } = useWriteToast((error) => assignmentWriteError(t, error))
  const people = useEmployees(entry.steps.flatMap((s) => s.signer_emp_id ?? []))

  const context: AssignContext = {
    factoryCode,
    canChange,
    person: (empId) => formatSigner(people.data?.get(empId)?.name, empId),
    onAssign: async (step: AssignableStep, row: PickerRow, notes: PickNote[]) => {
      const assigned = await withToast(assignIssued.run(step.id, row.emp_id, row.name))
      if (assigned) warnPickNotes(messageApi, t, row, notes, factoryCode)
      return assigned
    },
  }

  const open = entry.open && (
    <Link to={entry.open.to} style={{ fontSize: textSize(13) }} data-testid="assignment-open">
      {entry.open.label}
    </Link>
  )
  const name = `${entry.template_code} ${tContent(entry.template_name)}`
  return (
    <Card
      size="small"
      title={name}
      extra={
        actions ? (
          <Flex align="center" gap={12} wrap>
            {open}
            {actions}
          </Flex>
        ) : (
          open
        )
      }
      styles={{ header: { paddingInline: PAD.detail, minHeight: headHeight }, body: { padding: `10px ${PAD.detail}px 14px` } }}
      data-testid="assignment-detail"
    >
      {holder}
      <Flex vertical gap={12}>
        <Typography.Text style={{ color: palette.textTertiary, fontSize: textSize(13) }} data-testid="assignment-hint">
          {t(hintKey(canChange))}
        </Typography.Text>
        <div style={BRANCH_GRID}>
          {branches.map((branch) => (
            <AssignmentBranchCard key={branch.unit} branch={branch} context={context} />
          ))}
        </div>
        {/* 廠區經理人 after the 分流 meet: its name on the left, the person or the picker on the right. */}
        {merged.map((step) => (
          <Flex
            key={step.id}
            wrap
            justify="space-between"
            align="center"
            gap="8px 16px"
            style={{ padding: '8px 12px', border: `1px solid ${palette.border}`, borderRadius: palette.radius, fontSize: textSize(13) }}
            data-testid="assign-merged"
          >
            <span style={{ color: palette.textSecondary }}>{tContent(nameInBranch(step))}</span>
            <div style={{ flex: '0 1 280px', minWidth: 220 }}>
              <StepSigner step={step} context={context} />
            </div>
          </Flex>
        ))}
        {canChange && <Typography.Text style={{ color: palette.textTertiary, fontSize: textSize(13) }}>{t('footnote', { plant: factoryCode })}</Typography.Text>}
      </Flex>
    </Card>
  )
}
