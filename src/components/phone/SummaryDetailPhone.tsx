import { CheckOutlined } from '@ant-design/icons'
import { Button, Input, Modal, Radio } from 'antd'
import dayjs from 'dayjs'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import type { SummaryConclusion, SummaryDetail, SummaryForm, SummarySignoff } from '../../api/summary'
import { formatSigner } from '../../domain/signoff'
import { ALL_PLANTS, groupForms, pendingReturn, plantCounts, standingSignoffs, summaryCounts, summaryPath, summaryPlantLabel } from '../../domain/summary'
import type { SummaryFlow } from '../../pages/SummaryDetailPage'
import { INK, palette, textSize } from '../../theme'
import {
  PHONE_BUTTON, PHONE_H2, PHONE_KPI_GRID, PHONE_LABEL, PHONE_NUM, PHONE_SUB, PhoneCard, PhoneChip, PhoneFoot, PhoneKpi, PhoneList, PhoneMark, PhoneNote, PhonePicks, PhoneRow,
  PhoneSection, PhoneSheet, type PhoneTone,
} from './kit'
import type { SummaryOpenWith } from './SummaryPhone'

const time = (iso: string) => dayjs(iso).format('YYYY-MM-DD HH:mm')
const ACTION_TONE: Record<SummarySignoff['action'], PhoneTone> = { issue: 'blue', approve: 'green', return: 'orange' }
const STATUS_TONE = { signing: 'orange', returned: 'red', approved: 'green' } as const
const CONCLUSION_TONE: Record<SummaryConclusion, PhoneTone> = { satisfied: 'green', satisfied_except: 'orange' }
const ERROR = { color: INK.red.color, fontSize: textSize(10) } as const
/** Which 自評表 the list shows: all of them, the ones with a 「除下列事項外」 conclusion, or the ones not 結案 yet. */
type Show = 'all' | 'exceptions' | 'open'

/**
 * One 自評彙整 on a phone, in the style of the list (mockup 16; this page has no mockup of its own): where it stands, the
 * conclusions as a card a 自評表, the two-step route and its history, and at the bottom the one thing the reader can do:
 * the 稽核主管 fills in the conclusion and issues it (a sheet), the 董事長 approves or returns it, and once signed it
 * downloads as a PDF. What is shown and what each button does is the desktop page's own (`flow`).
 */
export function SummaryDetailPhone({ detail: d, plant, flow, exportButton }: { detail: SummaryDetail; plant: string; flow: SummaryFlow; exportButton: ReactNode }) {
  const { t } = useTranslation('summary')
  const openWith = (useLocation().state ?? {}) as SummaryOpenWith
  const all = d.plant.factory_code === ALL_PLANTS
  const returned = pendingReturn(d)
  const { approve } = standingSignoffs(d.signoffs)
  const open = d.total - d.closed
  const canIssue = d.is_admin && !flow.issued && d.can_issue
  // 「填寫結論並發出」 on the list opens the form at once.
  const [issuing, setIssuing] = useState(openWith.act === 'issue')
  if (issuing && flow.issued) setIssuing(false)
  const signCard = useRef<HTMLDivElement>(null)
  const preview = open > 0 ? t('detail.previewOpen', { count: open }) : d.plants_waiting > 0 ? t('detail.previewWaiting', { count: d.plants_waiting }) : t('detail.preview')
  const issueLabel = t(d.status === 'returned' ? 'flow.reissue' : 'flow.issue')

  const sign = (approves: boolean) => {
    // 退回 needs its reason: bring the box it is written in back on screen.
    if (!approves && !flow.comment.trim()) signCard.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    flow.doSign(approves)
  }

  return (
    <>
      <PhoneCard>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {d.status === null ? <PhoneChip>{t('detail.plantNotIssued')}</PhoneChip> : <PhoneChip tone={STATUS_TONE[d.status]} testId="summary-status">{t(`state.${d.status}`)}</PhoneChip>}
          <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 1, minWidth: 0, textAlign: 'end' }}>{t('phone.facts.closed', { closed: d.closed, total: d.total })}</span>
        </div>
        {d.status === null && <div style={PHONE_SUB} data-testid="summary-status">{preview}</div>}
        {d.status === 'approved' && approve && (
          <div style={{ ...PHONE_SUB, ...PHONE_NUM }}>{t('detail.approvedAt', { time: time(approve.signed_at), name: approve.signer_name ?? approve.signer_emp_id })}</div>
        )}
      </PhoneCard>
      {returned && d.is_admin && (
        <PhoneNote tone="orange" testId="summary-returned">
          <b style={{ display: 'block', whiteSpace: 'pre-line' }}>{t('detail.returnedTitle', { comment: returned.comment })}</b>
          {t('detail.returnedHelp')}
        </PhoneNote>
      )}

      {all ? <PlantConclusions detail={d} /> : <Conclusions detail={d} start={openWith.show === 'open' && open > 0 ? 'open' : 'all'} />}

      <PhoneSection>{t('flow.title')}</PhoneSection>
      <PhoneList testId="summary-flow">
        <PhoneRow
          lead={<PhoneMark tone={flow.issued ? 'green' : 'purple'}>{flow.issued ? <CheckOutlined /> : 1}</PhoneMark>}
          title={t('flow.issuer')}
          sub={
            flow.issued && (
              <>
                {flow.issuerName}
                {d.conclusion && <span style={{ display: 'block' }} data-testid="summary-conclusion">{t(`detail.conclusion.${d.conclusion}`)}</span>}
              </>
            )
          }
        />
        <PhoneRow
          lead={<PhoneMark tone={d.status === 'approved' ? 'green' : d.status === 'signing' ? 'purple' : undefined}>{d.status === 'approved' ? <CheckOutlined /> : 2}</PhoneMark>}
          title={t('flow.chair')}
          sub={flow.chairName}
        />
      </PhoneList>
      {d.is_admin && !flow.issued && !d.can_issue && (
        <PhoneNote testId="summary-cannot-issue">
          {d.closed < d.total ? t('state.open', { count: open }) : d.plants_waiting > 0 ? t('state.waiting', { count: d.plants_waiting }) : t('flow.noChair')}
        </PhoneNote>
      )}

      {d.signoffs.length > 0 && (
        <>
          <PhoneSection>{t('history.title')}</PhoneSection>
          <PhoneList testId="summary-history">
            {d.signoffs.map((g) => (
              <div key={g.serial_no} className="csa-phone-row" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', fontSize: textSize(12) }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <PhoneChip tone={ACTION_TONE[g.action]}>{t(`history.actions.${g.action}`)}</PhoneChip>
                  <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 1, minWidth: 0, textAlign: 'end' }}>{time(g.signed_at)}</span>
                </div>
                <div>
                  {t(`history.roles.${g.action}`)}　{formatSigner(g.signer_name, g.signer_emp_id)}
                  <span style={{ color: palette.textTertiary, marginInlineStart: 8 }}>{t('history.serial', { serial: g.serial_no })}</span>
                </div>
                {g.comment && (
                  <div style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                    <span style={{ color: palette.textTertiary }}>{t(all && g.action === 'issue' ? 'history.statement' : 'history.comment')}</span>
                    {g.comment}
                  </div>
                )}
              </div>
            ))}
          </PhoneList>
        </>
      )}

      {d.can_sign && (
        <div ref={signCard}>
          <PhoneCard kind="open" gap={6}>
            <label htmlFor="summary-sign-comment" style={{ ...PHONE_LABEL, fontWeight: 500 }}>{t('flow.signComment')}</label>
            <Input.TextArea
              id="summary-sign-comment"
              rows={3}
              maxLength={1000}
              value={flow.comment}
              status={flow.needsComment ? 'error' : undefined}
              onChange={(e) => { flow.setComment(e.target.value); flow.setNeedsComment(false) }}
              data-testid="summary-sign-comment"
            />
            {flow.needsComment && <div role="alert" style={ERROR}>{t('flow.returnNeedsComment')}</div>}
          </PhoneCard>
        </div>
      )}

      {canIssue ? (
        <PhoneFoot note={t('flow.issueHelp')} testId="summary-foot">
          <Button type="primary" block style={PHONE_BUTTON} onClick={() => setIssuing(true)} data-testid="summary-issue-open">
            {d.status === 'returned' || all ? issueLabel : t('phone.fillAndIssue')}
          </Button>
        </PhoneFoot>
      ) : d.can_sign ? (
        <PhoneFoot testId="summary-foot">
          <Button danger disabled={flow.sign.isPending} style={{ ...PHONE_BUTTON, flex: 1 }} onClick={() => sign(false)} data-testid="summary-return">{t('flow.return')}</Button>
          <Button type="primary" loading={flow.sign.isPending} style={{ ...PHONE_BUTTON, flex: 2 }} onClick={() => sign(true)} data-testid="summary-approve">{t('flow.approve')}</Button>
        </PhoneFoot>
      ) : (
        d.status === 'approved' && <PhoneFoot testId="summary-foot">{exportButton}</PhoneFoot>
      )}

      <PhoneSheet
        open={issuing && canIssue}
        onClose={() => setIssuing(false)}
        title={all ? issueLabel : t('phone.issueTitle')}
        closeLabel={t('phone.close')}
        testId="summary-issue-sheet"
        footer={<Button type="primary" block style={PHONE_BUTTON} onClick={flow.askIssue} data-testid="summary-issue">{issueLabel}</Button>}
      >
        {/* The 集團's is written out below, not chosen. */}
        {!all && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ ...PHONE_LABEL, fontWeight: 500 }}>{t('flow.conclusion')}</span>
            <Radio.Group
              vertical
              value={flow.conclusion}
              onChange={(e) => { flow.setConclusion(e.target.value as SummaryConclusion); flow.setIssueError(null) }}
              options={(['satisfied', 'satisfied_except'] as const).map((c) => ({ value: c, label: t(`detail.conclusion.${c}`), style: { minHeight: 36, alignItems: 'center' } }))}
              data-testid="summary-issue-conclusion"
            />
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="summary-issue-comment" style={{ ...PHONE_LABEL, fontWeight: 500 }}>{t(all ? 'flow.statementAll' : 'flow.issueComment')}</label>
          <Input.TextArea
            id="summary-issue-comment"
            rows={all ? 6 : 3}
            maxLength={1000}
            value={flow.comment}
            onChange={(e) => { flow.setComment(e.target.value); flow.setIssueError(null) }}
            placeholder={t(all ? 'flow.statementAllPlaceholder' : 'flow.issueCommentPlaceholder')}
            data-testid="summary-issue-comment"
          />
          {flow.issueError && <div role="alert" style={ERROR}>{flow.issueError}</div>}
        </div>
        <div style={PHONE_SUB}>{t('flow.issueHelp')}</div>
      </PhoneSheet>
      <Modal
        open={flow.confirming}
        title={t('flow.confirmTitle')}
        okText={t('flow.confirmOk')}
        cancelText={t('flow.cancel')}
        confirmLoading={flow.issue.isPending}
        okButtonProps={{ 'data-testid': 'summary-issue-confirm' }}
        onOk={() => void flow.doIssue()}
        onCancel={() => flow.setConfirming(false)}
      >
        {t('flow.confirmBody', { year: d.year, plant, chair: flow.chairName })}
      </Modal>
    </>
  )
}

/** A plant's 彙整: the numbers, then a card a 自評表 with each 自評單位's 整體結論 and what it noted. */
function Conclusions({ detail: d, start }: { detail: SummaryDetail; start: Show }) {
  const { t } = useTranslation('summary')
  const [show, setShow] = useState<Show>(start)
  const counts = summaryCounts(d.forms)
  const notClosed = d.forms.filter((f) => f.status !== 'closed')
  const groups = show === 'open' ? groupForms(notClosed) : groupForms(d.forms, show === 'exceptions')

  return (
    <>
      <PhoneSection>{t('detail.conclusions')}</PhoneSection>
      <div style={PHONE_KPI_GRID}>
        <PhoneKpi value={counts.forms} name={t(d.closed === d.total ? 'detail.counts.formsAllClosed' : 'detail.counts.forms')} testId="summary-count-forms" />
        <PhoneKpi value={counts.units} name={t('detail.counts.units')} testId="summary-count-units" />
        <PhoneKpi value={counts.satisfied} name={t('detail.counts.satisfied')} color={INK.green.color} testId="summary-count-satisfied" />
        <PhoneKpi value={counts.exceptions} name={t('detail.counts.exceptions')} color={INK.orange.color} testId="summary-count-exceptions" />
      </div>
      <PhonePicks<Show>
        label={t('phone.showLabel')}
        value={show}
        onChange={setShow}
        testId="summary-show"
        items={[
          { key: 'all', label: t('phone.show.all'), count: d.forms.length, testId: 'summary-show-all' },
          { key: 'exceptions', label: t('phone.show.exceptions'), count: groupForms(d.forms, true).reduce((n, g) => n + g.forms.length, 0), testId: 'summary-only-exceptions' },
          ...(notClosed.length ? [{ key: 'open' as const, label: t('phone.show.open'), count: notClosed.length, testId: 'summary-show-open' }] : []),
        ]}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="summary-conclusions">
        {groups.length === 0 && <div style={{ ...PHONE_SUB, textAlign: 'center', padding: '24px 8px' }}>{t(show === 'open' ? 'phone.noOpen' : 'detail.noExceptions')}</div>}
        {groups.map((g) => (
          <div key={g.layout} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <PhoneSection>{t(`detail.layout.${g.layout}`)}</PhoneSection>
            {g.forms.map((f) => (
              <FormCard key={f.assessment_id} form={f} linked={d.is_admin} />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}

function FormCard({ form: f, linked }: { form: SummaryForm; linked: boolean }) {
  const { t } = useTranslation('summary')
  const title = `${f.code} ${f.name}`
  return (
    <PhoneCard gap={8} testId="summary-form">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <h3 style={{ ...PHONE_H2, flex: 1, minWidth: 0, fontSize: textSize(13), overflowWrap: 'anywhere' }}>
          {/* Only whoever sees every 自評表 gets the link; the 董事長 reads the 彙整 itself. */}
          {linked ? <Link to={`/assessments/${f.assessment_id}`}>{title}</Link> : title}
        </h3>
        {f.closed_at ? (
          <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{t('phone.closedAt', { date: dayjs(f.closed_at).format('YYYY-MM-DD') })}</span>
        ) : (
          <PhoneChip>{t('detail.notClosed')}</PhoneChip>
        )}
      </div>
      {f.units.map((u) => (
        <div key={u.unit} style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 8, borderTop: `1px solid ${palette.rowLine}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: textSize(12), overflowWrap: 'anywhere' }}>{u.unit}</span>
            <PhoneChip tone={CONCLUSION_TONE[u.conclusion]} style={{ whiteSpace: 'normal', flex: '0 1 auto', textAlign: 'end' }}>{t(`detail.conclusion.${u.conclusion}`)}</PhoneChip>
          </div>
          {u.exceptions && <div style={{ fontSize: textSize(12), color: palette.textSecondary, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{u.exceptions}</div>}
        </div>
      ))}
    </PhoneCard>
  )
}

/** The 全廠區 彙整: the numbers, then a row a plant with the 整體結論 the 稽核主管 chose when issuing that plant's 彙整. */
function PlantConclusions({ detail: d }: { detail: SummaryDetail }) {
  const { t } = useTranslation('summary')
  const counts = plantCounts(d.plants)
  return (
    <>
      <PhoneSection>{t('detail.plantConclusions')}</PhoneSection>
      <div style={PHONE_KPI_GRID}>
        <PhoneKpi value={counts.plants} name={t('detail.counts.plants')} testId="summary-count-plants" />
        <PhoneKpi value={counts.satisfied} name={t('detail.counts.satisfied')} color={INK.green.color} testId="summary-count-satisfied" />
        <PhoneKpi value={counts.exceptions} name={t('detail.counts.exceptions')} color={INK.orange.color} testId="summary-count-exceptions" />
        {counts.waiting > 0 && <PhoneKpi value={counts.waiting} name={t('detail.counts.waiting')} testId="summary-count-waiting" />}
      </div>
      <PhoneList testId="summary-plants">
        {d.plants.map((r) => (
          <PhoneRow
            key={r.factory_code}
            // Only whoever sees every plant's 彙整 gets the link.
            to={d.is_admin ? summaryPath(d.year, r.factory_code) : undefined}
            top={r.conclusion === 'satisfied_except' && !!r.exceptions}
            title={summaryPlantLabel(r.factory_code, r.plant_name)}
            // As the PDF: a 說明 only counts as 改善措施 when the plant concluded 「除下列事項外」.
            below={r.conclusion === 'satisfied_except' && r.exceptions ? <span style={{ fontSize: textSize(12), color: palette.textSecondary, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{r.exceptions}</span> : undefined}
            trail={r.conclusion ? <PhoneChip tone={CONCLUSION_TONE[r.conclusion]}>{t(`detail.conclusion.${r.conclusion}`)}</PhoneChip> : <PhoneChip>{t('detail.plantNotIssued')}</PhoneChip>}
          />
        ))}
      </PhoneList>
    </>
  )
}
