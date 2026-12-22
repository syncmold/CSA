import { Flex, Typography } from 'antd'
import type { ReactNode } from 'react'
import { palette, textSize } from '../theme'

/**
 * A page's heading (方向 A, #119): the title, an optional grey line under it, and the page's actions on the right.
 * `hint` is what the page is for, in grey right after the title on its line (使用者 2026-12-22, as 自評表發起 has it); it
 * goes under the title only where the line has no room for it.
 */
export function PageHeader({
  title,
  hint,
  hintTestId,
  subtitle,
  extra,
  titleTestId,
}: {
  title: ReactNode
  hint?: ReactNode
  hintTestId?: string
  subtitle?: ReactNode
  extra?: ReactNode
  titleTestId?: string
}) {
  return (
    <Flex justify="space-between" align="center" gap={12} wrap>
      <div style={{ minWidth: 0 }}>
        <Flex align="baseline" gap="4px 16px" wrap>
          <Typography.Title level={2} style={{ margin: 0, fontSize: textSize(22), fontWeight: 600, lineHeight: 1.35 }} data-testid={titleTestId}>
            {title}
          </Typography.Title>
          {hint && (
            <span style={{ color: palette.textTertiary, fontSize: textSize(13) }} data-testid={hintTestId}>
              {hint}
            </span>
          )}
        </Flex>
        {subtitle && (
          <Flex align="center" gap={10} wrap style={{ marginTop: 4, color: palette.textTertiary, fontSize: textSize(13) }}>
            {subtitle}
          </Flex>
        )}
      </div>
      {extra && (
        <Flex align="center" gap={8} wrap>
          {extra}
        </Flex>
      )}
    </Flex>
  )
}
