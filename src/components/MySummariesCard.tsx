import { Button, Card, Table } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { MySummary } from '../api/summary'
import { summaryPath, summaryPlantLabel } from '../domain/summary'
import { useMySummaries } from '../hooks/useSummary'
import { CARD_BODY_STYLE, CARD_HEADER_STYLE, CARD_STYLE, type Ink } from '../theme'
import { InkDot } from './InkDot'
import { NO_WRAP } from './tableColumns'

const STATUS_INK: Record<MySummary['status'], Ink> = { signing: 'orange', returned: 'grey', approved: 'green' }

/**
 * 首頁's 自評彙整簽核 (Q174): the 彙整 issued to the signed-in employee, the ones waiting for them first. Only a
 * 董事長 has any; for everyone else the card is not drawn.
 */
export function MySummariesCard({ empId }: { empId: string | undefined }) {
  const { t } = useTranslation('summary')
  const mine = useMySummaries(empId)
  if (!mine.data?.length) return null

  const columns: ColumnsType<MySummary> = [
    {
      title: t('mine.summary'), key: 'summary',
      render: (_, r) => t('mine.item', { year: r.year, plant: summaryPlantLabel(r.factory_code, r.plant_name, t('allPlants')) }),
    },
    { title: t('mine.status'), key: 'status', ...NO_WRAP, render: (_, r) => <InkDot ink={STATUS_INK[r.status]} strong>{t(`mine.statuses.${r.status}`)}</InkDot> },
    { title: t('mine.issuedAt'), key: 'issued', ...NO_WRAP, render: (_, r) => (r.issued_at ? dayjs(r.issued_at).format('YYYY-MM-DD HH:mm') : '—') },
    {
      title: t('mine.action'), key: 'action', ...NO_WRAP,
      render: (_, r) => (
        <Link to={summaryPath(r.year, r.factory_code)} data-testid={`my-summary-${r.factory_code}-${r.year}`}>
          <Button size="small" type={r.status === 'signing' ? 'primary' : 'default'}>{t(r.status === 'signing' ? 'mine.sign' : 'mine.view')}</Button>
        </Link>
      ),
    },
  ]
  return (
    <Card title={t('mine.title')} style={{ ...CARD_STYLE, marginBottom: 16 }} styles={{ header: CARD_HEADER_STYLE, body: CARD_BODY_STYLE }} data-testid="my-summaries">
      <Table<MySummary> className="csa-edge-table csa-edge-bottom" rowKey="summary_id" size="small" pagination={false} scroll={{ x: 560 }} dataSource={mine.data} columns={columns} />
    </Card>
  )
}
