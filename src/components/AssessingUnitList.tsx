import { Alert, Button, Checkbox, Flex, Form, Input, Popconfirm, Table, Tag, Typography } from 'antd'
import type { ColumnType } from 'antd/es/table'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssessingUnit } from '../api/assessingUnits'
import { errorText } from '../domain/errors'
import { isReservedUnit, reservedFirst } from '../domain/reservedUnits'
import { listLoading } from '../domain/lists'
import { useAssessingUnitEditing, useAssessingUnits } from '../hooks/useAssessingUnits'
import { useContentDictionary, useContentText } from '../hooks/useContentText'
import { usePhone } from '../hooks/useMediaQuery'
import { useMyAuditRole, useSettingsRights } from '../hooks/useMyAuditRole'
import { translatesContent } from '../domain/access'
import { CONTENT_LANGUAGES, contentKey, hasContentTranslation, type ContentLanguage } from '../i18n/content'
import { INK, palette, textSize } from '../theme'
import { lacksTranslation, missingCount, TranslationLine } from './tplmgmt/Translations'
import { requiredText } from './TemplateEditModals'
import { useWriteToast } from './useWriteToast'

const UNIT_ERRORS = { '23505': 'templates.units.duplicate', '23503': 'templates.units.inUse' }

/**
 * 自評單位清單 (#10): the group-wide list the control points pick from, with its add row. Shown in the drawer of
 * 自評範本管理's 自評單位 tab (使用者 2026-12-03; its own page under 題庫管理 went with Q165). Inside a card the add row
 * (csa-edge-row) and the table (csa-edge-table) run to the card's edges (global.css); elsewhere they keep their own width.
 */
export function AssessingUnitList() {
  const { t, i18n } = useTranslation()
  const { t: tt } = useTranslation('tplmgmt')
  const units = useAssessingUnits()
  // 越南文、泰文 of the unit names (Q186): shared by every 範本, changed here by whoever may change 範本.
  const role = useMyAuditRole()
  const canTranslate = translatesContent(role.data)
  const dictionaries = { vi: useContentDictionary('vi'), th: useContentDictionary('th') }
  const tContent = useContentText()
  const [onlyMissing, setOnlyMissing] = useState(false)
  // 譯文 are kept on a computer: a phone's list stays one column wide (Q186).
  const phone = usePhone()
  const loading = listLoading(units)
  const edit = useAssessingUnitEditing()
  // The list is shared by every plant, so a 稽核人員 only adds to it; renaming and deleting are the 稽核主管's (Q144).
  const rights = useSettingsRights()
  const { holder, withToast } = useWriteToast(UNIT_ERRORS)
  const [form] = Form.useForm<{ name: string }>()
  // The row whose name is being edited in place: the 修改 link opens it, saving or Esc closes it.
  const [renaming, setRenaming] = useState<string | null>(null)
  // Back to its 修改 link after Enter or Esc, as antd does for its own pencil; a click elsewhere keeps its focus. Looked
  // up once the row has redrawn.
  const refocus = (id: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-rename="${id}"]`)?.focus())

  const actionsColumn: ColumnType<AssessingUnit> = {
    key: 'actions',
    title: t('templates.units.actions'),
    width: 110,
    // 待指定單位 and 無自評單位 are known by name, so the database refuses renaming or deleting them (Q166).
    render: (_, row) =>
      isReservedUnit(row.name) ? (
        <Tag style={{ marginInlineEnd: 0 }} data-testid="unit-reserved">
          {t('templates.units.reserved')}
        </Tag>
      ) : (
        <Flex gap={12}>
          <Button type="link" size="small" style={{ padding: 0 }} data-rename={row.id} onClick={() => setRenaming(row.id)}>
            {t('templates.edit')}
          </Button>
          <Popconfirm title={t('templates.units.deleteConfirm', { name: tContent(row.name) })} onConfirm={() => withToast(edit.remove.run(row.id))}>
            <Button type="link" size="small" danger style={{ padding: 0 }}>
              {t('templates.delete')}
            </Button>
          </Popconfirm>
        </Flex>
      ),
  }

  const names = (units.data ?? []).map((u) => u.name)
  const missing = CONTENT_LANGUAGES.map((lang) => ({ lang, count: missingCount(names, dictionaries[lang]) }))
  const anyMissing = !phone && missing.some((m) => m.count > 0)
  const shown = reservedFirst(units.data ?? []).filter((u) => !anyMissing || !onlyMissing || CONTENT_LANGUAGES.some((lang) => lacksTranslation(dictionaries[lang], u.name)))
  const translation = (lang: ContentLanguage, row: AssessingUnit, editOnly = false) => {
    const text = dictionaries[lang]?.[contentKey(row.name)]
    return (
      <TranslationLine
        view={{ lang, dictionary: dictionaries[lang], first: false, needed: true, canEdit: canTranslate, onlyMissing: false }}
        lang={lang}
        source={row.name}
        text={text}
        editOnly={editOnly && !!text}
        bare
      />
    )
  }
  // On a page in 越南文 or 泰文 the name column is that translation already, with its 改譯文; the other language keeps its own.
  const pageLanguage = hasContentTranslation(i18n.language) ? i18n.language : null
  const translationColumns: ColumnType<AssessingUnit>[] = CONTENT_LANGUAGES.filter((lang) => lang !== pageLanguage).map((lang) => ({
    key: `tr-${lang}`,
    title: tt(`translation.lang.${lang}`),
    render: (_: unknown, row: AssessingUnit) => translation(lang, row),
  }))

  return (
    <>
      {holder}
      {anyMissing && (
        <Flex align="center" gap={12} wrap className="csa-edge-row" style={{ paddingBlock: 8, borderBottom: `1px solid ${palette.border}` }} data-testid="unit-tr-bar">
          <span style={{ fontSize: textSize(13), lineHeight: '24px', padding: '0 10px', borderRadius: palette.radius, color: INK.orange.color, background: INK.orange.background, border: `1px solid ${INK.orange.border}` }}>
            {missing.filter((m) => m.count > 0).map((m) => tt('translation.missingUnits', { lang: tt(`translation.lang.${m.lang}`), count: m.count })).join(tt('listSep'))}
          </span>
          <Checkbox checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} data-testid="unit-tr-only-missing">
            {tt('translation.onlyMissingUnits')}
          </Checkbox>
          <span style={{ fontSize: textSize(12), color: palette.textTertiary }}>{tt('translation.unitsNote')}</span>
        </Flex>
      )}
      {rights.canAdd && (
        <Form
          form={form}
          onFinish={async ({ name }) => {
            // Clear without resetFields, which remounts the input and drops focus: ready for the next one.
            if (await withToast(edit.create.run(name.trim()))) form.setFieldValue('name', '')
          }}
          className="csa-edge-row"
          // Divided from the table by the card's own line colour, as the mockup draws it.
          style={{ paddingBlock: 12, borderBottom: `1px solid ${palette.border}` }}
        >
          <Flex gap={8} align="flex-start">
            <Form.Item name="name" rules={requiredText(t)} style={{ flex: 1, minWidth: 0, margin: 0 }}>
              <Input placeholder={t('templates.units.placeholder')} aria-label={t('templates.units.name')} data-testid="new-unit-name" />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={edit.create.isPending} data-testid="add-unit">
              {t('templates.units.add')}
            </Button>
          </Flex>
        </Form>
      )}
      {units.isError ? (
        <Alert type="warning" showIcon title={errorText(units.error)} style={{ marginBlock: 16 }} />
      ) : (
        <Table<AssessingUnit>
          className="csa-edge-table csa-edge-bottom"
          data-testid="unit-table"
          rowKey="id"
          size="small"
          pagination={false}
          loading={loading}
          // The two reserved units on top, the rest by name (Q166).
          dataSource={shown}
          // antd draws the empty hint under the spinner too; while loading there is nothing to say yet.
          locale={{ emptyText: loading ? null : t('templates.units.empty') }}
          columns={[
            {
              title: t('templates.units.name'),
              dataIndex: 'name',
              width: pageLanguage ? 300 : 180,
              render: (name: string, row) => (
                <>
                  <Typography.Text
                    editable={{
                      // Renaming changes the 中文, whatever language the list shows.
                      text: name,
                      editing: renaming === row.id,
                      // Opened from the 修改 link only, so no pencil.
                      triggerType: [],
                      onChange: (next) => {
                        setRenaming(null)
                        if (next.trim() && next.trim() !== name) void withToast(edit.rename.run(row.id, next.trim()))
                      },
                      onEnd: () => refocus(row.id),
                      onCancel: () => {
                        setRenaming(null)
                        refocus(row.id)
                      },
                    }}
                  >
                    {tContent(name)}
                  </Typography.Text>
                  {pageLanguage && !phone && renaming !== row.id && translation(pageLanguage, row, true)}
                </>
              ),
            },
            ...(phone ? [] : translationColumns),
            ...(rights.isAdmin ? [actionsColumn] : []),
          ]}
        />
      )}
    </>
  )
}
