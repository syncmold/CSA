import { FilterOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Empty, Flex, message, Modal, Select, Spin, Table } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchLaunchedYears } from '../api/issued'
import type { SummaryOverviewRow, SummaryPerson } from '../api/summary'
import { AppShell } from '../components/AppShell'
import { InkDot } from '../components/InkDot'
import { PageHeader } from '../components/PageHeader'
import { ICON_BUTTON, PHONE_BUTTON, PHONE_SUB, PHONE_UI, PhoneNote, PhoneSheet } from '../components/phone/kit'
import { SummaryChairCard, SummaryPhone, SummaryYearSheet } from '../components/phone/SummaryPhone'
import { NO_WRAP } from '../components/tableColumns'
import { errorText } from '../domain/errors'
import { formatSigner } from '../domain/signoff'
import { ALL_PLANTS, overviewState, summaryPath, summaryPlantLabel, type OverviewState } from '../domain/summary'
import { useAccessMembers } from '../hooks/useAccess'
import { usePhone } from '../hooks/useMediaQuery'
import { useSummaryChair, useSummaryOverview, useSummaryWrites } from '../hooks/useSummary'
import { useUrlParam } from '../hooks/useUrlParam'
import { LAUNCHED_YEARS } from '../hooks/useYearChoice'
import { CARD_STYLE, type Ink, LINK_BUTTON, palette, textSize } from '../theme'
import { summaryErrorText } from './summaryErrors'

/** Each state in its meaning's colour (#118): 完成 green, 可以發出 blue, 等人處理 orange, 退回 red, 還不能 grey. */
const STATE_INK: Record<OverviewState, Ink> = { open: 'grey', waiting: 'grey', ready: 'blue', signing: 'orange', returned: 'red', approved: 'green' }
/** The states the 稽核主管 has to act on get the solid button. */
const ACTS: ReadonlySet<OverviewState> = new Set(['ready', 'returned'])
const time = (iso: string | null) => (iso ? dayjs(iso).format('YYYY-MM-DD HH:mm') : '—')

/**
 * 自評彙整 (Q174): a year's plants, one 彙整 each, with how many of the plant's 自評表 are 結案 and where its 彙整 stands;
 * the 董事長 who signs them is named above the list. For 稽核主管 and 系統維護員: the database gives anyone else an
 * empty list (ADR-0001).
 */
export function SummaryPage() {
  const { t } = useTranslation('summary')
  const years = useQuery({ queryKey: LAUNCHED_YEARS, queryFn: fetchLaunchedYears })
  const [yearParam, setYearParam] = useUrlParam('year')
  // The year the URL names if it was launched, else the newest.
  const year = years.data ? (years.data.find((y) => String(y) === yearParam) ?? years.data[0] ?? null) : null
  const overview = useSummaryOverview(year)
  const chair = useSummaryChair()
  const [choosing, setChoosing] = useState(false)
  // A phone gets its own screen (mockup 16); the wider layouts are as they were.
  const phone = usePhone()
  const [pickingYear, setPickingYear] = useState(false)
  const [notify, notifyHolder] = message.useMessage()

  if (phone) {
    const centred = { ...PHONE_SUB, textAlign: 'center', padding: '24px 8px' } as const
    return (
      <AppShell
        phoneBar={{
          title: <span data-testid="summary-title">{t('title')}</span>,
          subtitle: year === null ? undefined : t('yearOption', { year }),
          extra: (
            <button type="button" style={ICON_BUTTON} aria-label={t('phone.changeYear')} disabled={!years.data?.length} onClick={() => setPickingYear(true)} data-testid="summary-year">
              <FilterOutlined />
            </button>
          ),
        }}
      >
        {notifyHolder}
        <SummaryChairCard chair={chair.data} loading={chair.isPending} onChoose={() => setChoosing(true)} />
        {years.isPending || (year !== null && overview.isPending) ? (
          <Flex justify="center" style={{ padding: 32 }}><Spin /></Flex>
        ) : years.isError || overview.isError ? (
          <PhoneNote tone="orange">{errorText(years.error ?? overview.error)}</PhoneNote>
        ) : year === null ? (
          <div style={centred}>{t('noYears')}</div>
        ) : overview.data!.length === 0 ? (
          <div style={centred} data-testid="summary-empty">{t('empty')}</div>
        ) : (
          <SummaryPhone year={year} rows={overview.data!} notify={notify} />
        )}
        <SummaryYearSheet open={pickingYear} onClose={() => setPickingYear(false)} years={years.data ?? []} year={year} onChoose={(y) => setYearParam(String(y))} />
        {choosing && <ChairModal current={chair.data ?? null} onClose={() => setChoosing(false)} />}
      </AppShell>
    )
  }

  const columns: ColumnsType<SummaryOverviewRow> = [
    {
      title: t('columns.plant'), key: 'plant',
      // The 全廠區 row (last) is the year's one 彙整 over every plant.
      render: (_, r) => (r.factory_code === ALL_PLANTS ? <strong>{t('allPlants')}</strong> : summaryPlantLabel(r.factory_code, r.plant_name)),
    },
    { title: t('columns.closed'), key: 'closed', ...NO_WRAP, render: (_, r) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{r.closed}／{r.total}</span> },
    {
      title: t('columns.state'), key: 'state', ...NO_WRAP,
      render: (_, r) => {
        const state = overviewState(r)
        return <InkDot ink={STATE_INK[state]} strong>{t(`state.${state}`, { count: state === 'waiting' ? r.waiting : r.total - r.closed })}</InkDot>
      },
    },
    { title: t('columns.issuedAt'), key: 'issued', ...NO_WRAP, render: (_, r) => time(r.issued_at) },
    { title: t('columns.signedAt'), key: 'signed', ...NO_WRAP, render: (_, r) => time(r.signed_at) },
    {
      title: t('columns.action'), key: 'action', ...NO_WRAP,
      render: (_, r) => {
        const state = overviewState(r)
        return (
          <Link to={summaryPath(year!, r.factory_code)} data-testid={`summary-open-${r.factory_code}`}>
            <Button size="small" type={ACTS.has(state) ? 'primary' : 'default'}>{t(`actions.${state}`)}</Button>
          </Link>
        )
      },
    },
  ]

  const body = years.isPending || (year !== null && overview.isPending) ? (
    <Flex justify="center" style={{ padding: 32 }}><Spin /></Flex>
  ) : years.isError || overview.isError ? (
    <div style={{ padding: 16 }}><Alert type="warning" showIcon title={errorText(years.error ?? overview.error)} /></div>
  ) : year === null ? (
    <Empty style={{ padding: 32 }} description={t('noYears')} />
  ) : overview.data!.length === 0 ? (
    <Empty style={{ padding: 32 }} description={<span data-testid="summary-empty">{t('empty')}</span>} />
  ) : (
    <Table<SummaryOverviewRow>
      rowKey="factory_code"
      size="small"
      pagination={false}
      scroll={{ x: 720 }}
      onRow={(r, i) => ({ style: { background: r.factory_code === ALL_PLANTS ? palette.selectedBg : (i ?? 0) % 2 ? palette.faintBg : undefined } })}
      dataSource={overview.data}
      columns={columns}
      data-testid="summary-list"
    />
  )

  return (
    <AppShell>
      <PageHeader title={t('title')} titleTestId="summary-title" />
      {/* One row of controls, each 32px high: the 年度, who signs, and the rule on the right. */}
      <Flex align="center" gap="8px 20px" wrap style={{ margin: '12px 0', minHeight: 32, fontSize: textSize(13) }}>
        <Flex align="center" gap={8}>
          <label htmlFor="summary-year" style={{ color: palette.textSecondary }}>{t('year')}</label>
          <Select<number>
            id="summary-year"
            value={year ?? undefined}
            onChange={(y) => setYearParam(String(y))}
            style={{ minWidth: 120 }}
            options={(years.data ?? []).map((y) => ({ value: y, label: t('yearOption', { year: y }) }))}
            data-testid="summary-year"
          />
        </Flex>
        <span data-testid="summary-chair">
          <span style={{ color: palette.textTertiary }}>{t('chair.label')}</span>
          <ChairName chair={chair.data} loading={chair.isPending} />
          <Button type="link" style={{ ...LINK_BUTTON, marginInlineStart: 12 }} onClick={() => setChoosing(true)} data-testid="summary-chair-change">
            {t(chair.data ? 'chair.change' : 'chair.set')}
          </Button>
        </span>
        <span style={{ marginInlineStart: 'auto', color: palette.textTertiary }}>{t('rule')}</span>
      </Flex>
      <Card style={CARD_STYLE} styles={{ body: { padding: 0 } }}>{body}</Card>
      {choosing && <ChairModal current={chair.data ?? null} onClose={() => setChoosing(false)} />}
    </AppShell>
  )
}

function ChairName({ chair, loading }: { chair: SummaryPerson | null | undefined; loading: boolean }) {
  const { t } = useTranslation('summary')
  if (loading) return <span>…</span>
  if (!chair) return <span style={{ color: palette.textTertiary }}>{t('chair.none')}</span>
  return <strong style={{ fontWeight: 600 }}>{formatSigner(chair.name, chair.emp_id)}</strong>
}

/** Names the 董事長 from 人員管理's list: whoever signs must be able to sign in (Q150). */
function ChairModal({ current, onClose }: { current: SummaryPerson | null; onClose: () => void }) {
  const { t } = useTranslation('summary')
  const members = useAccessMembers()
  const { setChair } = useSummaryWrites()
  const [empId, setEmpId] = useState<string | undefined>(current?.emp_id)
  const [error, setError] = useState<string | null>(null)
  const phone = usePhone()

  const save = async () => {
    if (!empId) return
    try {
      await setChair.run(empId)
      onClose()
    } catch (e) {
      setError(summaryErrorText(t, e))
    }
  }

  const unchanged = !empId || empId === current?.emp_id
  // On a phone the same choice slides up from the bottom, its buttons as wide as the screen.
  if (phone)
    return (
      <PhoneSheet
        open
        onClose={onClose}
        title={t('chair.modalTitle')}
        closeLabel={t('phone.close')}
        testId="summary-chair-sheet"
        footer={
          <>
            <Button block style={PHONE_BUTTON} onClick={onClose}>{t('flow.cancel')}</Button>
            <Button type="primary" block style={PHONE_BUTTON} disabled={unchanged} loading={setChair.isPending} onClick={() => void save()} data-testid="summary-chair-save">
              {t('chair.save')}
            </Button>
          </>
        }
      >
        <div style={PHONE_SUB}>{t('chair.modalHelp')}</div>
        <Select<string>
          showSearch
          optionFilterProp="label"
          style={{ width: '100%', height: PHONE_UI.controlHeight }}
          placeholder={t('chair.placeholder')}
          loading={members.isPending}
          value={empId}
          onChange={setEmpId}
          options={(members.data ?? []).map((m) => ({ value: m.emp_id, label: formatSigner(m.name, m.emp_id) }))}
          data-testid="summary-chair-select"
        />
        {(error || members.isError) && <PhoneNote tone="orange">{error ?? errorText(members.error)}</PhoneNote>}
      </PhoneSheet>
    )

  return (
    <Modal
      open
      title={t('chair.modalTitle')}
      okText={t('chair.save')}
      cancelText={t('flow.cancel')}
      okButtonProps={{ disabled: unchanged, loading: setChair.isPending, 'data-testid': 'summary-chair-save' }}
      onOk={() => void save()}
      onCancel={onClose}
    >
      <p style={{ marginTop: 0, color: palette.textSecondary }}>{t('chair.modalHelp')}</p>
      <Select<string>
        showSearch
        optionFilterProp="label"
        style={{ width: '100%' }}
        placeholder={t('chair.placeholder')}
        loading={members.isPending}
        value={empId}
        onChange={setEmpId}
        options={(members.data ?? []).map((m) => ({ value: m.emp_id, label: formatSigner(m.name, m.emp_id) }))}
        data-testid="summary-chair-select"
      />
      {(error || members.isError) && <Alert style={{ marginTop: 12 }} type="warning" showIcon title={error ?? errorText(members.error)} />}
    </Modal>
  )
}
