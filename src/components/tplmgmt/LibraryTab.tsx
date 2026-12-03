import { App, Button, Form, Input, Modal, Select } from 'antd'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import type { TemplateComponent } from '../../api/templates'
import type { Category, LaunchYearRow, TemplateRow, VersionStatus } from '../../api/templateVersions'
import { categoriesByComponent, categoryLabel, launchYearsIndex, pendingTemplates, tplErrorMessage, type LaunchYear } from '../../domain/templateVersions'
import { useTemplateVersionWrites } from '../../hooks/useTemplateVersions'
import { useUrlParam } from '../../hooks/useUrlParam'
import { LastModifiedCell } from '../LastModified'
import { palette, textSize } from '../../theme'
import { CHEVRON, FoldHead, formatDate, SMALL, StatusBar, StatusTag, useFolded } from './shared'

const STATES: readonly VersionStatus[] = ['editing', 'pending', 'effective', 'retired']
const PENDING = 'pending'

interface Props {
  categories: Category[]
  templates: TemplateRow[]
  /** The years each version was launched in, for 發起過的年度; none while on trial. */
  launches: LaunchYearRow[]
  /** 稽核主管 and 系統維護員: the 待核定 filter says 待你核定. */
  approves: boolean
  canAdd: boolean
}

/**
 * 範本版本庫 (Q158 (7)): every template under its 組成要素 (控制作業 further under its 作業循環), and under each
 * template its versions. A template's row is only a heading: the way in is a version's row, so a person always knows
 * which version they opened, and it is the version that says which years it was launched in (使用者 2026-12-02). Nothing
 * here follows the 年度 of 範本選用. Pills filter one 組成要素, or the templates waiting for approval; the filter lives in
 * the URL (`?comp=`), so coming back from a template keeps it.
 */
export function LibraryTab({ categories, templates, launches, approves, canAdd }: Props) {
  const { t } = useTranslation('tplmgmt')
  const [comp, setComp] = useUrlParam('comp')
  // Versions show from the start; a template can be closed to its heading, for the moment only.
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const launchedIn = launchYearsIndex(launches)
  // Each 組成要素 folds to its heading (使用者 2026-12-01); for the moment only, as on 範本選用.
  const { folded, toggle: toggleFold } = useFolded()
  const [creating, setCreating] = useState(false)
  const pending = pendingTemplates(templates)
  const onlyPending = comp === PENDING && pending.length > 0
  const catOf = new Map(categories.map((c) => [c.id, c]))
  const groups = categoriesByComponent(categories)
  const countOf = (component: TemplateComponent) => templates.filter((tpl) => catOf.get(tpl.category_id)?.component === component).length
  let shown = 0

  const pill = (key: string | null, label: string, n: number, todo = false) => (
    <button
      key={key ?? 'all'}
      type="button"
      className={`tpl-pill${todo ? ' tpl-todo' : ''}`}
      style={{ fontSize: textSize(13) }}
      aria-pressed={(comp ?? null) === key || (key === null && comp === PENDING && !onlyPending)}
      onClick={() => setComp(key)}
      data-testid={`tpl-pill-${key ?? 'all'}`}
    >
      {label}
      <span className="tpl-num">{n}</span>
    </button>
  )

  const rows = groups.flatMap((g) => {
    if (!onlyPending && comp && comp !== PENDING && comp !== g.component) return []
    let inGroup = 0
    const block = g.categories.flatMap((c) => {
      let list = templates.filter((tpl) => tpl.category_id === c.id)
      if (onlyPending) list = list.filter((tpl) => pending.includes(tpl))
      if (onlyPending && list.length === 0) return []
      shown += list.length
      inGroup += list.length
      return [
        ...(c.cycle ? [<tr key={`c-${c.id}`} className="tpl-l2"><td colSpan={5}>{c.cycle}</td></tr>] : []),
        ...(list.length === 0
          ? [<tr key={`e-${c.id}`} className="tpl-empty"><td colSpan={5} style={{ paddingLeft: c.cycle ? 44 : 28 }}>{t('library.noTemplates')}</td></tr>]
          : list.map((tpl) => (
              <TemplateRows
                key={tpl.id}
                tpl={tpl}
                indent={c.cycle ? 44 : 28}
                expanded={onlyPending || !closed[tpl.id]}
                // The 待核定 filter opens every template it lists; there is nothing to close then.
                onToggle={onlyPending ? undefined : () => setClosed((was) => ({ ...was, [tpl.id]: !was[tpl.id] }))}
                launchedIn={(no) => launchedIn(tpl.id, no)}
              />
            ))),
      ]
    })
    if (block.length === 0) return []
    const isFolded = folded.has(g.component)
    const heading = (
      <tr key={`g-${g.component}`} className="tpl-l1">
        <td colSpan={5}>
          <FoldHead
            component={g.component}
            folded={isFolded}
            onToggle={() => toggleFold(g.component)}
            testId={`tpl-lib-fold-${g.component}`}
            extra={isFolded && <span className="tpl-fold-count" style={SMALL}>{t('library.foldedCount', { count: inGroup })}</span>}
          />
        </td>
      </tr>
    )
    return isFolded ? [heading] : [heading, ...block]
  })

  return (
    <div className="tpl-pane">
      <div className="tpl-toolbar">
        <div className="tpl-pills" role="group" aria-label={t('library.all')}>
          {pill(null, t('library.all'), templates.length)}
          {groups.map((g) => pill(g.component, t(`common:templates.components.${g.component}`), countOf(g.component)))}
          {pending.length > 0 && pill(PENDING, t(approves ? 'library.pendingFilter' : 'library.pendingFilterView'), pending.length, true)}
        </div>
        {canAdd && (
          <Button type="primary" onClick={() => setCreating(true)} data-testid="tpl-create">
            {t('library.create')}
          </Button>
        )}
      </div>
      <div className="tpl-scroll">
        <table className="tpl-table" data-testid="tpl-library">
          <thead>
            <tr>
              <th>{t('library.codeName')}</th>
              <th style={{ width: 130 }}>{t('library.currentStatus')}</th>
              <th style={{ width: 300 }}>{t('library.dates')}</th>
              <th style={{ width: 260 }}>{t('library.launchedYears')}</th>
              <th style={{ width: 160 }}>{t('library.lastModified')}</th>
            </tr>
          </thead>
          <tbody>{rows}</tbody>
        </table>
      </div>
      <StatusBar
        left={
          <>
            {STATES.map((s) => <StatusTag key={s} status={s} />)}
            <span className="tpl-sb-note">{t('library.legendNote')}</span>
          </>
        }
        rightTestId="tpl-library-count"
        right={t('library.count', { count: shown })}
      />
      {creating && <CreateDialog categories={categories} onClose={() => setCreating(false)} />}
    </div>
  )
}

interface RowsProps {
  tpl: TemplateRow
  indent: number
  expanded: boolean
  onToggle?: () => void
  launchedIn: (versionNo: number) => LaunchYear[]
}

function TemplateRows({ tpl, indent, expanded, onToggle, launchedIn }: RowsProps) {
  const { t } = useTranslation('tplmgmt')
  const navigate = useNavigate()
  return (
    <Fragment>
      <tr className="tpl-trow" data-testid={`tpl-row-${tpl.code}`}>
        <td colSpan={5} style={{ paddingLeft: indent - 18 }}>
          <button type="button" className="tpl-tname" aria-expanded={expanded} disabled={!onToggle} onClick={onToggle} title={t(expanded ? 'library.collapse' : 'library.expand')}>
            {CHEVRON}
            <span>
              {tpl.code}　{tpl.name}
            </span>
            <span className="tpl-tcount" style={SMALL}>{t('library.versionCount', { count: tpl.tpl_version.length })}</span>
          </button>
        </td>
      </tr>
      {expanded &&
        [...tpl.tpl_version].reverse().map((v) => {
          const years = launchedIn(v.no)
          const link = `/admin/template-mgmt/${tpl.id}?no=${v.no}`
          return (
            // The whole row opens the version; the link in it is the same way in for the keyboard.
            <tr key={v.id} className="tpl-vrow" onClick={() => navigate(link)} data-testid={`tpl-vrow-${tpl.code}-${v.no}`}>
              <td style={{ paddingLeft: indent + 22 }}>
                <Link to={link} onClick={(e) => e.stopPropagation()}>
                  <b>{t('versionNo', { no: v.no })}</b>
                </Link>
                {v.note && <span style={{ marginLeft: 10 }}>{v.note}</span>}
              </td>
              <td>
                <StatusTag status={v.status} />
              </td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {[
                  v.from_no === null ? t('detail.created', { date: formatDate(v.created_at) }) : t('detail.copiedFrom', { no: v.from_no }),
                  v.approved_at && t('detail.approved', { date: formatDate(v.approved_at) }),
                  v.retired_at && t('detail.retired', { date: formatDate(v.retired_at) }),
                ]
                  .filter(Boolean)
                  .join('．')}
              </td>
              <td data-testid="tpl-vrow-years">
                {years.length ? (
                  years.map((y) => t('library.launchedYear', { year: y.year, forms: y.count })).join('、')
                ) : (
                  <span className="tpl-never">{t('library.neverLaunched')}</span>
                )}
              </td>
              <td>
                <LastModifiedCell row={v} />
              </td>
            </tr>
          )
        })}
    </Fragment>
  )
}

function CreateDialog({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const { t } = useTranslation('tplmgmt')
  const { message } = App.useApp()
  const navigate = useNavigate()
  const writes = useTemplateVersionWrites()
  const [form] = Form.useForm<{ categoryId: string; code: string; name: string }>()

  const save = async () => {
    let values: { categoryId: string; code: string; name: string }
    try {
      values = await form.validateFields()
    } catch {
      return // the form shows what is missing
    }
    try {
      const id = await writes.create.run({ categoryId: values.categoryId, code: values.code.trim(), name: values.name.trim() })
      onClose()
      navigate(`/admin/template-mgmt/${id}`)
    } catch (error) {
      void message.error(tplErrorMessage(t, error))
    }
  }

  return (
    <Modal open title={t('library.createTitle')} onCancel={onClose} onOk={save} okText={t('library.createOk')} okButtonProps={{ loading: writes.create.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="categoryId" label={t('library.category')} rules={[{ required: true, message: t('errors.category_required') }]}>
          <Select
            placeholder={t('library.categoryPlaceholder')}
            data-testid="tpl-create-category"
            options={categories.map((c) => ({ value: c.id, label: categoryLabel(t, c) }))}
          />
        </Form.Item>
        <Form.Item name="code" label={t('library.code')} rules={[{ required: true, whitespace: true, message: t('library.required') }]}>
          <Input placeholder={t('library.codePlaceholder')} data-testid="tpl-create-code" />
        </Form.Item>
        <Form.Item name="name" label={t('library.name')} rules={[{ required: true, whitespace: true, message: t('library.required') }]}>
          <Input placeholder={t('library.namePlaceholder')} data-testid="tpl-create-name" />
        </Form.Item>
      </Form>
      <p style={{ margin: 0, color: palette.textTertiary }}>{t('library.createHint')}</p>
    </Modal>
  )
}
