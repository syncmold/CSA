import {
  ArrowLeftOutlined, AuditOutlined, BarChartOutlined, CheckOutlined, CloseOutlined, DashboardOutlined, ExportOutlined, FileTextOutlined, FolderOpenOutlined, GlobalOutlined, HomeOutlined,
  KeyOutlined, LeftOutlined, LogoutOutlined, MenuOutlined, NodeIndexOutlined, RightOutlined, SendOutlined,
} from '@ant-design/icons'
import { Badge, Button, Drawer, Dropdown, Flex, Layout, Menu, theme, Tooltip } from 'antd'
import type { ItemType } from 'antd/es/menu/interface'
import { Fragment, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useLocation } from 'react-router'
import type { AuditRole } from '../api/employee'
import { useAuth } from '../auth/AuthContext'
import { actsAsAuditAdmin, managesAccess, readsSettings, switchesMail } from '../domain/access'
import { mailFlagText, mailNavFlag } from '../domain/mail'
import { monitorFlagIsUrgent, monitorNavFlag, type MonitorNavFlag } from '../domain/monitor'
import { env } from '../env'
import { applyLanguage } from '../i18n'
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES, type Language } from '../i18n/chooseLanguage'
import { useMailHealth } from '../hooks/useMailMonitor'
import { useMailSwitch } from '../hooks/useMailSwitch'
import { useUsageAlerts } from '../hooks/useUsage'
import { useMediaQuery, usePhone } from '../hooks/useMediaQuery'
import { useAssignsSigners, useMyAuditRole, useSeesTracking } from '../hooks/useMyAuditRole'
import { useMyTasks } from '../hooks/useMyTasks'
import { useMySummaries } from '../hooks/useSummary'
import { waitingSummaries } from '../domain/summary'
import { useSiderCollapsed } from '../hooks/useSiderCollapsed'
import { INK, PAGE_CHROME_Z, palette, textSize, TOP_BAR_HEIGHT, VISUALLY_HIDDEN } from '../theme'
import { AccountMenu } from './AccountMenu'
import { ICON_BUTTON, PHONE_BUTTON_SMALL, PHONE_ELLIPSIS, PHONE_SUB, PhoneAvatar, PhoneChip } from './phone/kit'

/** Space around the page content, in px (useFillToBottom keeps the same gap below a stretched card). */
export const CONTENT_PADDING = 24

/**
 * A page's own top bar on a phone, in place of 「CSA」: the page's title over a line of facts, and its own buttons. With
 * `backTo` the menu button gives way to the way back, for a page one goes into and comes back from (a 自評表, one
 * 自評範本's 簽核流程): the menu is one tap away, on the page it came from.
 */
export interface PhoneBar {
  backTo?: string
  backLabel?: string
  /**
   * Instead of following backTo: for a screen opened from the page it goes back to (a 自評表's 簽核流程), one step back
   * in the history, so the phone's own back does not bring the screen up again.
   */
  onBack?: () => void
  title: ReactNode
  subtitle?: ReactNode
  extra?: ReactNode
}

const SIDER_WIDTH = 216
/** 越南文、泰文的選單字比中文長（Bảng tự đánh giá các năm、แบบประเมินตนเองย้อนหลัง）：側欄寬一點，不必截斷。 */
const SIDER_WIDTH_LONG: Partial<Record<Language, number>> = { vi: 256, th: 256 }
/** The side menu folded to its icons. */
const SIDER_COLLAPSED_WIDTH = 72
/** The menu's padding above the brand. */
const NAV_TOP = 18
/** The height of the brand's 「CSA」 line. */
const BRAND_LINE = 26
/** The fold button: a small circle (antd's small round button). */
const TOGGLE_SIZE = 24
/** It sits on the menu's right edge, centred on the 「CSA」 line (使用者 2026-11-09, option C moved up). */
const TOGGLE_TOP = NAV_TOP + (BRAND_LINE - TOGGLE_SIZE) / 2
/** antd's `lg` (992px): below it the menu folds into a drawer. */
const WIDE = '(min-width: 992px)'
/** The phone bar's way back: a square as tall as a fingertip around the arrow. */
const PHONE_BACK_STYLE: CSSProperties = { flex: 'none', width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', color: palette.text, fontSize: textSize(16) }
const ELLIPSIS = PHONE_ELLIPSIS
/** The phone's menu, sliding in from the left (mockup 02). */
const PHONE_MENU_WIDTH = 304
/** The page's own padding above and below on a phone, and the gap between its parts. */
const PHONE_CONTENT_PADDING = 16
const PHONE_CONTENT_GAP = 12
const PHONE_NAV_TITLE: CSSProperties = { margin: '14px 12px 6px', fontSize: textSize(11), fontWeight: 700, color: palette.textTertiary }
const PHONE_NAV_ITEM: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, flex: 'none', height: 44, padding: '0 12px', borderRadius: 8, fontSize: textSize(13), color: palette.textSecondary }
const PHONE_NAV_ITEM_ON: CSSProperties = { ...PHONE_NAV_ITEM, background: palette.selectedBg, color: palette.selectedText, fontWeight: 700 }
/**
 * The three buttons under who is signed in (language, SyncHub, 登出) share the menu's width, about 85px each, the icon above the label so
 * 「Tiếng Việt」 and 「ออกจากระบบ」 fit. They stay equal while every label fits; a label that does not (a larger system font) widens its own
 * button and the others give way, and past that the row wraps: a label never runs over its border.
 */
const PHONE_FOOT_ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }
const PHONE_FOOT_BUTTON: CSSProperties = { ...PHONE_BUTTON_SMALL, flex: '1 1 0', minWidth: 'min-content', height: 'auto', minHeight: 52, paddingBlock: 6, flexDirection: 'column', gap: 2, paddingInline: 4 }
/** A language in the phone's language list: a row as tall as a fingertip, wide enough for 「Tiếng Việt」 and the tick. */
const PHONE_LANGUAGE_ITEM: CSSProperties = { height: 44, minWidth: 160, display: 'flex', alignItems: 'center', fontSize: textSize(14) }

const PHONE_TITLE_STYLE: CSSProperties = { ...ELLIPSIS, fontSize: textSize(15), fontWeight: 700, color: palette.text }
const PHONE_SUBTITLE_STYLE: CSSProperties = { ...ELLIPSIS, fontSize: textSize(11), color: palette.textSecondary }
/** The menu's 我的待簽 count may be this old; 首頁's 我的自評表 always loads afresh. */
const PENDING_COUNT_STALE_MS = 5 * 60_000

/** The rule between the menu's parts: as dark as the menu's edge, with room above and below (antd's is faint and tight). */
const SECTION_RULE = { type: 'divider', style: { margin: '8px', borderColor: palette.border } } as const


/**
 * The menu's parts, top to bottom, each after a thin rule (Q124 (3)): 首頁; the steps of sending the forms out
 * (範本 → 流程 → 分派填寫人 → 年度發起, Q147), headed 發出自評表 and numbered when someone has two or more of them; the
 * pages that show data, headed 紀錄; the system's settings (人員管理, 系統監控), headed 系統設定, last (Q169, Q178).
 * The headings say what the pages are about, not whose things they are: 我的／管理 misled (Q124 (3)), 進度追蹤, which
 * someone who only views a plant gets too, sat under 管理.
 */
type NavSection = 'home' | 'steps' | 'data' | 'settings'
const SECTIONS: readonly NavSection[] = ['home', 'steps', 'data', 'settings']
/** The headings of the parts that have one: 紀錄 and 系統設定 always, 發出自評表 only over two or more steps. */
const SECTION_TITLE: Partial<Record<NavSection, string>> = { steps: 'app.launchSteps', data: 'app.navRecords', settings: 'app.navSettings' }

interface NavEntry {
  path: string
  section: NavSection
  /** Its place among the 發出表單 steps, the same for everyone who sees it. */
  step?: number
  label: string
  icon: ReactNode
  testId: string
  /** Who sees the entry. Showing and hiding only; the database decides what they get. */
  shows: (me: Me) => boolean
}

/** What the menu knows about the signed-in employee. */
interface Me {
  role: AuditRole | undefined
  /** 稽核主管, 系統維護員, a 一般使用者 with 檢視廠區 (Q153) and 廠區管理員 (Q117 (3)) */
  seesTracking: boolean
  /** 稽核管理者 and 廠區負責人 (#101) */
  assigns: boolean
}

const everyone = () => true
/** 稽核管理者 and 系統維護員 (Q129): the pages that change things. */
const auditAdmin = (me: Me) => actsAsAuditAdmin(me.role)
/** Also the 稽核人員 (Q144, Q158 (3)): he sees every 自評範本 and 簽核流程 and changes his plants'. */
const settingsReader = (me: Me) => readsSettings(me.role)
/** 稽核管理者 and 系統維護員 (Q122). */
const accessManager = (me: Me) => managesAccess(me.role)

/**
 * 系統監控 (Q178; Email 通知 until then, Q173, Q176): its entry says the most serious thing of its two tabs (the mails:
 * 異常, how many failed, the 密碼 about to expire; the 使用紀錄: 可疑活動, 錯誤暴增), so a 系統維護員 sees it from any page;
 * else 「寄信已關閉」 while the mails are off, so nobody forgets to turn them back on: beside 系統監控 a bare 「已關閉」 would
 * read as the monitoring being off (the Email 通知 tab, where it is clear, keeps 「已關閉」).
 */
const MONITOR_PATH = '/admin/monitor'

/**
 * In the menu's order, which is the order of use: 自評範本管理 (in place of 題庫管理 since Q165) → 簽核設定（流程與指派）→
 * 自評表發起 (Q147, Q164). A 系統維護員 gets every entry a 稽核主管 does (Q129).
 */
const NAV: readonly NavEntry[] = [
  { path: '/', section: 'home', label: 'app.navHome', icon: <HomeOutlined />, testId: 'nav-home', shows: everyone },
  { path: '/admin/template-mgmt', section: 'steps', step: 1, label: 'tplmgmt:nav', icon: <FileTextOutlined />, testId: 'nav-template-mgmt', shows: settingsReader },
  // 簽核設定 (Q159; since Q164 in place of 簽核流程管理 and 指派簽核人): for whoever sees the 簽核流程 and whoever 指派s
  // (a 廠區管理員, for their plants).
  { path: '/admin/signoff-settings', section: 'steps', step: 2, label: 'signoffSettings:nav', icon: <NodeIndexOutlined />, testId: 'nav-signoff-settings', shows: (me) => settingsReader(me) || me.assigns },
  { path: '/admin/launch', section: 'steps', step: 3, label: 'launch:nav', icon: <SendOutlined />, testId: 'nav-launch', shows: auditAdmin },
  // 自評彙整 (Q174): after the year's 自評表 are 結案, the 稽核主管 issues each plant's to the 董事長.
  { path: '/admin/summary', section: 'steps', step: 4, label: 'summary:nav', icon: <AuditOutlined />, testId: 'nav-summary', shows: auditAdmin },
  { path: '/admin/access', section: 'settings', label: 'access:nav', icon: <KeyOutlined />, testId: 'nav-access', shows: accessManager },
  { path: MONITOR_PATH, section: 'settings', label: 'monitor:nav', icon: <DashboardOutlined />, testId: 'nav-monitor', shows: (me) => switchesMail(me.role) },
  { path: '/records', section: 'data', label: 'records:nav', icon: <FolderOpenOutlined />, testId: 'nav-records', shows: everyone },
  { path: '/admin/tracking', section: 'data', label: 'tracking:nav', icon: <BarChartOutlined />, testId: 'nav-tracking', shows: (me) => me.seesTracking },
]
const HOME = NAV[0]!

/** Something is wrong now (red), or there is something to see to in time (orange). */
const flagInk = (flag: MonitorNavFlag) => INK[monitorFlagIsUrgent(flag) ? 'red' : 'orange'].color

/**
 * A 發出表單 step's number in place of its icon: a square with the app's 4px corners, purple on pale purple, and solid
 * (white on the primary purple) for the page one is on (使用者 2026-11-24, option B).
 */
function StepNumber({ step, on }: { step: number; on: boolean }) {
  return (
    <span
      aria-hidden
      // antd spaces the label from an icon it knows by this class, as for the other entries' icons.
      className="anticon"
      data-testid={`nav-step-${step}`}
      style={{
        // Above the line that joins the steps (global.css, .csa-nav-steps).
        position: 'relative', zIndex: 1,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', width: 18, height: 18, borderRadius: palette.radius,
        background: on ? palette.primary : palette.selectedBg, color: on ? palette.surface : palette.selectedText,
        fontSize: textSize(11), fontWeight: 600, lineHeight: 1, fontVariantNumeric: 'tabular-nums',
      }}
    >
      {step}
    </span>
  )
}

/**
 * The entry a path belongs to: the longest matching entry path. Anything else (the 自評表 page, opened from 首頁) falls
 * back to 首頁.
 */
function activeEntry(pathname: string): NavEntry {
  return [...NAV].reverse().find((n) => n !== HOME && pathname.startsWith(n.path)) ?? HOME
}

/**
 * The frame of the signed-in pages: the menu down the left, with who is signed in at its foot (opening the language,
 * 回 SyncHub and 登出, AccountMenu), and the page content, which takes the window's whole width on every page (Q114 (6)).
 * Wide screens have no top bar: the page's own heading says where you are (Q114). There the menu folds to its icons
 * from the round button on its edge (#86, #119), the foot to its avatar, and each browser remembers it. Narrow screens keep a
 * slim bar whose button opens the menu as a drawer.
 */
export function AppShell({ children, phoneBar }: { children: ReactNode; phoneBar?: PhoneBar }) {
  const { t, i18n } = useTranslation()
  const siderWidth = SIDER_WIDTH_LONG[i18n.language as Language] ?? SIDER_WIDTH
  const { session, logout } = useAuth()
  const role = useMyAuditRole()
  const tracking = useSeesTracking()
  const assigns = useAssignsSigners()
  const mailSwitch = useMailSwitch()
  const mailHealth = useMailHealth()
  const usageAlerts = useUsageAlerts()
  const tasks = useMyTasks(session?.employee.emp_id, PENDING_COUNT_STALE_MS)
  // A 董事長's 自評彙整 waiting to be signed count with the 待簽 (Q174).
  const summaries = useMySummaries(session?.employee.emp_id, PENDING_COUNT_STALE_MS)
  const { pathname } = useLocation()
  const { token } = theme.useToken()
  // Read on the first render, so a phone does not flash the side menu.
  const wide = useMediaQuery(WIDE)
  const narrow = !wide
  const phone = usePhone()
  const [menuOpen, setMenuOpen] = useState(false)
  const [storedCollapsed, setCollapsed] = useSiderCollapsed()
  const collapsed = wide && storedCollapsed

  const me: Me = { role: role.data ?? undefined, seesTracking: tracking.sees, assigns }
  const visible = NAV.filter((n) => n.shows(me))
  const active = activeEntry(pathname)
  // Only 首頁 carries a count (我的待簽); the steps show none (使用者 2026-11-24).
  const pending = (tasks.data?.length ?? 0) + waitingSummaries(summaries.data ?? []).length
  const countOf = (n: NavEntry) => (n === HOME ? pending : 0)
  const monitorFlag = monitorNavFlag(mailNavFlag(mailHealth.data, mailSwitch.data?.enabled), usageAlerts.data)
  const flagOf = (n: NavEntry) => (n.path === MONITOR_PATH ? monitorFlag : null)
  // 選單上的字先找 menu（越南文、泰文才有：後台頁面的名稱與標籤），再找頁面自己的；頁面讀不到 menu，越南文、泰文介面下照舊全繁中。
  const menuT = ((key: string, options?: Record<string, unknown>) => t([`menu:${key.replace(':', '.')}`, key], options)) as TFunction
  const flagText = (flag: MonitorNavFlag) =>
    flag.kind === 'suspicious' || flag.kind === 'surge' ? menuT(`monitor:flag.${flag.kind}`) : flag.kind === 'off' ? menuT('monitor:flag.mailOff') : mailFlagText(menuT, flag)
  const item = (n: NavEntry, numbered: boolean): ItemType => ({
    key: n.path,
    // Folded, the count rides on the icon instead of the label. The icon box is the row's full height, so the
    // dot drops 12px to the glyph's corner; at the box's top the menu item, which hides its overflow, cut it in half.
    icon: numbered && n.step ? <StepNumber step={n.step} on={n === active} /> : collapsed && (countOf(n) > 0 || flagOf(n)) ? <Badge dot color={flagOf(n) ? flagInk(flagOf(n)!) : undefined} offset={[2, 12]}>{n.icon}</Badge> : n.icon,
    label: (
      <Link to={n.path} data-testid={n.testId} onClick={() => setMenuOpen(false)}>
        <Flex justify="space-between" align="center" gap={8}>
          <span style={{ fontWeight: n === active ? 500 : undefined }}>
            {menuT(n.label)}
          </span>
          {flagOf(n) && (
            <span data-testid={flagOf(n)!.kind === 'off' ? 'nav-monitor-off' : 'nav-monitor-flag'} style={{ fontSize: textSize(12), fontWeight: 400, color: flagInk(flagOf(n)!) }}>
              {flagText(flagOf(n)!)}
            </span>
          )}
          {countOf(n) > 0 && (
            <span data-testid="nav-pending-count" style={{ fontSize: textSize(12), color: palette.textTertiary, fontVariantNumeric: 'tabular-nums' }}>
              {countOf(n)}
              <span style={VISUALLY_HIDDEN}>{t('app.pendingCount')}</span>
            </span>
          )}
        </Flex>
      </Link>
    ),
  })
  // A rule before each part after the first; a part the employee has no page of leaves no rule either. The 發出表單
  // steps get their heading and numbers only when there are two or more: a 廠區管理員's lone 簽核設定 is a plain
  // entry (使用者 2026-11-24). Folded, the headings go and the numbers stay as the icons.
  const part = (section: NavSection, entries: NavEntry[]): ItemType[] => {
    const numbered = section === 'steps' && entries.length > 1
    const shown = entries.map((n) => item(n, numbered))
    const title = SECTION_TITLE[section]
    const headed = title && !collapsed && (section !== 'steps' || numbered)
    return headed
      ? [{
          type: 'group', key: section, className: numbered ? 'csa-nav-steps' : undefined,
          label: <span data-testid={`nav-${section}-title`}>{t(title)}</span>, children: shown,
        }]
      : shown
  }
  const items: ItemType[] = SECTIONS.map((section) => ({ section, entries: visible.filter((n) => n.section === section) }))
    .filter(({ entries }) => entries.length > 0)
    .flatMap(({ section, entries }, i) => [...(i > 0 ? [SECTION_RULE] : []), ...part(section, entries)])
  const envTag = env.envLabel && (
    <span data-testid="env-label" style={{ fontSize: textSize(11), color: palette.textTertiary }}>
      {env.envLabel}
    </span>
  )
  const brandName = (
    <span style={{ display: 'block', fontSize: textSize(18), fontWeight: 700, lineHeight: `${BRAND_LINE}px`, color: palette.text }}>CSA</span>
  )

  const foot = (
    <Flex justify="center" style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 10 }}>
      <AccountMenu compact={collapsed} />
    </Flex>
  )

  // The phone's own menu (mockup 02) with the desktop's parts, headings and order (使用者 2026-12-18) in the phone's own
  // look: icons, no numbers or rules, each entry a row as tall as a fingertip; who is signed in, the language, 回 SyncHub and 登出 stay at the bottom, in reach
  // without opening anything.
  const employee = session?.employee
  const employeeName = employee?.name ?? employee?.emp_id ?? ''
  const language = (SUPPORTED_LANGUAGES as readonly string[]).includes(i18n.language) ? (i18n.language as Language) : SUPPORTED_LANGUAGES[0]
  // The phone's language button opens a list of every language, the one in use ticked: stepping through them one tap at a
  // time left people unsure what it did and how many there were (使用者 2026-12-21).
  const languageItems = SUPPORTED_LANGUAGES.map((code) => ({
    key: code,
    label: LANGUAGE_LABELS[code],
    extra: code === language ? <CheckOutlined /> : undefined,
    style: PHONE_LANGUAGE_ITEM,
    'data-testid': `language-option-${code}`,
  }))
  const closeMenu = () => setMenuOpen(false)
  const phoneNav = (
    <nav aria-label={t('app.menu')} style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="side-nav">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 'none', height: TOP_BAR_HEIGHT, padding: '0 8px 0 16px', borderBottom: `1px solid ${palette.rowLine}` }}>
        <Link to="/" onClick={closeMenu} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: textSize(16), fontWeight: 700, color: palette.text }}>
          {/* The square mark of mockup 02: the system's colour around a form. */}
          <span aria-hidden style={{ width: 30, height: 30, borderRadius: 9, background: palette.primary, color: palette.surface, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: textSize(16) }}>
            <FileTextOutlined />
          </span>
          CSA
        </Link>
        <span style={{ ...PHONE_SUB, ...ELLIPSIS, flex: 1, minWidth: 0 }}>{t('app.brandSub')}</span>
        {envTag}
        <button type="button" onClick={closeMenu} aria-label={t('app.closeMenu')} style={ICON_BUTTON} data-testid="close-menu">
          <CloseOutlined />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 12px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {SECTIONS.map((section) => ({ section, entries: visible.filter((n) => n.section === section) }))
          .filter(({ entries }) => entries.length > 0)
          .map(({ section, entries }) => {
          // As the desktop: 發出自評表 has its heading only over two or more steps.
          const title = SECTION_TITLE[section]
          return (
            <Fragment key={section}>
              {title && (section !== 'steps' || entries.length > 1) && (
                <div style={PHONE_NAV_TITLE} data-testid={`nav-${section}-title`}>
                  {t(title)}
                </div>
              )}
              {entries.map((n) => {
                const flag = flagOf(n)
                return (
                  <Link key={n.path} to={n.path} onClick={closeMenu} aria-current={n === active ? 'page' : undefined} style={n === active ? PHONE_NAV_ITEM_ON : PHONE_NAV_ITEM} data-testid={n.testId}>
                    <span aria-hidden style={{ display: 'inline-flex', fontSize: textSize(16) }}>{n.icon}</span>
                    <span style={{ ...ELLIPSIS, flex: 1, minWidth: 0 }}>{menuT(n.label)}</span>
                    {flag && (
                      <PhoneChip tone={flag.kind === 'off' ? undefined : monitorFlagIsUrgent(flag) ? 'red' : 'orange'} testId={flag.kind === 'off' ? 'nav-monitor-off' : 'nav-monitor-flag'}>
                        {flagText(flag)}
                      </PhoneChip>
                    )}
                    {countOf(n) > 0 && (
                      <PhoneChip tone="orange" testId="nav-pending-count">
                        {countOf(n)}
                        <span style={VISUALLY_HIDDEN}>{t('app.pendingCount')}</span>
                      </PhoneChip>
                    )}
                  </Link>
                )
              })}
            </Fragment>
          )
        })}
      </div>
      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 16px calc(16px + env(safe-area-inset-bottom))', borderTop: `1px solid ${palette.rowLine}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }} data-testid="signed-in-as">
          <PhoneAvatar name={employeeName} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...ELLIPSIS, fontWeight: 700, color: palette.text }}>{employeeName}</div>
            <div style={{ ...PHONE_SUB, ...ELLIPSIS }}>
              {[role.data ? t(`access:role.${role.data}`) : null, employee?.factory_code, employee?.name ? employee.emp_id : null].filter(Boolean).join('・')}
            </div>
          </div>
        </div>
        <div style={PHONE_FOOT_ROW}>
          <Dropdown
            trigger={['click']}
            placement="topLeft"
            menu={{ items: languageItems, selectable: true, selectedKeys: [language], onClick: ({ key }) => applyLanguage(key as Language) }}
          >
            <Button icon={<GlobalOutlined />} style={PHONE_FOOT_BUTTON} aria-label={t('app.languageNow', { language: LANGUAGE_LABELS[language] })} data-testid="language-switcher">
              {LANGUAGE_LABELS[language]}
            </Button>
          </Dropdown>
          <Button icon={<ExportOutlined />} style={PHONE_FOOT_BUTTON} href={env.synchubUrl} data-testid="back-to-synchub">
            {t('app.backToSyncHubShort')}
          </Button>
          <Button icon={<LogoutOutlined />} style={PHONE_FOOT_BUTTON} onClick={logout} data-testid="logout">
            {t('app.logout')}
          </Button>
        </div>
      </div>
    </nav>
  )

  const gutter = narrow ? 16 : 'clamp(24px, 3vw, 44px)'
  const contentPad = phone ? PHONE_CONTENT_PADDING : CONTENT_PADDING
  const toggleLabel = collapsed ? t('app.expandMenu') : t('app.collapseMenu')
  const toggle = (
    <Tooltip title={toggleLabel} placement="right">
      <Button
        shape="circle"
        size="small"
        icon={collapsed ? <RightOutlined /> : <LeftOutlined />}
        aria-label={toggleLabel}
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
        data-testid="toggle-sider"
      />
    </Tooltip>
  )
  const nav = (
    // border-box: with the padding on top of the full height, the foot fell below the window.
    <Flex
      vertical
      style={{
        height: '100%', boxSizing: 'border-box', padding: collapsed ? `${NAV_TOP}px 8px 12px` : `${NAV_TOP}px 10px 12px`,
        '--csa-step-line': palette.selectedBorder,
      } as CSSProperties}
      data-testid="side-nav"
    >
      <Flex align="flex-start" justify={collapsed ? 'center' : undefined} gap={4} style={{ padding: collapsed ? '0 0 12px' : '0 0 12px 10px' }}>
        <Link
          to="/"
          // Folded, the name also carries the environment's label, which is not shown then.
          aria-label={collapsed ? (env.envLabel ? t('app.brandWithEnv', { env: env.envLabel }) : 'CSA') : undefined}
          style={{ display: 'block', flex: collapsed ? undefined : 1, minWidth: 0 }}
          onClick={() => setMenuOpen(false)}
        >
          {/* Folded, the environment's label is only in the link's name: a dot here read like the 待簽 count's. */}
          {brandName}
          {!collapsed && (
            <span style={{ display: 'block', fontSize: textSize(12), color: palette.textTertiary }}>{t('app.brandSub')}</span>
          )}
        </Link>
      </Flex>
      {/* Straddling the menu's edge (the Sider is its positioned parent), folded or not; the drawer has none. */}
      {wide && <div style={{ position: 'absolute', top: TOGGLE_TOP, insetInlineEnd: -(TOGGLE_SIZE + 1) / 2 }}>{toggle}</div>}
      {/* On narrow screens the bar above the page shows it instead. */}
      {wide && !collapsed && envTag && <div style={{ padding: '0 0 12px 10px', marginTop: -8 }}>{envTag}</div>}
      <Menu
        mode="inline"
        inlineCollapsed={collapsed}
        inlineIndent={10}
        selectedKeys={[active.path]}
        items={items}
        style={{ border: 'none', flex: 1, minHeight: 0, overflowY: 'auto' }}
      />
      {foot}
    </Flex>
  )

  return (
    // The cards' padding (antd: paddingLG, small cards paddingSM) for the edge-to-edge tables in global.css.
    <Layout
      style={{
        minHeight: '100vh',
        '--csa-card-pad-lg': `${token.paddingLG}px`,
        '--csa-card-pad-sm': `${token.paddingSM}px`,
        // For a page that runs something to the window's edges or sticks it under the top bar (the phone's answer page).
        '--csa-gutter': typeof gutter === 'number' ? `${gutter}px` : gutter,
        '--csa-content-pad': `${contentPad}px`,
        '--csa-top-bar': narrow ? `${TOP_BAR_HEIGHT}px` : '0px',
      } as CSSProperties}
    >
      {narrow ? (
        <Drawer
          placement="left"
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          size={phone ? PHONE_MENU_WIDTH : siderWidth + 24}
          closable={false}
          aria-label={t('app.menu')}
          styles={{ body: { padding: 0 } }}
        >
          {phone ? phoneNav : nav}
        </Drawer>
      ) : (
        <Layout.Sider
          width={siderWidth}
          collapsedWidth={SIDER_COLLAPSED_WIDTH}
          collapsed={collapsed}
          trigger={null}
          // Above the page, so the half of the fold button that sticks out over it stays clickable.
          style={{ borderInlineEnd: `1px solid ${palette.border}`, position: 'sticky', top: 0, height: '100vh', zIndex: PAGE_CHROME_Z }}
        >
          {nav}
        </Layout.Sider>
      )}
      <Layout>
        {narrow && (
          <Layout.Header
            data-testid="top-bar"
            style={{
              display: 'flex', alignItems: 'center', gap: 8, background: palette.surface, borderBottom: `1px solid ${palette.border}`,
              position: 'sticky', top: 0, zIndex: PAGE_CHROME_Z,
            }}
          >
            {phone && phoneBar ? (
              <>
                {phoneBar.backTo ? (
                  <Link
                    to={phoneBar.backTo}
                    onClick={
                      phoneBar.onBack &&
                      ((e) => {
                        e.preventDefault()
                        phoneBar.onBack!()
                      })
                    }
                    aria-label={phoneBar.backLabel} data-testid="phone-back" style={PHONE_BACK_STYLE}>
                    <ArrowLeftOutlined />
                  </Link>
                ) : (
                  <Button type="text" icon={<MenuOutlined />} aria-label={t('app.openMenu')} onClick={() => setMenuOpen(true)} data-testid="open-menu" />
                )}
                <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
                  <div style={PHONE_TITLE_STYLE} data-testid="phone-title">
                    {phoneBar.title}
                  </div>
                  {phoneBar.subtitle && <div style={PHONE_SUBTITLE_STYLE}>{phoneBar.subtitle}</div>}
                </div>
                {phoneBar.extra}
              </>
            ) : (
              <>
                <Button type="text" icon={<MenuOutlined />} aria-label={t('app.openMenu')} onClick={() => setMenuOpen(true)} data-testid="open-menu" />
                <Link to="/" style={{ fontSize: textSize(17), fontWeight: 700, color: palette.text }}>
                  CSA
                </Link>
                <span style={{ flex: 1 }} />
                {envTag}
                {phone && <PhoneAvatar name={employeeName} size={32} />}
              </>
            )}
          </Layout.Header>
        )}
        {/* Side gutters grow with the window, as the design's 22–44px; the bottom stays CONTENT_PADDING for useFillToBottom. */}
        <Layout.Content
          style={{
            paddingBlock: contentPad,
            paddingInline: gutter,
          }}
        >
          <Flex vertical gap={phone ? PHONE_CONTENT_GAP : 16}>
            {children}
          </Flex>
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
