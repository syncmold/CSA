import { Button, Flex } from 'antd'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useAuth } from '../../auth/AuthContext'
import { actsAsAuditAdmin, readsSettings } from '../../domain/access'
import { pendingTemplates, standingRejection } from '../../domain/templateVersions'
import { useContentText } from '../../hooks/useContentText'
import { useMyAuditRole } from '../../hooks/useMyAuditRole'
import { useRejectionEvents, useTemplateRows } from '../../hooks/useTemplateVersions'
import { INK, palette, textSize } from '../../theme'

/** 範本版本庫 with its 待核定 filter on. */
const PENDING_PATH = '/admin/template-mgmt?tab=library&comp=pending'

/** A pale orange bar (提醒), as the 待指派 reminder above it. */
function Bar({ testId, text, to, action }: { testId: string; text: ReactNode; to: string; action: string }) {
  return (
    <Flex
      wrap
      align="center"
      justify="space-between"
      gap="8px 16px"
      style={{ background: INK.orange.background, border: `1px solid ${INK.orange.border}`, borderRadius: palette.radius, padding: '10px 14px', fontSize: textSize(13) }}
      data-testid={testId}
    >
      <span style={{ fontWeight: 500 }}>{text}</span>
      <Link to={to} data-testid={`${testId}-link`}>
        <Button type="primary" tabIndex={-1}>{action}</Button>
      </Link>
    </Flex>
  )
}

function Reminders({ approves }: { approves: boolean }) {
  const { t } = useTranslation('tplmgmt')
  const tContent = useContentText()
  const { session } = useAuth()
  const me = session?.employee.emp_id
  const templates = useTemplateRows()
  const editing = (templates.data ?? []).flatMap((tpl) => {
    const v = tpl.tpl_version.find((x) => x.status === 'editing')
    return v && tpl.editable ? [{ tpl, no: v.no }] : []
  })
  const events = useRejectionEvents(editing.map((e) => e.tpl.id), !!me)
  // 退回 versions the signed-in person sent for approval, oldest 退回 first.
  const rejected = editing
    .flatMap(({ tpl, no }) => {
      const r = standingRejection((events.data ?? []).filter((e) => e.template_id === tpl.id), no)
      return r && r.submitted?.by === me ? [{ tpl, no, rejected: r.rejected }] : []
    })
    .sort((a, b) => a.rejected.id - b.rejected.id)
  const pending = approves && templates.data ? pendingTemplates(templates.data).length : 0

  return (
    <>
      {pending > 0 && <Bar testId="approval-reminder" text={t('homeReminder', { count: pending })} to={PENDING_PATH} action={t('toApprove')} />}
      {rejected.map(({ tpl, no, rejected: r }) => (
        <Bar
          key={`${tpl.id}:${no}`}
          testId="rejected-reminder"
          text={t('homeRejected', { template: `${tpl.code} ${tContent(tpl.name)}`, no, reason: tContent(r.reason ?? '') })}
          to={`/admin/template-mgmt/${tpl.id}?no=${no}`}
          action={t('toRevise')}
        />
      ))}
    </>
  )
}

/**
 * 我的待辦's 自評範本 reminders (使用者 2026-12-08): for whoever approves versions (稽核主管 and 系統維護員, as the
 * 範本版本庫 filter says 待你核定), how many wait, leading to that filter; and for whoever sent a version that came
 * back 退回 (a 稽核人員, most often), a line per version with the reason, leading to it. Each is gone once nothing is
 * left to do. Only the roles that read 自評範本 ask at all; the database decides what each sees.
 */
export function ApprovalReminder() {
  const role = useMyAuditRole()
  return readsSettings(role.data) ? <Reminders approves={actsAsAuditAdmin(role.data)} /> : null
}
