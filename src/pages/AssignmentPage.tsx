import { Alert, Empty, Select, Spin } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppShell } from '../components/AppShell'
import { EntriesAndBranches } from '../components/AssignmentEntries'
import { AssignmentSheetActions, importSummaryText, type ImportSummary } from '../components/AssignmentSheetActions'
import { Field } from '../components/Field'
import { PageHeader } from '../components/PageHeader'
import { ChoiceBar } from '../components/ChoiceBar'
import { actsAsAuditAdmin, readsSettings } from '../domain/access'
import {
  assignmentYears,
  formEntry,
  parseAssignmentYear,
  pickAssignmentYear,
  routeEntry,
  type AssignmentYear,
  type Entry,
} from '../domain/assignment'
import { formSheetEntry, routeSheetEntry } from '../domain/assignmentSheet'
import { errorText } from '../domain/errors'
import { plantLabel } from '../domain/plantChoice'
import { nextLaunchYear } from '../domain/years'
import { useAssignablePlants, useAssignmentForms, useAssignmentRoutes } from '../hooks/useAssignment'
import { useMyAuditRole } from '../hooks/useMyAuditRole'
import { usePlantChoice } from '../hooks/usePlantChoice'
import { useUrlParam } from '../hooks/useUrlParam'
import { palette } from '../theme'

/**
 * 分派填寫人 (#101, Q116 (5)(7); Q147): a plant's 簽核流程 (下次發出) or its 自評表 of one 年度 on the left, the chosen
 * one's 分流 and 廠區經理人 on the right. Choosing a person is the save.
 *
 * 下次發出 (Q147, the default while the plant has routes a launch would issue): 分派 before the forms go out, by a 稽核主管
 * or the plant's 廠區管理員; the launch copies the routes' people onto the 自評表 and refuses while any 關卡 has nobody. An
 * issued 年度: only a 稽核主管 (or 系統維護員) replaces anyone, and the route follows for next year; a 廠區管理員 sees who
 * is on the forms as plain text.
 *
 * As with the other /admin pages the role decides only what is offered: the database decides what anyone sees and
 * writes, and hands anyone else an empty page. The 年度 and 廠區 sit in a bar under the title, as the 年度 bar of 範本管理
 * does (使用者 2026-11-13: at the right of the heading they went unnoticed), with the 截止日.
 */
export function AssignmentPage() {
  const { t } = useTranslation('assignment')
  const role = useMyAuditRole()
  const isChief = actsAsAuditAdmin(role.data)
  const plants = useAssignablePlants(isChief)
  const plantRows = plants.data ?? []
  const options = plantRows.map((p) => ({ key: p.factory_code, code: p.factory_code, name: p.name }))
  const [plant, choosePlant] = usePlantChoice(options, plants.isSuccess)
  const chosenPlant = plantRows.find((p) => p.factory_code === plant)
  const chosenOption = options.find((o) => o.key === plant)
  const forms = useAssignmentForms(chosenPlant?.id)
  const routes = useAssignmentRoutes(chosenPlant)
  const [yearParam, setYearParam] = useUrlParam('year')
  const allForms = forms.data ?? []
  const allRoutes = routes.data ?? []
  const loaded = forms.isSuccess && routes.isSuccess
  const year = loaded ? pickAssignmentYear(allForms, parseAssignmentYear(yearParam), allRoutes.length > 0) : null
  const next = year === 'next'
  const yearForms = next ? [] : allForms.filter((f) => f.annual_cycle.year === year)
  const choices: AssignmentYear[] = [...(allRoutes.length ? ['next' as const] : []), ...assignmentYears(allForms)]
  const due = yearForms[0]?.annual_cycle.due_date
  const pickPlant = options.length > 1
  const pickYear = choices.length > 1
  // Before the launch whoever has the plant here assigns (its 廠區管理員, or a 稽核主管); once the forms are out only a
  // 稽核主管 replaces anyone (Q147).
  const canChange = next || isChief
  const yearLabel = (y: AssignmentYear) => (y === 'next' ? t('next') : String(y))
  // The 年度 a 分派表 names: on 下次發出 the one the next launch is expected to be for this plant (the 年度 after its newest
  // issued one, else this year), so a file made before a launch, as the ones sent to the plants, imports to the routes.
  const sheetYear = typeof year === 'number' ? year : nextLaunchYear(assignmentYears(allForms), dayjs().year())
  // The banner after 匯入分派表 belongs to the plant and 年度 it was imported to.
  const [imported, setImported] = useState<{ at: string; summary: ImportSummary } | null>(null)
  const here = `${plant}:${year}`

  const entries: Entry[] = next
    ? allRoutes.map((r) => routeEntry(r, readsSettings(role.data) ? t('openRoute') : null))
    : yearForms.map((f) => formEntry(f, t('open')))

  return (
    <AppShell>
      <PageHeader title={t('title')} />
      {chosenOption && (
        // Under the title, as the 年度 bar of 範本管理, 簽核流程 and 年度發起 (使用者 2026-11-13). Both are always named:
        // a menu where there is a choice, plain text where there is one.
        <ChoiceBar
          label={t('choice')}
          testId="assignment-choice"
          noteTestId="assignment-choice-note"
          note={next ? t('choiceNote.next') : due && t(`choiceNote.${choiceNoteKey(pickYear, pickPlant)}`, { due })}
          actions={
            // 下載／匯入分派表 (#180): on 下次發出 the routes' people, imported by whoever 分派s there (Q147 (6)); on an
            // issued 年度 its forms', imported only by a 稽核主管.
            chosenPlant && entries.length > 0 && year !== null && (
              <AssignmentSheetActions
                plant={{ factoryCode: chosenPlant.factory_code, plantName: chosenPlant.name, next, year: sheetYear }}
                entries={next ? allRoutes.map(routeSheetEntry) : yearForms.map(formSheetEntry)}
                canImport={canChange}
                onImported={(summary) => setImported({ at: here, summary })}
              />
            )
          }
        >
          <Field label={t('year')}>
            {year !== null && pickYear ? (
              <Select
                value={year}
                onChange={(y: AssignmentYear) => setYearParam(String(y))}
                options={choices.map((y) => ({ value: y, label: yearLabel(y) }))}
                popupMatchSelectWidth={false}
                aria-label={t('year')}
                data-testid="assignment-year"
              />
            ) : (
              <strong style={{ color: palette.text }} data-testid="assignment-year">
                {year !== null && yearLabel(year)}
              </strong>
            )}
          </Field>
          <Field label={t('common:plants.pickerLabel')}>
            {pickPlant ? (
              <Select
                value={plant}
                onChange={(p: string) => choosePlant(p, (params) => params.delete('year'))}
                options={options.map((o) => ({ value: o.key, label: plantLabel(o) }))}
                showSearch={{ optionFilterProp: 'label' }}
                popupMatchSelectWidth={false}
                aria-label={t('common:plants.pickerLabel')}
                style={{ minWidth: 200 }}
                data-testid="assignment-plant"
              />
            ) : (
              <strong style={{ color: palette.text }} data-testid="assignment-plant">
                {plantLabel(chosenOption)}
              </strong>
            )}
          </Field>
        </ChoiceBar>
      )}
      {imported?.at === here && chosenPlant && (
        <Alert
          type="success"
          showIcon
          closable={{ onClose: () => setImported(null) }}
          title={importSummaryText(t, imported.summary, chosenPlant.factory_code)}
          data-testid="assignment-imported"
        />
      )}
      {forms.isError || routes.isError ? (
        <Alert type="warning" showIcon title={errorText(forms.error ?? routes.error)} />
      ) : plants.isSuccess && (options.length === 0 || (loaded && entries.length === 0)) ? (
        <Empty description={<span data-testid="assignment-empty">{t('empty')}</span>} />
      ) : chosenPlant && loaded ? (
        <EntriesAndBranches
          key={`${chosenPlant.id}:${year}`}
          entries={entries}
          heading={t(next ? 'routes' : 'forms')}
          factoryCode={chosenPlant.factory_code}
          onRoute={next}
          canChange={canChange}
        />
      ) : (
        <Spin />
      )}
    </AppShell>
  )
}

/** Which of the 年度 and 廠區 can be changed, for the line in the bar: the 截止日, and what changing them does. */
function choiceNoteKey(pickYear: boolean, pickPlant: boolean): 'both' | 'year' | 'plant' | 'none' {
  if (pickYear && pickPlant) return 'both'
  if (pickYear) return 'year'
  return pickPlant ? 'plant' : 'none'
}
