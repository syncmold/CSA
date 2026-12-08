import { Button, Flex } from 'antd'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { actsAsAuditAdmin } from '../../domain/access'
import { pendingTemplates } from '../../domain/templateVersions'
import { useMyAuditRole } from '../../hooks/useMyAuditRole'
import { useTemplateRows } from '../../hooks/useTemplateVersions'
import { INK, palette, textSize } from '../../theme'

/** 範本版本庫 with its 待核定 filter on. */
const PENDING_PATH = '/admin/template-mgmt?tab=library&comp=pending'

function PendingBar() {
  const { t } = useTranslation('tplmgmt')
  const templates = useTemplateRows()
  const count = templates.data ? pendingTemplates(templates.data).length : 0
  if (count === 0) return null
  return (
    <Flex
      wrap
      align="center"
      justify="space-between"
      gap="8px 16px"
      style={{ background: INK.orange.background, border: `1px solid ${INK.orange.border}`, borderRadius: palette.radius, padding: '10px 14px', fontSize: textSize(13) }}
      data-testid="approval-reminder"
    >
      <span style={{ fontWeight: 500 }}>{t('homeReminder', { count })}</span>
      <Link to={PENDING_PATH} data-testid="approval-reminder-link">
        <Button type="primary" tabIndex={-1}>{t('toApprove')}</Button>
      </Link>
    </Flex>
  )
}

/**
 * 我的待辦's 待核定範本 reminder (使用者 2026-12-08): for whoever approves 自評範本 versions (稽核主管 and 系統維護員, as the
 * 範本版本庫 filter says 待你核定), a line with how many wait, leading to that filter. Gone once none wait. Looks like the
 * 待指派 reminder above it.
 */
export function ApprovalReminder() {
  const role = useMyAuditRole()
  return actsAsAuditAdmin(role.data) ? <PendingBar /> : null
}
