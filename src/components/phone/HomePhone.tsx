import { ClockCircleOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { MyAssessment } from '../../api/myAssessmentsQuery'
import type { TrackingRow } from '../../api/tracking'
import { errorText } from '../../domain/errors'
import { dueLevel, isMyTurn, myStatus, plantsProgress, todoAction, type MyStatus } from '../../domain/home'
import { plantCodeName, shownPlantCode } from '../../domain/plantChoice'
import { summaryPath, summaryPlantLabel } from '../../domain/summary'
import { daysAtStep, DWELL_THRESHOLDS } from '../../domain/tracking'
import { useMyAssessments, useMyPastClosedCount } from '../../hooks/useMyAssessments'
import { useMySummaries } from '../../hooks/useSummary'
import { useMyAuditRole } from '../../hooks/useMyAuditRole'
import { useLatestTracking } from '../../hooks/useTracking'
import { INK, palette, STAGE_FILL, textSize, type Ink } from '../../theme'
import { AssignmentReminder } from '../AssignmentReminder'
import { ApprovalReminder } from '../tplmgmt/ApprovalReminder'
import {
  PHONE_BUTTON, PHONE_ELLIPSIS, PHONE_H2, PHONE_NUM, PHONE_SUB, PhoneCard, PhoneChip, PhoneDot, PhoneHero, PhoneList, PhoneMeter, PhoneMore, PhoneRow, PhoneSection, PhoneTile,
  PhoneTiles,
} from './kit'

/** The order of the legend and of a bar's parts, left to right (mockup 12): 填寫中, 簽核中, 結案. */
const STAGES = ['filling', 'signing', 'closed'] as const
const STATUS_TONE: Record<MyStatus, Ink> = { my_turn: 'orange', upcoming: 'grey', done: 'blue', closed: 'green' }
/** How many overdue 範本編號 a plant's warning names before 「…」. */
const NAMED_OVERDUE = 3

const sheetTitle = (a: Pick<MyAssessment, 'template_code' | 'template_name'>) => `${a.template_code} ${a.template_name}`

/**
 * 首頁 on a phone (mockups 03 and 12): what to do today comes first. A white block greets and counts (待處理, 還沒輪到我,
 * 我已完成); each 自評表 waiting for the employee is a card saying whether it is to fill in or to sign, how long is left
 * and how far along, with one wide button into it; the ones whose turn has not come are a row each. Whoever sees 進度追蹤
 * gets 各廠填單進度 above those: how much of the year is 結案 as one number and one bar, then a bar per plant with what is
 * overdue named. The rows are the same as the desktop cards' (my_assessment, tracking_assessment).
 */
export function HomePhone({ greeting, empId, seesTracking }: { greeting: string; empId: string | undefined; seesTracking: boolean }) {
  const { t } = useTranslation('home')
  const assessments = useMyAssessments(empId)
  const pastClosed = useMyPastClosedCount(empId)
  const [showDone, setShowDone] = useState(false)
  const rows = assessments.data ?? []
  const todo = rows.filter(isMyTurn)
  const upcoming = rows.filter((r) => r.my_part === 'upcoming')
  const done = rows.filter((r) => r.my_part === 'done')
  // The year the employee is working on: the newest among what waits for them, else among all their rows.
  const current = [...(todo.length ? todo : rows)].sort((a, b) => b.year - a.year || a.due_date.localeCompare(b.due_date))[0]

  return (
    <>
      <PhoneHero style={{ padding: '16px var(--csa-gutter)', gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: textSize(20), fontWeight: 700, lineHeight: 1.3, color: palette.text }} data-testid="greeting">
            {greeting}
          </h1>
          {seesTracking ? (
            <AuditLine />
          ) : (
            current && (
              <div style={PHONE_SUB} data-testid="home-year-line">
                {t('phone.yearLine', { year: current.year, due: current.due_date })}
              </div>
            )
          )}
        </div>
        {seesTracking ? (
          <AuditTiles toSign={todo.length} upcoming={upcoming.length} />
        ) : (
          <PhoneTiles testId="home-tiles">
            <PhoneTile value={todo.length} name={t('phone.tiles.todo')} tone={todo.length ? 'purple' : undefined} testId="home-tile-todo" />
            <PhoneTile value={upcoming.length} name={t('phone.tiles.upcoming')} testId="home-tile-upcoming" />
            <PhoneTile value={done.length} name={t('phone.tiles.done')} testId="home-tile-done" />
          </PhoneTiles>
        )}
      </PhoneHero>
      <AssignmentReminder />
      <ApprovalReminder />
      <SummariesToSign empId={empId} />
      {seesTracking && <PlantsProgress />}
      {assessments.isPending ? (
        <Spin style={{ alignSelf: 'center', margin: 24 }} />
      ) : assessments.isError ? (
        <Alert type="warning" showIcon title={errorText(assessments.error)} />
      ) : (
        <>
          <PhoneSection>{t('phone.tiles.todo')}</PhoneSection>
          {todo.length === 0 ? (
            <PhoneCard kind="muted">
              <span style={PHONE_SUB} data-testid="my-todo-empty">
                {t('mine.empty.todo')}
              </span>
            </PhoneCard>
          ) : (
            todo.map((a) => <TaskCard key={a.assessment_id} assessment={a} />)
          )}
          {upcoming.length > 0 && (
            <>
              <PhoneSection>{t('phone.tiles.upcoming')}</PhoneSection>
              <PhoneList testId="home-upcoming">
                {upcoming.map((a) => (
                  <PhoneRow
                    key={a.assessment_id}
                    to={a.can_open ? `/assessments/${a.assessment_id}` : undefined}
                    title={sheetTitle(a)}
                    sub={a.can_open && a.current_step_name ? t('phone.stepNow', { step: a.current_step_name, plant: plantCodeName(a.factory_code, a.plant_name) }) : t('phone.notOpenYet', { plant: plantCodeName(a.factory_code, a.plant_name) })}
                    testId={a.can_open ? 'my-assessment' : 'my-assessment-unopened'}
                  />
                ))}
              </PhoneList>
            </>
          )}
          {done.length > 0 &&
            (showDone ? (
              <>
                <PhoneSection>{t('phone.tiles.done')}</PhoneSection>
                <PhoneList testId="home-done">
                  {done.map((a) => {
                    const status = myStatus(a)
                    return (
                      <PhoneRow
                        key={a.assessment_id}
                        to={`/assessments/${a.assessment_id}`}
                        title={sheetTitle(a)}
                        sub={t('phone.meta', { year: a.year, plant: plantCodeName(a.factory_code, a.plant_name) })}
                        trail={<PhoneChip tone={STATUS_TONE[status]}>{t(`mine.statuses.${status}`)}</PhoneChip>}
                        testId="my-assessment"
                      />
                    )
                  })}
                </PhoneList>
              </>
            ) : (
              <PhoneMore onClick={() => setShowDone(true)} testId="home-show-done">
                {t('phone.showDone', { count: done.length })}
              </PhoneMore>
            ))}
          {(pastClosed.data ?? 0) > 0 && (
            <Link to="/records" style={{ alignSelf: 'center', fontSize: textSize(12) }} data-testid="my-past-closed">
              {t('mine.pastClosed', { count: pastClosed.data })}
            </Link>
          )}
        </>
      )}
    </>
  )
}

/** How many 自評表 of the newest 年度 have stayed at one 關卡 that long (停留天數, from the database). */
const stuckCount = (rows: readonly TrackingRow[]) => rows.filter((r) => r.status !== 'closed' && daysAtStep(r) >= DWELL_THRESHOLDS.long).length

/** Under a 稽核's greeting (mockup 12): their role and how many plants they look after, instead of the 年度 line. */
function AuditLine() {
  const { t } = useTranslation('home')
  const role = useMyAuditRole()
  const tracking = useLatestTracking()
  const plants = new Set(tracking.rows.map((r) => r.plant_id)).size
  const parts = [role.data ? t(`access:role.${role.data}`) : null, plants ? t('phone.plantsLookedAfter', { count: plants }) : null].filter(Boolean)
  if (!parts.length) return null
  return (
    <div style={PHONE_SUB} data-testid="home-audit-line">
      {parts.join(t('phone.separator'))}
    </div>
  )
}

/** A 稽核's three numbers (mockup 12): what waits for them to sign, what has stayed too long at one 關卡, what is not their turn yet. */
function AuditTiles({ toSign, upcoming }: { toSign: number; upcoming: number }) {
  const { t } = useTranslation('home')
  const tracking = useLatestTracking()
  const stuck = stuckCount(tracking.rows)
  return (
    <PhoneTiles testId="home-tiles">
      <PhoneTile value={toSign} name={t('phone.tiles.toSign')} tone={toSign ? 'purple' : undefined} testId="home-tile-todo" />
      <PhoneTile value={stuck} name={t('phone.tiles.stuck', { days: DWELL_THRESHOLDS.long })} tone={stuck ? 'orange' : undefined} testId="home-tile-stuck" />
      <PhoneTile value={upcoming} name={t('phone.tiles.upcoming')} testId="home-tile-upcoming" />
    </PhoneTiles>
  )
}

/** How long until the 截止日, on its meaning's tint: red once past, orange when close, nothing while it is far. */
function DueChip({ assessment: a }: { assessment: MyAssessment }) {
  const { t } = useTranslation('home')
  const level = dueLevel(a.due_in_days)
  if (level === null) return <span style={{ ...PHONE_SUB, ...PHONE_NUM }}>{a.due_date}</span>
  return (
    <PhoneChip tone={level === 'overdue' ? 'red' : 'orange'} icon={<ClockCircleOutlined />} testId={level === 'overdue' ? 'due-overdue' : 'due-soon'}>
      {level === 'overdue' ? t('phone.overdue', { count: -a.due_in_days }) : a.due_in_days === 0 ? t('mine.dueToday') : t('phone.dueLeft', { count: a.due_in_days })}
    </PhoneChip>
  )
}

/** One 自評表 waiting for the employee: what to do, by when, how far along, and the one button that goes there. */
function TaskCard({ assessment: a }: { assessment: MyAssessment }) {
  const { t } = useTranslation('home')
  const action = todoAction(a)
  const fill = a.my_part === 'fill'
  const total = a.my_question_count ?? 0
  const answered = a.my_answered ?? 0
  return (
    <PhoneCard testId="home-task">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <PhoneChip tone={fill ? 'purple' : 'blue'}>{t(`phone.kind.${fill ? 'fill' : 'sign'}`)}</PhoneChip>
        <span style={{ flex: 1 }} />
        <DueChip assessment={a} />
      </div>
      <div>
        <h3 style={PHONE_H2}>{sheetTitle(a)}</h3>
        <div style={PHONE_SUB}>
          {t('phone.meta', { year: a.year, plant: plantCodeName(a.factory_code, a.plant_name) })}
          {!fill && a.current_step_name ? `・${a.current_step_name}` : ''}
        </div>
      </div>
      {fill && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <PhoneMeter parts={[{ value: answered, color: palette.primary }]} total={total} />
          <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }} data-testid="my-progress">
            {a.my_started ? t('mine.answered', { answered, total }) : t('mine.notStarted')}
          </span>
        </div>
      )}
      <Link to={`/assessments/${a.assessment_id}`} data-testid="my-action">
        <Button type="primary" block tabIndex={-1} style={{ ...PHONE_BUTTON, fontWeight: 700 }}>
          {t(`mine.actions.${action}`)}
        </Button>
      </Link>
    </PhoneCard>
  )
}

/** A 董事長's 自評彙整 (Q174): the ones waiting for them as cards with the button to sign; nothing for anyone else. */
function SummariesToSign({ empId }: { empId: string | undefined }) {
  const { t } = useTranslation('summary')
  const mine = useMySummaries(empId)
  if (!mine.data?.length) return null
  return (
    <>
      <PhoneSection>{t('mine.title')}</PhoneSection>
      <PhoneList testId="my-summaries">
        {mine.data.map((r) => (
          <PhoneRow
            key={r.summary_id}
            to={summaryPath(r.year, r.factory_code)}
            title={t('mine.item', { year: r.year, plant: summaryPlantLabel(r.factory_code, r.plant_name, t('allPlants')) })}
            sub={t(`mine.statuses.${r.status}`)}
            trail={r.status === 'signing' ? <PhoneChip tone="orange">{t('mine.sign')}</PhoneChip> : undefined}
            testId={`my-summary-${r.factory_code}-${r.year}`}
          />
        ))}
      </PhoneList>
    </>
  )
}

/** 各廠填單進度 (mockup 12): the newest 年度 as one number and one bar, then a row per plant. */
function PlantsProgress() {
  const { t } = useTranslation('home')
  const tracking = useLatestTracking()
  const head = (
    <PhoneSection
      extra={
        <Link to="/admin/tracking" style={{ fontSize: textSize(12), fontWeight: 500 }} data-testid="plant-progress-link">
          {t('plants.toTracking')} <RightOutlined style={{ fontSize: textSize(9) }} />
        </Link>
      }
    >
      {tracking.year === null ? t('plants.titleNoYear') : t('phone.progressTitle', { year: tracking.year })}
    </PhoneSection>
  )
  let body: ReactNode
  if (tracking.isPending) body = <Spin style={{ alignSelf: 'center', margin: 16 }} />
  else if (tracking.error) body = <Alert type="warning" showIcon title={errorText(tracking.error)} />
  else if (tracking.rows.length === 0)
    body = (
      <PhoneCard kind="muted">
        <span style={PHONE_SUB}>{t('plants.empty')}</span>
      </PhoneCard>
    )
  else body = <PlantsProgressBody rows={tracking.rows} />
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="plant-progress">
      {head}
      {body}
    </div>
  )
}

function PlantsProgressBody({ rows }: { rows: readonly TrackingRow[] }) {
  const { t } = useTranslation('home')
  const { total, plants, overdueFilling } = plantsProgress(rows)
  const stuck = stuckCount(rows)
  const percent = total.total ? Math.round((total.closed / total.total) * 100) : 0
  const parts = (c: { filling: number; signing: number; closed: number }) => STAGES.map((s) => ({ value: c[s], color: STAGE_FILL[s] }))
  return (
    <>
      <PhoneCard gap={12}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          <b style={{ fontSize: textSize(32), lineHeight: 1.1, ...PHONE_NUM }}>
            {percent}
            <span style={{ fontSize: textSize(16) }}>%</span>
          </b>
          <span style={{ ...PHONE_SUB, flex: 1, minWidth: 0, paddingBottom: 4 }} data-testid="plant-progress-total">
            {t('phone.closedOf', { closed: total.closed, total: total.total })}
          </span>
          {overdueFilling.length > 0 && (
            <PhoneChip tone="red" icon={<WarningOutlined />} testId="plant-progress-overdue">
              {t('phone.overdueChip', { count: overdueFilling.length })}
            </PhoneChip>
          )}
        </div>
        <div style={{ display: 'flex' }}>
          <PhoneMeter parts={parts(total)} total={total.total} height={8} label={t('phone.closedOf', { closed: total.closed, total: total.total })} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
          {STAGES.map((stage) => (
            <span key={stage} style={{ ...PHONE_SUB, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <PhoneDot color={STAGE_FILL[stage]} />
              {t(`plants.${stage}`)}
              <b style={{ ...PHONE_NUM, color: palette.text }} data-testid={`plant-progress-${stage}`}>
                {total[stage]}
              </b>
            </span>
          ))}
          {stuck > 0 && (
            <span style={{ ...PHONE_SUB, display: 'inline-flex', alignItems: 'center', gap: 5 }} data-testid="plant-progress-stuck">
              {t('phone.stuck', { days: DWELL_THRESHOLDS.long })}
              <b style={{ ...PHONE_NUM, color: palette.text }}>{stuck}</b>
            </span>
          )}
        </div>
      </PhoneCard>
      <PhoneList>
        {plants.map((plant) => {
          const late = overdueFilling.filter((r) => r.plant_id === plant.id)
          return (
            <PhoneRow
              key={plant.id}
              to="/admin/tracking"
              arrow={false}
              top
              lead={<b style={{ minWidth: 30, fontSize: textSize(13) }}>{shownPlantCode(plant.factory_code, plant.name)}</b>}
              title={
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ ...PHONE_ELLIPSIS, flex: 1, minWidth: 0, fontWeight: 400 }}>{plant.name}</span>
                  <span style={{ ...PHONE_NUM, fontWeight: 700 }}>
                    {plant.closed}
                    <span style={{ fontWeight: 400, color: palette.textTertiary }}>／{plant.total}</span>
                  </span>
                </span>
              }
              below={
                <>
                  <span style={{ display: 'flex', marginTop: 4 }}>
                    <PhoneMeter parts={parts(plant)} total={plant.total} height={8} label={t('plants.plantAria', { plant: plantCodeName(plant.factory_code, plant.name), closed: plant.closed, total: plant.total })} />
                  </span>
                  {late.length > 0 && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, fontSize: textSize(10), color: INK.orange.color }}>
                      <WarningOutlined />
                      {t('phone.plantOverdue', { count: late.length, codes: `${late.slice(0, NAMED_OVERDUE).map((r) => r.template_code).join(t('common:listSep'))}${late.length > NAMED_OVERDUE ? '…' : ''}` })}
                    </span>
                  )}
                </>
              }
              testId="plant-progress-row"
            />
          )
        })}
      </PhoneList>
    </>
  )
}
