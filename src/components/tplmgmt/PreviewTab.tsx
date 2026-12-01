import { Button, Checkbox, Flex, Modal, Select } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Plant } from '../../api/plants'
import type { Category, PreviewRow, TemplateRow } from '../../api/templateVersions'
import { categoryLabel, previewCounts } from '../../domain/templateVersions'
import { plantOptionLabel } from '../../domain/tracking'
import { INK } from '../../theme'
import { StatusBar, YearSelect } from './shared'

/** The plant filter's 全部廠區. */
const ALL = 'all'

interface Props {
  year: number
  years: number[]
  onYear: (year: number) => void
  plants: Plant[]
  categories: Category[]
  templates: TemplateRow[]
  rows: PreviewRow[]
  /** Jumps to the row's cell in 範本選用. */
  onPick: (plantId: string, categoryId: string) => void
}

/**
 * 發起預覽 (Q158 (5)(9)): what launching the year would use, plant by plant, filtered by plant and ticked as on the real
 * 自評表發起. While on trial the button only lists what would be frozen; nothing is written and nothing locks.
 */
export function PreviewTab({ year, years, onYear, plants, categories, templates, rows, onPick }: Props) {
  const { t } = useTranslation('tplmgmt')
  const [plant, setPlant] = useState<string>(ALL)
  const [template, setTemplate] = useState<string>(ALL)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [showing, setShowing] = useState(false)
  const plantOf = new Map(plants.map((p) => [p.id, p]))
  const categoryOf = new Map(categories.map((c) => [c.id, c]))
  const templateOf = new Map(templates.map((tpl) => [tpl.id, tpl]))
  const order = (r: PreviewRow) => [plants.findIndex((p) => p.id === r.plant_id), categoryOf.get(r.category_id)?.position ?? 0]
  const shown = rows
    .filter((r) => (plant === ALL || r.plant_id === plant) && (template === ALL || r.template_id === template))
    .sort((a, b) => {
      const [pa, ca] = order(a)
      const [pb, cb] = order(b)
      return pa! - pb! || ca! - cb!
    })
  const key = (r: PreviewRow) => `${r.plant_id}|${r.category_id}`
  const ready = shown.filter((r) => !r.problem)
  const chosen = ready.filter((r) => picked.has(key(r)))
  const counts = previewCounts(shown)
  const toggle = (k: string, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s)
      if (on) next.add(k)
      else next.delete(k)
      return next
    })
  const groups = new Map<string, string[]>()
  for (const r of chosen) {
    const label = `${templateOf.get(r.template_id!)?.code ?? ''} ${t('versionNo', { no: r.version_no })}`
    groups.set(label, [...(groups.get(label) ?? []), plantOf.get(r.plant_id)?.factory_code ?? ''])
  }

  return (
    <div className="tpl-pane">
      <div className="tpl-toolbar">
        <Flex align="center" gap={14} wrap>
          <YearSelect year={year} options={years} onChange={(y) => { setPicked(new Set()); onYear(y) }} />
          <Select<string>
            aria-label={t('preview.plantFilter')}
            value={plant}
            onChange={setPlant}
            style={{ minWidth: 200 }}
            data-testid="tpl-preview-plant"
            options={[{ value: ALL, label: t('preview.allPlants') }, ...plants.map((p) => ({ value: p.id, label: plantOptionLabel(p) }))]}
          />
          <Select<string>
            aria-label={t('preview.template')}
            value={template}
            onChange={setTemplate}
            style={{ minWidth: 200 }}
            data-testid="tpl-preview-template"
            options={[{ value: ALL, label: t('preview.allTemplates') }, ...templates.map((tpl) => ({ value: tpl.id, label: `${tpl.code} ${tpl.name}` }))]}
          />
        </Flex>
        <Button type="primary" disabled={chosen.length === 0} onClick={() => setShowing(true)} data-testid="tpl-preview-button">
          {t('preview.button', { count: chosen.length })}
        </Button>
      </div>
      <div className="tpl-scroll">
        <table className="tpl-table" data-testid="tpl-preview">
          <thead>
            <tr>
              <th style={{ width: 44 }}>
                <Checkbox
                  aria-label={t('preview.button', { count: ready.length })}
                  checked={ready.length > 0 && chosen.length === ready.length}
                  indeterminate={chosen.length > 0 && chosen.length < ready.length}
                  disabled={ready.length === 0}
                  onChange={(e) => setPicked((s) => {
                    const next = new Set(s)
                    for (const r of ready) {
                      if (e.target.checked) next.add(key(r))
                      else next.delete(key(r))
                    }
                    return next
                  })}
                  data-testid="tpl-preview-all"
                />
              </th>
              <th style={{ width: 180 }}>{t('selection.plant')}</th>
              <th>{t('preview.category')}</th>
              <th>{t('preview.template')}</th>
              <th style={{ width: 100 }}>{t('preview.version')}</th>
              <th style={{ width: 200 }}>{t('preview.state')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const p = plantOf.get(r.plant_id)
              const c = categoryOf.get(r.category_id)
              const tpl = r.template_id ? templateOf.get(r.template_id) : undefined
              return (
                <tr key={key(r)} data-testid="tpl-preview-row">
                  <td>
                    <Checkbox disabled={!!r.problem} checked={picked.has(key(r))} onChange={(e) => toggle(key(r), e.target.checked)} aria-label={`${p?.factory_code} ${c ? categoryLabel(t, c) : ''}`} />
                  </td>
                  <td>
                    <b>{p?.factory_code}</b> {p?.name}
                  </td>
                  <td>{c ? categoryLabel(t, c) : ''}</td>
                  <td>{tpl ? <Link to={`/admin/template-mgmt/${tpl.id}?year=${year}`}>{tpl.code}</Link> : '—'}</td>
                  <td className="tpl-num-cell">{r.version_no ? t('versionNo', { no: r.version_no }) : '—'}</td>
                  <td>
                    {!r.problem && <span style={{ color: INK.green.color }}>{t('preview.ok')}</span>}
                    {r.problem === 'launched' && <span style={{ color: INK.grey.color }}>{t('preview.launched')}</span>}
                    {r.problem && r.problem !== 'launched' && (
                      <Flex gap={8} align="center">
                        <span style={{ color: INK.orange.color }}>{t(r.problem === 'unset' ? 'preview.unset' : 'preview.noEffective')}</span>
                        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => onPick(r.plant_id, r.category_id)} data-testid="tpl-preview-pick">
                          {t('preview.goPick')}
                        </Button>
                      </Flex>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <StatusBar left={t('preview.counts', counts)} right={t('preview.trial')} />
      {showing && (
        <Modal
          open
          title={t('preview.dialogTitle', { year, count: chosen.length })}
          onCancel={() => setShowing(false)}
          footer={<Button onClick={() => setShowing(false)}>{t('preview.close')}</Button>}
        >
          <p>{t('preview.dialogIntro')}</p>
          <ul data-testid="tpl-preview-groups">
            {[...groups].map(([label, codes]) => (
              <li key={label}>
                {label}：{codes.join('、')}
              </li>
            ))}
          </ul>
          <p style={{ color: INK.orange.color, marginBottom: 0 }}>{t('preview.dialogNote')}</p>
        </Modal>
      )}
    </div>
  )
}
