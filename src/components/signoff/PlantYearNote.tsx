import { App, Button, Flex, Input } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Plant } from '../../api/plants'
import { errorText } from '../../domain/errors'
import { useSettingsRights } from '../../hooks/useMyAuditRole'
import { useContentText } from '../../hooks/useContentText'
import { usePlantYearNote, useSetPlantYearNote } from '../../hooks/usePlantYearNote'
import { palette, textSize } from '../../theme'

/** As the database allows (plant_year_note). */
const MAX_LENGTH = 500

/**
 * 其他廠區's note for one 年度 (使用者 2026-12-10): which 境外公司 assess themselves differs from year to year, so the
 * 稽核室 writes them down here, under the list's title; the 自評表 PDF of that 年度 prints it under the 整體結論. Whoever
 * may change the plant's routes writes it (the database decides); the others read it. `inCard`: on a phone it is a card
 * of its own, so it has no line under it.
 */
export function PlantYearNote({ plant, year, inCard = false }: { plant: Plant; year: number; inCard?: boolean }) {
  const { t } = useTranslation('signoffSettings')
  const { message } = App.useApp()
  const tContent = useContentText()
  const canEdit = useSettingsRights().canEditRoute(plant.id)
  const saved = usePlantYearNote(plant.id, year)
  const save = useSetPlantYearNote()
  // What was typed here; null until then, when the field shows what is saved.
  const [draft, setDraft] = useState<string | null>(null)
  const stored = saved.data ?? ''
  const value = draft ?? stored
  const dirty = draft !== null && draft.trim() !== stored

  const submit = async () => {
    try {
      // The draft stays: once the note is read again it equals what is stored, and the button greys out.
      await save.run(plant.id, year, value)
      void message.success(t('note.saved'))
    } catch (error) {
      void message.error(errorText(error))
    }
  }

  return (
    <Flex vertical gap={4} style={{ padding: '10px 14px', borderBottom: inCard ? undefined : `1px solid ${palette.border}` }} data-testid="signoff-note">
      <label htmlFor="signoff-note-input" style={{ fontSize: textSize(13), fontWeight: 600, color: palette.text }}>
        {t('note.label', { year })}
      </label>
      {canEdit ? (
        <Flex gap={8} align="start">
          <Input.TextArea
            id="signoff-note-input"
            value={value}
            onChange={(e) => setDraft(e.target.value)}
            autoSize={{ minRows: 1, maxRows: 6 }}
            maxLength={MAX_LENGTH}
            placeholder={t('note.placeholder')}
            disabled={saved.isPending}
            data-testid="signoff-note-input"
          />
          <Button type="primary" onClick={() => void submit()} disabled={!dirty} loading={save.isPending} data-testid="signoff-note-save">
            {t('note.save')}
          </Button>
        </Flex>
      ) : (
        <div style={{ whiteSpace: 'pre-wrap', color: stored ? palette.text : palette.textTertiary }} data-testid="signoff-note-text">
          {stored ? tContent(stored) : t('note.empty')}
        </div>
      )}
      <span style={{ fontSize: textSize(12), color: palette.textTertiary }}>{t('note.hint', { year })}</span>
    </Flex>
  )
}
