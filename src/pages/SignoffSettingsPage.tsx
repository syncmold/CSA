import { Alert, Col, Empty, Row, Select, Spin } from 'antd'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AppShell } from '../components/AppShell'
import { EntriesAndBranches } from '../components/AssignmentEntries'
import { AssignmentSheetActions, importSummaryText, type ImportSummary } from '../components/AssignmentSheetActions'
import { ChoiceBar } from '../components/ChoiceBar'
import { Field } from '../components/Field'
import { PageHeader } from '../components/PageHeader'
import { phoneCard } from '../components/phone/kit'
import { ISSUED_FORM_PARAM, SignoffIssuedPhone } from '../components/phone/SignoffIssuedPhone'
import { SignoffListPhone, SignoffPlantHeading, SignoffPlantStrip, useSignoffFolds } from '../components/phone/SignoffListPhone'
import { choiceGroup, sheetMenu, SignoffBar, SignoffBarHost, useSignoffBarHost, useSignoffLink, type SheetRun } from '../components/phone/SignoffPhoneBar'
import type { SignoffNav } from '../components/phone/SignoffRoutePhone'
import { HEAD_HEIGHT, plantText } from '../components/signoff/layout'
import { PlantYearNote } from '../components/signoff/PlantYearNote'
import { NoRoutePanel, RoutePanel } from '../components/signoff/RoutePanel'
import { TemplateList } from '../components/signoff/TemplateList'
import { actsAsAuditAdmin, readsSettings } from '../domain/access'
import { assignmentYears, formEntry, parseAssignmentYear, type AssignmentYear } from '../domain/assignment'
import { formSheetEntry, routeSheetEntry } from '../domain/assignmentSheet'
import { errorText } from '../domain/errors'
import { OTHER_PLANT, plantLabel } from '../domain/plantChoice'
import { settingsRows } from '../domain/signoffSettings'
import { useApprovalRoutes } from '../hooks/useApprovalRoutes'
import { useAssignablePlants, useAssignmentForms, useAssignmentRoutes } from '../hooks/useAssignment'
import { usePhone } from '../hooks/useMediaQuery'
import { useMyAuditRole, useRunsAPlant, useSettingsRights } from '../hooks/useMyAuditRole'
import { usePlantChoice } from '../hooks/usePlantChoice'
import { usePlants, type ShownPlant } from '../hooks/usePlants'
import { usePlantNextTemplates } from '../hooks/useTemplateVersions'
import { useUrlParam } from '../hooks/useUrlParam'
import { useNextLaunchYear } from '../hooks/useYearChoice'
import { palette } from '../theme'

/**
 * 簽核設定 (Q159, the page since Q164 replaced 簽核流程管理 and 指派簽核人): the 廠區 and 年度 under the title; on 下次發出
 * the plant's 自評範本 on the left, grouped by 組成要素 and folded, each with its state (已就緒／待指派／流程異常), and the
 * chosen one's route on the right, where its 簽核人 are picked in place and each part's structure is changed with its own
 * 修改. An issued 年度 shows that year's 自評表, where only a 稽核主管 or 系統維護員 replaces anyone (換人 A).
 *
 * Who gets here (Q164): whoever sees the 簽核流程 (稽核主管, 系統維護員, 稽核人員, Q144) and whoever runs a plant (廠區管理員,
 * Q147); the menu and the page show it to them alone. What each may change follows the rules the two old pages had: the
 * route's structure for a 稽核主管, 系統維護員 or the 稽核人員 who runs the plant; its 簽核人 for a 稽核主管, 系統維護員 or the
 * plant's 廠區管理員. The database decides either way (ADR-0001).
 *
 * On a phone the two columns are two levels (mockups 17, 18): the plant's list, with the plants as a strip of buttons
 * above it, and one 自評範本's route, with the way back in the top bar. The 年度 and the 指派表 are under the bar's 「⋯」.
 */
export function SignoffSettingsPage() {
  const { t } = useTranslation('signoffSettings')
  const role = useMyAuditRole()
  // Whether they run a plant (a 廠區管理員) is asked apart from the role: the page waits for both before it says who it
  // is for, so a 廠區管理員 never sees 「這一頁給…」 first.
  const runsAPlant = useRunsAPlant()
  const decided = readsSettings(role.data) || actsAsAuditAdmin(role.data)
  const phone = usePhone()
  // The phone's top bar is the page's, but the level on screen says what is in it (SignoffBar).
  const bar = useSignoffBarHost(t('title'))
  const pending = role.isPending || (!decided && runsAPlant.isPending)
  const failed = role.isError || (!decided && runsAPlant.isError)
  const shown = !pending && !failed && (decided || !!runsAPlant.data)
  return (
    <AppShell phoneBar={phone ? bar.phoneBar : undefined}>
      {/* SignoffSettings has its own heading: what it says beside the title depends on the 年度. */}
      {!shown && <SignoffHeader />}
      <SignoffBarHost value={bar.host}>
        {pending ? (
          <Spin />
        ) : failed ? (
          <Alert type="warning" showIcon title={errorText(role.error ?? runsAPlant.error)} />
        ) : shown ? (
          <SignoffSettings isAuditAdmin={actsAsAuditAdmin(role.data)} readsAllPlants={readsSettings(role.data)} />
        ) : (
          <Alert type="info" showIcon title={t('notForYou')} data-testid="signoff-not-for-you" />
        )}
      </SignoffBarHost>
    </AppShell>
  )
}

/** The page's title on a computer, with what the page is for beside it; a phone has the title in its top bar. */
function SignoffHeader({ hint }: { hint?: string }) {
  const { t } = useTranslation('signoffSettings')
  const phone = usePhone()
  return phone ? null : <PageHeader title={t('title')} titleTestId="signoff-title" hint={hint} hintTestId="signoff-lead" />
}

/**
 * `isAuditAdmin`: a 稽核主管 or 系統維護員, who picks and changes everything, 換人 on issued forms and imports their 指派表.
 * `readsAllPlants`: the 稽核室 sees every plant; a 廠區管理員 only the plants they run.
 */
function SignoffSettings({ isAuditAdmin, readsAllPlants }: { isAuditAdmin: boolean; readsAllPlants: boolean }) {
  const { t } = useTranslation('signoffSettings')
  const tAssign = useTranslation('assignment').t
  const allPlants = usePlants()
  // The plants this person runs (every plant for a 稽核主管 or 系統維護員): where they pick signers.
  const ownPlants = useAssignablePlants(isAuditAdmin)
  const plants = readsAllPlants ? allPlants : ownPlants
  const options = (plants.data ?? []).map((p) => ({ key: p.factory_code, code: p.factory_code, name: p.name }))
  const [plant, choosePlant] = usePlantChoice(options, plants.isSuccess)
  const chosen = plants.data?.find((p) => p.factory_code === plant)
  const canPick = isAuditAdmin || (!!chosen && (ownPlants.data ?? []).some((p) => p.id === chosen.id))
  const forms = useAssignmentForms(chosen?.id)
  const allForms = forms.data ?? []
  const years = assignmentYears(allForms)
  const [yearParam, setYearParam] = useUrlParam('year')
  const asked = parseAssignmentYear(yearParam)
  // 下次發出 unless the URL names a 年度 this plant has forms of.
  const year: AssignmentYear = typeof asked === 'number' && years.includes(asked) ? asked : 'next'
  const next = year === 'next'
  const yearForms = next ? [] : allForms.filter((f) => f.annual_cycle.year === year)
  // The year of every plant's next launch, the one this plant's list takes the 範本選用 of (Q165): not this plant's own
  // newest year + 1, which is an older year wherever the plant sat a launch out.
  const nextYear = useNextLaunchYear()
  const [imported, setImported] = useState<{ at: string; summary: ImportSummary } | null>(null)
  const importedAt = `${plant}:${year}`
  const phone = usePhone()
  const [templateParam] = useUrlParam('template')
  const [formParam] = useUrlParam(ISSUED_FORM_PARAM)

  const yearLabel = (y: AssignmentYear) => {
    if (y === 'next') return t('nextYear', { year: nextYear })
    const open = allForms.some((f) => f.annual_cycle.year === y && f.status !== 'closed')
    return t(open ? 'issuedOpen' : 'issuedClosed', { year: y })
  }

  if (plants.isError || !chosen || nextYear === null) {
    return (
      <>
        <SignoffHeader />
        {plants.isError ? (
          <Alert type="warning" showIcon title={errorText(plants.error)} />
        ) : plants.isSuccess && !options.length ? (
          <Empty description={t('noPlants')} />
        ) : (
          <Spin />
        )}
      </>
    )
  }

  const importedNote = imported?.at === importedAt && (
    <Alert
      type="success"
      showIcon
      closable={{ onClose: () => setImported(null) }}
      title={importSummaryText(tAssign, imported.summary, chosen.factory_code)}
      data-testid="signoff-imported"
    />
  )

  if (phone) {
    // The plants and the 年度 belong to the list; a 自評範本's route or a 自評表 is a level of its own.
    const atList = next ? !templateParam : !yearForms.some((f) => f.id === formParam)
    const strip = options.length > 1 && (
      <SignoffPlantStrip
        options={options}
        value={chosen.factory_code}
        label={t('plant')}
        onChange={(p) =>
          choosePlant(p, (params) => {
            params.delete('year')
            params.delete('template')
            params.delete(ISSUED_FORM_PARAM)
          })
        }
      />
    )
    const yearMenu = choiceGroup(
      t('year'),
      (['next', ...years] as AssignmentYear[]).map((y) => ({ key: y, label: yearLabel(y), testId: `signoff-year-${y}` })),
      year,
      (y) => setYearParam(y === 'next' ? null : String(y)),
    )
    const listBar = (sheet?: SheetRun) => (
      <SignoffBar title={t('title')} subtitle={yearLabel(year)} menu={[...yearMenu, ...sheetMenu(tAssign, sheet)]} menuLabel={t('phone.more')} />
    )
    const named = options.length <= 1
    return (
      <>
        {atList && strip}
        {atList && importedNote}
        {forms.isError ? (
          <Alert type="warning" showIcon title={errorText(forms.error)} />
        ) : typeof asked === 'number' && forms.isPending ? (
          <Spin />
        ) : next ? (
          <NextSettings
            key={chosen.id}
            plant={chosen}
            canPick={canPick}
            sheetYear={nextYear}
            onImported={(summary) => setImported({ at: importedAt, summary })}
            phoneList={{ bar: listBar, strip, named }}
          />
        ) : (
          <SignoffIssuedPhone
            key={`${chosen.id}:${year}`}
            plantLabel={plantText(chosen)}
            named={named}
            factoryCode={chosen.factory_code}
            year={year}
            entries={yearForms.map((f) => formEntry(f, tAssign('open')))}
            canChange={isAuditAdmin}
            lead={t('leadIssued')}
            note={
              chosen.factory_code === OTHER_PLANT && (
                <div style={phoneCard()}>
                  <PlantYearNote key={`${chosen.id}:${year}`} plant={chosen} year={year} inCard />
                </div>
              )
            }
            listBar={listBar}
            sheet={
              yearForms.length > 0
                ? {
                    plant: { factoryCode: chosen.factory_code, plantName: chosen.zh_name, shownName: chosen.name, next: false, year },
                    entries: yearForms.map(formSheetEntry),
                    canImport: isAuditAdmin,
                    onImported: (summary) => setImported({ at: importedAt, summary }),
                  }
                : null
            }
          />
        )}
      </>
    )
  }

  return (
    <>
      <SignoffHeader hint={next ? t('lead') : t('leadIssued')} />
      <ChoiceBar label={t('choice')} testId="signoff-choice" noteTestId="signoff-choice-note" note={null}>
        <Field label={t('plant')}>
          {options.length > 1 ? (
            <Select
              value={plant}
              onChange={(p: string) =>
                choosePlant(p, (params) => {
                  params.delete('year')
                  params.delete('template')
                })
              }
              options={options.map((o) => ({ value: o.key, label: plantLabel(o) }))}
              showSearch={{ optionFilterProp: 'label' }}
              popupMatchSelectWidth={false}
              aria-label={t('plant')}
              style={{ minWidth: 200 }}
              data-testid="signoff-plant"
            />
          ) : (
            // A 廠區管理員 of one plant: named, nothing to choose.
            <strong style={{ color: palette.text }} data-testid="signoff-plant">
              {plantText(chosen)}
            </strong>
          )}
        </Field>
        <Field label={t('year')}>
          <Select
            value={year}
            onChange={(y: AssignmentYear) => setYearParam(y === 'next' ? null : String(y))}
            options={(['next', ...years] as AssignmentYear[]).map((y) => ({ value: y, label: yearLabel(y) }))}
            popupMatchSelectWidth={false}
            aria-label={t('year')}
            style={{ minWidth: 220 }}
            loading={forms.isPending}
            data-testid="signoff-year"
          />
        </Field>
      </ChoiceBar>
      {importedNote}
      {forms.isError ? (
        <Alert type="warning" showIcon title={errorText(forms.error)} />
      ) : typeof asked === 'number' && forms.isPending ? (
        // A link to an issued 年度 waits for the forms rather than showing 下次發出 first.
        <Spin />
      ) : next ? (
        <NextSettings
          key={chosen.id}
          plant={chosen}
          canPick={canPick}
          sheetYear={nextYear}
          onImported={(summary) => setImported({ at: importedAt, summary })}
        />
      ) : (
        <EntriesAndBranches
          key={`${chosen.id}:${year}`}
          entries={yearForms.map((f) => formEntry(f, tAssign('open')))}
          heading={tAssign('forms')}
          factoryCode={chosen.factory_code}
          canChange={isAuditAdmin}
          listNote={chosen.factory_code === OTHER_PLANT && <PlantYearNote key={`${chosen.id}:${year}`} plant={chosen} year={year} />}
          headHeight={HEAD_HEIGHT}
          // As on 下次發出: the 指派表 is with the signers it fills in, in the header over them.
          detailActions={
            yearForms.length > 0 && (
              <AssignmentSheetActions
                plant={{ factoryCode: chosen.factory_code, plantName: chosen.zh_name, shownName: chosen.name, next: false, year }}
                entries={yearForms.map(formSheetEntry)}
                canImport={isAuditAdmin}
                onImported={(summary) => setImported({ at: importedAt, summary })}
                inHeader
              />
            )
          }
        />
      )}
    </>
  )
}

/**
 * 下次發出: the plant's 自評範本 (its 範本選用, Q165) on the left, the chosen one's route on the right. Re-mounted per plant.
 * The chosen 自評範本 is `?template=` (its id), so the links of 自評表發起 and the reminders open on it and a reload keeps it.
 *
 * A 廠區管理員 reads only the 自評範本 that have a route on their plant (plant_next_templates), so their list leaves out
 * the ones still without a route: those are the 稽核室's to make.
 *
 * On a phone (`phoneList`) the list is the level and a chosen 自評範本 the next one: the list's top bar comes from the page
 * (`bar`, handed the 指派表's 下載／匯入 for its 「⋯」), and the plants' strip only when the address names a 自評範本 this
 * plant does not list (the page shows the strip itself otherwise).
 */
function NextSettings({
  plant,
  canPick,
  sheetYear,
  onImported,
  phoneList,
}: {
  plant: ShownPlant
  canPick: boolean
  sheetYear: number
  onImported: (summary: ImportSummary) => void
  phoneList?: { bar: (sheet?: SheetRun) => ReactNode; strip: ReactNode; named: boolean }
}) {
  const { t } = useTranslation('signoffSettings')
  const rights = useSettingsRights()
  const templates = usePlantNextTemplates(plant.id)
  const routes = useApprovalRoutes()
  const sheetRoutes = useAssignmentRoutes(plant)
  const rows = useMemo(() => settingsRows(templates.data ?? [], routes.data ?? [], plant.id), [templates.data, routes.data, plant.id])
  const [chosenId, setChosenId] = useUrlParam('template')
  // The 自評範本 whose route 新增流程 just made here: it opens with its 分流 ready to change.
  const [createdFor, setCreatedFor] = useState<string | null>(null)
  const chosen = rows.find((r) => r.template.id === chosenId)
  const canEdit = rights.canEditRoute(plant.id)
  const phone = usePhone()
  const folds = useSignoffFolds(rows)
  const link = useSignoffLink()
  const navigate = useNavigate()

  if (templates.isError || routes.isError) return <Alert type="warning" showIcon title={errorText(templates.error ?? routes.error)} />
  if (templates.isPending || routes.isPending) {
    return (
      <div data-testid="signoff-loading">
        <Spin />
      </div>
    )
  }

  const choose = (id: string) => {
    setChosenId(id)
    setCreatedFor(null)
  }
  // The plant's 指派表 (#180): 下載 and 匯入 belong where signers are assigned (使用者 2026-12-01), so they sit in the header
  // of the card that holds the pickers.
  const sheetActions = sheetRoutes.data && sheetRoutes.data.length > 0 && (
    <AssignmentSheetActions
      plant={{ factoryCode: plant.factory_code, plantName: plant.zh_name, shownName: plant.name, next: true, year: sheetYear }}
      entries={sheetRoutes.data.map(routeSheetEntry)}
      canImport={canPick}
      onImported={onImported}
      inHeader
    />
  )
  const label = plantText(plant)
  // A 廠區管理員 reads only the 自評範本 that have a route (plant_next_templates): an empty list is the 稽核室's to fill.
  const emptyText = t(readsSettings(rights.role) ? 'noTemplates' : 'noRoutes', { plant: label })

  if (phone && phoneList) {
    const toTemplate = (id: string | null) => link((params) => (id ? params.set('template', id) : params.delete('template')))
    if (chosen) {
      // 下一份待指派: the next one after this in the list's order, from the top again at its end.
      const todo = rows.filter((r) => r.state.kind === 'assign' && r !== chosen)
      const following = todo.find((r) => rows.indexOf(r) > rows.indexOf(chosen)) ?? todo[0]
      const nav: SignoffNav = { backTo: toTemplate(null), next: following ? { code: following.template.code, to: toTemplate(following.template.id) } : null }
      return chosen.route ? (
        <RoutePanel
          key={chosen.route.id}
          row={chosen}
          routeId={chosen.route.id}
          plant={plant}
          canPick={canPick}
          canEdit={canEdit}
          startEditing={createdFor === chosen.template.id}
          sheetActions={null}
          phoneNav={nav}
        />
      ) : (
        <NoRoutePanel row={chosen} plant={plant} hasRows canCreate={canEdit} onCreated={() => setCreatedFor(chosenId)} sheetActions={null} phoneNav={nav} />
      )
    }
    return (
      <>
        {sheetRoutes.data && sheetRoutes.data.length > 0 ? (
          <AssignmentSheetActions
            plant={{ factoryCode: plant.factory_code, plantName: plant.zh_name, shownName: plant.name, next: true, year: sheetYear }}
            entries={sheetRoutes.data.map(routeSheetEntry)}
            canImport={canPick}
            onImported={onImported}
            trigger={phoneList.bar}
          />
        ) : (
          phoneList.bar()
        )}
        {chosenId && phoneList.strip}
        <SignoffPlantHeading plant={label} count={t('phone.count', { count: rows.length })} named={phoneList.named} />
        {/* 其他公司: which 境外公司 the 年度 about to be launched covers. */}
        {plant.factory_code === OTHER_PLANT && (
          <div style={phoneCard()}>
            <PlantYearNote key={sheetYear} plant={plant} year={sheetYear} inCard />
          </div>
        )}
        <SignoffListPhone
          rows={rows}
          emptyText={emptyText}
          folds={folds}
          onOpen={(id) => {
            setCreatedFor(null)
            void navigate(toTemplate(id))
          }}
        />
      </>
    )
  }

  return (
    <Row gutter={[14, 14]} align="top">
      <Col xs={24} xl={8}>
        <TemplateList
          title={t('listTitle', { plant: label, count: rows.length })}
          // 其他公司: which 境外公司 the 年度 about to be launched covers.
          note={plant.factory_code === OTHER_PLANT && <PlantYearNote key={sheetYear} plant={plant} year={sheetYear} />}
          emptyText={emptyText}
          rows={rows}
          chosenId={chosenId}
          onChoose={choose}
        />
      </Col>
      <Col xs={24} xl={16}>
        {chosen?.route ? (
          <RoutePanel
            key={chosen.route.id}
            row={chosen}
            routeId={chosen.route.id}
            plant={plant}
            canPick={canPick}
            canEdit={canEdit}
            startEditing={createdFor === chosen.template.id}
            sheetActions={sheetActions}
          />
        ) : (
          <NoRoutePanel
            row={chosen}
            plant={plant}
            hasRows={rows.length > 0}
            canCreate={canEdit}
            onCreated={() => setCreatedFor(chosenId)}
            sheetActions={sheetActions}
          />
        )}
      </Col>
    </Row>
  )
}
