import { CheckOutlined, DownloadOutlined, EyeOutlined, RightOutlined, TeamOutlined } from '@ant-design/icons'
import { Button, type message } from 'antd'
import dayjs from 'dayjs'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { SummaryOverviewRow, SummaryPerson } from '../../api/summary'
import { errorText } from '../../domain/errors'
import { formatSigner } from '../../domain/signoff'
import { ALL_PLANTS, overviewState, summaryPath, summaryPlantLabel, type OverviewState } from '../../domain/summary'
import { useExportSummaryPdf, usePreloadPdfExport } from '../../hooks/useExportPdf'
import { palette, STAGE_FILL, textSize } from '../../theme'
import { PHONE_BUTTON, PHONE_BUTTON_SMALL, PHONE_H2, PHONE_NUM, PHONE_SUB, PhoneCard, PhoneChip, PhoneList, PhoneMeter, PhoneRow, PhoneSection, PhoneSheet, type PhoneTone } from './kit'

type Notify = ReturnType<typeof message.useMessage>[0]

/** What a tap on a card's second button asks the 彙整's own page to open with (react-router's location state). */
export interface SummaryOpenWith {
  /** Open the form that issues it. */
  act?: 'issue'
  /** Start on the 自評表 not 結案 yet. */
  show?: 'open'
}

/**
 * Each state in its meaning's colour, as the mockup: 董事長已簽核 green, 可以發出 purple (the 稽核主管's own move), what is
 * still waited for orange, 退回 red, 等各廠區發出 grey.
 */
const STATE_TONE: Record<OverviewState, PhoneTone> = { open: 'orange', waiting: 'grey', ready: 'purple', signing: 'orange', returned: 'red', approved: 'green' }
const day = (iso: string) => dayjs(iso).format('MM-DD')
const HALF = { flex: 1, minWidth: 0, display: 'block' } as const

/** Who signs the 彙整 (the 董事長), with the button that names or changes them. */
export function SummaryChairCard({ chair, loading, onChoose }: { chair: SummaryPerson | null | undefined; loading: boolean; onChoose: () => void }) {
  const { t } = useTranslation('summary')
  return (
    <PhoneCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} testId="summary-chair">
      <span aria-hidden style={{ flex: 'none', width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: palette.tableHeaderBg, color: palette.textSecondary, fontSize: textSize(16) }}>
        <TeamOutlined />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={PHONE_SUB}>{t('phone.chairLabel')}</div>
        <b style={{ fontSize: textSize(13), color: chair ? palette.text : palette.textSecondary, overflowWrap: 'anywhere' }}>
          {loading ? '…' : chair ? formatSigner(chair.name, chair.emp_id) : t('chair.none')}
        </b>
      </div>
      <Button type={chair || loading ? 'default' : 'primary'} style={PHONE_BUTTON_SMALL} onClick={onChoose} data-testid="summary-chair-change">
        {t(chair ? 'chair.change' : 'chair.set')}
      </Button>
    </PhoneCard>
  )
}

/**
 * 自評彙整 on a phone (mockup 16): the 全廠區 one first, then a card a plant saying how many of its 自評表 are 結案,
 * where its 彙整 stands and what can be done with it. Everything but 下載 PDF happens on the 彙整's own page, so the
 * buttons lead there.
 */
export function SummaryPhone({ year, rows, notify }: { year: number; rows: readonly SummaryOverviewRow[]; notify: Notify }) {
  const { t } = useTranslation('summary')
  const all = rows.find((r) => r.factory_code === ALL_PLANTS)
  const plants = rows.filter((r) => r.factory_code !== ALL_PLANTS)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="summary-list">
      {all && <SummaryCard year={year} row={all} plantCount={plants.length} notify={notify} />}
      {plants.length > 0 && <PhoneSection>{t('phone.plants')}</PhoneSection>}
      {plants.map((r) => (
        <SummaryCard key={r.factory_code} year={year} row={r} plantCount={0} notify={notify} />
      ))}
    </div>
  )
}

function SummaryCard({ year, row: r, plantCount, notify }: { year: number; row: SummaryOverviewRow; plantCount: number; notify: Notify }) {
  const { t } = useTranslation('summary')
  const all = r.factory_code === ALL_PLANTS
  const state = overviewState(r)
  const open = r.total - r.closed
  const to = summaryPath(year, r.factory_code)
  const stateText = state === 'open' ? t('phone.state.open', { count: open }) : state === 'waiting' ? t('phone.state.waiting') : t(`state.${state}`)
  // Read only once it is with the 董事長 or signed; until then it is a preview of what will be issued.
  const reads = state === 'signing' || state === 'approved'

  const facts = [
    t('phone.facts.closed', { closed: r.closed, total: r.total }),
    ...(r.issued_at ? [t('phone.facts.issued', { date: day(r.issued_at) })] : []),
    ...(r.signed_at ? [t('phone.facts.signed', { date: day(r.signed_at) })] : []),
  ].join(t('phone.facts.separator'))
  // The 全廠區 one waits for the plants' 彙整, a plant's for its 自評表.
  const meter = all && state === 'waiting' ? { done: plantCount - r.waiting, total: plantCount, text: t('phone.issuedOf', { issued: plantCount - r.waiting, total: plantCount }) }
    : { done: r.closed, total: r.total, text: t('phone.closedOf', { closed: r.closed, total: r.total }) }

  const second: ReactNode =
    state === 'approved' ? <PdfButton year={year} factoryCode={r.factory_code} notify={notify} />
    : state === 'ready' || state === 'returned' ? (
      <Link to={to} state={{ act: 'issue' } satisfies SummaryOpenWith} style={HALF} data-testid={`summary-act-${r.factory_code}`}>
        <Button type="primary" block tabIndex={-1} style={PHONE_BUTTON}>{t(state === 'returned' ? 'phone.reissue' : all ? 'phone.issue' : 'phone.fillAndIssue')}</Button>
      </Link>
    ) : state === 'signing' ? null
    : all ? (
      // Nothing to issue yet: the button is there, as the mockup, but does nothing.
      <span style={HALF}>
        <Button block disabled style={PHONE_BUTTON} data-testid={`summary-act-${r.factory_code}`}>{t('phone.issue')}</Button>
      </span>
    ) : (
      <Link to={to} state={{ show: 'open' } satisfies SummaryOpenWith} style={HALF} data-testid={`summary-act-${r.factory_code}`}>
        <Button type="text" block tabIndex={-1} style={{ ...PHONE_BUTTON, color: palette.primary }}>
          {t('phone.which', { count: open })}
          <RightOutlined style={{ fontSize: textSize(10) }} />
        </Button>
      </Link>
    )

  return (
    <PhoneCard kind={all ? 'open' : 'plain'} testId={`summary-card-${r.factory_code}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h3 style={{ ...PHONE_H2, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{all ? t('allPlants') : summaryPlantLabel(r.factory_code, r.plant_name)}</h3>
        <PhoneChip tone={STATE_TONE[state]} testId={`summary-state-${r.factory_code}`}>{stateText}</PhoneChip>
      </div>
      {r.issued_at ? (
        <div style={{ ...PHONE_SUB, ...PHONE_NUM }}>{facts}</div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <PhoneMeter parts={[{ value: meter.done, color: STAGE_FILL.closed }]} total={meter.total} height={8} />
          <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{meter.text}</span>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <Link to={to} style={HALF} data-testid={`summary-open-${r.factory_code}`}>
          <Button block tabIndex={-1} icon={<EyeOutlined />} style={PHONE_BUTTON}>{t(reads ? 'phone.view' : 'phone.preview')}</Button>
        </Link>
        {second}
      </div>
    </PhoneCard>
  )
}

/** 下載 PDF of a signed 彙整, straight from its card. */
function PdfButton({ year, factoryCode, notify }: { year: number; factoryCode: string; notify: Notify }) {
  const { t } = useTranslation('summary')
  const exportPdf = useExportSummaryPdf(year, factoryCode)
  usePreloadPdfExport()
  return (
    <span style={HALF}>
      <Button
        block
        icon={<DownloadOutlined />}
        loading={exportPdf.isPending}
        style={PHONE_BUTTON}
        data-testid={`summary-pdf-${factoryCode}`}
        onClick={() =>
          exportPdf.mutate(undefined, {
            onSuccess: (found) => { if (!found) void notify.warning(t('detail.notFound')) },
            onError: (error) => void notify.error(t('pdf.failed', { error: errorText(error) })),
          })
        }
      >
        {exportPdf.isPending ? t('pdf.exporting') : t('phone.download')}
      </Button>
    </span>
  )
}

/** The years that have 自評表, behind the top bar's button: a tap changes the year the page shows. */
export function SummaryYearSheet({ open, onClose, years, year, onChoose }: { open: boolean; onClose: () => void; years: readonly number[]; year: number | null; onChoose: (year: number) => void }) {
  const { t } = useTranslation('summary')
  return (
    <PhoneSheet open={open} onClose={onClose} title={t('phone.changeYear')} closeLabel={t('phone.close')} testId="summary-year-sheet">
      <PhoneList style={{ border: 0, borderRadius: 0, padding: 0 }}>
        {years.map((y) => (
          <PhoneRow
            key={y}
            title={t('yearOption', { year: y })}
            arrow={false}
            trail={y === year ? <CheckOutlined style={{ color: palette.primary }} /> : undefined}
            onClick={() => {
              onChoose(y)
              onClose()
            }}
            testId={`summary-year-${y}`}
          />
        ))}
      </PhoneList>
    </PhoneSheet>
  )
}
