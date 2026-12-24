import { FilterOutlined } from '@ant-design/icons'
import { Alert, Button, Card, ConfigProvider, DatePicker, Flex, Modal, Select, Spin, Table } from 'antd'
import type { TFunction } from 'i18next'
import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { DepartedSigner, DueDates, LaunchCandidate } from '../api/launch'
import { AppShell } from '../components/AppShell'
import { EdgeTabs, TabLabel } from '../components/EdgeTabs'
import { Field } from '../components/Field'
import { InkDot } from '../components/InkDot'
import { PageHeader } from '../components/PageHeader'
import { ICON_BUTTON, PhoneNote } from '../components/phone/kit'
import { LaunchFilterSheet, LaunchPhone, type LaunchRowState } from '../components/phone/LaunchPhone'
import { YearBar } from '../components/YearBar'
import { actsAsAuditAdmin } from '../domain/access'
import { errorText } from '../domain/errors'
import { signoffPath } from '../domain/signoffSettings'
import {
  canPick,
  candidateKey,
  candidateProblem,
  departedFix,
  departedLabel,
  DUE_STAGES,
  dueDisabled,
  filterScope,
  isLaunched,
  isYearFull,
  launchRefusal,
  launchScope,
  launchSelection,
  NO_DUES,
  pickDue,
  pickedDues,
  plantLabel,
  byPlantOrder,
  type PickedDues,
  plantOptions,
  STATUS_FILTERS,
  templateOptions,
  toCombos,
  uncheckAfter,
  type StatusFilter,
} from '../domain/launch'
import { launchProblems } from '../domain/routes'
import { categoryLabel } from '../domain/templateVersions'
import { writeErrorMessage } from '../domain/templates'
import { useLaunchCandidates, useLaunchCycle, useLaunchedCycles } from '../hooks/useLaunch'
import { usePhone } from '../hooks/useMediaQuery'
import { useMyAuditRole } from '../hooks/useMyAuditRole'
import { usePlants } from '../hooks/usePlants'
import { useYearChoice } from '../hooks/useYearChoice'
import { NO_WRAP } from '../components/tableColumns'
import { CARD_BODY_STYLE, type Ink, LIST_CARD_STYLE, palette, textSize } from '../theme'
import { hasContentTranslation } from '../i18n/content'
import { useContentText } from '../hooks/useContentText'

/** Words that explain rather than say: the hint, the kept 截止日's note, the launched years, the count, what a route lacks. */
const MUTED: CSSProperties = { color: palette.textTertiary, fontSize: textSize(13) }
/** The toolbar's controls: narrow enough for the two 截止日, 廠區 and 範本 on one line at 1536px. */
const DUE_WIDTH: CSSProperties = { width: 150 }
const FILTER_WIDTH: CSSProperties = { minWidth: 200 }
/** A 截止日 a top-up keeps. */
const KEPT_DUE: CSSProperties = { color: palette.text, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
/** A 簽核流程 cell that takes the column's width without asking for more, so its row stays one line. */
const ONE_LINE_CELL: CSSProperties = { width: 0, minWidth: '100%', whiteSpace: 'nowrap' }
const NO_SHRINK: CSSProperties = { flexShrink: 0 }
/** Takes what is left of the line, at least 120px, else starts the next line. */
const ELLIPSIS: CSSProperties = { flex: '1 1 120px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }
/** What blocks the launch, set off from the table above it. */
const NOTE_STYLE: CSSProperties = { marginTop: 12 }
/**
 * Ticked rows stay white, as in the mockup: every combination starts ticked, so a tint would cover the whole list and
 * mark nothing.
 */
const TABLE_THEME = { components: { Table: { rowSelectedBg: palette.surface, rowSelectedHoverBg: palette.rowHoverBg } } }

/** A launch's outcome; a refusal for people who have left (Q147 (4)) names them under the text. */
type Outcome = { type: 'success' | 'warning' | 'error'; text: string; year: number; departed?: DepartedSigner[] }

/** An outcome's colour on a phone, as the desktop's alert types. */
const OUTCOME_TONE: Record<Outcome['type'], Ink> = { success: 'green', warning: 'orange', error: 'red' }

/** The words of a first launch and of a top-up (Q119): the button, the confirmation and the outcome. */
const WORDING = {
  launch: { button: 'launch', title: 'confirmTitle', body: 'confirmBody', ok: 'confirmOk', done: 'done', doneUnchecked: 'doneUnchecked' },
  topUp: {
    button: 'topUp', title: 'confirmTopUpTitle', body: 'confirmTopUpBody', ok: 'confirmTopUpOk', done: 'topUpDone', doneUnchecked: 'topUpDoneUnchecked',
  },
} as const

/**
 * 年度發起 (#12): pick the year, its two 截止日 (廠區 and 稽核, Q195) and 廠區, uncheck the 範本 × 廠區 combinations to leave out, launch. A year
 * that already has its 年度作業 can be topped up with the combinations not launched yet, keeping its 截止日 (Q119).
 * Every rule (which combinations exist, which routes can be launched, each combination once a year, who may launch)
 * is the database's (Q89); the page shows its answers and sends the checked combinations it shows.
 * Only 稽核管理者 get candidates back; anyone else sees an empty list (RLS), like the other /admin pages.
 *
 * 年度 (#175, Q193): the menu is on the newest launched year (topped up) unless another was chosen; the next year is only
 * launched by choosing it, or before the first launch. A launch refreshes the years (useLaunchCycle), so the menu gains
 * the next one. 範本管理 and 簽核流程 have no 年度 (Q137 (2)): launching freezes their current contents into each
 * 自評表, and later edits only reach the next launch and top-ups.
 */
export function LaunchPage() {
  // common too: writeErrorMessage falls back to the shared templates.errors.generic message.
  const { t, i18n } = useTranslation(['launch', 'common'])
  const tContent = useContentText()
  const cycles = useLaunchedCycles()
  const launch = useLaunchCycle()
  // For tidiness only: the 已發起 counts are RLS-filtered, so for anyone else they would be wrong.
  const role = useMyAuditRole()
  const [modal, modalHolder] = Modal.useModal()
  const { choice, choose, years } = useYearChoice()
  const [chosenDue, setChosenDue] = useState<PickedDues>(NO_DUES)
  const [plants, setPlants] = useState<string[]>([])
  const [templates, setTemplates] = useState<string[]>([])
  const [status, setStatus] = useState<StatusFilter>('all')
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set())
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // A phone gets its own screen (mockup 15); the wider layouts are as they were.
  const phone = usePhone()
  const [filtering, setFiltering] = useState(false)
  // The filter sheet belongs to a phone: on a wider screen it closes, so turning back does not reopen it.
  if (filtering && !phone) setFiltering(false)

  // After a launch the page stays on its year to show the outcome, even if someone else launched a newer one meanwhile.
  // Kept here, not in the URL, so this page opened again starts on its default (#175).
  const [launchedYear, setLaunchedYear] = useState<number | null>(null)
  const shown =
    choice && launchedYear !== null
      ? { ...choice, year: launchedYear, launched: choice.options.some((o) => o.year === launchedYear && o.launched) }
      : choice
  const year = shown?.year ?? null
  // The list is the year's own (Q165): each 廠區 × 評估類別 with the 自評範本 the plant chose for that year.
  const candidates = useLaunchCandidates(year)
  // 廠區照廠區主檔的順序（SyncHub 的順序），和其他頁面的廠區選單一致；同一廠區內照評估類別的順序（同範本選用）。
  const plantOrder = (usePlants().data ?? []).map((p) => p.id)
  const rows = byPlantOrder(candidates.data ?? [], plantOrder)
  const existing = cycles.data?.find((c) => c.year === year)
  // A year keeps its two 截止日: a top-up uses them again.
  const due: DueDates | null = existing?.due ?? pickedDues(chosenDue)
  const full = isYearFull(rows, year)
  // On a phone a row with something missing cannot be ticked (it is grey, with where to fix it), so it counts as unticked:
  // what the button sends is always launchable.
  const unticked = phone ? new Set([...unchecked, ...rows.filter((c) => c.problem !== null).map(candidateKey)]) : unchecked
  const { visible, selectable, picked, blocked, counts } = launchSelection(rows, { plants, templates, status, unchecked: unticked, year })
  const wording = WORDING[existing ? 'topUp' : 'launch']
  // While a launch refreshes the lists, the rows it just issued may still look selectable, or the year not yet launched.
  const refreshing = candidates.isFetching || cycles.isFetching
  // Without the launched years the page cannot tell a top-up (its 截止日 kept) from a first launch.
  const ready =
    year !== null && cycles.data !== undefined && due !== null && !full && picked.length > 0 && blocked.length === 0 && !refreshing

  const confirmLaunch = () => {
    if (!ready) return
    const combos = toCombos(picked)
    const issuedPerPlant = launchScope(t, picked, plantOrder)
    void modal.confirm({
      title: t(wording.title, { year }),
      content: (
        <Flex vertical gap={4} data-testid="launch-confirm">
          <span>{t('confirmScope', { scope: issuedPerPlant })}</span>
          <span>{t(wording.body, { count: combos.length, plantDue: due.plant, auditDue: due.audit, year })}</span>
        </Flex>
      ),
      okText: t(wording.ok),
      cancelText: t('cancel'),
      onOk: async () => {
        // Keep the screen on this year: the default may move meanwhile and would hide the outcome.
        setLaunchedYear(year)
        try {
          const result = await launch.run(year, due, combos)
          setOutcome(
            result.ok
              ? {
                  // Launched without OMS (Q147 (4)): nobody was checked for having left, so it reads as a warning.
                  type: result.checked ? 'success' : 'warning',
                  year,
                  text: t(WORDING[result.top_up ? 'topUp' : 'launch'][result.checked ? 'done' : 'doneUnchecked'], {
                    year, count: result.assessments, scope: issuedPerPlant, plantDue: result.plant_due_date, auditDue: result.due_date,
                  }),
                }
              : { type: 'error', year, text: launchRefusal(t, year, result, tContent), ...(result.error === 'departed_signers' ? { departed: result.departed } : {}) },
          )
        } catch (error) {
          setOutcome({ type: 'error', year, text: writeErrorMessage(t, error, { '42501': 'launch:forbidden' }) })
        }
      },
    })
  }

  const changeYear = (next: number) => {
    // Another year is another launch: nothing picked for this one carries over.
    setLaunchedYear(null)
    choose(next)
    setOutcome(null)
    setChosenDue(NO_DUES)
    setUnchecked(new Set())
    // Another year may have other templates chosen: the 範本 filter starts over.
    setTemplates([])
  }
  const choosePlants = (ids: string[]) => {
    setPlants(ids)
    // A new scope is a new launch: the last one's outcome would hide what this year already has.
    setOutcome(null)
  }
  const chooseTemplates = (ids: string[]) => {
    setTemplates(ids)
    setOutcome(null)
  }
  const plantChoices = plantOptions(rows, plantOrder).map((p) => ({ value: p.plant_id, label: plantLabel(p) }))
  const templateChoices = templateOptions(rows).map((o) => ({ value: o.template_id, label: t('templateLabel', { code: o.template_code, name: tContent(o.template_name) }) }))
  const launchedYears = cycles.data?.length
    ? t('launched') + cycles.data.map((c) => t('launchedItem', { year: c.year, count: c.assessments })).join(t('listSeparator'))
    : t('noneLaunched')

  // Where the chosen year stands, under the title (使用者 2026-11-10: in the card it crowded the list). The outcome of
  // launching this year already says what it launched.
  const yearNote =
    outcome && outcome.year === year ? (
      <Alert
        type={outcome.type}
        showIcon
        title={outcome.text}
        description={outcome.departed && <DepartedList departed={outcome.departed} />}
        data-testid="launch-outcome"
      />
    ) : full && existing ? (
      <Alert type="warning" showIcon title={t('yearFull', { year, plantDue: existing.due.plant, auditDue: existing.due.audit })} data-testid="year-full" />
    ) : (
      existing && (
        <Alert
          type="info"
          showIcon
          title={t('alreadyLaunched', { year, count: existing.assessments, plantDue: existing.due.plant, auditDue: existing.due.audit })}
          data-testid="already-launched"
        />
      )
    )

  if (phone) {
    const launchable = selectable.filter((c) => c.problem === null)
    const filtered = plants.length > 0 || templates.length > 0
    const rowState = (c: LaunchCandidate): LaunchRowState => {
      if (isLaunched(c, year)) return { kind: 'launched' }
      const detail = problemDetail(t, c, tContent)
      if (!detail) return { kind: 'ready' }
      const links = [{ to: detail.view.to(c, year), label: t(`phone.fix.${detail.view.fix}`) }]
      if (detail.alsoAssign) links.push({ to: PROBLEM_VIEW.unassigned.to(c), label: t('phone.fix.toAssign') })
      return { kind: 'problem', problem: detail.problem, ink: detail.view.ink, label: t(detail.view.label), links, faults: detail.routeFaults }
    }
    const phoneNote =
      outcome && outcome.year === year ? (
        <PhoneNote tone={OUTCOME_TONE[outcome.type]} testId="launch-outcome">
          {outcome.text}
          {outcome.departed && <DepartedList departed={outcome.departed} />}
        </PhoneNote>
      ) : full && existing ? (
        <PhoneNote tone="orange" testId="year-full">{t('yearFull', { year, plantDue: existing.due.plant, auditDue: existing.due.audit })}</PhoneNote>
      ) : (
        existing && (
          <PhoneNote tone="blue" testId="already-launched">
            {t('alreadyLaunched', { year, count: existing.assessments, plantDue: existing.due.plant, auditDue: existing.due.audit })}
          </PhoneNote>
        )
      )
    return (
      <AppShell
        phoneBar={{
          title: t('title'),
          subtitle: t('phone.subtitle'),
          extra: (
            <button
              type="button"
              style={{ ...ICON_BUTTON, color: filtered ? palette.primary : ICON_BUTTON.color }}
              aria-label={t(filtered ? 'phone.filterOn' : 'phone.filter')}
              onClick={() => setFiltering(true)}
              data-testid="launch-filter"
            >
              <FilterOutlined />
            </button>
          ),
        }}
      >
        {modalHolder}
        <LaunchPhone
          year={year}
          choice={shown}
          yearsFailed={years.isError}
          onYear={changeYear}
          dueKept={existing?.due ?? null}
          due={chosenDue}
          onDue={setChosenDue}
          status={status}
          onStatus={(next) => {
            setStatus(next)
            setOutcome(null)
          }}
          counts={candidates.data ? counts : undefined}
          // Pending without a year is the 年度 menu still loading, not this list.
          loading={candidates.isLoading || year === null}
          error={candidates.isError ? errorText(candidates.error) : null}
          visible={visible}
          launchable={launchable}
          picked={picked}
          onToggle={(c) => {
            const next = new Set(unchecked)
            if (!next.delete(candidateKey(c))) next.add(candidateKey(c))
            setUnchecked(next)
          }}
          onToggleAll={() => setUnchecked(uncheckAfter(unchecked, launchable, picked.length === launchable.length ? [] : launchable.map(candidateKey)))}
          stateOf={rowState}
          scope={filterScope(t, rows, plants, 'all', plantOrder, templates)}
          empty={t(rows.length ? 'emptyFiltered' : 'empty')}
          notes={
            <>
              {years.isError && <PhoneNote tone="orange">{t('common:years.loadError', { error: errorText(years.error) })}</PhoneNote>}
              {phoneNote}
            </>
          }
          blocked={blocked.length > 0 && <PhoneNote tone="red" testId="launch-blocked">{t('blocked', { count: blocked.length })}</PhoneNote>}
          ready={ready}
          pending={launch.isPending}
          onLaunch={confirmLaunch}
        />
        <LaunchFilterSheet
          open={filtering}
          onClose={() => setFiltering(false)}
          plants={plants}
          plantOptions={plantChoices}
          onPlants={choosePlants}
          templates={templates}
          templateOptions={templateChoices}
          onTemplates={chooseTemplates}
          launchedYears={actsAsAuditAdmin(role.data) ? launchedYears : null}
        />
      </AppShell>
    )
  }

  return (
    <AppShell>
      {modalHolder}
      {/*
        The hint right after the title on its line, and where the year stands under both (使用者 2026-11-10): the
        year's note reads before the card, as wide as its words.
      */}
      <Flex vertical align="flex-start" gap={8}>
        <PageHeader title={t('title')} hint={t('hint')} />
        {years.isError && <Alert type="warning" showIcon title={t('common:years.loadError', { error: errorText(years.error) })} />}
        {shown ? (
          <YearBar
            choice={shown}
            onChange={changeYear}
            // A launched year is topped up here: say what a top-up issues (使用者 2026-11-12). Whether it was
            // launched is read as the 截止日 is, from its 年度作業.
            note={t(existing ? 'topUpNote' : 'nextNote', { year: shown.year })}
          />
        ) : (
          !years.isError && <Spin size="small" />
        )}
        {yearNote}
      </Flex>
      {/* overflow clip instead of hidden: still clips the corners, but is no scroll box, so the bottom bar can stick. */}
      <Card style={{ ...LIST_CARD_STYLE, overflow: 'clip' }} styles={{ body: CARD_BODY_STYLE }}>
        {/*
          The toolbar: the two 截止日, 廠區 and 範本 on the left, the years already launched on the right (the 年度 is the menu above). 20px apart rather than
          the mockup's 24, as on 追蹤總覽, so a top-up year's fields still fit on one line at 1440px. Its own line only when the
          狀態 tabs right below, which draw theirs, are not shown.
        */}
        <Flex
          className="csa-edge-row"
          gap="12px 20px"
          wrap
          align="center"
          style={{ paddingBlock: 12, borderBottom: candidates.isError ? `1px solid ${palette.border}` : undefined }}
        >
          {existing ? (
            <>
              <Field label={t('plantDue')}>
                <span data-testid="launch-plant-due-kept" style={KEPT_DUE}>{existing.due.plant}</span>
              </Field>
              <Field label={t('auditDue')}>
                {/* The note may wrap; the date itself stays whole. */}
                <span style={{ whiteSpace: 'normal' }}>
                  <span data-testid="launch-audit-due-kept" style={KEPT_DUE}>{existing.due.audit}</span>
                  <span style={MUTED}>{t('dueKept')}</span>
                </span>
              </Field>
            </>
          ) : (
            DUE_STAGES.map((stage) => (
              <Field key={stage} as="label" label={t(`${stage}Due`)}>
                <DatePicker
                  value={chosenDue[stage]}
                  onChange={(day) => setChosenDue(pickDue(chosenDue, stage, day))}
                  disabledDate={dueDisabled(chosenDue, stage)}
                  // The 稽核截止日 comes after the 廠區截止日: its calendar opens there.
                  defaultPickerValue={(stage === 'audit' && chosenDue.plant) || undefined}
                  status={chosenDue[stage] ? undefined : 'warning'}
                  placeholder={t('required')}
                  style={DUE_WIDTH}
                  data-testid={`launch-${stage}-due`}
                />
              </Field>
            ))
          )}
          <Field label={t('plantFilter')}>
            <Select
              data-testid="launch-plants"
              aria-label={t('plantFilter')}
              style={FILTER_WIDTH}
              mode="multiple"
              allowClear
              placeholder={t('allPlants')}
              value={plants}
              options={plantChoices}
              showSearch={{ optionFilterProp: 'label' }}
              onChange={choosePlants}
            />
          </Field>
          <Field label={t('templateFilter')}>
            <Select
              data-testid="launch-templates"
              aria-label={t('templateFilter')}
              style={FILTER_WIDTH}
              mode="multiple"
              allowClear
              maxTagCount="responsive"
              placeholder={t('allTemplates')}
              value={templates}
              options={templateChoices}
              showSearch={{ optionFilterProp: 'label' }}
              onChange={chooseTemplates}
            />
          </Field>
          {actsAsAuditAdmin(role.data) && (
            <span data-testid="launched-years" style={{ ...MUTED, marginInlineStart: 'auto' }}>
              {launchedYears}
            </span>
          )}
        </Flex>

        {/*
          Which combinations to show (使用者 2026-11-10), as tabs right above the table so they are seen: 可發起 alone, so
          全選 and 發起 leave out those whose route is not ready without unchecking them one by one. Like the 廠區, what a
          tab hides is not launched; each counts the chosen 廠區' combinations.
        */}
        {!candidates.isError && (
          <EdgeTabs
            data-testid="launch-status"
            activeKey={status}
            onChange={(key) => {
              setStatus(key as StatusFilter)
              setOutcome(null)
            }}
            // No count before the list is in: 0 would read as nothing to launch.
            items={STATUS_FILTERS.map((s) => ({ key: s, label: <TabLabel name={t(`status.${s}`)} count={candidates.data ? counts[s] : undefined} /> }))}
          />
        )}
        {candidates.isError ? (
          <Alert type="warning" showIcon title={errorText(candidates.error)} style={{ marginBlock: 12 }} />
        ) : (
          <ConfigProvider theme={TABLE_THEME}>
            <Table<LaunchCandidate>
              className="csa-edge-table"
              data-testid="launch-table"
              size="small"
              rowKey={candidateKey}
              // Pending without a year is the 年度 menu still loading, not this list.
              loading={candidates.isLoading || year === null}
              dataSource={visible}
              pagination={false}
              scroll={{ x: 760 }}
              locale={{ emptyText: t(rows.length ? 'emptyFiltered' : 'empty') }}
              // A combination launched this year is done with: its row in grey.
              onRow={(c) => (isLaunched(c, year) ? { style: { color: palette.textTertiary } } : {})}
              rowSelection={{
                selectedRowKeys: picked.map(candidateKey),
                // 已發起的、還沒選範本或範本沒有生效版本的不能勾（Q158 (5)）。
                getCheckboxProps: (c) => ({ disabled: isLaunched(c, year) || !canPick(c) }),
                onChange: (keys) => setUnchecked(uncheckAfter(unchecked, selectable, keys)),
              }}
              columns={[
                // 範本 and 廠區 take only their text's width; the rest goes to 簽核流程, so its problems stay on one line.
                {
                  title: t('template'),
                  key: 'template',
                  // 越南文 and 泰文 names run to twice the 中文: there a long one wraps instead of pushing 簽核流程 off the page.
                  ...(hasContentTranslation(i18n.language) ? { width: '36%' } : NO_WRAP),
                  render: (_, c) =>
                    c.template_id === null ? (
                      // No 自評範本 chosen yet: the row is its 評估類別.
                      <span style={MUTED} data-testid="candidate-category">{categoryLabel(t, c, tContent)}</span>
                    ) : (
                      <>
                        {t('templateLabel', { code: c.template_code, name: tContent(c.template_name ?? '') })}
                        {c.version_no !== null && <span style={{ ...MUTED, marginInlineStart: 8 }} data-testid="candidate-version">{t('versionNo', { no: c.version_no })}</span>}
                      </>
                    ),
                },
                { title: t('plant'), key: 'plant', ...NO_WRAP, render: (_, c) => plantLabel(c) },
                { title: t('route'), key: 'route', render: (_, c) => <RouteCell candidate={c} year={year} launched={isLaunched(c, year)} /> },
              ]}
            />
          </ConfigProvider>
        )}

        {blocked.length > 0 && <Alert type="error" showIcon title={t('blocked', { count: blocked.length })} style={NOTE_STYLE} data-testid="launch-blocked" />}
        {/*
          The bottom bar: how many are ticked, and the button that launches them. It stays at the foot of the window while
          the list scrolls (user 2026-11-19: a year's list is a few hundred rows), and settles under the list at its end.
        */}
        <Flex
          className="csa-edge-row"
          justify="flex-end"
          align="center"
          gap={12}
          wrap
          style={{
            marginTop: 12,
            paddingBlock: 12,
            borderTop: `1px solid ${palette.border}`,
            position: 'sticky',
            bottom: 0,
            zIndex: 3,
            background: palette.surface,
          }}
          data-testid="launch-bar"
        >
          <span data-testid="launch-count" style={MUTED}>
            {t('selectedCount', { scope: filterScope(t, rows, plants, status, plantOrder, templates), selected: picked.length, total: selectable.length })}
          </span>
          <Button type="primary" disabled={!ready} loading={launch.isPending} onClick={confirmLaunch} data-testid="launch-submit">
            {t(wording.button, { year: year ?? '', count: picked.length })}
          </Button>
        </Flex>
      </Card>
    </AppShell>
  )
}

/** Who on the routes has left (Q147 (4)), each with where to replace them: 分派填寫人, or 權限管理 for a 連動關卡. */
function DepartedList({ departed }: { departed: DepartedSigner[] }) {
  const { t } = useTranslation('launch')
  const tContent = useContentText()
  return (
    <ul style={{ margin: 0, paddingInlineStart: 18 }} data-testid="launch-departed">
      {departed.map((d) => {
        const fix = departedFix(d)
        return (
          <li key={`${d.step_id}:${d.emp_id}`}>
            {departedLabel(t, d, tContent)}
            <Link to={fix.to} style={{ marginInlineStart: 12 }}>
              {t(fix.label)} →
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * How each kind of problem is shown: its colour (red: nothing to launch with; orange: a route to finish or 指派), and
 * where to go to fix it: that 題庫's route on 簽核設定 (Q164), where it is made, fixed or 指派.
 */
const toRoute = (c: LaunchCandidate) => signoffPath(c.factory_code, { template: c.template_id ?? undefined })
const PROBLEM_VIEW = {
  // 還沒選範本、範本沒有生效版本：在自評範本管理處理（Q158 (5)），這裡不能勾。
  // 範本選用 opens on the year launched here, also when that is not the default of both pages (Q193).
  unset: { ink: 'orange', label: 'unset', fix: 'toSelection', to: (_: LaunchCandidate, year: number | null) => `/admin/template-mgmt?tab=selection&year=${year}` },
  no_effective: { ink: 'orange', label: 'noEffective', fix: 'toLibrary', to: () => '/admin/template-mgmt?tab=library' },
  no_route: { ink: 'red', label: 'noRoute', fix: 'toFlows', to: toRoute },
  not_ready: { ink: 'orange', label: 'notReady', fix: 'fixRoute', to: toRoute },
  unassigned: { ink: 'orange', label: 'unassigned', fix: 'toAssign', to: toRoute },
  no_coordinator: { ink: 'orange', label: 'noCoordinator', fix: 'toAccess', to: () => '/admin/access' },
} as const

/**
 * What stands in a combination's way, for the desktop cell and the phone row alike: which problem, how it is shown, and
 * what else the route lacks. null when it can be launched.
 */
function problemDetail(t: TFunction, candidate: LaunchCandidate, content: (text: string) => string) {
  const problem = candidateProblem(candidate)
  if (problem === null) return null
  // A route with other faults besides 關卡 nobody is 分派 to: fixed in the 流程編輯器, and 分派 too.
  const alsoAssign = problem === 'not_ready' && !!candidate.launch_check?.unassigned_steps.length
  // 還沒分派 is said by its tag and link alone, without naming each 關卡; the route's other faults are still spelled out.
  // A row without a 自評範本 or a 生效 version has nothing a route could be checked against yet.
  const routeFaults = canPick(candidate) && candidate.launch_check && !candidate.launch_check.ready
    ? launchProblems(t, { ...candidate.launch_check, unassigned_steps: [] }, content)
    : []
  return { problem, view: PROBLEM_VIEW[problem], alsoAssign, routeFaults }
}

/** Whether the combination was launched this year or its route can be launched; if neither, why and where to fix it. */
function RouteCell({ candidate, year, launched }: { candidate: LaunchCandidate; year: number | null; launched: boolean }) {
  const { t } = useTranslation('launch')
  const tContent = useContentText()
  if (launched) {
    return (
      <span data-testid="candidate-launched">
        <InkDot ink="grey">{t('launchedTag')}</InkDot>
      </span>
    )
  }
  const detail = problemDetail(t, candidate, tContent)
  if (detail === null) {
    return (
      <Flex gap={16} align="center" wrap data-testid="candidate-ready">
        <InkDot ink="green">{t('canLaunch')}</InkDot>
        {t('stepCount', { count: candidate.step_count })}
      </Flex>
    )
  }
  const { problem, view, alsoAssign, routeFaults } = detail
  // One line per row: the cell does not widen the table (width 0, min 100%), and the faults are cut with … and shown
  // whole on hover. Only a column too narrow for the links themselves wraps.
  return (
    <Flex gap="0 16px" align="baseline" wrap style={ONE_LINE_CELL} data-testid={`candidate-${problem}`}>
      <InkDot ink={view.ink}>{t(view.label)}</InkDot>
      <Link to={view.to(candidate, year)} style={NO_SHRINK}>{t(view.fix)} →</Link>
      {alsoAssign && <Link to={PROBLEM_VIEW.unassigned.to(candidate)} style={NO_SHRINK}>{t(PROBLEM_VIEW.unassigned.fix)} →</Link>}
      {routeFaults.length > 0 && (
        <span style={{ ...MUTED, ...ELLIPSIS }} title={routeFaults.join(' ')}>{routeFaults.join(' ')}</span>
      )}
    </Flex>
  )
}
