import { DownloadOutlined, LoadingOutlined, RightOutlined } from '@ant-design/icons'
import { Dropdown, message } from 'antd'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { AssessmentRecord } from '../../api/records'
import { errorText } from '../../domain/errors'
import { plantCodeName } from '../../domain/plantChoice'
import type { RecordStatusTab, StatusTally, YearGroup } from '../../domain/records'
import { RECORD_STATUS_TABS } from '../../domain/records'
import { taipeiDate } from '../../domain/tracking'
import { useExportPdf, usePreloadPdfExport } from '../../hooks/useExportPdf'
import { palette, textSize } from '../../theme'
import { ICON_BUTTON, PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneChip, PhoneFold, PhoneHero, PhoneList, PhoneMore, PhoneTabs } from './kit'

type Notify = ReturnType<typeof message.useMessage>[0]

/** How many 自評表 of an open 年度 show before 「再看 n 張」 (the mockup's four and a bit: the folded 年度 stay in sight). */
const PREVIEW_ROWS = 5

/**
 * 歷年自評表's filters on a phone (mockup 11): 年度 and 廠區 side by side on a white block under the top bar, the 範本
 * search above them once the top bar's magnifier opens it, then the 狀態 tabs with their counts.
 */
export function RecordsPhoneTop({
  search,
  year,
  plant,
  tab,
  counts,
  onTab,
}: {
  /** The 範本 search box; null while it is closed. */
  search: ReactNode
  year: ReactNode
  plant: ReactNode
  tab: RecordStatusTab
  /** undefined until the list is in: 0 would read as none. */
  counts: Record<RecordStatusTab, number> | undefined
  onTab: (tab: RecordStatusTab) => void
}) {
  const { t } = useTranslation('records')
  return (
    // One block: the filters and the tabs share the white, with no gap between them.
    <div>
      <PhoneHero style={{ paddingBottom: 0, borderBottom: 0 }}>
        {search}
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={HALF}>{year}</div>
          <div style={HALF}>{plant}</div>
        </div>
      </PhoneHero>
      <div data-testid="records-status">
        <PhoneTabs
          flush
          label={t('columns.status')}
          value={tab}
          onChange={onTab}
          items={RECORD_STATUS_TABS.map((s) => ({ key: s, label: t(`status.${s}`), count: counts?.[s], testId: `records-tab-${s}` }))}
        />
      </div>
    </div>
  )
}
const HALF: CSSProperties = { flex: 1, minWidth: 0 }

/**
 * The list (mockup 11): by 年度, newest first. An open 年度 is a heading over a card of its 自評表, one row each: the
 * 範本 over its 廠區 (and 結案日), its 狀態, and for a 結案 one the PDF button; the row itself opens the 自評表. Folded 年度
 * that follow one another share a card, a row each. The 廠區 level of the desktop's list is the row's second line here:
 * the rows already run 廠區 by 廠區, and the 廠區 filter narrows them. `full` (the list is narrowed to some 廠區 or 範本)
 * shows every row at once; otherwise an open 年度 starts with a few and 「再看 n 張」.
 */
export function RecordsPhoneList({ groups, open, onToggle, full, notify }: { groups: YearGroup[]; open: Set<string>; onToggle: (key: string) => void; full: boolean; notify: Notify }) {
  const { t } = useTranslation('records')
  usePreloadPdfExport()
  /** The 年度 whose every row is shown. */
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set())
  // An open 年度 stands alone; the folded ones between two open ones gather into one card.
  const blocks: ({ kind: 'open'; group: YearGroup } | { kind: 'folded'; groups: YearGroup[] })[] = []
  for (const group of groups) {
    const last = blocks.at(-1)
    if (open.has(group.key)) blocks.push({ kind: 'open', group })
    else if (last?.kind === 'folded') last.groups.push(group)
    else blocks.push({ kind: 'folded', groups: [group] })
  }
  const meta = (tally: StatusTally) =>
    [
      t('phone.count', { count: tally.count }),
      ...(tally.inProgress ? [t('meta.inProgress', { count: tally.inProgress })] : []),
      ...(tally.closed ? [t('meta.closed', { count: tally.closed })] : []),
    ].join(t('meta.separator'))

  return (
    <div data-testid="records-list" style={{ display: 'contents' }}>
      {blocks.map((block) => {
        if (block.kind === 'folded') {
          return (
            <PhoneList key={block.groups[0]!.key}>
              {block.groups.map((group) => (
                <button key={group.key} type="button" className="csa-phone-row" aria-expanded={false} onClick={() => onToggle(group.key)} data-testid="record-year" style={FOLDED_ROW}>
                  <RightOutlined aria-hidden style={FOLD_ARROW} />
                  <b style={{ flex: 1, minWidth: 0, fontSize: textSize(13) }}>{t('phone.yearTitle', { year: group.year })}</b>
                  <span style={{ ...PHONE_SUB, ...PHONE_NUM, flex: 'none' }}>{meta(group)}</span>
                </button>
              ))}
            </PhoneList>
          )
        }
        const { group } = block
        const records = group.plants.flatMap((p) => p.records)
        const shown = full || whole.has(group.key) ? records : records.slice(0, PREVIEW_ROWS)
        const more = records.length - shown.length
        return (
          <section key={group.key} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <PhoneFold open onToggle={() => onToggle(group.key)} title={t('phone.yearTitle', { year: group.year })} meta={meta(group)} testId="record-year" />
            <PhoneList>
              {shown.map((record) => (
                <RecordRow key={record.assessment_id} record={record} notify={notify} />
              ))}
            </PhoneList>
            {more > 0 && (
              <PhoneMore onClick={() => setWhole(new Set([...whole, group.key]))} testId="records-more">
                {t('phone.more', { count: more })}
              </PhoneMore>
            )}
          </section>
        )
      })}
    </div>
  )
}

const FOLD_ARROW: CSSProperties = { flex: 'none', color: palette.textTertiary, fontSize: textSize(11) }
const FOLDED_ROW: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: PHONE_UI.controlHeight + 4, padding: '10px 0', border: 0, background: 'none',
  color: palette.text, fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer',
}

/** The 結案日 without its year when it is the 自評表's own 年度 (the heading above says it). */
const shortDate = (date: string, year: number) => (date.startsWith(`${year}-`) ? date.slice(5) : date)

function RecordRow({ record, notify }: { record: AssessmentRecord; notify: Notify }) {
  const { t } = useTranslation('records')
  const closed = record.status === 'closed'
  const facts = [
    plantCodeName(record.factory_code, record.plant_name),
    ...(record.closed_at ? [t('phone.closedOn', { date: shortDate(taipeiDate(record.closed_at), record.year) })] : []),
  ]
  return (
    <div className="csa-phone-row" data-testid="record-row" style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: PHONE_UI.controlHeight }}>
      <Link
        to={`/assessments/${record.assessment_id}`}
        data-testid="record-assessment"
        style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', color: palette.text, textDecoration: 'none' }}
      >
        <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{t('assessment', { code: record.template_code, name: record.template_name })}</span>
        <span style={{ ...PHONE_SUB, ...PHONE_NUM }}>{facts.join(t('meta.separator'))}</span>
      </Link>
      <PhoneChip tone={closed ? 'green' : 'blue'}>{t(`status.${record.status}`)}</PhoneChip>
      {/* Only a 結案 one has its PDF button here; the others keep the column, so the 狀態 line up. */}
      {closed ? <RecordPdfButton assessmentId={record.assessment_id} notify={notify} /> : <span aria-hidden style={{ flex: 'none', width: PDF_WIDTH }} />}
    </div>
  )
}

/** The PDF button's place in a row: the 40px button reaches 8px into the card's padding. */
const PDF_WIDTH = 32

/**
 * 匯出 PDF as the row's own button (the mockup's purple download icon): the same two versions as ExportPdfButton (Q109),
 * chosen from a menu under the button.
 */
function RecordPdfButton({ assessmentId, notify }: { assessmentId: string; notify: Notify }) {
  const { t } = useTranslation('pdf')
  const exportPdf = useExportPdf(assessmentId)
  const run = (withSignedAt: boolean) =>
    exportPdf.mutate(withSignedAt, {
      onSuccess: (found) => {
        if (!found) void notify.warning(t('notFound'))
      },
      onError: (error) => void notify.error(t('failed', { error: errorText(error) })),
    })
  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      disabled={exportPdf.isPending}
      menu={{
        items: [
          {
            type: 'group',
            key: 'export',
            label: t('export'),
            children: [
              { key: 'withSignedAt', label: <span data-testid="export-pdf-with-signed-at">{t('withSignedAt')}</span> },
              { key: 'withoutSignedAt', label: <span data-testid="export-pdf-without-signed-at">{t('withoutSignedAt')}</span> },
            ],
          },
        ],
        onClick: ({ key }) => run(key === 'withSignedAt'),
      }}
    >
      <button type="button" aria-label={t('export')} data-testid="export-pdf" style={{ ...ICON_BUTTON, color: palette.primary, marginInlineEnd: PDF_WIDTH - 40 }}>
        {exportPdf.isPending ? <LoadingOutlined /> : <DownloadOutlined />}
      </button>
    </Dropdown>
  )
}
