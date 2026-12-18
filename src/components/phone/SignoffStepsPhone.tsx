import { RightOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PickerRow } from '../../../exchange/core'
import { INK, palette, textSize } from '../../theme'
import { PlantEmployeeSelect, type PickNote } from '../PlantEmployeeSelect'
import { PHONE_BUTTON, PHONE_BUTTON_SMALL, PHONE_ELLIPSIS, PHONE_SUB, PHONE_UI, PhoneCard, PhoneChip, PhoneMark, PhoneSheet } from './kit'

// The parts of a 簽核流程 on a phone (mockup 18), shared by 下次發出's route and an issued 年度's 自評表: a card per 單位, its
// 關卡 as rows with who is on each and 選人／換人, the 匯流 between, and the sheet the picker slides up in.

/** The words under a 關卡's name when nobody is on it, in orange (待處理). */
export const STEP_MISSING: CSSProperties = { fontSize: textSize(11), lineHeight: 1.45, color: INK.orange.color }

/** A 單位's 分流, or the 關卡 after the 匯流: a card of rows, under `head` when it has one. */
export function SignoffStepsCard({ head, children, foot, edge, testId }: { head?: ReactNode; children: ReactNode; foot?: ReactNode; edge?: CSSProperties; testId?: string }) {
  return (
    <PhoneCard gap={0} style={{ padding: `${head ? 14 : 4}px ${PHONE_UI.cardPad}px ${foot ? 14 : 4}px`, ...edge }} testId={testId}>
      {head}
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>{children}</ol>
      {foot}
    </PhoneCard>
  )
}

/** A 分流 card's first line: the 單位 on a purple patch, then a few words on it (how many 關卡, its status). */
export function SignoffUnitHead({ unit, children }: { unit: string; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 10 }}>
      <PhoneChip tone="purple" style={{ flex: '0 1 auto', minWidth: 0, whiteSpace: 'normal', paddingBlock: 3 }}>
        {unit}
      </PhoneChip>
      <span style={{ ...PHONE_SUB, flex: 1, minWidth: 0 }}>{children}</span>
    </div>
  )
}

/**
 * One 關卡: its number in a circle (green with someone on it, orange without), its name over who is on it, and what can
 * be done with it at the end (選人, 換人, a lock). `first`: no line above it (the first row of a card without a head).
 */
export function SignoffStepRow({
  n,
  name,
  has,
  sub,
  trail,
  first,
  testId,
}: {
  n: number
  name: ReactNode
  has: boolean
  sub: ReactNode
  trail?: ReactNode
  first?: boolean
  testId?: string
}) {
  return (
    <li
      style={{
        display: 'flex', alignItems: 'center', gap: 12, minHeight: PHONE_UI.controlHeight, padding: '10px 0', boxSizing: 'border-box',
        borderTop: first ? undefined : `1px solid ${palette.rowLine}`,
      }}
      data-testid={testId}
    >
      <PhoneMark tone={has ? 'green' : 'orange'}>{n}</PhoneMark>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: textSize(13), fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{name}</span>
        {sub}
      </span>
      {trail}
    </li>
  )
}

/** 選人 (purple, nobody is on the 關卡 yet) or 換人. */
export function SignoffPickButton({ has, onClick }: { has: boolean; onClick: () => void }) {
  const { t } = useTranslation('signoffSettings')
  const tAssign = useTranslation('assignment').t
  return (
    <Button type={has ? 'default' : 'primary'} style={{ ...PHONE_BUTTON_SMALL, flex: 'none' }} onClick={onClick} data-testid={has ? 'reassign' : 'step-pick'}>
      {has ? tAssign('reassign') : t('phone.pick')}
    </Button>
  )
}

/** Between the 分流 and the 關卡 after them: a diamond (the 匯流's sign) and what it waits for. */
export function SignoffMergeLine({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: palette.textTertiary, fontSize: textSize(11), lineHeight: 1.45 }} data-testid="merge-band">
      <span aria-hidden style={{ flex: 'none', width: 10, height: 10, border: `2px solid ${palette.dashed}`, transform: 'rotate(45deg)' }} />
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  )
}

/** Whom the sheet picks for: the 關卡's name and who is on it now. */
export interface PickTarget {
  name: string
  current: string | null
}

/**
 * The picker, slid up from the bottom: the people already on this plant's forms, or anyone by their complete 工號
 * (PlantEmployeeSelect, as on the desktop). Choosing is the save: the sheet closes and `onPick` writes.
 */
export function SignoffPickSheet({
  target,
  factoryCode,
  onPick,
  onClose,
}: {
  target: PickTarget | null
  factoryCode: string
  onPick: (row: PickerRow, notes: PickNote[]) => void
  onClose: () => void
}) {
  const { t } = useTranslation('signoffSettings')
  const tAssign = useTranslation('assignment').t
  // The sheet keeps its words while it slides away.
  const [last, setLast] = useState(target)
  if (target && (target.name !== last?.name || target.current !== last?.current)) setLast(target)
  const shown = target ?? last
  return (
    <PhoneSheet
      open={target !== null}
      onClose={onClose}
      title={shown ? t(shown.current ? 'phone.changeTitle' : 'phone.pickTitle', { step: shown.name }) : ''}
      closeLabel={t('phone.close')}
      testId="signoff-pick-sheet"
    >
      {shown?.current && <div style={PHONE_SUB}>{t('phone.current', { person: shown.current })}</div>}
      <PlantEmployeeSelect
        factoryCode={factoryCode}
        size="large"
        onPick={(row, notes) => {
          onClose()
          onPick(row, notes)
        }}
      />
      <div style={PHONE_SUB}>{tAssign('footnote', { plant: factoryCode })}</div>
    </PhoneSheet>
  )
}

/** A link drawn as one of the bottom bar's buttons: 回清單, or (`primary`, as wide as is left; `onward` with an arrow) the next one to do. */
export function SignoffFootLink({ to, primary, onward, children, testId }: { to: string; primary?: boolean; onward?: boolean; children: ReactNode; testId?: string }) {
  return (
    <Link
      to={to}
      data-testid={testId}
      style={{
        ...PHONE_BUTTON, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '0 16px', boxSizing: 'border-box',
        flex: primary ? 1 : 'none', minWidth: 0, textDecoration: 'none', fontWeight: primary ? 700 : 500,
        border: `1px solid ${primary ? palette.primary : palette.controlBorder}`,
        background: primary ? palette.primary : palette.surface,
        color: primary ? palette.surface : palette.text,
      }}
    >
      <span style={PHONE_ELLIPSIS}>{children}</span>
      {onward && <RightOutlined aria-hidden style={{ flex: 'none', fontSize: textSize(11) }} />}
    </Link>
  )
}
