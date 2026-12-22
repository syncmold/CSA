import { PlusOutlined, RightOutlined, SendOutlined, WarningOutlined } from '@ant-design/icons'
import { Affix, Alert, Button, Card, Checkbox, Divider, Flex, Input, Popconfirm, Popover, Radio, Switch, Table, Tag, Typography, type message } from 'antd'
import type { ColumnsType, ColumnType } from 'antd/es/table'
import dayjs from 'dayjs'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type MouseEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useContentText } from '../hooks/useContentText'
import type { Language } from '../i18n/chooseLanguage'
import {
  CONCLUSION_OPTIONS,
  EMPTY_ANSWER,
  EMPTY_SECTION_NA,
  type Answer,
  type AnswerChange,
  type Conclusion,
  type SectionNa,
  type Violation,
  type ViolationRule,
} from '../api/answers'
import type { AssessmentSection, AssessmentView } from '../api/assessments'
import { WriteError } from '../api/writeError'
import {
  answerProgress,
  answerRows,
  answerSummary,
  assessingUnits,
  buildPayload,
  cardUnitRows,
  choiceFields,
  clearViolations,
  editAnswer,
  flaggedFields,
  indexViolations,
  isRowDone,
  isSkippedField,
  lacksImprovement,
  matrixHeader,
  needsText,
  nextUnanswered,
  notApplicableRows,
  isNoUnitRow,
  NOT_APPLICABLE_ANSWER,
  savedSectionNa,
  sectionNaKey,
  tickedUnits,
  showsUnitColumn,
  splitAnswerKey,
  unitOnlyRows,
  type AnswerRow,
  type ChoiceField,
} from '../domain/answering'
import { changesByRow, changesBySectionNa, fieldLabelKey, saveCount } from '../domain/answerChanges'
import { errorText } from '../domain/errors'
import { cardNumber, cardTitle, isSubheading, numberColumnWidth, outline, outlineRows, pointNumbers, type SubheadingRow } from '../domain/outline'
import { dueLevel } from '../domain/home'
import { advanceMessageKey, formatSigner, myAnswerStep, myRevisableUnit, nameInBranch, signerLabeler, stepAfter, stepLabel } from '../domain/signoff'
import { useAnswerChanges, useAnswering } from '../hooks/useAnswering'
import { usePhone } from '../hooks/useMediaQuery'
import { holdReloadsWhile } from '../loadChunk'
import { AnswerChips, PHONE_LABEL, PHONE_UI, PhoneChapterHead, PhoneChip, PhoneChoice, PhoneFolded, PhoneOptions, PhoneRowChoice, PhoneStrip, phoneCard, SummaryTile } from './AnswerPhone'
import { PointText } from './PointText'
import { PHONE_CLAMP_2, PHONE_NUM, PHONE_SUB, PhoneList, PhonePicks, PhoneRow, PhoneSection } from './phone/kit'
import { CARD_HEADER_STYLE, CARD_STYLE, INK, PAGE_CHROME_Z, palette, TOP_BAR_HEIGHT, SHEET, subheadingNameStyle, subheadingStyle, textSize } from '../theme'

type Notify = ReturnType<typeof message.useMessage>[0]

/** Background of a row or 整體結論 the database reported as incomplete. */
const VIOLATION_STYLE = { background: INK.red.background } as const
/** Background of the rows the signed-in employee may answer, so they stand out among the read-only ones. */
const EDITABLE_STYLE = { background: SHEET.editableRow } as const
/** Rows of a card ticked 整組不適用 (Q157): greyed out, nothing to answer on them. */
const NOT_APPLICABLE_STYLE = { background: INK.grey.background, color: INK.grey.color } as const
/** The cells 「不適用」 leaves with nothing to choose (Q189): the same grey, on that row's 內控設計 and 滿意度 only. */
const SKIPPED_CELL_STYLE = { background: INK.grey.background } as const
/**
 * A row nobody answers (Q166, 無自評單位): every word pale grey and the cursor says no; the tick boxes give way to one
 * thin grey line across them (NO_UNIT_BAR).
 */
const NO_UNIT_STYLE = { color: SHEET.noUnitText, cursor: 'not-allowed' } as const
const NO_UNIT_BAR: CSSProperties = { display: 'block', height: 1.5, borderRadius: 1, background: SHEET.noUnitBar, marginInline: 6 }
/** The 不適用說明 box under a card's title (Q157), in the editable rows' purple. */
const SECTION_NA_STYLE: CSSProperties = {
  padding: '8px var(--csa-card-pad)',
  background: palette.selectedBg,
  borderBottom: `1px solid ${palette.border}`,
}
/** Header text keeps the line breaks the `headers` translations put between words. */
const HEADER_STYLE = { whiteSpace: 'pre-line' } as const
/** One tick-box column, narrow enough that a whole 控制活動類 row fits a laptop screen (the header carries the option). */
const OPTION_WIDTH = 52
/** 越南文、泰文的選項字比中文長（Không hài lòng、ไม่พึงพอใจ）：欄寬一點，字才不會在字中間斷開；整張表也跟著加寬，題目欄才不會只剩一條。 */
const OPTION_WIDTH_LONG: Partial<Record<Language, number>> = { vi: 64, th: 64 }
/** An answerable option cell under the mouse (#133, global.css's `.csa-choice`): a step darker than the row. */
const CHOICE_STYLE = { '--csa-choice-hover': palette.selectedBg } as CSSProperties
/** The same cell under 「不適用」: no darker under the mouse. */
const SKIPPED_CHOICE_STYLE: CSSProperties = { background: 'transparent', cursor: 'not-allowed' }
/**
 * The line in front of 自評單位, of each block of options and after the last one (#140), the only upright lines of the
 * matrix (方向 A, #131): the control point text and the three 答題 blocks set apart by a thin line in the inputs' edge
 * grey, a step darker than the lines between rows.
 */
const BLOCK_EDGE = { borderInlineStart: `1px solid ${palette.controlBorder}` } as const
/**
 * The matrix runs to its card's edges (方向 A, #131) with the card's padding inside its outer cells: before the # and
 * after the last column (改善措施, or 要素類's last 滿意度 option; endsCard). Set on those columns rather than through
 * csa-edge-table, which pads whatever cell comes first or last in a row: on a control point's later 自評單位 rows (no #,
 * it is merged) and on the option header row that would be the 自評單位 cell and the first option's header.
 */
const CARD_START = { paddingInlineStart: 'var(--csa-card-pad)' } as const
const CARD_END = { paddingInlineEnd: 'var(--csa-card-pad)' } as const
/** The line above the matrix (方向 A, #131): which 自評單位 this employee answers, in the editable rows' purple. */
const EDITING_NOTE_STYLE: CSSProperties = {
  padding: '8px 14px',
  background: palette.selectedBg,
  border: `1px solid ${SHEET.noteBorder}`,
  borderRadius: palette.radius,
  color: SHEET.noteText,
}
/** The same line when nothing here is this employee's to answer: plain white. */
const READ_ONLY_NOTE_STYLE: CSSProperties = { ...EDITING_NOTE_STYLE, background: palette.surface, borderColor: palette.border, color: palette.textSecondary }
/** The 不適用說明 box of a chapter on a phone: a card of its own in the same purple. */
const PHONE_NA_BOX: CSSProperties = {
  padding: 14,
  background: palette.selectedBg,
  border: `1px solid ${palette.selectedBorder}`,
  borderRadius: PHONE_UI.cardRadius,
}
/** A column of things with the same gap between them, as the phone's cards are stacked. */
const phoneStack = (gap: number): CSSProperties => ({ display: 'flex', flexDirection: 'column', gap })
/** Room above the list of what 送出 found missing on a phone: clear of the top bar and the strip under it. */
const PHONE_STICKY_ROOM = 190
/** A button of the phone's bar at the bottom: as tall as a fingertip. */
const PHONE_BAR_BUTTON: CSSProperties = { height: PHONE_UI.controlHeight, flex: 'none' }
/** What the phone's list for a signer or reader shows: 需注意, 全部 or 有修改 (mockup 08). */
type ReviewKind = 'attention' | 'all' | 'changed'
/** A box of words under an answer in that list: the 改善措施, the 下列事項. */
const REVIEW_BOX: CSSProperties = { padding: '8px 10px', borderRadius: 8, fontSize: textSize(11), lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }
/** How many rows still lacking their 改善措施 the phone's 作答摘要 names; the rest are counted. */
const SUMMARY_LACKING_SHOWN = 3
/** Room above 整體結論 when 到整體結論 brings it up on a wide screen. */
const CONCLUSIONS_MARGIN = 72
/** How long a row jumped to stays marked (#134): a purple frame and tint that fade out. */
const FLASH_MS = 2000

/**
 * 下一題未填's stop after the rows: the editable unit's 整體結論, while it has no 尚屬滿意／除下列事項外 chosen. Row keys are
 * control point ids (with a 自評單位), so they never equal it.
 */
const CONCLUSION_STOP = 'conclusion'

/** What a stop of 下一題未填 jumps to, if it is on screen (only one answer sheet is): a table row or the 整體結論. */
function stopElement(key: string, unit: string): HTMLElement | undefined {
  if (key === CONCLUSION_STOP) return [...document.querySelectorAll<HTMLElement>('[data-testid="conclusion"]')].find((el) => el.dataset.unit === unit)
  return [...document.querySelectorAll<HTMLElement>('[data-row-key]')].find((row) => row.dataset.rowKey === key)
}

/**
 * The first option of the row's first group with nothing ticked: focusing an option of an answered group would let the
 * arrow keys change that answer.
 */
function firstOpenOption(row: HTMLElement): HTMLInputElement | undefined {
  const options = [...row.querySelectorAll<HTMLInputElement>('input[type="radio"]:not(:disabled)')]
  return options.find((o) => !options.some((other) => other.name === o.name && other.checked))
}

/**
 * On a phone, brings the top of `target` to just under the strip that stays below the top bar: a card being answered is
 * taller than half the screen, so centring it would leave its question under the strip. Unless `always`, a target
 * already in the upper part of the screen stays where it is.
 */
function scrollUnderStrip(target: HTMLElement, smooth: boolean, always: boolean) {
  const strip = document.querySelector<HTMLElement>('[data-testid="answer-strip"]')
  const floor = (strip?.getBoundingClientRect().bottom ?? TOP_BAR_HEIGHT) + 12
  const top = target.getBoundingClientRect().top
  if (!always && top >= floor && top <= window.innerHeight * 0.45) return
  window.scrollTo({ top: window.scrollY + top - floor, behavior: smooth ? 'smooth' : 'auto' })
}

/**
 * Scrolls a row or the 整體結論 to the middle of the window (on a phone: to under its strip), clear of the bottom bar, and marks it for a moment.
 * 下一題未填 pressed from the keyboard also puts the keyboard on its first open option, so the arrow keys answer it right
 * away; after a click it does not, or Space and the arrow keys would tick options instead of scrolling the page.
 */
function jumpToStop(target: HTMLElement, { smooth, focus, phone }: { smooth: boolean; focus: boolean; phone: boolean }) {
  if (phone) scrollUnderStrip(target, smooth, false)
  else target.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  if (focus) firstOpenOption(target)?.focus({ preventScroll: true })
  if (!(target instanceof HTMLTableRowElement) && target.dataset.rowKey) {
    // A phone's block (one 自評單位's answers): the frame inside its edges, the card cuts off anything outside.
    const marked = { backgroundColor: palette.selectedBg, boxShadow: `inset 0 0 0 2px ${palette.primary}` }
    target.animate([marked, { ...marked, offset: 0.6 }, { boxShadow: 'inset 0 0 0 2px transparent' }], { duration: FLASH_MS })
    return
  }
  if (!(target instanceof HTMLTableRowElement)) {
    const frame = `2px solid ${palette.primary}`
    const marked = { backgroundColor: palette.selectedBg, outline: frame, outlineOffset: '6px' }
    target.animate([marked, { ...marked, offset: 0.6 }, { outline: '2px solid transparent', outlineOffset: '6px' }], { duration: FLASH_MS })
    return
  }
  const row = target
  // The cells paint over the row (the option cells and the fixed # are positioned), so each cell draws its part of the
  // frame and fades from the tint back to its own colour.
  const cells = [...row.children]
  cells.forEach((cell, i) => {
    const offsets = ['0 2px', '0 -2px', ...(i === 0 ? ['2px 0'] : []), ...(i === cells.length - 1 ? ['-2px 0'] : [])]
    const edges = (color: string) => offsets.map((offset) => `inset ${offset} ${color}`).join(', ')
    const marked = { backgroundColor: palette.selectedBg, boxShadow: edges(palette.primary) }
    cell.animate([marked, { ...marked, offset: 0.6 }, { boxShadow: edges('transparent') }], { duration: FLASH_MS })
  })
}

/** What a refused 核准 reported (Q155): the 主管's unit's control points to fix; `round` tells one refusal from the next. */
export interface ApproveViolations {
  violations: Violation[]
  round: number
}

/**
 * The answers of one 自評表 (#5), laid out like the paper (#46): the options are column headers, every 自評單位 of a
 * control point answers on its own row, and the control point's number and text are merged over its rows. The
 * 自評單位 whose 自行檢查人員 關卡 is the signed-in employee's turn (`my_current_steps`) gets inputs, everything else is
 * read-only; someone at two units' 關卡 at once answers them one after the other (myAnswerStep, Q116). A 部門主管 whose
 * turn it is may change their unit's answers, not its 整體結論, and 暫存 them before signing (myRevisableUnit, Q155);
 * their 暫存 sits on the 核准／退回 panel (`saveRef`), which stays shut while `onUnsavedChange` says some are not saved,
 * and the page hands back what a refused 核准 listed (`approveViolations`). Rows changed after the unit's 送出 say so
 * and show their 答案修改紀錄. Messages go through the page's `notify`, because a successful 送出 re-mounts this
 * component on the next 關卡.
 */
export function AnswerSheet({
  assessment: a,
  notify,
  onUnsavedChange,
  approveViolations,
  saveRef,
  onlyMine,
  onOnlyMineChange: setOnlyMine,
  review = false,
}: {
  assessment: AssessmentView
  notify: Notify
  /** 只看我的題目 (#134), kept by the page: on a phone its button is on the top bar. Off on every visit. */
  onlyMine: boolean
  onOnlyMineChange: (onlyMine: boolean) => void
  onUnsavedChange?: (unsaved: boolean) => void
  approveViolations?: ApproveViolations | null
  /** Set to this sheet's 暫存, for the 核准／退回 panel of a 部門主管 who may change answers (Q155). */
  saveRef?: RefObject<(() => Promise<boolean>) | null>
  /**
   * On a phone, for someone who is not answering here (a signer, a reader, a closed 自評表): the answers as a list to
   * read through, filtered by 需注意／全部／有修改 (mockup 08), instead of a card per control point.
   */
  review?: boolean
}) {
  const { t, i18n } = useTranslation('answering')
  const { t: tc } = useTranslation()
  // 自評單位 names in the page's language; the sheet itself keys answers by the 中文 name.
  const tContent = useContentText()
  const language = i18n.resolvedLanguage ?? i18n.language
  const { save, submit } = useAnswering(a.id)
  // A phone gets a block per control point with its options as buttons instead of the paper's matrix, which is
  // wider than the screen there: every answer would need a sideways scroll.
  const phone = usePhone()
  const answerStep = myAnswerStep(a)
  const editableUnit = answerStep?.editable_unit_name ?? null
  const revisableUnit = myRevisableUnit(a)
  const changes = useAnswerChanges(a.id)
  const rowChanges = useMemo(() => changesByRow(changes.data ?? []), [changes.data])
  const sectionNaChanges = useMemo(() => changesBySectionNa(changes.data ?? []), [changes.data])
  const isControlActivity = a.template_layout === 'control_activity'
  // The unit whose answers, and 整組不適用 (Q157), this employee may change now: the one they answer, or a 主管's (Q155).
  const writableUnit = editableUnit ?? revisableUnit

  const sections = useMemo(() => a.assessment_section.map((s) => ({ ...s, rows: answerRows(s.assessment_control_point) })), [a.assessment_section])
  // 只看我的題目 (#134): hiding rows changes nothing else: 已答, 下一題未填 and 送出 go over the same rows either way.
  const shownSections = useMemo(
    () =>
      sections.map((s) => {
        if (!onlyMine || !editableUnit) return { ...s, total: s.rows.length, otherUnits: 0, folded: false }
        const { rows, otherUnits } = unitOnlyRows(s.assessment_control_point, editableUnit)
        return { ...s, rows, total: s.rows.length, otherUnits, folded: rows.length === 0 }
      }),
    [sections, onlyMine, editableUnit],
  )
  // 章節分層 (Q125): a card per 第一層, its 第二／三層 as 分段列 among the rows, the control points numbered over the card.
  const cards = useMemo(
    () =>
      outline(shownSections).map((card) => {
        const parts = card.parts.map((p) => p.section)
        const total = parts.reduce((n, s) => n + s.total, 0)
        return {
          key: parts[0]!.id,
          title: cardTitle(card),
          name: parts[0]!.name,
          label: cardNumber(card),
          numbers: pointNumbers(card, (s) => s.assessment_control_point),
          headingCodes: parts.map((s) => s.code),
          rows: outlineRows(card, (s) => s.rows, { hideEmpty: onlyMine && !!editableUnit }),
          total,
          otherUnits: parts.reduce((n, s) => n + s.otherUnits, 0),
          folded: parts.every((s) => s.folded),
        }
      }),
    [shownSections, onlyMine, editableUnit],
  )
  // 送出's violations name a control point by the card and the number the page shows; a 原檔題號 says it all.
  const pointLabels = useMemo(
    () => new Map(cards.flatMap((card) => [...card.numbers].map(([id, number]) => [id, { section: card.label, number }] as const))),
    [cards],
  )
  const codedPoints = useMemo(
    () => new Set(a.assessment_section.flatMap((s) => s.assessment_control_point.filter((p) => p.code).map((p) => p.id))),
    [a.assessment_section],
  )
  // 反向題 (Q148): their 送出 messages name 「是」 where the others name 「否」.
  const reversePoints = useMemo(
    () => new Set(a.assessment_section.flatMap((s) => s.assessment_control_point.filter((p) => p.is_reverse).map((p) => p.id))),
    [a.assessment_section],
  )
  // What the database has now. The editable unit's inputs start from it once; the other units' rows keep showing it,
  // because other 分流 move on while this one is answered (Q116) and their answers appear once visible.
  const savedAnswers = useMemo<Record<string, Answer>>(
    () =>
      Object.fromEntries(
        sections.flatMap((s) =>
          s.rows.flatMap((r) => {
            const saved = r.point.assessment_control_point_unit.find((u) => u.assessing_unit_name === r.unit)?.assessment_answer
            return r.unit ? [[r.key, saved ?? EMPTY_ANSWER]] : []
          }),
        ),
      ),
    [sections],
  )
  const savedConclusions = useMemo<Record<string, Conclusion>>(
    () => Object.fromEntries(a.assessment_conclusion.map((c) => [c.assessing_unit_name, { conclusion: c.conclusion, exceptions: c.exceptions }])),
    [a.assessment_conclusion],
  )
  const [answers, setAnswers] = useState(savedAnswers)
  const [conclusions, setConclusions] = useState(savedConclusions)
  // Rows edited since the last 暫存: only these are sent, so another tab's newer answers are not overwritten.
  const [editedRows, setEditedRows] = useState<ReadonlySet<string>>(new Set())
  const [conclusionEdited, setConclusionEdited] = useState(false)
  // 整組不適用 (Q157), by sectionNaKey (card × 自評單位): the writable unit's start from what is saved and change on
  // screen; the other units' keep showing what is saved, as their answers do.
  const cardRows = useMemo(() => cardUnitRows(a.assessment_section), [a.assessment_section])
  const savedNa = useMemo(() => savedSectionNa(a), [a])
  const [sectionNa, setSectionNa] = useState(savedNa)
  const [editedNa, setEditedNa] = useState<ReadonlySet<string>>(new Set())
  const naOf = useCallback(
    (key: string): SectionNa | undefined => (splitAnswerKey(key).assessing_unit_name === writableUnit ? sectionNa : savedNa)[key],
    [sectionNa, savedNa, writableUnit],
  )
  const shownNa = useMemo(
    () => Object.fromEntries([...cardRows.keys()].flatMap((key) => (naOf(key) ? [[key, naOf(key)!]] : []))),
    [cardRows, naOf],
  )
  // The rows a ticked 整組不適用 covers: nothing to answer on them, and they count as answered.
  const naRows = useMemo(() => notApplicableRows(cardRows, shownNa), [cardRows, shownNa])
  const [violations, setViolations] = useState<Violation[]>([])
  const [submitRound, setSubmitRound] = useState(0)
  // Which action reported the violations on screen: a 送出 (自行檢查人員) or a refused 核准 (部門主管, Q155).
  const [violationsFrom, setViolationsFrom] = useState<'submit' | 'approve'>('submit')
  const violationsRef = useRef<HTMLDivElement>(null)
  const conclusionsRef = useRef<HTMLDivElement>(null)

  // The latest state for 暫存, which can run right after a text box commits on blur in the same click.
  const latest = useRef({ answers, conclusions, editedRows, conclusionEdited, sectionNa, editedNa })
  latest.current = { answers, conclusions, editedRows, conclusionEdited, sectionNa, editedNa }

  // Q135 (3): a failed 匯出 import must not reload away answers not yet 暫存.
  const unsaved = editedRows.size > 0 || conclusionEdited || editedNa.size > 0
  useEffect(() => {
    holdReloadsWhile(unsaved)
    return () => holdReloadsWhile(false)
  }, [unsaved])
  useEffect(() => {
    onUnsavedChange?.(unsaved)
  }, [unsaved, onUnsavedChange])
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange])
  // A refused 核准 lists its unit's rows here, the way a refused 送出 does; one from before this sheet was mounted (the
  // 關卡 has moved on since) is not shown again.
  const shownApproveRound = useRef(approveViolations?.round ?? 0)
  useEffect(() => {
    if (!approveViolations || approveViolations.round <= shownApproveRound.current) return
    shownApproveRound.current = approveViolations.round
    setViolations(approveViolations.violations)
    setViolationsFrom('approve')
    setSubmitRound((n) => n + 1)
  }, [approveViolations])

  // Only the editable unit's rows can be edited, and the database reports violations of that unit only,
  // so the control point a row key names is the one whose violations an edit clears.
  const markRow = useCallback((key: string) => {
    setEditedRows((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    setViolations((prev) => clearViolations(prev, { controlPointId: splitAnswerKey(key).control_point_id }))
  }, [])
  const setAnswer = useCallback(
    (key: string, patch: Partial<Answer>) => {
      setAnswers((prev) => ({ ...prev, [key]: editAnswer(prev[key], patch) }))
      markRow(key)
    },
    [markRow],
  )
  const markConclusion = useCallback((unit: string) => {
    setConclusionEdited(true)
    setViolations((prev) => clearViolations(prev, { assessingUnitName: unit }))
  }, [])
  const setConclusion = useCallback(
    (unit: string, patch: Partial<Conclusion>) => {
      setConclusions((prev) => ({ ...prev, [unit]: { conclusion: null, exceptions: null, ...prev[unit], ...patch } }))
      markConclusion(unit)
    },
    [markConclusion],
  )
  const commitImprovement = useCallback((key: string, text: string) => setAnswer(key, { improvement: text }), [setAnswer])
  const commitExceptions = useCallback((unit: string, text: string) => setConclusion(unit, { exceptions: text }), [setConclusion])
  const markNa = useCallback((key: string) => {
    setEditedNa((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    setViolations((prev) => clearViolations(prev, { sectionNaKey: key }))
  }, [])
  const setNa = useCallback(
    (key: string, patch: Partial<SectionNa>) => {
      setSectionNa((prev) => ({ ...prev, [key]: { ...(prev[key] ?? EMPTY_SECTION_NA), ...patch } }))
      markNa(key)
    },
    [markNa],
  )
  const commitNaNote = useCallback((key: string, text: string) => setNa(key, { note: text }), [setNa])

  useEffect(() => {
    if (submitRound > 0) violationsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [submitRound])

  // 已答 a／b 題 (#134) counts the editable unit's rows, with the answers on screen (unsaved ones too), as 首頁 does;
  // 下一題未填 also stops at its 整體結論 until 尚屬滿意 or 除下列事項外 is chosen, and only then is everything ✓.
  const myRows = useMemo(
    () => (editableUnit ? sections.flatMap((s) => s.rows.filter((r) => r.unit === editableUnit).map((r) => ({ key: r.key, isReverse: r.point.is_reverse }))) : []),
    [sections, editableUnit],
  )
  const myRowKeys = useMemo(() => myRows.map((r) => r.key), [myRows])
  const progress = useMemo(() => answerProgress(a.template_layout, myRowKeys, answers, naRows), [a.template_layout, myRowKeys, answers, naRows])
  const allAnswered = progress.unanswered.length === 0
  const conclusionOpen = !!editableUnit && !conclusions[editableUnit]?.conclusion
  const allDone = allAnswered && !conclusionOpen
  const stops = useMemo(() => [...myRowKeys, CONCLUSION_STOP], [myRowKeys])
  const openStops = useMemo(() => [...progress.unanswered, ...(conclusionOpen ? [CONCLUSION_STOP] : [])], [progress, conclusionOpen])
  // The stop 下一題未填 last went to; the next press goes on from there.
  const cursor = useRef<string | null>(null)
  // On a phone the card last touched stays open and the other answered ones fold to a line (see `rowOpen`).
  const [active, setActive] = useState<string | null>(null)
  // The phone's list for a signer or reader (`review`): which questions it lists (null: 需注意 if there are any, else
  // 全部), and the ones whose whole text is shown.
  const [reviewPick, setReviewPick] = useState<ReviewKind | null>(null)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const activeRef = useRef<string | null>(null)
  // Where the card being touched was on screen before the others folded: the page is moved back so it stays under the
  // finger (the browser's own scroll anchoring is off for the cards, global.css; Safari has none).
  const heldCard = useRef<{ el: HTMLElement; top: number } | null>(null)
  const activate = useCallback(
    (key: string) => {
      if (!phone || activeRef.current === key) return
      const el = editableUnit || revisableUnit ? stopElement(key, '') : undefined
      heldCard.current = el ? { el, top: el.getBoundingClientRect().top } : null
      activeRef.current = key
      setActive(key)
    },
    [phone, editableUnit, revisableUnit],
  )
  useLayoutEffect(() => {
    const held = heldCard.current
    heldCard.current = null
    if (!held?.el.isConnected) return
    const moved = held.el.getBoundingClientRect().top - held.top
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' })
  }, [active])
  const pickAnswer = useCallback(
    (key: string, patch: Partial<Answer>) => {
      activate(key)
      setAnswer(key, patch)
    },
    [activate, setAnswer],
  )
  const touchRow = useCallback(
    (key: string) => {
      activate(key)
      markRow(key)
    },
    [activate, markRow],
  )
  /**
   * Goes to a stop. `fold` (from a tap, never from an effect) first makes it the card being answered on a phone, so the
   * one answered before it folds before the page scrolls rather than under it.
   */
  const jumpTo = useCallback(
    (key: string, options: { smooth: boolean; focus: boolean; fold?: boolean }) => {
      if (phone && options.fold && key !== CONCLUSION_STOP && activeRef.current !== key) {
        heldCard.current = null
        activeRef.current = key
        flushSync(() => setActive(key))
      }
      const target = editableUnit ? stopElement(key, editableUnit) : undefined
      if (!target) return
      cursor.current = key
      jumpToStop(target, { smooth: options.smooth, focus: options.focus, phone })
    },
    [editableUnit, phone],
  )
  // A click reports how many times the mouse was pressed; Enter or Space on the button reports 0.
  const onNext = (e: MouseEvent) => {
    const key = nextUnanswered(stops, openStops, cursor.current)
    if (key) jumpTo(key, { smooth: true, focus: e.detail === 0, fold: true })
    else if (phone && conclusionsRef.current) scrollUnderStrip(conclusionsRef.current, true, true)
    else conclusionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  // Opening the sheet lands on its first open stop, or at the top when everything is answered. Once per mount: a 送出
  // that moves on to the employee's next 關卡 re-mounts the sheet.
  const jumpedOnOpen = useRef(false)
  useEffect(() => {
    if (jumpedOnOpen.current || !editableUnit) return
    jumpedOnOpen.current = true
    const first = openStops[0]
    if (first) jumpTo(first, { smooth: false, focus: false })
    else window.scrollTo({ top: 0 })
  }, [editableUnit, openStops, jumpTo])

  const unanswered = useMemo(() => new Set(progress.unanswered), [progress])
  const summary = useMemo(() => answerSummary(myRows, answers, naRows), [myRows, answers, naRows])
  const lacking = useMemo(() => new Set(summary.lacking), [summary])
  // The chapter on screen, for the phone's strip: the last one whose top has passed under the strip.
  const stripRef = useRef<HTMLDivElement>(null)
  const [currentChapter, setCurrentChapter] = useState<string | null>(null)
  const hasStrip = phone && !!editableUnit
  const readChapter = useRef<() => void>(() => {})
  useEffect(() => {
    if (!hasStrip) return
    let frame = 0
    const read = () => {
      frame = 0
      const line = (stripRef.current?.getBoundingClientRect().bottom ?? 0) + 48
      let found: string | null = null
      for (const el of document.querySelectorAll<HTMLElement>('[data-chapter]')) {
        if (found === null || el.getBoundingClientRect().top <= line) found = el.dataset.chapter!
      }
      setCurrentChapter(found)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    readChapter.current = read
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      readChapter.current = () => {}
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [hasStrip])
  // 只看我的題目 and 整組不適用 shorten the page without scrolling it: another chapter may be on screen now.
  useEffect(() => readChapter.current(), [onlyMine, sectionNa])
  // Its button is kept in view among the others, which scroll sideways.
  useEffect(() => {
    const row = stripRef.current?.querySelector<HTMLElement>('nav')
    const chip = row && [...row.querySelectorAll<HTMLElement>('[data-chip]')].find((el) => el.dataset.chip === currentChapter)
    if (row && chip) row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' })
  }, [currentChapter, conclusionOpen, progress.answered])
  const pickChapter = useCallback((key: string) => {
    const chapter = [...document.querySelectorAll<HTMLElement>('[data-chapter]')].find((el) => el.dataset.chapter === key)
    if (chapter) scrollUnderStrip(chapter, true, true)
  }, [])
  // How long until the 截止日, as 首頁 says it: red once past, orange within a week.
  const dueInDays = dayjs(a.annual_cycle.due_date).startOf('day').diff(dayjs().startOf('day'), 'day')
  const due = Number.isNaN(dueInDays)
    ? null
    : {
        text: dueInDays < 0 ? t('phone.overdue', { count: -dueInDays }) : dueInDays === 0 ? t('phone.dueToday') : t('phone.dueIn', { count: dueInDays }),
        tone: ({ overdue: 'red', soon: 'orange', none: 'grey' } as const)[dueLevel(dueInDays) ?? 'none'],
      }

  // When this visit last 暫存 something, for the phone's bar.
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  /** 暫存 what changed; afterwards a row stays marked only if it was edited again while saving. */
  const persist = async () => {
    const sent = latest.current
    const payload = buildPayload(
      sent.answers,
      sent.editedRows,
      editableUnit ? { unit: editableUnit, value: sent.conclusions[editableUnit], edited: sent.conclusionEdited } : null,
      { state: sent.sectionNa, edited: sent.editedNa },
    )
    if (payload.answers.length === 0 && payload.conclusions.length === 0 && payload.sectionNa.length === 0) return
    await save.mutateAsync(payload)
    setSavedAt(new Date())
    const now = latest.current
    setEditedRows((prev) => new Set([...prev].filter((key) => now.answers[key] !== sent.answers[key])))
    setEditedNa((prev) => new Set([...prev].filter((key) => now.sectionNa[key] !== sent.sectionNa[key])))
    if (editableUnit && now.conclusions[editableUnit] === sent.conclusions[editableUnit]) setConclusionEdited(false)
  }

  const writeFailure = (error: unknown) =>
    error instanceof WriteError && error.reason !== 'other' ? t(`errors.${error.reason}`) : errorText(error)

  /** 暫存 with its message; true when it saved. */
  const onSave = async () => {
    try {
      await persist()
      void notify.success(t('saved'))
      return true
    } catch (error) {
      void notify.error(writeFailure(error))
      return false
    }
  }
  useEffect(() => {
    if (!saveRef) return
    saveRef.current = revisableUnit ? onSave : null
  })

  const onSubmit = async () => {
    try {
      if (!answerStep) return
      await persist()
      const result = await submit.mutateAsync(answerStep.position)
      if (result.ok) {
        void notify.success(t(advanceMessageKey('submitted', a, result.current_step_position), { position: result.current_step_position }))
      } else if (result.error === 'incomplete') {
        setViolations(result.violations)
        setViolationsFrom('submit')
        setSubmitRound((n) => n + 1)
      } else {
        void notify.error(t(`errors.${result.error}`))
      }
    } catch (error) {
      void notify.error(writeFailure(error))
    }
  }

  const index = indexViolations(violations)
  const ruleText = useCallback(
    (rule: ViolationRule, isReverse = false) => {
      if (rule === 'reason_required') return t(`rules.${isControlActivity ? 'reason_required' : 'reason_required_remark'}`)
      if (rule !== 'improvement_required') return t(`rules.${rule}`)
      // 要素類 calls the free-text column 補充說明, not 改善措施; a 反向題 asks for it on 「是」 (Q148).
      return t(`rules.${isControlActivity ? 'improvement_required' : 'remark_required'}${isReverse ? '_reverse' : ''}`)
    },
    [t, isControlActivity],
  )
  const violationPointText = (v: Extract<Violation, { kind: 'control_point' }>) => {
    const label = pointLabels.get(v.control_point_id)
    const rule = ruleText(v.rule, reversePoints.has(v.control_point_id))
    if (label && codedPoints.has(v.control_point_id)) return t('violationPointCode', { position: label.number, rule })
    return t('violationPoint', { section: label?.section ?? v.section_position, position: label?.number ?? v.position, rule })
  }
  const cardLabels = useMemo(() => new Map(cards.map((card) => [card.key, card.label] as const)), [cards])
  const violationSectionText = (v: Extract<Violation, { kind: 'section' }>) =>
    t('violationSection', { section: cardLabels.get(v.section_id) ?? v.section_position, unit: tContent(v.assessing_unit_name), rule: ruleText(v.rule) })
  const isNotApplicable = (r: AnswerRow) => naRows.has(r.key)
  const isEditable = (r: AnswerRow) => !!r.unit && (r.unit === editableUnit || r.unit === revisableUnit) && !isNotApplicable(r)
  const answerOf = (r: AnswerRow) => (isNotApplicable(r) ? NOT_APPLICABLE_ANSWER : (isEditable(r) ? answers : savedAnswers)[r.key])
  const brokenRules = (r: AnswerRow) => (isEditable(r) ? index.points.get(r.point.id) : undefined)
  const rowStyle = (r: AnswerRow): CSSProperties | undefined =>
    isNoUnitRow(r)
      ? NO_UNIT_STYLE
      : brokenRules(r)
        ? VIOLATION_STYLE
        : isNotApplicable(r)
          ? NOT_APPLICABLE_STYLE
          : isEditable(r)
            ? EDITABLE_STYLE
            : undefined
  const fields = useMemo(() => choiceFields(a.template_layout), [a.template_layout])
  /**
   * How many option columns a 無自評單位 row's grey line spans from this one (Q166), 0 where it is covered: on 控制活動類
   * one line over every option; on 要素類, where 補充說明 sits inside 評估結果, one per group (無自評單位 is not offered
   * there, so only old or hand-made data gets this far).
   */
  const noUnitSpan = (f: ChoiceField, i: number) =>
    i !== 0 ? 0 : isControlActivity ? (f === fields[0] ? fields.reduce((n, g) => n + g.options.length, 0) : 0) : f.options.length
  const withUnitColumn = showsUnitColumn(a.template_layout, a)

  /**
   * 「本單位整組不適用」 on a card's title (Q157): for the writable unit, on a card with rows of it. Ticking it drops what
   * a refused 送出 said about the rows it now covers: they need no answer any more.
   */
  const naControl = (cardKey: string) => {
    const key = writableUnit ? sectionNaKey(cardKey, writableUnit) : null
    const rows = key ? cardRows.get(key) : undefined
    if (!key || !rows) return null
    return {
      checked: !!sectionNa[key]?.not_applicable,
      set: (checked: boolean) => {
        setNa(key, { not_applicable: checked })
        if (checked) {
          setViolations((prev) => rows.reduce((list, row) => clearViolations(list, { controlPointId: splitAnswerKey(row).control_point_id }), prev))
        }
      },
    }
  }
  const naToggle = (cardKey: string) => {
    const na = naControl(cardKey)
    return (
      na && (
        <Checkbox checked={na.checked} onChange={(e) => na.set(e.target.checked)} data-testid="section-na-toggle">
          {t('sectionNa.toggle')}
        </Checkbox>
      )
    )
  }
  /**
   * The 答案修改紀錄 of a card's 整組不適用 for each unit not ticked now (Q157), on the card's title: a ticked one shows
   * them in its box, and an unticked one would otherwise hide that it was ever ticked.
   */
  const naChangesWhenUnticked = (cardKey: string) =>
    assessingUnits(a).flatMap((unit) => {
      const key = sectionNaKey(cardKey, unit)
      // Only the units with something to list: the phone draws a line of its own for these, and must not draw an empty one.
      return naOf(key)?.not_applicable || !sectionNaChanges.get(key)?.length
        ? []
        : [<ChangesTag key={unit} changes={sectionNaChanges.get(key)} fields={fields} isControlActivity={isControlActivity} />]
    })
  /**
   * Under a card's title, one box per 自評單位 that ticked 整組不適用 (Q157): the writable unit types its 不適用說明 there,
   * the others' show as text. Each has its 答案修改紀錄 and, after a refused 送出／核准, what is missing.
   */
  const naNotes = (card: { key: string; label: string }) =>
    tickedUnits(card.key, assessingUnits(a), cardRows, naOf).map(({ unit, key, na }) => {
      const writable = unit === writableUnit
      const broken = writable ? index.sections.get(key) : undefined
      return (
        <Flex
          key={unit}
          vertical
          gap={4}
          style={{ ...(phone ? PHONE_NA_BOX : SECTION_NA_STYLE), ...(broken ? VIOLATION_STYLE : {}) }}
          data-testid="section-na"
          data-unit={unit}
          data-violation={broken ? 'true' : 'false'}
        >
          {writable ? (
            <>
              <Typography.Text style={{ fontWeight: 500 }}>
                {withUnitColumn ? t('sectionNa.noteLabelUnit', { unit: tContent(unit) }) : t('sectionNa.noteLabel')}
              </Typography.Text>
              <CommitTextArea
                id={key}
                value={na.note}
                minRows={2}
                placeholder={t('sectionNa.notePlaceholder')}
                label={t('sectionNa.noteAria', { section: card.label, unit: tContent(unit) })}
                onTouch={markNa}
                onCommit={commitNaNote}
                testId="section-na-note"
              />
              <Typography.Text type="secondary">{t(phone ? 'phone.naHint' : 'sectionNa.hint', { count: cardRows.get(key)!.length })}</Typography.Text>
            </>
          ) : (
            <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
              {t('sectionNa.readOnly', { unit: tContent(unit) })}
              {na.note ? t('sectionNa.readOnlyNote', { note: na.note }) : ''}
            </Typography.Text>
          )}
          <ChangesTag changes={sectionNaChanges.get(key)} fields={fields} isControlActivity={isControlActivity} />
          {broken?.map((rule) => (
            <Typography.Text key={rule} type="danger" data-testid="section-na-violation">
              {ruleText(rule)}
            </Typography.Text>
          ))}
        </Flex>
      )
    })

  const columnsFor = (card: { label: string; numbers: ReadonlyMap<string, string>; headingCodes: (string | null)[] }): ColumnsType<AnswerRow> => {
    const numberOf = (r: AnswerRow) => card.numbers.get(r.point.id)
    /** The merged cells of a control point: the first of its rows spans the others, which render nothing. */
    // 無自評單位 stands alone on its control point (Q166), so its row owns the merged cells and greys them too.
    const merged = { onCell: (r: AnswerRow) => ({ rowSpan: r.span, style: isNoUnitRow(r) ? NO_UNIT_STYLE : undefined }) }
    const unitCell = { onCell: (r: AnswerRow) => ({ style: rowStyle(r) }) }
    /**
     * A column with BLOCK_EDGE on its left (#140): its header, and its cells unless it is a group (a group has no cells
     * of its own; its first option draws the line below it).
     */
    const edgeBefore = <C extends ColumnType<AnswerRow>>(column: C): C => withCellStyle(column, BLOCK_EDGE)
    const freeText: ColumnType<AnswerRow> = {
      title: isControlActivity ? t('improvement') : t('remark'),
      key: 'improvement',
      width: isControlActivity ? 220 : 200,
      ...unitCell,
      render: (_, r) => (
        <Flex vertical gap={4}>
          {isEditable(r) ? (
            <CommitTextArea
              id={r.key}
              value={answerOf(r)?.improvement ?? null}
              minRows={1}
              placeholder={answerOf(r)?.execution === 'not_applicable' ? t('reasonPlaceholder') : undefined}
              label={t(r.unit ? 'freeTextLabel' : 'freeTextLabelNoUnit', {
                section: card.label,
                number: numberOf(r),
                unit: r.unit && tContent(r.unit),
                field: isControlActivity ? t('improvement') : t('remark'),
              })}
              onTouch={markRow}
              onCommit={commitImprovement}
              testId="answer-improvement"
            />
          ) : isNoUnitRow(r) ? (
            <span data-testid="answer-no-unit">{t('noUnit.remark')}</span>
          ) : isNotApplicable(r) ? (
            <Typography.Text type="secondary" data-testid="answer-not-applicable">
              {t('sectionNa.rowText')}
            </Typography.Text>
          ) : (
            <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>{answerOf(r)?.improvement}</Typography.Text>
          )}
          <ChangesTag changes={rowChanges.get(r.key)} fields={fields} isControlActivity={isControlActivity} />
          {brokenRules(r)?.map((rule) => (
            <Typography.Text key={rule} type="danger" data-testid="answer-violation">
              {ruleText(rule, r.point.is_reverse)}
            </Typography.Text>
          ))}
        </Flex>
      ),
    }
    const choiceGroup = (f: ChoiceField): ColumnType<AnswerRow> & { children: ColumnsType<AnswerRow> } => {
      // 要素類 paper titles its 是／否／不適用 group 評估結果 and puts 補充說明 under it.
      const title = !isControlActivity && f.field === 'execution' ? t('assessmentResult') : t(f.title)
      return edgeBefore({
        title: matrixHeader(t, language, `groups.${f.field}`, title),
        onHeaderCell: () => ({ style: { ...HEADER_STYLE, fontSize: textSize(12) } }),
        key: f.field,
        children: [
          ...f.options.map((option, i): ColumnType<AnswerRow> => {
            const column: ColumnType<AnswerRow> = {
              title: matrixHeader(t, language, `options.${option}`, t(`${f.group}.${option}`)),
              key: `${f.field}:${option}`,
              width: OPTION_WIDTH_LONG[language as Language] ?? OPTION_WIDTH,
              align: 'center',
              // The paper prints these headers small and wrapped (有內控／規範); keep the column narrow the same way.
              onHeaderCell: () => ({ style: { ...HEADER_STYLE, fontSize: textSize(11), fontWeight: 500, lineHeight: 1.3, paddingInline: 4 } }),
              // On the row being answered, the option's label fills the cell (#133).
              // Under 「不適用」 the cell is grey and its option cannot be chosen (Q189).
              onCell: (r) => {
                const cell = unitCell.onCell(r)
                if (isNoUnitRow(r)) return { ...cell, colSpan: noUnitSpan(f, i) }
                return { ...cell, className: 'csa-choice-cell', style: isSkippedField(answerOf(r), f.field) ? { ...cell.style, ...SKIPPED_CELL_STYLE } : cell.style }
              },
              // A card ticked 整組不適用 (Q157) leaves 內控設計 and 滿意度 empty: a dash, not a choice.
              render: (_, r) =>
                isNoUnitRow(r) ? (
                  <span style={NO_UNIT_BAR} aria-label={t('noUnit.choices')} data-testid="answer-no-unit-bar" />
                ) : isNotApplicable(r) && f.field !== 'execution' ? (
                  <span aria-label={t('sectionNa.noChoice', { field: title })}>—</span>
                ) : (
                <ChoiceRadio
                  rowKey={r.key}
                  field={f.field}
                  option={option}
                  checked={answerOf(r)?.[f.field] === option}
                  editable={isEditable(r)}
                  skipped={isSkippedField(answerOf(r), f.field)}
                  label={t(r.unit ? 'optionLabel' : 'optionLabelNoUnit', {
                    section: card.label,
                    number: numberOf(r),
                    unit: r.unit && tContent(r.unit),
                    field: title,
                    option: t(`${f.group}.${option}`),
                  })}
                  onChange={setAnswer}
                />
                ),
            }
            return i === 0 ? edgeBefore(column) : column
          }),
          ...(!isControlActivity && f.field === 'execution' ? [freeText] : []),
        ],
      })
    }
    return endsCard([
      // 48: the card's 16px padding in front of it still leaves room for a two-digit number; wider for a long 題號.
      {
        title: '#',
        key: 'number',
        width: numberColumnWidth([...card.numbers.values(), ...card.headingCodes], 48),
        align: 'right',
        fixed: 'left',
        onHeaderCell: () => ({ style: CARD_START }),
        onCell: (r) => ({ rowSpan: r.span, style: isNoUnitRow(r) ? { ...CARD_START, ...NO_UNIT_STYLE } : CARD_START }),
        render: (_, r) => numberOf(r),
      },
      {
        title: tc('assessments.controlPoint'),
        key: 'text',
        ...merged,
        // 「反向題」 after the text (Q148), as in 範本管理; nothing else on the row changes.
        render: (_, r) => <PointText text={r.point.text} isReverse={r.point.is_reverse} />,
      },
      // A line before 自評單位 too, so a long control point's text does not run into the unit name (2026-11-11).
      ...(withUnitColumn
        ? [
            edgeBefore({
              title: tc('assessments.assessingUnit'),
              key: 'unit',
              width: 88,
              // 「無自評單位」 is one character longer than the usual unit name: kept on one line, as the mockup shows it, in
              // a little less side padding (Q166).
              onCell: (r: AnswerRow) => ({ style: isNoUnitRow(r) ? { ...rowStyle(r), paddingInline: 4 } : rowStyle(r) }),
              render: (_: unknown, r: AnswerRow) => (isNoUnitRow(r) ? <span style={{ whiteSpace: 'nowrap' }}>{tContent(r.unit!)}</span> : r.unit ? tContent(r.unit) : '—'),
            }),
          ]
        : []),
      ...fields.map(choiceGroup),
      // 改善措施 closes the last block; 要素類's 補充說明 sits inside 評估結果, so its matrix ends at the card's edge.
      ...(isControlActivity ? [edgeBefore(freeText)] : []),
    ])
  }

  /** How many rows 只看我的題目 hides in a card; nothing when it hides none or the whole card is folded. */
  const hiddenRows = (section: { otherUnits: number; folded: boolean }) =>
    section.otherUnits > 0 &&
    !section.folded && (
      <Typography.Text type="secondary" data-testid="hidden-rows">
        {t('hiddenRows', { count: section.otherUnits })}
      </Typography.Text>
    )
  /** Beside a card's title: how many rows 只看我的題目 hides, the 整組不適用 tick and its 答案修改紀錄. Nothing when it has none. */
  const cardExtras = (section: { key: string; otherUnits: number; folded: boolean }) => {
    const hidden = hiddenRows(section)
    const changed = naChangesWhenUnticked(section.key)
    const toggle = naToggle(section.key)
    if (!hidden && changed.length === 0 && !toggle) return null
    return (
      <Flex gap={16} align="center">
        {hidden}
        {changed}
        {toggle}
      </Flex>
    )
  }
  /** A group's name on a phone: short, the full one is in each option's aria-label. */
  const phoneFieldName = (f: ChoiceField) => t(`phone.${!isControlActivity && f.field === 'execution' ? 'assessmentResult' : f.field}`)
  const fieldTitle = (f: ChoiceField) => (!isControlActivity && f.field === 'execution' ? t('assessmentResult') : t(f.title))
  const freeTextName = isControlActivity ? t('improvement') : t('remark')
  const optionText = (f: ChoiceField, option: string) => t(`${f.group}.${option}`)
  /** A control point as the phone names it: 「第 7 章・第 1 題」, or by its 原檔題號, which says it all. */
  const pointName = (pointId: string) => {
    const label = pointLabels.get(pointId)
    return codedPoints.has(pointId) ? t('phone.pointCode', { number: label?.number }) : t('phone.point', { section: label?.section, number: label?.number })
  }
  /**
   * Whether a row the employee answers is an open card on a phone: until nothing is left to do on it (isRowDone), while
   * it is the one last touched, and while a refused 送出／核准 names it. The others fold to a line.
   */
  const rowOpen = (r: AnswerRow) => !isRowDone(a.template_layout, answerOf(r), r.point.is_reverse) || active === r.key || !!brokenRules(r)
  type PhoneCard = (typeof cards)[number]

  /** One 自評單位's answers to a control point as words on a phone: what it chose, and what it wrote under that. */
  const phoneUnitLine = (r: AnswerRow, showUnit: boolean) => {
    const answer = answerOf(r)
    const noUnit = isNoUnitRow(r)
    return (
      <div
        key={r.key}
        style={phoneStack(6)}
        data-row-key={r.key}
        data-testid="control-point-row"
        data-unit={r.unit ?? ''}
        data-editable="false"
        data-violation="false"
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          {showUnit && r.unit && !noUnit && <span style={{ fontSize: textSize(11), fontWeight: 600, color: palette.textSecondary }}>{tContent(r.unit)}</span>}
          {noUnit ? (
            <span style={{ fontSize: textSize(11) }} data-testid="answer-no-unit">
              {t('noUnit.remark')}
            </span>
          ) : isNotApplicable(r) ? (
            <PhoneChip testId="answer-not-applicable">{t('sectionNa.rowText')}</PhoneChip>
          ) : fields.some((f) => answer?.[f.field]) ? (
            <AnswerChips fields={fields} answer={answer} flagged={flaggedFields(answer, r.point.is_reverse)} optionText={optionText} />
          ) : (
            <span style={{ fontSize: textSize(11), color: palette.textTertiary }}>{t('notAnswered')}</span>
          )}
        </div>
        {!noUnit && answer?.improvement && (
          <div style={{ fontSize: textSize(12), color: palette.textSecondary, whiteSpace: 'pre-wrap' }} data-testid="phone-improvement">
            {answer.improvement}
          </div>
        )}
        <ChangesTag changes={rowChanges.get(r.key)} fields={fields} isControlActivity={isControlActivity} />
      </div>
    )
  }

  /**
   * A control point on a phone, a card. With a row the employee answers: open, it asks the question in large type and
   * lays every group of options out as a row of buttons, the 改善措施 under them and the other 自評單位's answers at its
   * foot; answered and left, it folds to a line. With no such row it is read only: the question and each unit's answers
   * as words (grey when the employee is answering others on this page).
   */
  const phonePoint = (card: PhoneCard, rows: readonly AnswerRow[]) => {
    const point = rows[0]!.point
    const number = card.numbers.get(point.id)
    const text = <PointText text={point.text} isReverse={point.is_reverse} />
    const mine = rows.find(isEditable)
    if (!mine) {
      const noUnit = rows.every(isNoUnitRow)
      const someoneElses = !!writableUnit && !noUnit && !rows.some((r) => r.unit === writableUnit)
      return (
        <div
          key={point.id}
          style={{ ...phoneCard(writableUnit ? 'muted' : 'plain'), ...phoneStack(8), padding: '12px 14px', ...(noUnit ? NO_UNIT_STYLE : {}) }}
          data-testid="phone-point"
        >
          {someoneElses && <div style={PHONE_LABEL}>{t('phone.notMine')}</div>}
          <div style={{ fontSize: textSize(12), lineHeight: 1.5, color: noUnit ? undefined : palette.textSecondary }}>
            <b style={{ color: noUnit ? undefined : palette.text, fontVariantNumeric: 'tabular-nums', marginInlineEnd: 8 }}>{number}</b>
            {text}
          </div>
          {rows.map((r) => phoneUnitLine(r, withUnitColumn))}
        </div>
      )
    }
    const answer = answerOf(mine)
    const broken = brokenRules(mine)
    const open = rowOpen(mine)
    const flagged = flaggedFields(answer, point.is_reverse)
    const others = rows.filter((r) => r !== mine)
    const name = pointName(point.id)
    const changes = rowChanges.get(mine.key)
    return (
      <div key={point.id} style={phoneCard(open ? 'open' : 'plain')} data-testid="phone-point" data-open={open ? 'true' : 'false'}>
        <div
          data-row-key={mine.key}
          data-testid="control-point-row"
          data-unit={mine.unit ?? ''}
          data-editable="true"
          data-violation={broken ? 'true' : 'false'}
          style={broken ? VIOLATION_STYLE : undefined}
        >
          {open ? (
            <div style={{ ...phoneStack(14), padding: PHONE_UI.cardPad }}>
              <div style={phoneStack(4)}>
                <span style={{ ...PHONE_LABEL, fontVariantNumeric: 'tabular-nums' }}>
                  {name}
                  {withUnitColumn && mine.unit ? `・${tContent(mine.unit)}` : ''}
                </span>
                <div style={{ fontSize: textSize(15), fontWeight: 700, lineHeight: 1.5 }}>{text}</div>
              </div>
              {fields.map((f) => (
                <PhoneOptions key={f.field} name={phoneFieldName(f)} label={fieldTitle(f)} count={f.options.length}>
                  {f.options.map((option) => (
                    <PhoneChoice
                      key={option}
                      rowKey={mine.key}
                      field={f.field}
                      option={option}
                      checked={answer?.[f.field] === option}
                      text={optionText(f, option)}
                      label={t(mine.unit ? 'optionLabel' : 'optionLabelNoUnit', {
                        section: card.label,
                        number,
                        unit: mine.unit && tContent(mine.unit),
                        field: fieldTitle(f),
                        option: optionText(f, option),
                      })}
                      small={f.options.length > 4}
                      disabled={isSkippedField(answer, f.field)}
                      onChange={pickAnswer}
                    />
                  ))}
                </PhoneOptions>
              ))}
              <PhoneNote
                id={mine.key}
                value={answer?.improvement ?? null}
                required={needsText(answer, point.is_reverse)}
                addText={t(isControlActivity ? 'phone.addImprovement' : 'phone.addRemark')}
                name={freeTextName}
                requiredText={t('phone.required')}
                placeholder={
                  answer?.execution === 'not_applicable'
                    ? t('reasonPlaceholder')
                    : flagged.size > 0
                      ? t(isControlActivity ? 'phone.improvementPlaceholder' : 'phone.remarkPlaceholder')
                      : undefined
                }
                label={t(mine.unit ? 'freeTextLabel' : 'freeTextLabelNoUnit', { section: card.label, number, unit: mine.unit && tContent(mine.unit), field: freeTextName })}
                onTouch={touchRow}
                onCommit={commitImprovement}
              />
              <ChangesTag changes={changes} fields={fields} isControlActivity={isControlActivity} />
              {broken?.map((rule) => (
                <Typography.Text key={rule} type="danger" data-testid="answer-violation">
                  {ruleText(rule, point.is_reverse)}
                </Typography.Text>
              ))}
            </div>
          ) : (
            <PhoneFolded
              number={number}
              text={text}
              attention={flagged.size > 0}
              chips={<AnswerChips fields={fields} answer={answer} flagged={flagged} optionText={optionText} />}
              note={answer?.improvement}
              extra={
                !!changes?.length && (
                  // Its own tap opens the list of changes, not the card.
                  <span onClick={(e) => e.stopPropagation()} style={{ alignSelf: 'flex-start' }}>
                    <ChangesTag changes={changes} fields={fields} isControlActivity={isControlActivity} />
                  </span>
                )
              }
              label={t('phone.openPoint', { point: name })}
              onOpen={() => activate(mine.key)}
            />
          )}
        </div>
        {open && others.length > 0 && (
          <div style={{ ...phoneStack(10), padding: `12px ${PHONE_UI.cardPad}px`, borderTop: `1px solid ${palette.rowLine}` }}>
            {others.map((r) => phoneUnitLine(r, true))}
          </div>
        )}
      </div>
    )
  }

  /**
   * A chapter on a phone: its title with how many of the employee's questions in it are answered, the 整組不適用 switch
   * under it (Q157), then a card per control point with the 分段 headings between them. Switched to 整組不適用, the box
   * with its 說明 stands for the unit's questions, which are not listed.
   */
  /**
   * The rows of a chapter the employee answers, and how many have nothing left to do: answered (or under 整組不適用) and
   * not waiting for a 改善措施, so a chapter is not ticked while 送出 would still be refused over it.
   */
  const chapterProgress = (card: PhoneCard) => {
    const mine = editableUnit ? card.rows.filter((r): r is AnswerRow => !isSubheading(r) && r.unit === editableUnit) : []
    return { total: mine.length, done: mine.filter((r) => !unanswered.has(r.key) && !lacking.has(r.key)).length }
  }
  const phoneChapter = (card: PhoneCard) => {
    const na = naControl(card.key)
    const { total, done } = chapterProgress(card)
    const hidden = hiddenRows(card)
    const changed = naChangesWhenUnticked(card.key)
    // The control points in paper order, each with its 自評單位 rows, and the 分段 headings among them.
    const items: (SubheadingRow<AssessmentSection> | AnswerRow[])[] = []
    for (const row of card.rows) {
      const last = items.at(-1)
      if (isSubheading(row)) items.push(row)
      else if (Array.isArray(last) && last[0]!.point.id === row.point.id) last.push(row)
      else items.push([row])
    }
    const covered = (rows: readonly AnswerRow[]) => !!na?.checked && rows.every((r) => r.unit === writableUnit)
    return (
      <div key={card.key} className="csa-phone-cards" style={phoneStack(PHONE_UI.gap)} data-chapter={card.key} data-testid="assessment-section">
        <PhoneChapterHead
          title={card.title}
          extra={
            !na?.checked &&
            total > 0 && (
              <PhoneChip tone={done === total ? 'green' : undefined} testId="chapter-count">
                {t('phone.chapterCount', { done, total })}
              </PhoneChip>
            )
          }
        />
        {na && (
          <label
            style={{
              alignSelf: 'flex-end', display: 'inline-flex', alignItems: 'center', gap: 10, minHeight: 32, fontSize: textSize(11),
              color: palette.textSecondary, cursor: 'pointer',
            }}
          >
            {t('sectionNa.toggle')}
            <Switch checked={na.checked} onChange={na.set} data-testid="section-na-toggle" />
          </label>
        )}
        {(hidden || changed.length > 0) && (
          <Flex gap="4px 12px" wrap align="center">
            {hidden}
            {changed}
          </Flex>
        )}
        {naNotes(card)}
        {card.folded ? (
          <Typography.Text type="secondary" data-testid="section-folded">
            {t('sectionFolded', { count: card.total })}
          </Typography.Text>
        ) : (
          items.map((item) =>
            Array.isArray(item) ? (
              covered(item) ? null : phonePoint(card, item)
            ) : (
              <div key={item.key} style={{ ...subheadingNameStyle(item.subheading.level), padding: '6px 2px 0' }} data-testid="answer-subheading">
                {item.subheading.section.code ? `${item.subheading.section.code} ` : ''}
                {item.subheading.section.name}
              </div>
            )
          )
        )}
      </div>
    )
  }

  const units = assessingUnits(a)
  /** A 自評單位's 整體結論 on a phone: the employee's own to choose, a row a choice; the others' as words. */
  const phoneConclusion = (unit: string) => {
    const mine = unit === editableUnit
    const c = (mine ? conclusions : savedConclusions)[unit]
    const broken = index.conclusions.get(unit)
    const title = units.length > 1 ? t('phone.conclusionOf', { unit: tContent(unit) }) : t('conclusionTitle')
    if (!mine) {
      return (
        <div key={unit} style={{ ...phoneCard(), ...phoneStack(6), padding: '12px 14px' }} data-testid="conclusion" data-unit={unit} data-violation="false">
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <b style={{ fontSize: textSize(13) }}>{title}</b>
            {c?.conclusion ? (
              <PhoneChip>{t(`conclusions.${c.conclusion}`)}</PhoneChip>
            ) : (
              <span style={{ fontSize: textSize(11), color: palette.textTertiary }}>{t('notAnswered')}</span>
            )}
          </div>
          {c?.exceptions && <div style={{ fontSize: textSize(12), color: palette.textSecondary, whiteSpace: 'pre-wrap' }}>{c.exceptions}</div>}
        </div>
      )
    }
    const except = c?.conclusion === 'satisfied_except'
    return (
      <div
        key={unit}
        style={{ ...phoneCard('open'), ...phoneStack(12), padding: PHONE_UI.cardPad, ...(broken ? VIOLATION_STYLE : {}) }}
        data-testid="conclusion"
        data-unit={unit}
        data-violation={broken ? 'true' : 'false'}
      >
        <div style={phoneStack(2)}>
          <div style={{ fontSize: textSize(15), fontWeight: 700 }}>{title}</div>
          <div style={PHONE_LABEL}>{t('phone.conclusionHint')}</div>
        </div>
        <div role="radiogroup" aria-label={title} style={phoneStack(8)} data-testid="conclusion-choice">
          {CONCLUSION_OPTIONS.map((option) => (
            <PhoneRowChoice
              key={option}
              name={`conclusion:${unit}`}
              value={option}
              checked={c?.conclusion === option}
              text={t(`conclusions.${option}`)}
              onChange={() => setConclusion(unit, { conclusion: option })}
              testId={`conclusion-${option}`}
            />
          ))}
        </div>
        {(except || !!c?.exceptions) && (
          <div style={phoneStack(6)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={PHONE_LABEL}>{t('exceptions')}</span>
              {except && <PhoneChip tone="orange">{t('phone.required')}</PhoneChip>}
            </div>
            <CommitTextArea
              id={unit}
              value={c?.exceptions ?? null}
              minRows={3}
              label={t('exceptionsLabel', { unit: tContent(unit) })}
              onTouch={markConclusion}
              onCommit={commitExceptions}
              testId="conclusion-exceptions"
            />
          </div>
        )}
        {broken?.map((rule) => (
          <Typography.Text key={rule} type="danger" data-testid="conclusion-violation">
            {ruleText(rule)}
          </Typography.Text>
        ))}
      </div>
    )
  }

  /** The 關卡 a 送出 hands this unit's answers to. */
  const nextStep = answerStep ? stepAfter(a, answerStep) : undefined
  const goTo = (key: string) => jumpTo(key, { smooth: true, focus: false, fold: true })
  /** 作答摘要 on a phone, before the 整體結論: how far along, how many answers ask for 改善措施, and what is still missing. */
  const phoneSummary = editableUnit && (
    <div style={{ ...phoneCard(), ...phoneStack(12), padding: PHONE_UI.cardPad }} data-testid="answer-summary">
      <div style={{ fontSize: textSize(15), fontWeight: 700 }}>{t('phone.summary.title')}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <SummaryTile value={`${progress.answered}／${progress.total}`} name={t('phone.summary.answered')} tone={allAnswered ? 'green' : undefined} testId="summary-answered" />
        <SummaryTile value={summary.flagged} name={t('phone.summary.flagged')} tone={summary.flagged > 0 ? 'orange' : undefined} testId="summary-flagged" />
        <SummaryTile value={summary.notApplicable} name={t('phone.summary.notApplicable')} testId="summary-not-applicable" />
      </div>
      {!allAnswered && (
        <SummaryGap
          text={t('phone.summary.unanswered', { count: progress.unanswered.length })}
          action={t('phone.summary.goAnswer')}
          onClick={() => goTo(progress.unanswered[0]!)}
          testId="summary-unanswered"
        />
      )}
      {summary.lacking.slice(0, SUMMARY_LACKING_SHOWN).map((key) => (
        <SummaryGap
          key={key}
          text={t('phone.summary.lacking', { point: pointName(splitAnswerKey(key).control_point_id), field: t(isControlActivity ? 'phone.improvementShort' : 'remark') })}
          action={t('phone.summary.goWrite')}
          onClick={() => goTo(key)}
          testId="summary-lacking"
        />
      ))}
      {summary.lacking.length > SUMMARY_LACKING_SHOWN && (
        <span style={PHONE_LABEL}>{t('phone.summary.moreLacking', { count: summary.lacking.length - SUMMARY_LACKING_SHOWN })}</span>
      )}
    </div>
  )
  const unsavedCount = editedRows.size + editedNa.size + (conclusionEdited ? 1 : 0)

  const onlyMineBox = (
    <Checkbox checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} data-testid="only-mine">
      {t('onlyMine')}
    </Checkbox>
  )
  const progressText = (
    <Typography.Text type={allDone ? 'success' : undefined} style={{ fontVariantNumeric: 'tabular-nums' }} data-testid="answer-progress">
      {allDone && '✓ '}
      {t('progress', { answered: progress.answered, total: progress.total })}
    </Typography.Text>
  )

  const note = (
    <div
      style={editableUnit || revisableUnit ? EDITING_NOTE_STYLE : READ_ONLY_NOTE_STYLE}
      data-testid={editableUnit ? 'editing-note' : revisableUnit ? 'revising-note' : 'read-only-note'}
    >
      {editableUnit
        ? t('editingNote', { unit: tContent(editableUnit) })
        : revisableUnit
          ? t('revisingNote', { unit: tContent(revisableUnit) })
          : tc('assessments.readOnlyNote')}
    </div>
  )
  const violationList = (
    <div ref={violationsRef} style={{ scrollMarginTop: phone ? PHONE_STICKY_ROOM : 16 }}>
      {violations.length > 0 && (
        <Alert
          type="error"
          showIcon
          title={t(violationsFrom === 'approve' ? 'approveViolationsTitle' : 'violationsTitle', { count: violations.length })}
          description={
            <ul style={{ margin: 0, paddingInlineStart: 20 }}>
              {violations.map((v, i) => (
                <li key={i}>
                  {v.kind === 'control_point'
                    ? violationPointText(v)
                    : v.kind === 'section'
                      ? violationSectionText(v)
                      : t('violationConclusion', { unit: tContent(v.assessing_unit_name), rule: ruleText(v.rule) })}
                </li>
              ))}
            </ul>
          }
          data-testid="violations"
        />
      )}
    </div>
  )

  if (phone && review && !editableUnit) {
    // 有修改: an answer changed after 送出 (Q155). 需注意 (mockup 08): a choice that asks for 改善措施／補充說明 (written or
    // still missing), a 「不適用」 without its reason, or a changed answer.
    const changedRow = (r: AnswerRow) => !!rowChanges.get(r.key)?.length
    const isAsked = (r: AnswerRow) => !isNoUnitRow(r) && !isNotApplicable(r)
    // 結案 before Q190 a 「不適用」 needed no reason: nothing is missing there.
    const textMissing = (r: AnswerRow) => isAsked(r) && a.status !== 'closed' && lacksImprovement(answerOf(r), r.point.is_reverse)
    const matches: Record<ReviewKind, (r: AnswerRow) => boolean> = {
      attention: (r) => changedRow(r) || textMissing(r) || (isAsked(r) && flaggedFields(answerOf(r), r.point.is_reverse).size > 0),
      changed: changedRow,
      all: () => true,
    }
    // Each chapter's control points in paper order with their 自評單位 rows, and whether its 整組不適用 was ever changed.
    const chapters = cards.map((card) => {
      const points: AnswerRow[][] = []
      for (const row of card.rows) {
        if (isSubheading(row)) continue
        const last = points.at(-1)
        if (last && last[0]!.point.id === row.point.id) last.push(row)
        else points.push([row])
      }
      return { card, points, naChanged: assessingUnits(a).some((unit) => !!sectionNaChanges.get(sectionNaKey(card.key, unit))?.length) }
    })
    const countOf = (kind: ReviewKind) =>
      chapters.reduce((n, c) => n + c.points.filter((rows) => rows.some(matches[kind])).length + (kind === 'changed' && c.naChanged ? 1 : 0), 0)
    const counts = { attention: countOf('attention'), all: countOf('all'), changed: countOf('changed') }
    const kind = reviewPick ?? (counts.attention > 0 ? 'attention' : 'all')
    const noteName = isControlActivity ? t('phone.improvementShort') : t('remark')
    const toggle = (id: string) =>
      setUnfolded((prev) => {
        const next = new Set(prev)
        if (!next.delete(id)) next.add(id)
        return next
      })

    /** One 自評單位's answer to a control point: what it chose, whether it was changed, and what it wrote under that. */
    const reviewLine = (r: AnswerRow) => {
      const answer = answerOf(r)
      const noUnit = isNoUnitRow(r)
      const flagged = flaggedFields(answer, r.point.is_reverse)
      return (
        <div
          key={r.key}
          style={phoneStack(6)}
          data-row-key={r.key}
          data-testid="control-point-row"
          data-unit={r.unit ?? ''}
          data-editable="false"
          data-violation={brokenRules(r) ? 'true' : 'false'}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            {withUnitColumn && r.unit && !noUnit && <span style={{ fontSize: textSize(11), fontWeight: 600, color: palette.textSecondary }}>{tContent(r.unit)}</span>}
            {noUnit ? (
              <span style={{ fontSize: textSize(11) }} data-testid="answer-no-unit">
                {t('noUnit.remark')}
              </span>
            ) : isNotApplicable(r) ? (
              <PhoneChip testId="answer-not-applicable">{t('sectionNa.rowText')}</PhoneChip>
            ) : fields.some((f) => answer?.[f.field]) ? (
              <AnswerChips fields={fields} answer={answer} flagged={flagged} optionText={optionText} />
            ) : (
              <span style={{ fontSize: textSize(11), color: palette.textTertiary }}>{t('notAnswered')}</span>
            )}
            <ChangesTag changes={rowChanges.get(r.key)} fields={fields} isControlActivity={isControlActivity} chip />
          </div>
          {!noUnit && answer?.improvement ? (
            <div style={{ ...REVIEW_BOX, background: palette.faintBg, color: palette.textSecondary }} data-testid="phone-improvement">
              {t('phone.review.note', { field: noteName, text: answer.improvement })}
            </div>
          ) : (
            textMissing(r) && (
              <div style={{ ...REVIEW_BOX, background: INK.orange.background, color: INK.orange.color }} data-testid="phone-improvement-missing">
                {t('phone.review.noteMissing', { field: noteName })}
              </div>
            )
          )}
          {brokenRules(r)?.map((rule) => (
            <Typography.Text key={rule} type="danger" data-testid="answer-violation">
              {ruleText(rule, r.point.is_reverse)}
            </Typography.Text>
          ))}
        </div>
      )
    }
    /** A control point as a row of the list: its number, two lines of its text (a tap shows all of it) and each unit's answer. */
    const reviewPoint = (card: PhoneCard, rows: readonly AnswerRow[]) => {
      const point = rows[0]!.point
      const number = card.numbers.get(point.id)
      const open = unfolded.has(point.id)
      const noUnit = rows.every(isNoUnitRow)
      return (
        <div key={point.id} className="csa-phone-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 0' }} data-testid="phone-point">
          <b style={{ ...PHONE_NUM, flex: 'none', minWidth: 30, fontSize: textSize(12), lineHeight: 1.5, color: noUnit ? SHEET.noUnitText : palette.textTertiary }}>{number}</b>
          <div style={{ ...phoneStack(6), flex: 1, minWidth: 0 }}>
            <div
              role="button"
              tabIndex={0}
              aria-expanded={open}
              aria-label={open ? undefined : t('phone.review.showPoint', { number })}
              onClick={() => toggle(point.id)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                toggle(point.id)
              }}
              style={{ fontSize: textSize(12), lineHeight: 1.5, cursor: 'pointer', overflowWrap: 'anywhere', ...(noUnit ? { color: SHEET.noUnitText } : {}), ...(open ? {} : PHONE_CLAMP_2) }}
              data-testid="review-text"
            >
              <PointText text={point.text} isReverse={point.is_reverse} />
            </div>
            {rows.map(reviewLine)}
          </div>
        </div>
      )
    }
    const shown = chapters.flatMap(({ card, points, naChanged }) => {
      // Under 需注意 and 有修改 only the 自評單位 it is about; under 全部 every one.
      const listed = points.flatMap((rows) => (rows.some(matches[kind]) ? [kind === 'all' ? rows : rows.filter(matches[kind])] : []))
      const withNa = kind === 'all' || (kind === 'changed' && naChanged)
      // 整組不適用 (Q157) as words: who ticked it and why, and its 答案修改紀錄 for a unit that has since unticked it.
      const changed = withNa
        ? assessingUnits(a).flatMap((unit) => {
            const key = sectionNaKey(card.key, unit)
            return naOf(key)?.not_applicable || !sectionNaChanges.get(key)?.length
              ? []
              : [<ChangesTag key={unit} changes={sectionNaChanges.get(key)} fields={fields} isControlActivity={isControlActivity} chip />]
          })
        : []
      const notes = withNa
        ? tickedUnits(card.key, assessingUnits(a), cardRows, naOf).map(({ unit, key, na }) => (
            <div
              key={unit}
              style={{ ...PHONE_NA_BOX, ...phoneStack(6), alignItems: 'flex-start', padding: '10px 14px', fontSize: textSize(12), lineHeight: 1.5 }}
              data-testid="section-na"
              data-unit={unit}
              data-violation={unit === writableUnit && index.sections.get(key) ? 'true' : 'false'}
            >
              <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {t('sectionNa.readOnly', { unit: tContent(unit) })}
                {na.note ? t('sectionNa.readOnlyNote', { note: na.note }) : ''}
              </span>
              <ChangesTag changes={sectionNaChanges.get(key)} fields={fields} isControlActivity={isControlActivity} chip />
            </div>
          ))
        : []
      if (listed.length === 0 && changed.length === 0 && notes.length === 0) return []
      return [
        <div key={card.key} style={phoneStack(8)} data-chapter={card.key} data-testid="assessment-section">
          <PhoneSection testId="chapter-title" extra={changed.length > 0 && <Flex gap={6}>{changed}</Flex>}>
            {card.title}
          </PhoneSection>
          {notes}
          {listed.length > 0 && <PhoneList>{listed.map((rows) => reviewPoint(card, rows))}</PhoneList>}
        </div>,
      ]
    })
    return (
      <div style={phoneStack(12)} data-testid="answer-review">
        {violationList}
        <PhonePicks
          items={[
            { key: 'attention', label: t('phone.review.attention'), count: counts.attention, testId: 'review-attention' },
            { key: 'all', label: t('phone.review.all'), count: counts.all, testId: 'review-all' },
            { key: 'changed', label: t('phone.review.changed'), count: counts.changed, testId: 'review-changed' },
          ]}
          value={kind}
          onChange={setReviewPick}
          label={t('phone.review.filter')}
          testId="review-filter"
        />
        {shown.length > 0 ? (
          <>
            {shown}
            {/* 需注意 leaves out the chapters with nothing to look at; one row says so and shows them all (mockup 08). */}
            {kind === 'attention' && chapters.length > shown.length && (
              <PhoneList testId="review-others">
                <PhoneRow onClick={() => setReviewPick('all')} title={t('phone.review.others', { count: chapters.length - shown.length })} sub={t('phone.review.othersSub')} />
              </PhoneList>
            )}
          </>
        ) : (
          <div style={{ ...phoneCard('muted'), padding: '14px 16px', ...PHONE_SUB }} data-testid="review-empty">
            {t(kind === 'attention' ? 'phone.review.emptyAttention' : kind === 'changed' ? 'phone.review.emptyChanged' : 'phone.review.emptyAll')}
          </div>
        )}
        {units.length > 0 && (
          <div ref={conclusionsRef} data-chapter={CONCLUSION_STOP} data-testid="conclusions">
            <PhoneList>
              {units.map((unit) => {
                const c = savedConclusions[unit]
                return (
                  <div key={unit} className="csa-phone-row" style={{ ...phoneStack(4), padding: '12px 0' }} data-testid="conclusion" data-unit={unit} data-violation="false">
                    <b style={{ fontSize: textSize(13), lineHeight: 1.4 }}>{units.length > 1 ? t('phone.conclusionOf', { unit: tContent(unit) }) : t('conclusionTitle')}</b>
                    <span style={{ ...PHONE_SUB, ...(c?.conclusion ? { color: palette.textSecondary } : {}) }}>
                      {c?.conclusion ? t(`conclusions.${c.conclusion}`) : t('notAnswered')}
                    </span>
                    {c?.exceptions && (
                      <div style={{ ...REVIEW_BOX, marginTop: 2, background: palette.faintBg, color: palette.textSecondary }}>{t('phone.review.exceptions', { text: c.exceptions })}</div>
                    )}
                  </div>
                )
              })}
            </PhoneList>
          </div>
        )}
      </div>
    )
  }

  if (phone) {
    // Nothing left that 送出 would be refused over: everything answered, the 整體結論 chosen, every 改善措施 asked for written.
    const ready = allDone && summary.lacking.length === 0
    const submitText = ready && nextStep ? t('phone.submitTo', { step: nameInBranch(nextStep) }) : t('submit')
    return (
      // One column of its own: the strip and the bar stick to the top and bottom while the answers are on screen, and
      // leave with them when the page goes on to the 簽核歷程.
      <div style={phoneStack(16)}>
        {editableUnit ? (
          <PhoneStrip
            ref={stripRef}
            unit={tContent(editableUnit)}
            progress={progressText}
            percent={progress.total > 0 ? (progress.answered / progress.total) * 100 : 0}
            due={due}
            chapters={cards.map((card) => {
              const { total, done } = chapterProgress(card)
              return { key: card.key, number: card.label, name: card.name, done: total > 0 && done === total }
            })}
            conclusion={{ key: CONCLUSION_STOP, name: t('conclusionTitle'), done: !conclusionOpen }}
            current={currentChapter}
            onPick={pickChapter}
            label={t('phone.chapters')}
          />
        ) : (
          note
        )}
        {violationList}
        {cards.map(phoneChapter)}
        <div ref={conclusionsRef} style={phoneStack(PHONE_UI.gap)} data-chapter={CONCLUSION_STOP} data-testid="conclusions">
          {phoneSummary}
          {!editableUnit && <PhoneChapterHead title={t('conclusionTitle')} />}
          {/* The employee's own first: it is the one to fill in. */}
          {[...units.filter((unit) => unit === editableUnit), ...units.filter((unit) => unit !== editableUnit)].map(phoneConclusion)}
          {editableUnit && (
            <div style={{ ...phoneCard('muted'), display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', fontSize: textSize(12), color: palette.textSecondary }} data-testid="next-step-note">
              <SendOutlined style={{ marginTop: 4, color: palette.textTertiary }} />
              <span>
                {nextStep
                  ? t('phone.nextStep', { step: stepLabel(nextStep), signer: nextStep.signer_emp_id ? signerLabeler(a, [])(nextStep.signer_emp_id) : t('phone.nextStepUnassigned') })
                  : t('phone.nextStepNone')}
              </span>
            </div>
          )}
        </div>
        {editableUnit && (
          // The bar runs to the window's edges and stays at the bottom of the screen; its place in the page is under the
          // 整體結論, where it rests once scrolled to.
          <div
            style={{
              ...phoneStack(8), position: 'sticky', bottom: 0, zIndex: PAGE_CHROME_Z, marginInline: 'calc(-1 * var(--csa-gutter))',
              padding: '8px var(--csa-gutter) calc(10px + env(safe-area-inset-bottom))',
              background: palette.surface, borderTop: `1px solid ${palette.border}`,
            }}
            data-testid="answer-bar"
          >
            {(unsavedCount > 0 || savedAt) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: textSize(11), color: palette.textSecondary }}>
                <span style={{ flex: 'none', width: 8, height: 8, borderRadius: '50%', background: unsavedCount > 0 ? INK.orange.color : INK.green.color }} />
                <span style={{ flex: 1 }} data-testid="save-state">
                  {unsavedCount > 0 ? t('phone.unsavedCount', { count: unsavedCount }) : t('phone.allSaved')}
                </span>
                {savedAt && <span>{t('phone.lastSaved', { time: dayjs(savedAt).format('HH:mm') })}</span>}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <Button style={PHONE_BAR_BUTTON} onClick={onSave} loading={save.isPending && !submit.isPending} disabled={submit.isPending} data-testid="save-answers">
                {t('save')}
              </Button>
              {!allDone ? (
                <Button style={{ ...PHONE_BAR_BUTTON, flex: 1, minWidth: 0 }} onClick={onNext} data-testid="next-unanswered">
                  {allAnswered ? t('toConclusion') : t('nextUnanswered')}
                </Button>
              ) : (
                !ready && (
                  <Button style={{ ...PHONE_BAR_BUTTON, flex: 1, minWidth: 0 }} onClick={() => goTo(summary.lacking[0]!)} data-testid="next-lacking">
                    {t('phone.nextLacking')}
                  </Button>
                )
              )}
              <Popconfirm title={t('submitConfirm')} onConfirm={onSubmit}>
                <Button
                  type="primary"
                  style={{ ...PHONE_BAR_BUTTON, fontWeight: 700, ...(ready ? { flex: 1, minWidth: 0 } : {}) }}
                  loading={submit.isPending}
                  disabled={save.isPending}
                  data-testid="submit-answers"
                >
                  {submitText}
                </Button>
              </Popconfirm>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      {note}
      {violationList}
      {cards.map((section) => (
        <Card
          key={section.key}
          title={section.title}
          extra={cardExtras(section)}
          size="small"
          style={CARD_STYLE}
          styles={{ header: CARD_HEADER_STYLE, body: { padding: 0 } }}
          data-testid="assessment-section"
        >
          {naNotes(section)}
          {section.folded ? (
            <Typography.Text type="secondary" style={{ display: 'block', padding: '12px var(--csa-card-pad)' }} data-testid="section-folded">
              {t('sectionFolded', { count: section.total })}
            </Typography.Text>
          ) : (
            // Lines between the rows and before each block of options only (方向 A, #131), running to the card's edges.
            <Table<CardRow>
              className="csa-flush-bottom"
              rowKey="key"
              size="small"
              pagination={false}
              // Wide enough for every option column; narrower screens scroll the table, not the page (#35／#36 later).
              scroll={{ x: isControlActivity ? (OPTION_WIDTH_LONG[language as Language] ? 1330 : 1180) : 1000 }}
              dataSource={section.rows}
              columns={withSubheadings(columnsFor(section))}
              onRow={(r) =>
                (isSubheading(r)
                  ? { 'data-testid': 'answer-subheading' }
                  : {
                      'data-testid': 'control-point-row',
                      'data-unit': r.unit ?? '',
                      'data-editable': isEditable(r) ? 'true' : 'false',
                      'data-violation': brokenRules(r) ? 'true' : 'false',
                    }) as unknown as HTMLAttributes<HTMLElement>
              }
            />
          )}
        </Card>
      ))}
      <Card
        ref={conclusionsRef}
        title={t('conclusionTitle')}
        size="small"
        style={{ ...CARD_STYLE, scrollMarginTop: CONCLUSIONS_MARGIN }}
        styles={{ header: CARD_HEADER_STYLE, body: { padding: '12px var(--csa-card-pad)' } }}
        data-testid="conclusions"
      >
        <Flex vertical gap={16}>
          {units.map((unit) => {
            const c = (unit === editableUnit ? conclusions : savedConclusions)[unit]
            const broken = index.conclusions.get(unit)
            return (
              <Flex
                key={unit}
                vertical
                gap={8}
                data-testid="conclusion"
                data-unit={unit}
                data-violation={broken ? 'true' : 'false'}
                style={broken ? { ...VIOLATION_STYLE, padding: 8 } : undefined}
              >
                {/* The unit and its 結論 on one line (方向 A, #131), the 說明 under them. */}
                <Flex wrap align="center" gap="8px 32px">
                  <Typography.Text style={{ fontWeight: 500 }}>{tContent(unit)}</Typography.Text>
                  {unit === editableUnit ? (
                    <Radio.Group
                      value={c?.conclusion ?? null}
                      onChange={(e) => setConclusion(unit, { conclusion: e.target.value })}
                      options={CONCLUSION_OPTIONS.map((o) => ({ value: o, label: t(`conclusions.${o}`) }))}
                      data-testid="conclusion-choice"
                    />
                  ) : (
                    <span>{c?.conclusion ? t(`conclusions.${c.conclusion}`) : <Typography.Text type="secondary">{t('notAnswered')}</Typography.Text>}</span>
                  )}
                </Flex>
                {unit === editableUnit ? (
                  <CommitTextArea
                      id={unit}
                      value={c?.exceptions ?? null}
                      minRows={2}
                      placeholder={t('exceptions')}
                      label={t('exceptionsLabel', { unit: tContent(unit) })}
                      onTouch={markConclusion}
                      onCommit={commitExceptions}
                      testId="conclusion-exceptions"
                  />
                ) : (
                  c?.exceptions && <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>{c.exceptions}</Typography.Text>
                )}
                {broken?.map((rule) => (
                  <Typography.Text key={rule} type="danger" data-testid="conclusion-violation">
                    {ruleText(rule)}
                  </Typography.Text>
                ))}
              </Flex>
            )
          })}
        </Flex>
      </Card>
      {editableUnit && (
        <Affix offsetBottom={0}>
          <Card size="small" data-testid="answer-bar">
            <Flex gap={8} align="center" wrap>
              {onlyMineBox}
              <Divider orientation="vertical" />
              {progressText}
              {/* A plain button: on the bar only 送出 is purple (方向 A, #131). */}
              <Button onClick={onNext} data-testid="next-unanswered">
                {allAnswered ? t('toConclusion') : t('nextUnanswered')}
              </Button>
              <span style={{ flex: 1 }} />
              {unsaved && <Typography.Text type="warning">{t('unsaved')}</Typography.Text>}
              <Button onClick={onSave} loading={save.isPending && !submit.isPending} disabled={submit.isPending} data-testid="save-answers">
                {t('save')}
              </Button>
              <Popconfirm title={t('submitConfirm')} onConfirm={onSubmit}>
                <Button type="primary" loading={submit.isPending} disabled={save.isPending} data-testid="submit-answers">
                  {t('submit')}
                </Button>
              </Popconfirm>
            </Flex>
          </Card>
        </Affix>
      )}
    </>
  )
}

/**
 * 「已修改 N 次」 under a row whose answer changed after its unit's 送出 (Q155), N counting each 暫存 once; a click lists
 * the changes, oldest first, each with when, who at which 關卡, the column and its value before and after. Nothing for
 * a row never changed. A choice is named as its option header names it (`fields`, the 版型's columns).
 */
function ChangesTag({
  changes,
  fields,
  isControlActivity,
  chip,
}: {
  changes: AnswerChange[] | undefined
  fields: ChoiceField[]
  isControlActivity: boolean
  /** The phone's list for a signer: a blue 「已修改」 chip instead of the tag. */
  chip?: boolean
}) {
  const { t } = useTranslation('answering')
  const tContent = useContentText()
  if (!changes?.length) return null
  const value = (c: AnswerChange, v: string | null) => {
    if (v === null) return t('changes.empty')
    if (c.field === 'not_applicable') return t(v === 'true' ? 'sectionNa.ticked' : 'sectionNa.unticked')
    const group = fields.find((f) => f.field === c.field)?.group
    return group ? t(`${group}.${v}`) : v
  }
  const content = (
    <ol style={{ margin: 0, paddingInlineStart: 20, maxWidth: 'min(420px, calc(100vw - 72px))' }} data-testid="answer-change-list">
      {changes.map((c) => (
        <li key={c.id}>
          {t('changes.line', {
            at: dayjs(c.changed_at).format('MM-DD HH:mm'),
            who: c.changed_by_emp_id ? formatSigner(c.changed_by_name, c.changed_by_emp_id) : t('changes.unknownPerson'),
            step: c.step_name
              ? stepLabel({ name: tContent(c.step_name), branch_unit_name: c.branch_unit_name && tContent(c.branch_unit_name) })
              : t('changes.noStep'),
            field: t(fieldLabelKey(c.field, isControlActivity)),
            from: value(c, c.old_value),
            to: value(c, c.new_value),
          })}
        </li>
      ))}
    </ol>
  )
  return (
    <Popover content={content} title={t('changes.title')} trigger="click">
      {chip ? (
        <button type="button" style={{ flex: 'none', padding: 0, border: 0, background: 'none', font: 'inherit', cursor: 'pointer' }} aria-label={t('changes.tag', { count: saveCount(changes) })} data-testid="answer-changed">
          <PhoneChip tone="blue">{t('phone.review.changedChip')}</PhoneChip>
        </button>
      ) : (
        <Tag color="orange" style={{ cursor: 'pointer', alignSelf: 'flex-start', marginInlineEnd: 0 }} data-testid="answer-changed">
          {t('changes.tag', { count: saveCount(changes) })}
        </Tag>
      )}
    </Popover>
  )
}

/**
 * One option of one row: a native radio button. On the row being answered a label around it fills the whole cell, so a
 * click anywhere in the cell picks the option and the cell lights up under the mouse (#133). The options of one field
 * on one row share a `name`, so the browser makes them one group: Tab reaches the group once and the arrow keys move
 * between its cells. The aria-label names the control point, the 自評單位, the field and the option, because the visible
 * header is far from the cell. Read-only rows show the same circles disabled and nothing more, so what another unit
 * ticked is visible at a glance. Memoized, so a click re-renders only the cells whose `checked` changes.
 */
const ChoiceRadio = memo(function ChoiceRadio({
  rowKey,
  field,
  option,
  checked,
  editable,
  skipped,
  label,
  onChange,
}: {
  rowKey: string
  field: ChoiceField['field']
  option: string
  checked: boolean
  editable: boolean
  /** 「不適用」 leaves nothing to choose here (Q189): the circle stays in its place, disabled. */
  skipped: boolean
  label: string
  onChange: (key: string, patch: Partial<Answer>) => void
}) {
  const radio = (
    <input
      type="radio"
      name={`${rowKey}:${field}`}
      value={option}
      checked={checked}
      disabled={!editable || skipped}
      aria-label={label}
      onChange={() => onChange(rowKey, { [field]: option })}
      style={{ width: 16, height: 16, margin: 0, cursor: skipped ? 'not-allowed' : editable ? 'pointer' : 'default', accentColor: palette.primary }}
      data-testid={`answer-${field}`}
    />
  )
  return editable ? (
    <label className="csa-choice" style={skipped ? SKIPPED_CHOICE_STYLE : CHOICE_STYLE}>
      {radio}
    </label>
  ) : (
    radio
  )
})

/**
 * Free text that keeps keystrokes to itself and hands the text to the sheet on blur (which a click on
 * 暫存／送出 triggers first), so typing does not re-render the whole sheet. `onTouch` marks the row edited.
 */
const CommitTextArea = memo(function CommitTextArea({
  id,
  value,
  minRows,
  placeholder,
  label,
  onTouch,
  onCommit,
  testId,
  autoFocus,
}: {
  id: string
  value: string | null
  minRows: number
  placeholder?: string
  autoFocus?: boolean
  label: string
  onTouch: (id: string) => void
  onCommit: (id: string, text: string) => void
  testId: string
}) {
  const [text, setText] = useState(value ?? '')
  return (
    <Input.TextArea
      autoSize={{ minRows }}
      autoFocus={autoFocus}
      placeholder={placeholder}
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onTouch(id)
      }}
      onBlur={() => {
        if (text !== (value ?? '')) onCommit(id, text)
      }}
      data-testid={testId}
    />
  )
})

/**
 * The 改善措施／補充說明 of a row on a phone: a line to tap (「＋ 改善措施／其他考量」) until there is something to write, so a
 * card being answered stays short; the text box once it is tapped, has text, or the choices ask for it (`required`,
 * marked 必填).
 */
function PhoneNote({
  id,
  value,
  required,
  addText,
  name,
  requiredText,
  placeholder,
  label,
  onTouch,
  onCommit,
}: {
  id: string
  value: string | null
  required: boolean
  addText: string
  name: string
  requiredText: string
  placeholder?: string
  label: string
  onTouch: (id: string) => void
  onCommit: (id: string, text: string) => void
}) {
  const [opened, setOpened] = useState(false)
  if (!required && !opened && !value) {
    return (
      <button
        type="button"
        onClick={() => setOpened(true)}
        style={{
          alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 36, padding: 0, border: 'none',
          background: 'none', color: palette.primary, fontFamily: 'inherit', fontSize: textSize(13), cursor: 'pointer',
        }}
        data-testid="phone-add-note"
      >
        <PlusOutlined />
        {addText}
      </button>
    )
  }
  return (
    <div style={phoneStack(6)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={PHONE_LABEL}>{name}</span>
        {required && <PhoneChip tone="orange" testId="phone-note-required">{requiredText}</PhoneChip>}
      </div>
      <CommitTextArea
        id={id}
        value={value}
        minRows={2}
        placeholder={placeholder}
        label={label}
        onTouch={onTouch}
        onCommit={onCommit}
        testId="answer-improvement"
        autoFocus={opened && !value}
      />
    </div>
  )
}

/** A line of the phone's 作答摘要 saying what is still missing: tapping it goes there. */
function SummaryGap({ text, action, onClick, testId }: { text: string; action: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: PHONE_UI.controlHeight, padding: '8px 12px', border: 'none',
        borderRadius: 10, background: INK.orange.background, color: INK.orange.color, fontFamily: 'inherit', fontSize: textSize(12),
        textAlign: 'start', cursor: 'pointer',
      }}
      data-testid={testId}
    >
      <WarningOutlined />
      <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
      <b style={{ flex: 'none' }}>
        {action} <RightOutlined style={{ fontSize: textSize(9) }} />
      </b>
    </button>
  )
}

type CardRow = AnswerRow | SubheadingRow<AssessmentSection>

/**
 * The answer matrix's columns with 分段列 among the rows (Q125): a 分段列 puts its 題號 under # and its name across every
 * other column; its other cells are spanned over. The control point rows render as before.
 */
function withSubheadings(columns: ColumnsType<AnswerRow>): ColumnsType<CardRow> {
  const leaves = (cs: ColumnsType<AnswerRow>): number => cs.reduce((n, c) => n + ('children' in c ? leaves(c.children) : 1), 0)
  const span = leaves(columns) - 1
  const wrap = (cs: ColumnsType<AnswerRow>): ColumnsType<CardRow> =>
    cs.map((c) => {
      if ('children' in c) return { ...c, children: wrap(c.children) } as ColumnType<CardRow>
      const column = c as ColumnType<AnswerRow>
      return {
        ...column,
        onCell: (row: CardRow, i?: number) => {
          if (!isSubheading(row)) return column.onCell?.(row, i) ?? {}
          const { level } = row.subheading
          if (column.key === 'number') return { style: { ...subheadingStyle(level), ...CARD_START } }
          if (column.key === 'text') return { colSpan: span, style: { ...subheadingNameStyle(level), ...CARD_END } }
          return { colSpan: 0 }
        },
        render: (value: unknown, row: CardRow, i: number) => {
          if (!isSubheading(row)) return column.render?.(value, row, i)
          const { section } = row.subheading
          if (column.key === 'number') return section.code
          return column.key === 'text' ? section.name : null
        },
      } as ColumnType<CardRow>
    })
  return wrap(columns)
}

/**
 * `style` added to a column's header and to its cells; a group has no cells of its own, so only its header gets it
 * (its last option is a column of its own).
 */
function withCellStyle<C extends ColumnType<AnswerRow>>(column: C, style: CSSProperties): C {
  return {
    ...column,
    onHeaderCell: (c) => {
      const header = column.onHeaderCell?.(c)
      return { ...header, style: { ...header?.style, ...style } }
    },
    ...('children' in column
      ? {}
      : {
          onCell: (r: AnswerRow, index?: number) => {
            const cell = column.onCell?.(r, index)
            return { ...cell, style: { ...cell?.style, ...style } }
          },
        }),
  }
}

/** The card's padding after the matrix's last column (CARD_END): on its header and cells, and on the group it ends. */
function endsCard(columns: ColumnsType<AnswerRow>): ColumnsType<AnswerRow> {
  return columns.map((c, i) => {
    if (i < columns.length - 1) return c
    const ended = withCellStyle(c as ColumnType<AnswerRow>, CARD_END)
    return 'children' in c ? { ...ended, children: endsCard(c.children) } : ended
  })
}
