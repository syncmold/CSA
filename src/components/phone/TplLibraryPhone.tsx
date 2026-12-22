import { SearchOutlined } from '@ant-design/icons'
import { Input } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../../hooks/useContentText'
import type { Plant } from '../../api/plants'
import type { Category, SelectionRow, TemplateRow, VersionStatus } from '../../api/templateVersions'
import { plantShort } from '../../domain/plantChoice'
import { categoriesByComponent, effectiveVersion, latestVersion, plantsChoosing } from '../../domain/templateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { PHONE_NUM, PHONE_UI, PhoneHero, PhoneList, PhoneNote, PhonePicks, PhoneRow, PhoneSection } from './kit'
import { TplStatusChip, UNDER_TABS } from './TplParts'

interface Props {
  categories: Category[]
  templates: TemplateRow[]
  /** The next launch's 範本選用 and the plants, for 「選用 N 廠」. */
  selection: SelectionRow[]
  plants: Plant[]
}

type Filter = 'all' | VersionStatus
/** The states the chips filter by; a 停用 version is reached from its template's page. */
const STATES: readonly VersionStatus[] = ['effective', 'pending', 'editing']
/** How many plants' codes a row names before it only counts them. */
const NAMED_PLANTS = 2

/**
 * 範本版本庫 on a phone (mockup 20): the search on top, then the states as chips with their counts, which filter the
 * list; a row a template under its 組成要素, with how many plants of the next launch use it and its version's state.
 * The row opens the version it shows. The desktop's `?comp=pending` (首頁's 前往核定) lands on 待核定 here.
 */
export function TplLibraryPhone({ categories, templates, selection, plants }: Props) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const [statusParam, setStatus] = useUrlParam('status')
  const [comp] = useUrlParam('comp')
  const [query, setQuery] = useState('')
  const has = (tpl: TemplateRow, status: VersionStatus) => tpl.tpl_version.some((v) => v.status === status)
  const wanted = statusParam ?? (comp === 'pending' ? 'pending' : 'all')
  const filter: Filter = STATES.includes(wanted as VersionStatus) ? (wanted as VersionStatus) : 'all'
  const q = query.trim().toLowerCase()
  const matches = (tpl: TemplateRow) =>
    (filter === 'all' || has(tpl, filter)) && (!q || tpl.code.toLowerCase().includes(q) || `${tContent(tpl.name)}\n${tpl.name}`.toLowerCase().includes(q))
  const groups = categoriesByComponent(categories)
    .map((g) => ({ component: g.component, list: g.categories.flatMap((c) => templates.filter((tpl) => tpl.category_id === c.id && matches(tpl))) }))
    .filter((g) => g.list.length > 0)
  const shown = groups.reduce((n, g) => n + g.list.length, 0)

  const row = (tpl: TemplateRow) => {
    // The version the filter is about, else the newest; the row opens that one.
    const v = (filter === 'all' ? undefined : tpl.tpl_version.findLast((x) => x.status === filter)) ?? latestVersion(tpl)
    const eff = effectiveVersion(tpl)
    const using = plantsChoosing(tpl.id, selection, plants)
    const facts = [
      using.length === 0
        ? t('detail.noPlants')
        : using.length <= NAMED_PLANTS
          ? t('phone.library.usedByNamed', { count: using.length, codes: using.map((p) => plantShort(p.factory_code, p.name)).join(t('common:listSep')) })
          : t('phone.library.usedBy', { count: using.length }),
      // Its newest version is not the one a launch uses: say which is.
      v && eff && eff.id !== v.id ? t('phone.library.launchUses', { no: eff.no }) : null,
    ].filter(Boolean)
    return (
      <PhoneRow
        key={tpl.id}
        to={`/admin/template-mgmt/${tpl.id}${v ? `?no=${v.no}` : ''}`}
        title={
          <>
            <b style={PHONE_NUM}>{tpl.code}</b>　{tContent(tpl.name)}
          </>
        }
        sub={facts.join('・')}
        trail={v && <TplStatusChip status={v.status} no={v.no} />}
        testId={`tpl-row-${tpl.code}`}
      />
    )
  }

  return (
    <>
      <PhoneHero style={UNDER_TABS} testId="tpl-library-filters">
        <Input
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          prefix={<SearchOutlined />}
          placeholder={t('phone.library.search')}
          aria-label={t('phone.library.search')}
          style={{ height: PHONE_UI.controlHeight, borderRadius: PHONE_UI.controlRadius }}
          data-testid="tpl-search"
        />
        <PhonePicks<Filter>
          label={t('library.currentStatus')}
          value={filter}
          onChange={(key) => setStatus(key === 'all' ? null : key)}
          items={[
            { key: 'all', label: t('library.all'), count: templates.length, testId: 'tpl-pill-all' },
            ...STATES.map((s) => ({ key: s, label: t(`status.${s}`), count: templates.filter((tpl) => has(tpl, s)).length, testId: `tpl-pill-${s}` })),
          ]}
          testId="tpl-status-picks"
        />
      </PhoneHero>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="tpl-library">
        {groups.map((g) => (
          <section key={g.component} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <PhoneSection>{t(`common:templates.componentHeadings.${g.component}`)}</PhoneSection>
            <PhoneList>{g.list.map(row)}</PhoneList>
          </section>
        ))}
        {shown === 0 && <PhoneNote testId="tpl-library-empty">{t(templates.length === 0 ? 'library.noTemplates' : 'phone.library.none')}</PhoneNote>}
      </div>
    </>
  )
}
