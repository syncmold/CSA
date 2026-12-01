import { Flex, Typography } from 'antd'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { palette, textSize } from '../theme'

// The 簽核流程's section headings and the 匯流 band, shared by 簽核流程管理 and 簽核設定 (Q159).

/**
 * A section card's heading row: its title, and under it what the section is (方向 A, #123). `action` (簽核設定, Q159): the
 * section's own button at the row's right end.
 */
export function SectionHeading({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  const words = (
    <>
      <Typography.Title level={3} style={{ margin: 0, fontSize: textSize(14), fontWeight: 600, lineHeight: 1.5 }}>
        {title}
      </Typography.Title>
      <div style={{ color: palette.textTertiary, fontSize: textSize(13) }}>{hint}</div>
    </>
  )
  const row = { paddingBlock: 10, borderBottom: `1px solid ${palette.border}` }
  if (!action) {
    return (
      <div className="csa-edge-row" style={row}>
        {words}
      </div>
    )
  }
  return (
    <Flex className="csa-edge-row" align="center" gap={12} style={row}>
      <div style={{ flex: 1, minWidth: 0 }}>{words}</div>
      {action}
    </Flex>
  )
}

/**
 * Between the 分流 and the 匯流後 steps: which units the 匯流 waits for, on a dashed line through a diamond (the 匯流's
 * sign, kept in 方向 A as a meaningful drawing).
 */
export function MergeBand({ units }: { units: string[] }) {
  const { t } = useTranslation('flows')
  const line = { flex: 1, minWidth: 16, borderTop: `1px dashed ${palette.dashed}` }
  return (
    <Flex align="center" gap={12} style={{ padding: '4px 0 14px', color: palette.textSecondary, fontSize: textSize(13) }} data-testid="merge-band">
      <span aria-hidden style={line} />
      <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden style={{ flex: 'none' }}>
        <path d="M14 1l13 13-13 13L1 14z" fill={palette.selectedBg} stroke={palette.primary} strokeWidth={1.5} />
      </svg>
      <span style={{ textAlign: 'center' }}>
        {units.length ? t('mergeBand', { units: units.join('、'), count: units.length }) : t('mergeBandNone')}
      </span>
      <span aria-hidden style={line} />
    </Flex>
  )
}
