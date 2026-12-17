import { FilterOutlined } from '@ant-design/icons'
import { Alert, Breadcrumb, Button, message, Spin } from 'antd'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { shownPlantCode } from '../domain/plantChoice'
import type { Violation } from '../api/answerModel'
import { Link, useParams } from 'react-router'
import { AnswerSheet, type ApproveViolations } from '../components/AnswerSheet'
import { AppShell, type PhoneBar } from '../components/AppShell'
import { AssessmentStatusTag } from '../components/AssessmentStatusTag'
import { ExportPdfButton } from '../components/ExportPdfButton'
import { InfoStrip } from '../components/InfoStrip'
import { PageHeader } from '../components/PageHeader'
import { SignoffFlow } from '../components/SignoffFlow'
import { SignoffHistory } from '../components/SignoffHistory'
import { SignoffPanel } from '../components/SignoffPanel'
import { assessingUnits } from '../domain/answering'
import { errorText } from '../domain/errors'
import { myAnswerStep, myRevisableUnit, mySignStep, routeProgress, signerLabeler } from '../domain/signoff'
import { useAssessment } from '../hooks/useAssessments'
import { useSignerNames } from '../hooks/useEmployeeSearch'
import { useMediaQuery, usePhone } from '../hooks/useMediaQuery'
import { useSignoffHistory } from '../hooks/useSignoff'
import { palette } from '../theme'

/**
 * Wide enough for the 簽核歷程 and the 簽核流程 side by side: below it the compact history would scroll sideways and a
 * three-unit route would not fit (checked at 1200 and 1440 with the side menu open).
 */
const SIDE_BY_SIDE = '(min-width: 1400px)'

/**
 * 自評表 (#4, answering since #5): the frozen snapshot with where it stands and who signs now: one 關卡 after the
 * 匯流, or how many 自評單位 are done while their 分流 run (Q116). When it is the signed-in 自行檢查人員's turn, the
 * control points and 整體結論 of their 自評單位 become inputs; everything else stays read-only. What may be written
 * and whether a submission is complete is decided by the database. A 主管 or 稽核 關卡 whose turn it is gets
 * 核准／退回 (#6); everyone who sees the page sees the 簽核歷程 and the 簽核流程 below the answers (side by side and of
 * one height on a wide screen, the 歷程 scrolling inside; one under the other otherwise) and can 匯出 PDF of the
 * 自評表 as it stands (#7). 方向 A (#131): the facts are one line under the title, and the way back is 首頁, as the side
 * menu calls it. A 部門主管 who may change their unit's answers (Q155) edits them in the sheet and 暫存 them from the
 * 核准／退回 panel, which waits until nothing is unsaved; a 核准 refused over a changed answer is listed in the sheet.
 * On a phone the top bar carries the way back, which 自評表 this is, 只看我的題目 and 匯出 PDF, so the page starts with the
 * answers; someone answering gets the progress strip instead of the line of facts.
 */
export function AssessmentPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const assessment = useAssessment(id)
  const history = useSignoffHistory(id)
  const sideBySide = useMediaQuery(SIDE_BY_SIDE)
  const phone = usePhone()
  // The answers are re-mounted when the signed-in employee's own 關卡 changes (one they answer, or one where they may
  // change answers, Q155), so the inputs start from what was saved; other 分流 moving on, or signing a 關卡 that changes
  // no answers, leaves inputs being filled in alone.
  const sheet = assessment.data
  const sheetKey = sheet
    ? `${sheet.id}:${myAnswerStep(sheet)?.position ?? '-'}:${myRevisableUnit(sheet) !== null ? mySignStep(sheet)?.position : '-'}:${sheet.status}`
    : null
  // 只看我的題目 (#134): off on every visit and every time the answers are re-mounted, not remembered. Here, not in the
  // sheet, because a phone has its button on the top bar: it is on only for the mount it was turned on in.
  const [onlyMineOf, setOnlyMineOf] = useState<string | null>(null)
  const onlyMine = sheetKey !== null && onlyMineOf === sheetKey
  const setOnlyMine = (on: boolean) => setOnlyMineOf(on ? sheetKey : null)
  // Owned here, not by AnswerSheet: a successful 送出 re-mounts the sheet and its message must survive that.
  const [messageApi, messageHolder] = message.useMessage()
  // Between the answer sheet and the 核准／退回 panel of a 部門主管 who may change answers (Q155).
  const [unsaved, setUnsaved] = useState(false)
  const [approveViolations, setApproveViolations] = useState<ApproveViolations | null>(null)
  const saveRef = useRef<(() => Promise<boolean>) | null>(null)
  const onIncomplete = useCallback(
    (violations: Violation[]) => setApproveViolations((prev) => ({ violations, round: (prev?.round ?? 0) + 1 })),
    [],
  )
  const saveFromPanel = useCallback(() => saveRef.current?.() ?? Promise.resolve(false), [])

  const signerNames = useSignerNames(assessment.data)

  const body = (() => {
    // Wait for this visit's own fetch: the answer sheet copies the saved answers into its inputs once, so
    // starting it from the cache of an earlier visit would show answers from before a later 暫存.
    if (assessment.isPending || !assessment.isFetchedAfterMount) return <Spin />
    if (assessment.isError) return <Alert type="warning" showIcon title={errorText(assessment.error)} />
    const a = assessment.data
    // RLS returns nothing both for "does not exist" and "not yours"; the page says so without telling which.
    if (!a) return <Alert type="info" showIcon title={t('assessments.notFound')} data-testid="assessment-not-found" />

    const label = signerLabeler({ signerNames }, history.data ?? [])
    // A 部門主管 who may change their unit's answers before signing (Q155): only they wait for unsaved answers.
    const revisable = myRevisableUnit(a) !== null
    const progress = routeProgress(a)
    const stepText =
      progress.kind === 'step'
        ? t('assessments.currentStepValue', { position: progress.step.position, total: a.assessment_step.length, name: progress.step.name })
        : progress.kind === 'branches'
          ? t('assessments.branchesValue', { done: progress.done, total: progress.total })
          : '—'
    const signer =
      progress.kind === 'step'
        ? progress.step.signer_emp_id ? label(progress.step.signer_emp_id) : t('assessments.unassigned')
        : progress.kind === 'branches'
          ? progress.current.map((s) => t('assessments.branchSigner', { unit: s.branch_unit_name, signer: label(s.signer_emp_id!) })).join('、') || t('assessments.unassigned')
          : '—'

    const answering = myAnswerStep(a) !== null
    const facts = (
      <InfoStrip
        testId="assessment-info"
        items={[
          { key: 'year', label: t('assessments.year'), children: a.annual_cycle.year },
          { key: 'plant', label: t('assessments.plant'), children: shownPlantCode(a.plant.factory_code, a.plant.name) ? `${a.plant.name}（${a.plant.factory_code}）` : a.plant.name },
          { key: 'due', label: t('assessments.dueDate'), children: a.annual_cycle.due_date },
          {
            key: 'status',
            label: t('assessments.status'),
            children: <AssessmentStatusTag status={a.status} />,
          },
          {
            key: 'step',
            label: t('assessments.currentStep'),
            children: <span data-testid="current-step">{stepText}</span>,
          },
          { key: 'signer', label: t('assessments.currentSigner'), children: <span data-testid="current-signer">{signer}</span> },
        ]}
      />
    )
    return (
      <>
        {phone ? (
          // Someone answering sees how far along they are instead (AnswerSheet's strip).
          !answering && facts
        ) : (
          // The facts are one line under the title, the 匯出 PDF beside the title alone (方向 A, #131).
          <div>
            <PageHeader
              title={t('assessments.heading', { year: a.annual_cycle.year, plant: a.plant.name, code: a.template_code, name: a.template_name })}
              titleTestId="assessment-heading"
              extra={<ExportPdfButton assessmentId={a.id} notify={messageApi} />}
            />
            <div style={{ marginTop: 6 }}>{facts}</div>
          </div>
        )}
        <AnswerSheet
          key={sheetKey}
          assessment={a}
          notify={messageApi}
          onlyMine={onlyMine}
          onOnlyMineChange={setOnlyMine}
          onUnsavedChange={setUnsaved}
          approveViolations={approveViolations}
          saveRef={saveRef}
        />
        <div
          style={
            sideBySide
              ? { display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: 16, alignItems: 'stretch' }
              : { display: 'flex', flexDirection: 'column', gap: 16 }
          }
        >
          <SignoffHistory assessmentId={a.id} steps={a.assessment_step} compact={sideBySide} />
          <SignoffFlow assessment={a} />
        </div>
        {a.can_approve && (
          <SignoffPanel
            key={`${a.id}:${mySignStep(a)?.position ?? '-'}`}
            assessment={a}
            notify={messageApi}
            unsaved={revisable && unsaved}
            onIncomplete={onIncomplete}
            onSave={revisable ? saveFromPanel : undefined}
          />
        )}
      </>
    )
  })()

  const shown = assessment.isFetchedAfterMount ? assessment.data : undefined
  const phoneBar: PhoneBar = {
    backTo: '/',
    backLabel: t('assessments.backHome'),
    title: shown ? `${shown.template_code} ${shown.template_name}` : '…',
    subtitle: shown && t('assessments.phoneSubtitle', { year: shown.annual_cycle.year, plant: shown.plant.name }),
    extra: shown && (
      <>
        {/* Only where it changes anything: the employee is answering, and other 自評單位 answer here too. */}
        {myAnswerStep(shown) && assessingUnits(shown).length > 1 && (
          <Button
            type="text"
            icon={<FilterOutlined />}
            aria-label={t('answering:onlyMine')}
            aria-pressed={onlyMine}
            onClick={() => setOnlyMine(!onlyMine)}
            style={onlyMine ? { background: palette.selectedBg, color: palette.selectedText } : undefined}
            data-testid="only-mine"
          />
        )}
        <ExportPdfButton assessmentId={shown.id} notify={messageApi} compact />
      </>
    ),
  }

  return (
    <AppShell phoneBar={phoneBar}>
      {messageHolder}
      {!phone && (
        <Breadcrumb
          items={[
            { title: <Link to="/">{t('app.navHome')}</Link> },
            { title: assessment.data ? `${assessment.data.template_code} ${assessment.data.template_name}` : '…' },
          ]}
        />
      )}
      {body}
    </AppShell>
  )
}
