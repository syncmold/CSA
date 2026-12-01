import { AppstoreOutlined, ReadOutlined, SendOutlined } from '@ant-design/icons'
import { Alert, Card, Spin } from 'antd'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AppShell } from '../components/AppShell'
import { PageHeader } from '../components/PageHeader'
import { LibraryTab } from '../components/tplmgmt/LibraryTab'
import { PreviewTab } from '../components/tplmgmt/PreviewTab'
import { SelectionTab } from '../components/tplmgmt/SelectionTab'
import { TPL_VARS, useTplYear } from '../components/tplmgmt/shared'
import { useFillToBottom } from '../components/useFillToBottom'
import { actsAsAuditAdmin } from '../domain/access'
import { errorText } from '../domain/errors'
import { cellKey, pendingTemplates } from '../domain/templateVersions'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useSettingsRights } from '../hooks/useMyAuditRole'
import { usePlants } from '../hooks/usePlants'
import { useCategories, useLaunches, useLaunchPreview, useSelection, useTemplateRows } from '../hooks/useTemplateVersions'
import { useSearchWriter, useUrlParam } from '../hooks/useUrlParam'
import { CARD_BODY_STYLE, LIST_CARD_STYLE, palette, textSize } from '../theme'

type Tab = 'selection' | 'library' | 'preview'
const TABS: readonly Tab[] = ['selection', 'library', 'preview']
const TAB_ICON: Record<Tab, ReactNode> = { selection: <AppstoreOutlined />, library: <ReadOutlined />, preview: <SendOutlined /> }

/**
 * 自評範本管理 (Q154, Q158): on trial beside 題庫管理 (Q158 (9)), on the tpl_* tables only. Three tabs, 範本選用 first
 * (the yearly work), then 範本版本庫 (content, versions, approval), then 發起預覽 (nothing is sent while on trial). The
 * one reminder sits on its tab: 待核定 N; 範本選用 has none, since most plants use only some of the forms (使用者 2026-12-01). The frame is one screen high and each table scrolls inside it (#215).
 */
export function TemplateMgmtPage() {
  const { t } = useTranslation('tplmgmt')
  const [tabParam, setTab] = useUrlParam('tab')
  const [params, writeParams] = useSearchWriter()
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'selection'
  const { year, options, setYear } = useTplYear()
  const rights = useSettingsRights()
  const plants = usePlants()
  const categories = useCategories()
  const templates = useTemplateRows()
  const selection = useSelection(year)
  const launches = useLaunches(year)
  const preview = useLaunchPreview(year, tab === 'preview')
  const fill = useFillToBottom<HTMLDivElement>()

  const failed = [plants, categories, templates, selection, launches].find((q) => q.isError)
  const ready = year !== null && plants.data && categories.data && templates.data && selection.data && launches.data
  const pending = templates.data ? pendingTemplates(templates.data).length : 0
  // The same rule as tpl_can_select (and canEditRoute, Q144): for showing only.
  const canSelect = rights.canEditRoute
  // Phones: no fixed frame, the page scrolls as usual (Q158 (7)).
  const wide = useMediaQuery('(min-width: 781px)')

  return (
    <AppShell>
      <PageHeader title={t('title')} subtitle={t('trialNote')} titleTestId="tpl-title" />
      {failed && <Alert type="warning" showIcon title={errorText(failed.error)} />}
      {/*
        The tabs as bookmarks on the table's card (使用者 2026-12-01, option ① without the overhang and the rounded
        corners): grey ones, the chosen one solid purple, and a purple line along the card's top joining it, so a first
        visitor sees there are other pages here, 範本版本庫 among them.
      */}
      <nav className="tpl-booktabs" aria-label={t('title')} style={TPL_VARS}>
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            aria-current={tab === k ? 'page' : undefined}
            className="tpl-booktab"
            style={{ fontSize: textSize(15) }}
            onClick={() => setTab(k === 'selection' ? null : k)}
            data-testid={`tpl-tab-${k}`}
          >
            {TAB_ICON[k]}
            {t(`tabs.${k}`)}
            {k === 'library' && pending > 0 && (
              <span className="tpl-booktab-badge" style={{ fontSize: textSize(11) }}>
                {t('tabs.pendingBadge', { count: pending })}
              </span>
            )}
          </button>
        ))}
      </nav>
      {/* Square on top and pulled up over the page's 16px gap (AppShell), so the purple line meets the bookmarks. */}
      <Card
        ref={fill.ref}
        style={{
          ...LIST_CARD_STYLE, ...TPL_VARS, height: wide ? fill.style.minHeight : undefined, minHeight: wide ? 520 : undefined,
          borderTop: `3px solid ${palette.primary}`, borderTopLeftRadius: 0, borderTopRightRadius: 0, marginTop: -16,
        }}
        styles={{ body: { ...CARD_BODY_STYLE, height: '100%' } }}
      >
        <div className="tpl-frame" style={{ height: '100%' }}>
          {!ready ? (
            <Spin style={{ margin: 40 }} />
          ) : tab === 'selection' ? (
            <SelectionTab
              year={year}
              years={options}
              onYear={setYear}
              plants={plants.data!}
              categories={categories.data!}
              templates={templates.data!}
              selection={selection.data!}
              launches={launches.data!}
              canSelect={canSelect}
              ownCodes={rights.runCodes}
              focus={params.get('cell')}
              onFocused={() => writeParams((next) => next.delete('cell'))}
            />
          ) : tab === 'library' ? (
            <LibraryTab
              year={year}
              plants={plants.data!}
              categories={categories.data!}
              templates={templates.data!}
              selection={selection.data!}
              approves={actsAsAuditAdmin(rights.role)}
              canAdd={rights.canAdd}
            />
          ) : (
            <PreviewTab
              year={year}
              years={options}
              onYear={setYear}
              plants={plants.data!}
              categories={categories.data!}
              templates={templates.data!}
              rows={preview.data ?? []}
              onPick={(plantId, categoryId) =>
                writeParams((next) => {
                  next.delete('tab')
                  next.set('cell', cellKey(plantId, categoryId))
                })
              }
            />
          )}
        </div>
      </Card>
    </AppShell>
  )
}
