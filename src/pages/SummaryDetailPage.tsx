import { ArrowLeftOutlined, DownloadOutlined, FilePdfOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Checkbox, Col, Empty, Flex, Input, message, Modal, Radio, Row, Spin, Table } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import type { SummaryConclusion, SummaryDetail, SummaryForm, SummaryPlantRow, SummarySignoff, SummaryUnit } from '../api/summary'
import { AppShell } from '../components/AppShell'
import { InkDot } from '../components/InkDot'
import { PageHeader } from '../components/PageHeader'
import { PHONE_BUTTON, PhoneNote } from '../components/phone/kit'
import { SummaryDetailPhone } from '../components/phone/SummaryDetailPhone'
import { NO_WRAP } from '../components/tableColumns'
import { errorText } from '../domain/errors'
import { formatSigner } from '../domain/signoff'
import { ALL_PLANTS, groupForms, pendingReturn, plantCounts, standingSignoffs, summaryCounts, summaryPath, summaryPlantLabel } from '../domain/summary'
import { useExportSummaryPdf, usePreloadPdfExport } from '../hooks/useExportPdf'
import { usePhone } from '../hooks/useMediaQuery'
import { useSummary, useSummaryWrites } from '../hooks/useSummary'
import { CARD_HEADER_STYLE, CARD_STYLE, INK, type Ink, palette, textSize } from '../theme'
import { summaryErrorText } from './summaryErrors'

type Notify = ReturnType<typeof message.useMessage>[0]

const time = (iso: string) => dayjs(iso).format('YYYY-MM-DD HH:mm')
const ACTION_INK: Record<SummarySignoff['action'], Ink> = { issue: 'blue', approve: 'green', return: 'orange' }
/** The header bars of the cards side by side are one height, so they start on the same line. */
const HEAD_HEIGHT = 52

/**
 * One plant's 自評彙整 of one 年度 (Q174): every 自評表's 整體結論 by 自評單位, the two-step route (稽核主管 發出 → 董事長
 * 簽核) and its history. The 稽核主管 previews and issues it here, the 董事長 approves or returns it here, and once
 * approved it exports as a PDF. What the caller may see and do is the database's answer (summary_get): the page only
 * shows the controls it says they have.
 */
export function SummaryDetailPage() {
  const { t } = useTranslation('summary')
  const params = useParams()
  const year = Number(params.year)
  const factoryCode = params.plant ?? ''
  const summary = useSummary(year, factoryCode)
  const [messageApi, holder] = message.useMessage()
  // A phone gets its own screen, in the style of the list (mockup 16); the wider layouts are as they were.
  const phone = usePhone()

  if (phone) {
    const d = summary.data
    return (
      <AppShell
        phoneBar={{
          title: d ? <span data-testid="summary-heading">{summaryPlantLabel(d.plant.factory_code, d.plant.name, t('allPlants'))}</span> : t('title'),
          subtitle: d ? t('phone.detailSubtitle', { year: d.year }) : undefined,
          // Back to where it was opened from: the list for whoever sees it, 首頁 for the 董事長.
          backTo: d?.is_admin ? `/admin/summary?year=${d.year}` : '/',
          backLabel: t(d?.is_admin ? 'detail.back' : 'detail.backHome'),
        }}
      >
        {holder}
        {summary.isPending ? (
          <Flex justify="center" style={{ padding: 32 }}><Spin /></Flex>
        ) : summary.isError ? (
          <PhoneNote tone="orange">{errorText(summary.error)}</PhoneNote>
        ) : d ? (
          <SummaryView detail={d} notify={messageApi} phone />
        ) : (
          <PhoneNote testId="summary-not-found">{t('detail.notFound')}</PhoneNote>
        )}
      </AppShell>
    )
  }

  const body = (() => {
    if (summary.isPending) return <Spin />
    if (summary.isError) return <Alert type="warning" showIcon title={errorText(summary.error)} />
    const d = summary.data
    // The database returns nothing both for "does not exist" and "not yours"; the page says so without telling which.
    if (!d) return <Alert type="info" showIcon title={t('detail.notFound')} data-testid="summary-not-found" />
    return <SummaryView detail={d} notify={messageApi} phone={false} />
  })()

  return (
    <AppShell>
      {holder}
      {body}
    </AppShell>
  )
}

/**
 * The 彙整 on either layout, with one 簽核流程 state (useSummaryFlow) for both: at the same place in the page on a phone
 * and a wider screen, so a reason being typed survives turning the phone. The phone's screen has the same route and
 * writes as the desktop's 簽核流程 card, laid out for a thumb.
 */
function SummaryView({ detail: d, notify, phone }: { detail: SummaryDetail; notify: Notify; phone: boolean }) {
  const { t } = useTranslation('summary')
  const flow = useSummaryFlow(d, notify)
  if (phone) {
    return (
      <SummaryDetailPhone
        detail={d}
        plant={summaryPlantLabel(d.plant.factory_code, d.plant.name, t('allPlants'))}
        flow={flow}
        exportButton={<ExportButton detail={d} notify={notify} phone />}
      />
    )
  }
  return <Detail detail={d} notify={notify} flow={flow} />
}

function Detail({ detail: d, notify, flow }: { detail: SummaryDetail; notify: Notify; flow: SummaryFlow }) {
  const { t } = useTranslation('summary')
  const plant = summaryPlantLabel(d.plant.factory_code, d.plant.name, t('allPlants'))
  const returned = pendingReturn(d)
  const { approve } = standingSignoffs(d.signoffs)
  const open = d.total - d.closed
  const subtitle =
    d.status === null ? (open > 0 ? t('detail.previewOpen', { count: open }) : d.plants_waiting > 0 ? t('detail.previewWaiting', { count: d.plants_waiting }) : t('detail.preview'))
    : <InkDot ink={d.status === 'approved' ? 'green' : d.status === 'returned' ? 'red' : 'orange'} strong>{t(`state.${d.status}`)}</InkDot>

  return (
    <Flex vertical gap={12}>
      <div>
        <Link to={d.is_admin ? `/admin/summary?year=${d.year}` : '/'} data-testid="summary-back" style={{ fontSize: textSize(13) }}>
          <ArrowLeftOutlined /> {t(d.is_admin ? 'detail.back' : 'detail.backHome')}
        </Link>
        <PageHeader
          title={t('detail.heading', { year: d.year, plant })}
          titleTestId="summary-heading"
          subtitle={
            <>
              <span data-testid="summary-status">{subtitle}</span>
              {d.status === 'approved' && approve && <span>{t('detail.approvedAt', { time: time(approve.signed_at), name: approve.signer_name ?? approve.signer_emp_id })}</span>}
            </>
          }
          extra={d.status === 'approved' && <ExportButton detail={d} notify={notify} />}
        />
      </div>
      {returned && d.is_admin && (
        <Alert type="warning" showIcon title={t('detail.returnedTitle', { comment: returned.comment })} description={t('detail.returnedHelp')} data-testid="summary-returned" />
      )}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} xl={17}>
          {d.plant.factory_code === ALL_PLANTS ? <PlantConclusions detail={d} /> : <Conclusions detail={d} />}
        </Col>
        <Col xs={24} xl={7}>
          <Flex vertical gap={16}>
            <FlowCard detail={d} plant={plant} flow={flow} />
            {d.signoffs.length > 0 && <HistoryCard signoffs={d.signoffs} all={d.plant.factory_code === ALL_PLANTS} />}
          </Flex>
        </Col>
      </Row>
    </Flex>
  )
}

function ExportButton({ detail: d, notify, phone }: { detail: SummaryDetail; notify: Notify; phone?: boolean }) {
  const { t } = useTranslation('summary')
  const exportPdf = useExportSummaryPdf(d.year, d.plant.factory_code)
  usePreloadPdfExport()
  return (
    <Button
      type="primary"
      icon={phone ? <DownloadOutlined /> : <FilePdfOutlined />}
      loading={exportPdf.isPending}
      // As wide as the screen in the phone's bottom bar.
      block={phone}
      style={phone ? PHONE_BUTTON : undefined}
      data-testid="summary-export-pdf"
      onClick={() =>
        exportPdf.mutate(undefined, {
          onSuccess: (found) => { if (!found) void notify.warning(t('detail.notFound')) },
          onError: (error) => void notify.error(t('pdf.failed', { error: errorText(error) })),
        })
      }
    >
      {exportPdf.isPending ? t('pdf.exporting') : t(phone ? 'phone.download' : 'pdf.export')}
    </Button>
  )
}

/** One printed row: a 類別 heading, or one 自評單位's 整體結論 (a 自評表 not 結案 yet has one row without a unit). */
type ConclusionRow =
  | { key: string; kind: 'group'; layout: SummaryForm['layout'] }
  | { key: string; kind: 'unit'; form: SummaryForm; unit: SummaryUnit | null; span: number }

function conclusionRows(forms: readonly SummaryForm[], onlyExceptions: boolean): ConclusionRow[] {
  return groupForms(forms, onlyExceptions).flatMap((g): ConclusionRow[] => [
    { key: g.layout, kind: 'group', layout: g.layout },
    ...g.forms.flatMap((form): ConclusionRow[] => {
      const units: (SummaryUnit | null)[] = form.units.length ? form.units : [null]
      return units.map((unit, i) => ({ key: `${form.assessment_id}/${unit?.unit ?? ''}`, kind: 'unit', form, unit, span: i === 0 ? units.length : 0 }))
    }),
  ])
}

function Stat({ name, value, label, color }: { name: string; value: number; label: string; color?: string }) {
  return (
    <div style={{ padding: '10px 20px 10px 16px', borderInlineEnd: `1px solid ${palette.rowLine}`, fontSize: textSize(12), color: palette.textTertiary }} data-testid={`summary-count-${name}`}>
      <strong style={{ display: 'block', fontSize: textSize(20), lineHeight: 1.2, fontWeight: 600, color: color ?? palette.text, fontVariantNumeric: 'tabular-nums' }}>{value}</strong>
      {label}
    </div>
  )
}

/** The 全廠區 彙整's content: a row a plant, with the 整體結論 the 稽核主管 chose when issuing that plant's 彙整. */
function PlantConclusions({ detail: d }: { detail: SummaryDetail }) {
  const { t } = useTranslation('summary')
  const counts = plantCounts(d.plants)
  const columns: ColumnsType<SummaryPlantRow> = [
    {
      title: t('detail.columns.plant'), key: 'plant', width: '24%',
      render: (_, r) => {
        const label = summaryPlantLabel(r.factory_code, r.plant_name)
        // Only whoever sees every plant's 彙整 gets the link.
        return d.is_admin ? <Link to={summaryPath(d.year, r.factory_code)}>{label}</Link> : label
      },
    },
    {
      title: t('detail.columns.conclusion'), key: 'conclusion', width: '26%',
      render: (_, r) =>
        r.conclusion ? <InkDot ink={r.conclusion === 'satisfied' ? 'green' : 'orange'}>{t(`detail.conclusion.${r.conclusion}`)}</InkDot>
        : <InkDot ink="grey">{t('detail.plantNotIssued')}</InkDot>,
    },
    { title: t('detail.columns.exceptions'), key: 'exceptions', // As the PDF: a 說明 only counts as 改善措施 when the plant concluded 「除下列事項外」.
      render: (_, r) => <span style={{ whiteSpace: 'pre-line' }}>{r.conclusion === 'satisfied_except' ? r.exceptions ?? '' : ''}</span> },
  ]
  return (
    <Card title={t('detail.plantConclusions')} style={CARD_STYLE} styles={{ header: { ...CARD_HEADER_STYLE, minHeight: HEAD_HEIGHT }, body: { padding: 0 } }}>
      <Flex wrap style={{ borderBottom: `1px solid ${palette.rowLine}` }}>
        <Stat name="plants" value={counts.plants} label={t('detail.counts.plants')} />
        <Stat name="satisfied" value={counts.satisfied} label={t('detail.counts.satisfied')} color={INK.green.color} />
        <Stat name="exceptions" value={counts.exceptions} label={t('detail.counts.exceptions')} color={INK.orange.color} />
        {counts.waiting > 0 && <Stat name="waiting" value={counts.waiting} label={t('detail.counts.waiting')} />}
      </Flex>
      <Table<SummaryPlantRow> rowKey="factory_code" size="small" pagination={false} scroll={{ x: 640 }} dataSource={d.plants} columns={columns} data-testid="summary-plants" />
    </Card>
  )
}

function Conclusions({ detail: d }: { detail: SummaryDetail }) {
  const { t } = useTranslation('summary')
  const [onlyExceptions, setOnlyExceptions] = useState(false)
  const counts = summaryCounts(d.forms)
  const rows = conclusionRows(d.forms, onlyExceptions)
  const top: CSSProperties = { verticalAlign: 'top' }
  // A 類別 row is one cell across the table; a 自評表's name and 結案日 span its 自評單位.
  const spanned = (r: ConclusionRow) => (r.kind === 'group' ? { colSpan: 0 } : { rowSpan: r.span, style: top })
  const hidden = (r: ConclusionRow) => (r.kind === 'group' ? { colSpan: 0 } : {})

  const columns: ColumnsType<ConclusionRow> = [
    {
      title: t('detail.columns.form'), key: 'form', width: '26%',
      onCell: (r) => (r.kind === 'group' ? { colSpan: 5, style: { background: palette.selectedBg, color: palette.selectedText, fontWeight: 600 } } : { rowSpan: r.span, style: top }),
      render: (_, r) => {
        if (r.kind === 'group') return t(`detail.layout.${r.layout}`)
        const title = `${r.form.code} ${r.form.name}`
        // Only whoever sees every 自評表 gets the link; the 董事長 reads the 彙整 itself.
        return d.is_admin ? <Link to={`/assessments/${r.form.assessment_id}`}>{title}</Link> : title
      },
    },
    { title: t('detail.columns.unit'), key: 'unit', width: '13%', onCell: hidden, render: (_, r) => (r.kind === 'unit' ? (r.unit?.unit ?? '—') : null) },
    {
      title: t('detail.columns.conclusion'), key: 'conclusion', width: '23%', onCell: hidden,
      render: (_, r) => {
        if (r.kind !== 'unit') return null
        if (!r.unit) return <InkDot ink="grey">{t('detail.notClosed')}</InkDot>
        return <InkDot ink={r.unit.conclusion === 'satisfied' ? 'green' : 'orange'}>{t(`detail.conclusion.${r.unit.conclusion}`)}</InkDot>
      },
    },
    {
      title: t('detail.columns.exceptions'), key: 'exceptions', onCell: hidden,
      render: (_, r) => (r.kind === 'unit' ? <span style={{ whiteSpace: 'pre-line' }}>{r.unit?.exceptions ?? ''}</span> : null),
    },
    {
      title: t('detail.columns.closedAt'), key: 'closedAt', ...NO_WRAP, onCell: (r) => ({ ...spanned(r), style: { ...top, whiteSpace: 'nowrap' } }),
      render: (_, r) => (r.kind === 'unit' ? (r.form.closed_at ? dayjs(r.form.closed_at).format('YYYY-MM-DD') : '—') : null),
    },
  ]

  return (
    <Card
      title={t('detail.conclusions')}
      style={CARD_STYLE}
      styles={{ header: { ...CARD_HEADER_STYLE, minHeight: HEAD_HEIGHT }, body: { padding: 0 } }}
      extra={
        <Checkbox checked={onlyExceptions} onChange={(e) => setOnlyExceptions(e.target.checked)} data-testid="summary-only-exceptions">
          {t('detail.onlyExceptions')}
        </Checkbox>
      }
    >
      <Flex wrap style={{ borderBottom: `1px solid ${palette.rowLine}` }}>
        <Stat name="forms" value={counts.forms} label={t(d.closed === d.total ? 'detail.counts.formsAllClosed' : 'detail.counts.forms')} />
        <Stat name="units" value={counts.units} label={t('detail.counts.units')} />
        <Stat name="satisfied" value={counts.satisfied} label={t('detail.counts.satisfied')} color={INK.green.color} />
        <Stat name="exceptions" value={counts.exceptions} label={t('detail.counts.exceptions')} color={INK.orange.color} />
      </Flex>
      {rows.length === 0 ? (
        <Empty style={{ padding: 32 }} description={t('detail.noExceptions')} />
      ) : (
        <Table<ConclusionRow>
          rowKey="key"
          size="small"
          pagination={false}
          scroll={{ x: 760 }}
          dataSource={rows}
          columns={columns}
          data-testid="summary-conclusions"
        />
      )}
    </Card>
  )
}

function FlowNode({ state, title, name }: { state: 'done' | 'current' | 'waiting'; title: string; name: ReactNode }) {
  const style: CSSProperties =
    state === 'done' ? { border: `1px solid ${INK.green.border}`, background: INK.green.background }
    : state === 'current' ? { border: `2px solid ${palette.primary}`, background: palette.selectedBg }
    : { border: `1px dashed ${palette.dashed}`, color: palette.textTertiary }
  return (
    <div style={{ ...style, borderRadius: palette.radius, textAlign: 'center', padding: '6px 8px' }} data-state={state}>
      <div style={{ fontWeight: 500 }}>{title}</div>
      <div style={{ fontSize: textSize(12), color: palette.textTertiary }}>{name}</div>
    </div>
  )
}

/**
 * What the 簽核流程 holds and does, for the desktop card and the phone screen alike: the 意見 being written, the 稽核主管's
 * 整體結論, asking before 發出, and 核准／退回.
 */
function useSummaryFlow(d: SummaryDetail, notify: Notify) {
  const { t } = useTranslation('summary')
  const { issue, sign } = useSummaryWrites()
  const [comment, setComment] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [needsComment, setNeedsComment] = useState(false)
  const all = d.plant.factory_code === ALL_PLANTS
  // The 稽核主管's 整體結論 for the plant; the 全廠區 one has none (its 集團整體自評結論 is the 說明 itself).
  const [conclusion, setConclusion] = useState<SummaryConclusion | null>(null)
  const [issueError, setIssueError] = useState<string | null>(null)
  const standing = standingSignoffs(d.signoffs)
  const issued = d.status === 'signing' || d.status === 'approved'
  const chairName = d.chair ? formatSigner(d.chair.name, d.chair.emp_id) : t('chair.none')
  const issuerName = issued && standing.issue ? formatSigner(standing.issue.signer_name, standing.issue.signer_emp_id) : ' '

  const refuse = (error: unknown) => void notify.error(summaryErrorText(t, error))
  const doIssue = () =>
    issue.run(d.year, d.plant.factory_code, comment, all ? null : conclusion).then(() => {
      setConfirming(false)
      setComment('')
      setConclusion(null)
      void notify.success(t('flow.issued'))
    }, refuse)
  const askIssue = () => {
    const missing = all
      ? (comment.trim() ? null : t('flow.statementNeeded'))
      : !conclusion ? t('flow.conclusionNeeded') : conclusion === 'satisfied_except' && !comment.trim() ? t('flow.exceptionsNeeded') : null
    setIssueError(missing)
    if (!missing) setConfirming(true)
  }
  const doSign = (approve: boolean) => {
    if (!approve && !comment.trim()) return setNeedsComment(true)
    setNeedsComment(false)
    void sign.run(d.summary_id!, approve, comment).then(() => {
      setComment('')
      void notify.success(t(approve ? 'flow.approved' : 'flow.returned'))
    }, refuse)
  }
  return {
    issue, sign, all, issued, chairName, issuerName, comment, setComment, conclusion, setConclusion, issueError, setIssueError, needsComment, setNeedsComment,
    confirming, setConfirming, askIssue, doIssue, doSign,
  }
}
export type SummaryFlow = ReturnType<typeof useSummaryFlow>

function FlowCard({ detail: d, plant, flow }: { detail: SummaryDetail; plant: string; flow: SummaryFlow }) {
  const { t } = useTranslation('summary')
  const {
    issue, sign, all, issued, chairName, issuerName, comment, setComment, conclusion, setConclusion, issueError, setIssueError, needsComment, setNeedsComment,
    confirming, setConfirming, askIssue, doIssue, doSign,
  } = flow
  const issuer = issued && d.conclusion ? <>{issuerName}<br /><span data-testid="summary-conclusion">{t(`detail.conclusion.${d.conclusion}`)}</span></> : issuerName
  const action: CSSProperties = { borderTop: `1px solid ${palette.rowLine}`, padding: 16 }
  const help: CSSProperties = { margin: '8px 0 0', fontSize: textSize(12), color: palette.textTertiary }

  return (
    <Card title={t('flow.title')} style={CARD_STYLE} styles={{ header: { ...CARD_HEADER_STYLE, minHeight: HEAD_HEIGHT }, body: { padding: 0 } }} data-testid="summary-flow">
      <Flex vertical gap={6} style={{ padding: 16 }}>
        <FlowNode state={issued ? 'done' : 'current'} title={t('flow.issuer')} name={issuer} />
        <div aria-hidden style={{ textAlign: 'center', color: palette.dashed, lineHeight: 1 }}>↓</div>
        <FlowNode state={d.status === 'approved' ? 'done' : d.status === 'signing' ? 'current' : 'waiting'} title={t('flow.chair')} name={chairName} />
      </Flex>
      {d.is_admin && !issued && (
        <div style={action}>
          {d.can_issue ? (
            <>
              {/* The 集團's is written out below, not chosen. */}
              {!all && (
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: textSize(13), marginBottom: 4 }}>{t('flow.conclusion')}</div>
                  <Radio.Group
                    vertical
                    value={conclusion}
                    onChange={(e) => { setConclusion(e.target.value as SummaryConclusion); setIssueError(null) }}
                    options={(['satisfied', 'satisfied_except'] as const).map((c) => ({ value: c, label: t(`detail.conclusion.${c}`) }))}
                    data-testid="summary-issue-conclusion"
                  />
                </div>
              )}
              <label htmlFor="summary-issue-comment" style={{ fontSize: textSize(13) }}>{t(all ? 'flow.statementAll' : 'flow.issueComment')}</label>
              <Input.TextArea
                id="summary-issue-comment"
                rows={all ? 6 : 3}
                maxLength={1000}
                value={comment}
                onChange={(e) => { setComment(e.target.value); setIssueError(null) }}
                placeholder={t(all ? 'flow.statementAllPlaceholder' : 'flow.issueCommentPlaceholder')}
                style={{ marginTop: 4 }}
                data-testid="summary-issue-comment"
              />
              {issueError && <div role="alert" style={{ color: INK.red.color, fontSize: textSize(12), marginTop: 4 }}>{issueError}</div>}
              <Button type="primary" block style={{ marginTop: 10 }} onClick={askIssue} data-testid="summary-issue">
                {t(d.status === 'returned' ? 'flow.reissue' : 'flow.issue')}
              </Button>
              <p style={help}>{t('flow.issueHelp')}</p>
            </>
          ) : (
            <p style={{ ...help, margin: 0 }} data-testid="summary-cannot-issue">
              {d.closed < d.total ? t('state.open', { count: d.total - d.closed }) : d.plants_waiting > 0 ? t('state.waiting', { count: d.plants_waiting }) : t('flow.noChair')}
            </p>
          )}
        </div>
      )}
      {d.can_sign && (
        <div style={action}>
          <label htmlFor="summary-sign-comment" style={{ fontSize: textSize(13) }}>{t('flow.signComment')}</label>
          <Input.TextArea
            id="summary-sign-comment"
            rows={3}
            maxLength={1000}
            value={comment}
            status={needsComment ? 'error' : undefined}
            onChange={(e) => { setComment(e.target.value); setNeedsComment(false) }}
            style={{ marginTop: 4 }}
            data-testid="summary-sign-comment"
          />
          {needsComment && <div role="alert" style={{ color: INK.red.color, fontSize: textSize(12), marginTop: 4 }}>{t('flow.returnNeedsComment')}</div>}
          <Flex justify="flex-end" gap={8} style={{ marginTop: 10 }}>
            <Button danger disabled={sign.isPending} onClick={() => doSign(false)} data-testid="summary-return">{t('flow.return')}</Button>
            <Button type="primary" loading={sign.isPending} onClick={() => doSign(true)} data-testid="summary-approve">{t('flow.approve')}</Button>
          </Flex>
        </div>
      )}
      <Modal
        open={confirming}
        title={t('flow.confirmTitle')}
        okText={t('flow.confirmOk')}
        cancelText={t('flow.cancel')}
        confirmLoading={issue.isPending}
        okButtonProps={{ 'data-testid': 'summary-issue-confirm' }}
        onOk={() => void doIssue()}
        onCancel={() => setConfirming(false)}
      >
        {t('flow.confirmBody', { year: d.year, plant, chair: chairName })}
      </Modal>
    </Card>
  )
}

/** Every 發出, 核准 and 退回 in order, each with its 意見 under it: a record, so the name as it was signed under. */
function HistoryCard({ signoffs, all }: { signoffs: readonly SummarySignoff[]; all: boolean }) {
  const { t } = useTranslation('summary')
  return (
    <Card title={t('history.title')} style={CARD_STYLE} styles={{ header: { ...CARD_HEADER_STYLE, minHeight: HEAD_HEIGHT }, body: { padding: 0 } }} data-testid="summary-history">
      {signoffs.map((g, i) => (
        <div key={g.serial_no} style={{ padding: '10px 16px', borderTop: i ? `1px solid ${palette.rowLine}` : undefined, fontSize: textSize(13) }}>
          <Flex justify="space-between" gap={8} wrap>
            <InkDot ink={ACTION_INK[g.action]} strong>{t(`history.actions.${g.action}`)}</InkDot>
            <span style={{ color: palette.textTertiary, fontVariantNumeric: 'tabular-nums' }}>{time(g.signed_at)}</span>
          </Flex>
          <div>
            {t(`history.roles.${g.action}`)}　{formatSigner(g.signer_name, g.signer_emp_id)}
            <span style={{ color: palette.textTertiary, marginInlineStart: 8 }}>{t('history.serial', { serial: g.serial_no })}</span>
          </div>
          {g.comment && (
            <div style={{ whiteSpace: 'pre-line' }}>
              <span style={{ color: palette.textTertiary }}>{t(all && g.action === 'issue' ? 'history.statement' : 'history.comment')}</span>
              {g.comment}
            </div>
          )}
        </div>
      ))}
    </Card>
  )
}
