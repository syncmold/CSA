import { CheckOutlined, MinusOutlined } from '@ant-design/icons'
import { Button, DatePicker, Select, Spin } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { DueDates, LaunchCandidate } from '../../api/launch'
import { candidateKey, DUE_STAGES, dueDisabled, pickDue, pickedDues, plantLabel, STATUS_FILTERS, type CandidateProblem, type PickedDues, type StatusFilter } from '../../domain/launch'
import { categoryLabel } from '../../domain/templateVersions'
import type { YearChoice } from '../../hooks/useYearChoice'
import { palette, textSize, type Ink } from '../../theme'
import { PHONE_BUTTON, PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneChip, PhoneField, PhoneFoot, PhoneHero, PhoneList, PhoneNote, PhonePicks, PhoneSheet } from './kit'
import { useContentText } from '../../hooks/useContentText'

/** Where a 範本 × 廠區 stands, as the page worked it out with the desktop list's own rules. */
export type LaunchRowState =
  | { kind: 'launched' }
  | { kind: 'ready' }
  | { kind: 'problem'; problem: CandidateProblem; ink: Ink; label: string; links: { to: string; label: string }[]; faults: string[] }

const CONTROL: CSSProperties = { width: '100%', height: PHONE_UI.controlHeight }
const HALF: CSSProperties = { flex: 1, minWidth: 0 }
const PLAIN_BUTTON: CSSProperties = { background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'start' }

/** The mockup's tick box: purple when ticked, white when not, grey when the row cannot be ticked. */
function Tick({ on, off }: { on: boolean | 'mixed'; off?: boolean }) {
  const look: CSSProperties = on
    ? { background: palette.primary, border: `1.5px solid ${palette.primary}` }
    : off
      ? { background: palette.tableHeaderBg, border: `1.5px solid ${palette.border}` }
      : { background: palette.surface, border: `1.5px solid ${palette.controlBorder}` }
  return (
    <span aria-hidden style={{ ...look, flex: 'none', width: 22, height: 22, borderRadius: 6, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', color: palette.surface, fontSize: textSize(11) }}>
      {on === 'mixed' ? <MinusOutlined /> : on ? <CheckOutlined /> : null}
    </span>
  )
}

/**
 * 自評表發起 on a phone (mockup 15): 年度 and 截止日 on top with the counts that filter the list, a row per 範本 × 廠區
 * with its tick, and one button at the bottom saying how many 自評表 it launches. A row that cannot be launched is grey,
 * says why and links to where that is fixed; it cannot be ticked, so what the button sends is always launchable. The page
 * hands in what it worked out for the desktop list (the rows, what is ticked, whether it may launch) and still asks
 * before launching.
 */
export function LaunchPhone({
  year,
  choice,
  yearsFailed,
  onYear,
  dueKept,
  due,
  onDue,
  status,
  onStatus,
  counts,
  loading,
  error,
  visible,
  launchable,
  picked,
  onToggle,
  onToggleAll,
  stateOf,
  scope,
  empty,
  notes,
  blocked,
  ready,
  pending,
  onLaunch,
}: {
  year: number | null
  /** null while the launched years load, or when they could not be read. */
  choice: YearChoice | null
  yearsFailed: boolean
  onYear: (year: number) => void
  /** The two 截止日 of a year launched already (a top-up keeps them); null for a first launch. */
  dueKept: DueDates | null
  due: PickedDues
  onDue: (due: PickedDues) => void
  status: StatusFilter
  onStatus: (status: StatusFilter) => void
  /** undefined before the list is in: 0 would read as nothing to launch. */
  counts: Record<StatusFilter, number> | undefined
  loading: boolean
  error: string | null
  visible: readonly LaunchCandidate[]
  /** The shown rows that can be ticked: not launched this year and nothing missing. */
  launchable: readonly LaunchCandidate[]
  picked: readonly LaunchCandidate[]
  onToggle: (candidate: LaunchCandidate) => void
  onToggleAll: () => void
  stateOf: (candidate: LaunchCandidate) => LaunchRowState
  /** Which 廠區 and 範本 the list is cut down to, in words. */
  scope: string
  empty: string
  /** Where the year stands and what the last launch did, above the list. */
  notes: ReactNode
  blocked: ReactNode
  ready: boolean
  pending: boolean
  onLaunch: () => void
}) {
  const { t } = useTranslation(['launch', 'common'])
  const topUp = dueKept !== null
  const pickedKeys = new Set(picked.map(candidateKey))
  const all = launchable.length > 0 && picked.length === launchable.length

  return (
    <>
      <PhoneHero sticky testId="launch-hero">
        <PhoneField label={t('common:years.label')}>
          {choice ? (
            <Select<number>
              value={choice.year}
              onChange={onYear}
              popupMatchSelectWidth={false}
              style={CONTROL}
              aria-label={t('common:years.label')}
              data-testid="year-select"
              options={choice.options.map((o) => ({ value: o.year, label: t(o.launched ? 'common:years.launched' : 'common:years.next', { year: o.year }) }))}
            />
          ) : (
            <div style={{ height: PHONE_UI.controlHeight, display: 'flex', alignItems: 'center' }}>
              {yearsFailed ? '—' : <Spin size="small" />}
            </div>
          )}
        </PhoneField>
        <div>
          {/* From the bottom: a label that takes two lines (泰文) leaves the two fields level. */}
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
            {DUE_STAGES.map((stage) => (
              <div key={stage} style={HALF}>
                <PhoneField label={t(`${stage}Due`)}>
                  {dueKept ? (
                    <span style={{ ...PHONE_NUM, fontSize: textSize(13), fontWeight: 500, color: palette.text }} data-testid={`launch-${stage}-due-kept`}>
                      {dueKept[stage]}
                    </span>
                  ) : (
                    <DatePicker
                      value={due[stage]}
                      onChange={(day) => onDue(pickDue(due, stage, day))}
                      disabledDate={dueDisabled(due, stage)}
                      defaultPickerValue={(stage === 'audit' && due.plant) || undefined}
                      status={due[stage] ? undefined : 'warning'}
                      placeholder={t('required')}
                      placement={stage === 'plant' ? 'bottomLeft' : 'bottomRight'}
                      inputReadOnly
                      style={CONTROL}
                      aria-label={t(`${stage}Due`)}
                      data-testid={`launch-${stage}-due`}
                    />
                  )}
                </PhoneField>
              </div>
            ))}
          </div>
          {topUp && <div style={{ ...PHONE_SUB, marginTop: 4 }}>{t('phone.dueKept', { year })}</div>}
        </div>
        {error === null && (
          <PhonePicks
            label={t('phone.status')}
            value={status}
            onChange={onStatus}
            testId="launch-status"
            items={STATUS_FILTERS.map((s) => ({ key: s, label: t(`status.${s}`), count: counts?.[s], testId: `launch-status-${s}` }))}
          />
        )}
      </PhoneHero>

      {notes}

      {error !== null ? (
        <PhoneNote tone="orange">{error}</PhoneNote>
      ) : loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
          <Spin />
        </div>
      ) : (
        <>
          <button
            type="button"
            role="checkbox"
            aria-checked={all ? true : picked.length > 0 ? 'mixed' : false}
            disabled={launchable.length === 0}
            onClick={onToggleAll}
            data-testid="launch-select-all"
            style={{ ...PLAIN_BUTTON, display: 'flex', alignItems: 'center', gap: 12, minHeight: PHONE_UI.controlHeight, paddingInline: 2, color: palette.text, cursor: launchable.length ? 'pointer' : 'default' }}
          >
            <Tick on={all ? true : picked.length > 0 ? 'mixed' : false} off={launchable.length === 0} />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: textSize(13), fontWeight: 500 }}>{t('phone.selectAll', { count: launchable.length })}</span>
              <span style={PHONE_SUB} data-testid="launch-count">
                {t('phone.picked', { scope, selected: picked.length, total: launchable.length })}
              </span>
            </span>
          </button>
          {visible.length === 0 ? (
            <div style={{ ...PHONE_SUB, textAlign: 'center', padding: '24px 8px' }} data-testid="launch-empty">
              {empty}
            </div>
          ) : (
            <PhoneList testId="launch-table">
              {visible.map((c) => (
                <Row key={candidateKey(c)} candidate={c} state={stateOf(c)} checked={pickedKeys.has(candidateKey(c))} onToggle={() => onToggle(c)} />
              ))}
            </PhoneList>
          )}
        </>
      )}
      {blocked}

      <PhoneFoot note={t(topUp ? 'phone.footNoteTopUp' : pickedDues(due) ? 'phone.footNote' : 'phone.dueNeeded', { year })} testId="launch-bar">
        <Button type="primary" block disabled={!ready} loading={pending} onClick={onLaunch} style={PHONE_BUTTON} data-testid="launch-submit">
          {t(topUp ? 'phone.topUp' : 'phone.launch', { count: picked.length })}
        </Button>
      </PhoneFoot>
    </>
  )
}

/** One 範本 × 廠區: its tick and name are one button; what stands in its way and where to fix it follow at the end. */
function Row({ candidate: c, state, checked, onToggle }: { candidate: LaunchCandidate; state: LaunchRowState; checked: boolean; onToggle: () => void }) {
  const { t } = useTranslation(['launch', 'common'])
  const tContent = useContentText()
  const tickable = state.kind === 'ready'
  const name = c.template_id === null ? categoryLabel(t, c, tContent) : t('templateLabel', { code: c.template_code, name: tContent(c.template_name ?? '') })
  const plant = plantLabel(c)
  const sub = c.version_no === null ? plant : t('phone.rowSub', { version: t('versionNo', { no: c.version_no }), plant })
  const ink = state.kind === 'launched' ? palette.textTertiary : tickable ? palette.text : palette.textSecondary

  return (
    <div className="csa-phone-row" style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: PHONE_UI.controlHeight, padding: '8px 0' }} data-testid="launch-row" data-state={state.kind}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={t('phone.pick', { name: `${name} ${plant}` })}
        disabled={!tickable}
        onClick={onToggle}
        style={{ ...PLAIN_BUTTON, flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, minHeight: PHONE_UI.controlHeight, color: ink, cursor: tickable ? 'pointer' : 'default' }}
      >
        <Tick on={checked} off={!tickable} />
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }} data-testid={c.template_id === null ? 'candidate-category' : undefined}>
            {name}
          </span>
          <span style={PHONE_SUB} data-testid={c.version_no === null ? undefined : 'candidate-version'}>
            {sub}
          </span>
          {state.kind === 'problem' && state.faults.length > 0 && <span style={{ ...PHONE_SUB, overflowWrap: 'anywhere' }}>{state.faults.join(' ')}</span>}
        </span>
      </button>
      {state.kind === 'launched' ? (
        <PhoneChip testId="candidate-launched">{t('launchedTag')}</PhoneChip>
      ) : state.kind === 'ready' ? (
        <PhoneChip tone="green" testId="candidate-ready">
          {t('phone.readySteps', { count: c.step_count })}
        </PhoneChip>
      ) : (
        <span style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }} data-testid={`candidate-${state.problem}`}>
          <PhoneChip tone={state.ink}>{state.label}</PhoneChip>
          {state.links.map((l) => (
            <Link key={l.label} to={l.to} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 28, fontSize: textSize(10), color: palette.primary, whiteSpace: 'nowrap' }}>
              {l.label} ›
            </Link>
          ))}
        </span>
      )}
    </div>
  )
}

/** The 廠區 and 範本 the list is cut down to, behind the top bar's filter button, with the years launched so far. */
export function LaunchFilterSheet({
  open,
  onClose,
  plants,
  plantOptions,
  onPlants,
  templates,
  templateOptions,
  onTemplates,
  launchedYears,
}: {
  open: boolean
  onClose: () => void
  plants: string[]
  plantOptions: { value: string; label: string }[]
  onPlants: (ids: string[]) => void
  templates: string[]
  templateOptions: { value: string; label: string }[]
  onTemplates: (ids: string[]) => void
  /** null for whoever the counts would be wrong for. */
  launchedYears: string | null
}) {
  const { t } = useTranslation('launch')
  return (
    <PhoneSheet
      open={open}
      onClose={onClose}
      title={t('phone.filter')}
      closeLabel={t('phone.close')}
      testId="launch-filter-sheet"
      footer={
        <>
          <Button
            block
            style={PHONE_BUTTON}
            disabled={!plants.length && !templates.length}
            onClick={() => {
              if (plants.length) onPlants([])
              if (templates.length) onTemplates([])
            }}
            data-testid="launch-filter-clear"
          >
            {t('phone.clear')}
          </Button>
          <Button type="primary" block style={PHONE_BUTTON} onClick={onClose} data-testid="launch-filter-done">
            {t('phone.done')}
          </Button>
        </>
      }
    >
      <PhoneField label={t('plantFilter')}>
        <Select
          data-testid="launch-plants"
          aria-label={t('plantFilter')}
          size="large"
          style={{ width: '100%' }}
          mode="multiple"
          allowClear
          placeholder={t('allPlants')}
          value={plants}
          options={plantOptions}
          showSearch={{ optionFilterProp: 'label' }}
          onChange={onPlants}
        />
      </PhoneField>
      <PhoneField label={t('templateFilter')}>
        <Select
          data-testid="launch-templates"
          aria-label={t('templateFilter')}
          size="large"
          style={{ width: '100%' }}
          mode="multiple"
          allowClear
          placeholder={t('allTemplates')}
          value={templates}
          options={templateOptions}
          showSearch={{ optionFilterProp: 'label' }}
          onChange={onTemplates}
        />
      </PhoneField>
      <div style={PHONE_SUB}>{t('hint')}</div>
      {launchedYears !== null && (
        <div style={PHONE_SUB} data-testid="launched-years">
          {launchedYears}
        </div>
      )}
    </PhoneSheet>
  )
}
