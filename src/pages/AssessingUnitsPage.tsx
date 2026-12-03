import { Breadcrumb, Card } from 'antd'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { AppShell } from '../components/AppShell'
import { AssessingUnitList } from '../components/AssessingUnitList'
import { PageHeader } from '../components/PageHeader'
import { CARD_BODY_STYLE, CARD_STYLE } from '../theme'

/**
 * The card (方向 A, #124): narrower than the page. The add row (csa-edge-row) and the table (csa-edge-table) run to its
 * edges (global.css); the table ends the card (csa-edge-bottom).
 */
const UNITS_CARD_STYLE: CSSProperties = { ...CARD_STYLE, maxWidth: 720 }

/** 自評單位清單 (#10): group-wide list the control points pick from. 稽核管理者 only (RLS). 方向 A (#124). */
export function AssessingUnitsPage() {
  const { t } = useTranslation()
  return (
    <AppShell>
      <Breadcrumb items={[{ title: <Link to="/admin/templates">{t('templates.title')}</Link> }, { title: t('templates.units.title') }]} />
      <PageHeader title={t('templates.units.title')} subtitle={t('templates.units.hint')} />
      <Card style={UNITS_CARD_STYLE} styles={{ body: CARD_BODY_STYLE }}>
        <AssessingUnitList />
      </Card>
    </AppShell>
  )
}
