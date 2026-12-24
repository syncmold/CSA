import { DownloadOutlined, LoadingOutlined } from '@ant-design/icons'
import { Alert, Button, Card, ConfigProvider, Empty, Flex, message, Radio, Select, Spin } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppShell } from '../components/AppShell'
import { Field } from '../components/Field'
import { PageHeader } from '../components/PageHeader'
import { ICON_BUTTON } from '../components/phone/kit'
import { TrackingPhoneFilters, TrackingPhoneHeat, TrackingPhoneKpis, TrackingPhoneQueue, TrackingPhoneSwitch } from '../components/phone/TrackingPhone'
import { TrackingHeatmap } from '../components/TrackingHeatmap'
import { TrackingQueueList } from '../components/TrackingQueueList'
import { TrackingSummaryCards } from '../components/TrackingSummaryCards'
import { errorText } from '../domain/errors'
import {
  NO_FILTER, onlyPlants, plantOptionLabel, plantOptions, trackingMatrix, trackingSheets, trackingSummary,
  type StatusFilter, type TrackingData, type TrackingFilter,
} from '../domain/tracking'
import { useContentText } from '../hooks/useContentText'
import { useLaunchedCycles } from '../hooks/useLaunch'
import { usePhone } from '../hooks/useMediaQuery'
import { useExportablePlants } from '../hooks/useMyAuditRole'
import { useTracking } from '../hooks/useTracking'
import { useUrlParam } from '../hooks/useUrlParam'
import { loadChunk } from '../loadChunk'
import { reportExportError } from '../usage/tracker'
import { CARD_BODY_STYLE, CARD_STYLE, palette } from '../theme'

const STATUSES: StatusFilter[] = ['all', 'in_progress', 'closed']
const NO_DATA: TrackingData = { rows: [], templates: [] }

type TrackingView = 'heatmap' | 'queue'
const VIEWS: TrackingView[] = ['heatmap', 'queue']

/** The two views as one bordered pair, the open one in the selected item's pale purple (the mockup's). */
const VIEW_SWITCH_THEME = { components: { Radio: { colorPrimary: palette.selectedText, buttonCheckedBg: palette.selectedBg } } }

/**
 * 追蹤總覽 (#14): the 廠區 × 問卷範本 matrix of one 年度, with each 自評表's current 關卡, signer and 停留天數.
 * The rows and the day counts come from the database (view tracking_assessment, Q95), which gives them to
 * 稽核管理者, a 一般使用者 with 檢視廠區 (Q153) and 廠區負責人 for their plants (Q98 (6), Q117 (3)); like the other /admin pages there is no
 * front-end role check, anyone else sees an empty page. 匯出 Excel holds only the plants one may export: those a
 * 稽核人員 runs and one's own 檢視廠區, but none a 廠區端 廠區管理員 only runs (access exportablePlants, #187).
 * Two views of the same matrix (Q105), chosen in the header and kept in the address (?view=queue): 熱度矩陣 and
 * 待處理優先. The filters, the counts above and 匯出 Excel are shared, and the Excel is built from that matrix
 * whichever view is open (domain/tracking), with 控制作業 expanded however the 熱度矩陣 shows it (#86).
 * 方向 A (#128): the counts one strip, the filters a row of labelled dropdowns along the card's top.
 * On a phone (mockups 13 and 14, 使用者 2026-12-17) the same matrix, counts, filters and export are drawn by
 * components/phone/TrackingPhone: 匯出 Excel is the top bar's button, the counts stand over the 熱度矩陣 only.
 */
export function TrackingPage() {
  const { t, i18n } = useTranslation('tracking')
  const tContent = useContentText()
  const [notify, notifyHolder] = message.useMessage()
  const phone = usePhone()
  // The launched 年度, newest first; shared with 年度發起, so a launch there refreshes this list too.
  const cycles = useLaunchedCycles()
  const years = (cycles.data ?? []).map((c) => c.year)
  const [chosenYear, setChosenYear] = useState<number | null>(null)
  const year = chosenYear ?? years[0] ?? null
  const tracking = useTracking(year)
  const [filter, setFilter] = useState<TrackingFilter>(NO_FILTER)
  const [exporting, setExporting] = useState(false)
  const exportable = useExportablePlants()
  const [viewParam, setView] = useUrlParam('view')
  const view: TrackingView = viewParam === 'queue' ? 'queue' : 'heatmap'
  // 控制作業 opened form by form (#86), kept in the address like the view.
  const [controls, setControls] = useUrlParam('controls')
  const controlsOpen = controls === 'open'

  const data = tracking.data ?? NO_DATA
  const rows = data.rows
  const matrix = trackingMatrix(data, filter)
  const summary = trackingSummary(matrix)
  // The Excel holds only the plants this person may export, under the same filters (someone with 檢視廠區 who also runs a plant
  // sees it here but does not export it; a 稽核人員 exports the plants they run, #187).
  const exported = trackingMatrix(onlyPlants(data, exportable), filter)
  const plants = plantOptions(rows)

  const exportExcel = async () => {
    if (year === null) return
    setExporting(true)
    try {
      // Loaded on first export, like the PDF engine, so the Excel writer stays out of the main bundle.
      const { downloadTrackingWorkbook } = await loadChunk(() => import('../excel/trackingWorkbook'))
      await downloadTrackingWorkbook(
        trackingSheets(exported, t, tContent),
        { overview: t('excel.overviewSheet'), detail: t('excel.detailSheet') },
        t('fileName', { year }),
      )
    } catch (error) {
      reportExportError('tracking Excel', error)
      void notify.error(t('exportFailed', { message: errorText(error) }))
    } finally {
      setExporting(false)
    }
  }

  const loading = cycles.isPending || (year !== null && tracking.isPending)
  const error = cycles.error ?? tracking.error
  const due = cycles.data?.find((c) => c.year === year)?.due
  const showData = !error && !loading && matrix.plants.length > 0
  const chooseYear = (y: number) => {
    setChosenYear(y)
    setFilter(NO_FILTER)
  }
  const state = error ? (
    <Alert type="warning" showIcon title={errorText(error)} style={{ marginBlock: 16 }} />
  ) : loading ? (
    <Flex justify="center" style={{ padding: 24 }}>
      <Spin />
    </Flex>
  ) : year === null ? (
    <Empty description={t('noYears')} style={{ marginBlock: 24 }} />
  ) : matrix.plants.length === 0 ? (
    <Empty description={t('empty')} style={{ marginBlock: 24 }} />
  ) : null

  if (phone) {
    // Both 截止日 have to fit the narrow bar (the 年度 is in the filters below): 越南文 and 泰文 take more room, so month and day only.
    const short = (day: string) => (i18n.language === 'vi' || i18n.language === 'th' ? day.slice(5) : day)
    return (
      <AppShell
        phoneBar={{
          title: t('title'),
          subtitle: due && t('phone.subtitle', { plantDue: short(due.plant), auditDue: short(due.audit) }),
          extra: exported.plants.length > 0 && (
            <button type="button" data-testid="tracking-export" aria-label={t('export')} disabled={exporting} onClick={() => void exportExcel()} style={ICON_BUTTON}>
              {exporting ? <LoadingOutlined /> : <DownloadOutlined />}
            </button>
          ),
        }}
      >
        {notifyHolder}
        <TrackingPhoneSwitch view={view} onChange={(v) => setView(v === 'queue' ? 'queue' : null)} />
        {showData && view === 'heatmap' && <TrackingPhoneKpis summary={summary} />}
        {year !== null && <TrackingPhoneFilters years={years} year={year} onYear={chooseYear} plants={plants} filter={filter} onFilter={setFilter} />}
        {state ?? (view === 'queue' ? <TrackingPhoneQueue key={JSON.stringify([year, filter])} matrix={matrix} /> : <TrackingPhoneHeat matrix={matrix} />)}
      </AppShell>
    )
  }

  return (
    <AppShell>
      {notifyHolder}
      <PageHeader
        title={t('title')}
        subtitle={year !== null && due ? t('subtitle', { year, plantDue: due.plant, auditDue: due.audit }) : undefined}
        extra={
          <ConfigProvider theme={VIEW_SWITCH_THEME}>
            <Radio.Group
              data-testid="tracking-view"
              optionType="button"
              value={view}
              options={VIEWS.map((v) => ({ value: v, label: t(`views.${v}`) }))}
              onChange={(e) => setView(e.target.value === 'queue' ? 'queue' : null)}
            />
          </ConfigProvider>
        }
      />
      {showData && <TrackingSummaryCards summary={summary} />}
      <Card style={CARD_STYLE} styles={{ body: CARD_BODY_STYLE }}>
        <Flex className="csa-edge-row" gap="10px 20px" wrap align="center" style={{ paddingBlock: 12, borderBottom: `1px solid ${palette.border}` }}>
          <Field label={t('filters.year')}>
            <Select
              data-testid="tracking-year"
              aria-label={t('filters.year')}
              style={{ width: 110 }}
              showSearch
              value={year ?? undefined}
              options={years.map((y) => ({ value: y, label: String(y) }))}
              onChange={chooseYear}
            />
          </Field>
          <Field label={t('filters.plant')}>
            <Select
              data-testid="tracking-plant"
              aria-label={t('filters.plant')}
              style={{ minWidth: 200 }}
              mode="multiple"
              allowClear
              placeholder={t('filters.allPlants')}
              value={filter.plantIds}
              options={plants.map((p) => ({ value: p.id, label: plantOptionLabel(p) }))}
              showSearch={{ optionFilterProp: 'label' }}
              onChange={(plantIds: string[]) => setFilter({ ...filter, plantIds })}
            />
          </Field>
          <Field label={t('filters.status')}>
            <Select<StatusFilter>
              data-testid="tracking-status"
              aria-label={t('filters.status')}
              style={{ width: 110 }}
              value={filter.status}
              options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))}
              onChange={(status) => setFilter({ ...filter, status })}
            />
          </Field>
          {exported.plants.length > 0 && (
            <Button data-testid="tracking-export" icon={<DownloadOutlined />} loading={exporting} onClick={() => void exportExcel()} style={{ marginInlineStart: 'auto' }}>
              {t('export')}
            </Button>
          )}
        </Flex>
        {state ??
          (view === 'queue' ? (
            <TrackingQueueList key={JSON.stringify([year, filter])} matrix={matrix} />
          ) : (
            <TrackingHeatmap matrix={matrix} expanded={controlsOpen} onToggleExpanded={() => setControls(controlsOpen ? null : 'open')} />
          ))}
      </Card>
    </AppShell>
  )
}
