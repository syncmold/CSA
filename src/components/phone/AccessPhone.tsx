import { BankOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Select, Spin } from 'antd'
import dayjs from 'dayjs'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CHANGE_LOG_LIMIT, type AccessMember } from '../../api/access'
import type { ChangeAction } from '../../api/accessModel'
import type { AuditRole } from '../../api/employee'
import type { Plant } from '../../api/plants'
import {
  accessWriteError, admitsPeople, AUDIT_ROLES, byMemberPlant, CHANGE_ACTIONS, changeText, filterLog, filterMembers, mayEditPlantRights, personLabel, plantById, plantRoster, plantText,
  viewedPlants, type PlantRoster,
} from '../../domain/access'
import { errorText } from '../../domain/errors'
import { shownPlantCode } from '../../domain/plantChoice'
import { listLoading } from '../../domain/lists'
import { useAccessMembers, useChangeLog } from '../../hooks/useAccess'
import { useMyAuditRole } from '../../hooks/useMyAuditRole'
import { INK, palette, textSize } from '../../theme'
import { AccessGuidePhone } from '../AccessGuide'
import { MemberDialogs, operatorText, useCoordinatorWrites, type MemberDialog } from '../AccessModals'
import { AppShell } from '../AppShell'
import { CoordinatorModal } from '../PlantCoordinators'
import { useWriteToast } from '../useWriteToast'
import {
  ICON_BUTTON, PHONE_BUTTON, PHONE_LABEL, PHONE_NUM, PHONE_SUB, PHONE_UI, PhoneAvatar, PhoneCard, PhoneChip, PhoneHero, PhoneList, PhoneMore, PhoneRow, PhoneSheet, PhoneTabs,
  type PhoneTone,
} from './kit'

type Tab = 'members' | 'log' | 'guide'

/** Each role's chip, as the mockup colours them: the audit office blue, the 系統維護員 purple, everyone else grey. */
const ROLE_TONE: Record<AuditRole, PhoneTone> = { signer: 'grey', audit_staff: 'blue', audit_admin: 'blue', system_maintainer: 'purple' }
/** The people and the log entries shown before 「再看」. */
const PEOPLE_SHOWN = 20
const LOG_SHOWN = 30
/** A row names this many of a person's plants; more are counted (the sheet lists them all). */
const PLANTS_NAMED = 4
/** A tab's white block of filters sits flush under the tabs: it takes back the gap the page puts between its parts. */
const UNDER_TABS: CSSProperties = { marginTop: -12 }
const CONTROL: CSSProperties = { height: PHONE_UI.controlHeight, fontSize: textSize(13) }

const lastLogin = (at: string) => dayjs(at).format(dayjs(at).isSame(dayjs(), 'year') ? 'MM-DD HH:mm' : 'YYYY-MM-DD HH:mm')
const stamp = (at: string) => dayjs(at).format('YYYY-MM-DD HH:mm')

/**
 * 人員管理 on a phone (mockup 23): the page's three tabs under the top bar, whose ＋ is 加入人員. 人員 is one row a person
 * (who, where from, when last here, and their role in its colour); tapping a row opens what the desktop's row offers
 * (編輯, 廠區權限, 從名單移除) with the plants they view and run. 廠區管理員, the desktop's second card, is a row under the list
 * that opens the plants one a row. 異動紀錄 and 權限說明 are lists too. The dialogs and what they write are the desktop's.
 */
export function AccessPhone({ master, accessAll, plantsError }: { master: Plant[] | undefined; accessAll: boolean; plantsError: string | null }) {
  const { t } = useTranslation('access')
  const [tab, setTab] = useState<Tab>('members')
  const members = useAccessMembers()
  const myRole = useMyAuditRole().data
  const { holder, messageApi } = useWriteToast((e) => accessWriteError(t, e))
  const [dialog, setDialog] = useState<MemberDialog>(null)
  const plants = master ?? []
  const all = useMemo(() => members.data ?? [], [members.data])
  const notices = (accessAll || plantsError) && (
    <>
      {accessAll && <Alert type="warning" showIcon title={t('accessAllWarning')} data-testid="access-all-warning" />}
      {plantsError && <Alert type="warning" showIcon title={plantsError} />}
    </>
  )

  return (
    <AppShell
      phoneBar={{
        title: t('title'),
        // Only a 系統維護員 lets people in (Q150).
        extra: admitsPeople(myRole) ? (
          <button
            type="button"
            style={ICON_BUTTON}
            aria-label={t('add')}
            onClick={() => {
              setTab('members')
              setDialog({ kind: 'add' })
            }}
            data-testid="access-add"
          >
            <PlusOutlined />
          </button>
        ) : undefined,
      }}
    >
      {holder}
      <PhoneTabs<Tab>
        label={t('title')}
        value={tab}
        onChange={setTab}
        items={[
          { key: 'members', label: t('tabs.members'), count: members.data?.length, testId: 'access-tab-members' },
          { key: 'log', label: t('tabs.log'), testId: 'access-tab-log' },
          { key: 'guide', label: t('tabs.guide'), testId: 'access-tab-guide' },
        ]}
      />
      {tab === 'members' && (
        <MembersPhone
          members={all}
          loading={listLoading(members) || !master}
          error={members.isError ? errorText(members.error) : null}
          plants={plants}
          ready={Boolean(members.data && master)}
          myRole={myRole}
          notices={notices}
          onDialog={setDialog}
          messageApi={messageApi}
        />
      )}
      {tab === 'log' && <LogPhone master={master} notices={notices} />}
      {tab === 'guide' && (
        <>
          {notices}
          <AccessGuidePhone initial={myRole ?? undefined} />
        </>
      )}
      <MemberDialogs dialog={dialog} onDialog={setDialog} members={all} plants={plants} myRole={myRole} messageApi={messageApi} />
    </AppShell>
  )
}

function MembersPhone({
  members,
  loading,
  error,
  plants,
  ready,
  myRole,
  notices,
  onDialog,
  messageApi,
}: {
  members: AccessMember[]
  loading: boolean
  error: string | null
  plants: Plant[]
  /** The people and the plant master are both in: only then are the plants and who runs them shown. */
  ready: boolean
  myRole: AuditRole | null | undefined
  notices: ReactNode
  onDialog: (dialog: MemberDialog) => void
  messageApi: Parameters<typeof useCoordinatorWrites>[0]
}) {
  const { t } = useTranslation('access')
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<AuditRole | null>(null)
  const [plantCode, setPlantCode] = useState<string | null>(null)
  const [shownCount, setShownCount] = useState(PEOPLE_SHOWN)
  /** The person whose sheet is open, by 工號: the sheet reads them from the list, so it follows a save. */
  const [openId, setOpenId] = useState<string | null>(null)
  const [plantsOpen, setPlantsOpen] = useState(false)
  // In the 廠區 filter's order, then by 工號, as the desktop's table starts out.
  const matching = useMemo(
    () => filterMembers(members, { query, identity: role, plantCode }).sort(byMemberPlant(plants.map((p) => p.factory_code))),
    [members, query, role, plantCode, plants],
  )
  const shown = matching.slice(0, shownCount)
  const open = members.find((m) => m.emp_id === openId) ?? null
  const codes = (ids: string[]) => {
    const named = ids.slice(0, ids.length > PLANTS_NAMED ? PLANTS_NAMED - 1 : PLANTS_NAMED).map((id) => {
      // 其他公司 has no code to show (GLOSSARY): its name stands in.
      const p = plantById(id, plants)
      return p ? shownPlantCode(p.factory_code, p.name) || p.name : id
    }).join(t('common:listSep'))
    return ids.length > PLANTS_NAMED ? t('phone.plantsMany', { plants: named, count: ids.length }) : named
  }
  const roster = ready ? plantRoster(plants, members) : []
  const missing = roster.filter((r) => !r.coordinator).length

  return (
    <>
      <PhoneHero sticky style={UNDER_TABS} testId="access-people">
        <Input
          allowClear
          placeholder={t('search')}
          aria-label={t('search')}
          prefix={<SearchOutlined style={{ color: palette.textTertiary }} />}
          onChange={(e) => {
            setQuery(e.target.value)
            setShownCount(PEOPLE_SHOWN)
          }}
          style={CONTROL}
          data-testid="access-search"
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <Select<AuditRole | null>
            value={role}
            onChange={(v) => {
              setRole(v)
              setShownCount(PEOPLE_SHOWN)
            }}
            aria-label={t('column.role')}
            style={{ ...CONTROL, flex: 1, minWidth: 0 }}
            data-testid="access-role-filter"
            options={[{ value: null, label: t('allRoles') }, ...AUDIT_ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))]}
          />
          <Select<string | null>
            value={plantCode}
            onChange={(v) => {
              setPlantCode(v)
              setShownCount(PEOPLE_SHOWN)
            }}
            aria-label={t('column.plant')}
            style={{ ...CONTROL, flex: 1, minWidth: 0 }}
            popupMatchSelectWidth={false}
            data-testid="access-plant-filter"
            options={[{ value: null, label: t('allPlants') }, ...plants.map((p) => ({ value: p.factory_code, label: plantText(p) }))]}
          />
        </div>
      </PhoneHero>
      {notices}
      {error ? (
        <Alert type="warning" showIcon title={error} />
      ) : loading ? (
        <Spin style={{ alignSelf: 'center', margin: 24 }} />
      ) : shown.length === 0 ? (
        <PhoneCard testId="access-members">
          <span style={{ ...PHONE_SUB, textAlign: 'center' }}>{t('empty')}</span>
        </PhoneCard>
      ) : (
        <PhoneList testId="access-members">
          {shown.map((m) => {
            const views = viewedPlants(m)
            return (
              <PhoneRow
                key={m.emp_id}
                testId={`access-member-${m.emp_id}`}
                onClick={() => setOpenId(m.emp_id)}
                lead={<PhoneAvatar name={m.name ?? m.emp_id} />}
                title={
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                    <b data-testid="access-member-name">{m.name ?? <span style={{ fontWeight: 400, color: palette.textTertiary }}>{t('unknownName')}</span>}</b>
                    <span style={{ ...PHONE_SUB, ...PHONE_NUM, fontWeight: 400 }}>{[m.factory_code, m.emp_id].filter(Boolean).join('・')}</span>
                  </span>
                }
                sub={m.last_login_at ? t('phone.lastLogin', { at: lastLogin(m.last_login_at) }) : t('neverLoggedIn')}
                below={
                  (views.length > 0 || m.coordinator_plant_ids.length > 0) && (
                    <span style={PHONE_SUB}>
                      {[views.length > 0 && t('phone.viewPlants', { plants: codes(views) }), m.coordinator_plant_ids.length > 0 && t('phone.runPlants', { plants: codes(m.coordinator_plant_ids) })]
                        .filter(Boolean)
                        .join('・')}
                    </span>
                  )
                }
                trail={<PhoneChip tone={ROLE_TONE[m.audit_role]} testId="access-member-role">{t(`role.${m.audit_role}`)}</PhoneChip>}
              />
            )
          })}
        </PhoneList>
      )}
      {!error && !loading && matching.length > shown.length && (
        <PhoneMore onClick={() => setShownCount(matching.length)} testId="access-members-more">
          {t('phone.morePeople', { count: matching.length - shown.length })}
        </PhoneMore>
      )}
      {ready && (
        <PhoneList>
          <PhoneRow
            testId="access-plants"
            onClick={() => setPlantsOpen(true)}
            lead={<BankOutlined aria-hidden style={{ flex: 'none', fontSize: textSize(18), color: INK.orange.color }} />}
            title={<b>{t('plants.title')}</b>}
            sub={
              <>
                {t('plants.summary', { count: roster.length })}
                {missing > 0 && <span style={{ color: INK.orange.color }}>{`${t('common:commaSep')}${t('plants.missing', { count: missing })}`}</span>}
              </>
            }
          />
        </PhoneList>
      )}
      <MemberSheet member={open} plants={plants} myRole={myRole} onClose={() => setOpenId(null)} onDialog={onDialog} />
      <PlantsSheet open={plantsOpen} onClose={() => setPlantsOpen(false)} roster={roster} members={members} plants={plants} messageApi={messageApi} />
    </>
  )
}

/** One line of a sheet: what it is in grey, then its value. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
      <span style={{ ...PHONE_LABEL, flex: 'none', width: 72 }}>{label}</span>
      <span style={{ flex: 1, minWidth: 0, fontSize: textSize(13), lineHeight: 1.5, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  )
}

/** A person's sheet: what the desktop's row and its 建立資訊 say, then the row's buttons for whoever may use them. */
function MemberSheet({
  member,
  plants,
  myRole,
  onClose,
  onDialog,
}: {
  member: AccessMember | null
  plants: Plant[]
  myRole: AuditRole | null | undefined
  onClose: () => void
  onDialog: (dialog: MemberDialog) => void
}) {
  const { t } = useTranslation('access')
  const names = (ids: string[]) => ids.map((id) => { const p = plantById(id, plants); return p ? plantText(p) : id }).join(t('common:listSep'))
  const go = (dialog: MemberDialog) => {
    onClose()
    onDialog(dialog)
  }
  const edits = admitsPeople(myRole)
  const rights = member ? mayEditPlantRights(myRole, member) : false
  return (
    <PhoneSheet
      open={Boolean(member)}
      onClose={onClose}
      title={member ? personLabel(member.emp_id, member.name) : ''}
      closeLabel={t('rights.close')}
      testId="access-member-sheet"
      footer={
        member && (edits || rights) ? (
          <>
            {rights && (
              <Button style={{ ...PHONE_BUTTON, flex: 1 }} onClick={() => go({ kind: 'rights', member })} data-testid="access-plant-rights">
                {t('plantRights')}
              </Button>
            )}
            {edits && (
              <Button type="primary" style={{ ...PHONE_BUTTON, flex: 1 }} onClick={() => go({ kind: 'edit', member })} data-testid="access-edit">
                {t('edit')}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {member && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Fact label={t('column.role')}>
              <PhoneChip tone={ROLE_TONE[member.audit_role]}>{t(`role.${member.audit_role}`)}</PhoneChip>
            </Fact>
            <Fact label={t('column.plant')}>{member.factory_code ?? '—'}</Fact>
            <Fact label={t('column.lastLogin')}>{member.last_login_at ? stamp(member.last_login_at) : t('neverLoggedIn')}</Fact>
            {viewedPlants(member).length > 0 && <Fact label={t('rights.viewTitle')}>{names(viewedPlants(member))}</Fact>}
            {member.coordinator_plant_ids.length > 0 && <Fact label={t('plants.title')}>{names(member.coordinator_plant_ids)}</Fact>}
            {member.note && <Fact label={t('form.note')}>{member.note}</Fact>}
            <Fact label={t('created.added')}>
              {t('source.added', {
                at: dayjs(member.added_at).format('YYYY-MM-DD'),
                by: operatorText(t, member.added_by_emp_id, member.added_by_name ?? member.added_by_emp_id ?? ''),
              })}
            </Fact>
          </div>
          {edits && (
            <Button type="link" danger style={{ alignSelf: 'flex-start', paddingInline: 0, height: 36, fontSize: textSize(13) }} onClick={() => go({ kind: 'remove', member })} data-testid="access-remove">
              {t('removeFromList')}
            </Button>
          )}
        </>
      )}
    </PhoneSheet>
  )
}

/** 廠區管理員: each plant of the master a row with who runs it (未指定 in orange); a row opens the desktop's dialog. */
function PlantsSheet({
  open,
  onClose,
  roster,
  members,
  plants,
  messageApi,
}: {
  open: boolean
  onClose: () => void
  roster: PlantRoster[]
  members: AccessMember[]
  plants: Plant[]
  messageApi: Parameters<typeof useCoordinatorWrites>[0]
}) {
  const { t } = useTranslation('access')
  const writes = useCoordinatorWrites(messageApi)
  const [query, setQuery] = useState('')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const q = query.trim().toLowerCase()
  // By the plant or by who runs it (the desktop's 管理員 filter).
  const shown = roster.filter((r) => !q || plantText(r.plant).toLowerCase().includes(q) || (r.coordinator ? personLabel(r.coordinator.emp_id, r.coordinator.name).toLowerCase().includes(q) : false))
  const picked = roster.find((r) => r.plant.id === pickedId) ?? null
  return (
    <PhoneSheet open={open} onClose={onClose} title={t('plants.title')} closeLabel={t('rights.close')} testId="access-plants-sheet">
      <Input
        allowClear
        placeholder={t('phone.plantSearch')}
        aria-label={t('phone.plantSearch')}
        prefix={<SearchOutlined style={{ color: palette.textTertiary }} />}
        onChange={(e) => setQuery(e.target.value)}
        style={{ ...CONTROL, flex: 'none' }}
        data-testid="access-plant-search"
      />
      {shown.length ? (
        <PhoneList testId="access-plant-cells" style={{ flex: 'none' }}>
          {shown.map((r) => (
            <PhoneRow
              key={r.plant.id}
              testId={`access-plant-${r.plant.factory_code}`}
              onClick={() => setPickedId(r.plant.id)}
              title={plantText(r.plant)}
              sub={r.viewers.length > 0 ? t('plants.viewers', { names: r.viewers.map((v) => v.name ?? v.emp_id).join(t('common:listSep')) }) : undefined}
              trail={
                <span style={{ flex: 'none', maxWidth: '45%', fontSize: textSize(12), color: r.coordinator ? palette.textSecondary : INK.orange.color, overflowWrap: 'anywhere', textAlign: 'end' }} data-testid="access-plant-coordinator">
                  {r.coordinator ? (r.coordinator.name ?? r.coordinator.emp_id) : t('plants.none')}
                </span>
              }
            />
          ))}
        </PhoneList>
      ) : (
        <span style={{ ...PHONE_SUB, textAlign: 'center', padding: 12 }} data-testid="access-plant-empty">{t('plants.noMatch')}</span>
      )}
      {picked && <CoordinatorModal roster={picked} members={members} plants={plants} onSet={writes.onSet} onRemove={writes.onRemove} onClose={() => setPickedId(null)} />}
    </PhoneSheet>
  )
}

/** 異動紀錄: who was changed, what changed, and under it when and by whom; the newest first, more on 「再看」. */
function LogPhone({ master, notices }: { master: Plant[] | undefined; notices: ReactNode }) {
  const { t } = useTranslation('access')
  const log = useChangeLog()
  const plants = master ?? []
  const loading = listLoading(log) || !master
  const [query, setQuery] = useState('')
  const [action, setAction] = useState<ChangeAction | null>(null)
  const [shownCount, setShownCount] = useState(LOG_SHOWN)
  const matching = useMemo(() => filterLog(log.data ?? [], { query, action }), [log.data, query, action])
  const shown = matching.slice(0, shownCount)

  return (
    <>
      <PhoneHero sticky style={UNDER_TABS}>
        <Input
          allowClear
          placeholder={t('log.search')}
          aria-label={t('log.search')}
          prefix={<SearchOutlined style={{ color: palette.textTertiary }} />}
          onChange={(e) => {
            setQuery(e.target.value)
            setShownCount(LOG_SHOWN)
          }}
          style={CONTROL}
          data-testid="access-log-search"
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Select<ChangeAction | null>
            value={action}
            onChange={(v) => {
              setAction(v)
              setShownCount(LOG_SHOWN)
            }}
            aria-label={t('log.allActions')}
            style={{ ...CONTROL, flex: 1, minWidth: 0 }}
            data-testid="access-log-action"
            options={[{ value: null, label: t('log.allActions') }, ...CHANGE_ACTIONS.map((a) => ({ value: a, label: t(`log.action.${a}`) }))]}
          />
          <span style={{ ...PHONE_SUB, flex: 'none' }}>{t('log.limit', { count: CHANGE_LOG_LIMIT })}</span>
        </div>
      </PhoneHero>
      {notices}
      {log.isError ? (
        <Alert type="warning" showIcon title={errorText(log.error)} />
      ) : loading ? (
        <Spin style={{ alignSelf: 'center', margin: 24 }} />
      ) : shown.length === 0 ? (
        <PhoneCard testId="access-log">
          <span style={{ ...PHONE_SUB, textAlign: 'center' }}>{t('log.empty')}</span>
        </PhoneCard>
      ) : (
        <PhoneList testId="access-log">
          {shown.map((r) => {
            const c = changeText(r, t, plants)
            const actor = r.actor_emp_id ? operatorText(t, r.actor_emp_id, personLabel(r.actor_emp_id, r.actor_name)) : t('byCommand')
            return (
              <PhoneRow
                key={r.id}
                top
                testId="access-log-row"
                title={personLabel(r.target_emp_id, r.target_name)}
                below={
                  <>
                    <span style={{ fontSize: textSize(12), lineHeight: 1.5, color: palette.textSecondary, overflowWrap: 'anywhere' }} data-testid="access-log-content">
                      <b style={{ color: palette.text }}>{c.action}</b>
                      {'　'}
                      {c.before && c.after ? `${c.before} → ${c.after}` : c.before || c.after}
                    </span>
                    <span style={{ ...PHONE_SUB, ...PHONE_NUM }}>{`${stamp(r.changed_at)}・${t('log.actor')} ${actor}`}</span>
                  </>
                }
              />
            )
          })}
        </PhoneList>
      )}
      {!log.isError && !loading && matching.length > shown.length && (
        <PhoneMore onClick={() => setShownCount(shownCount + LOG_SHOWN)} testId="access-log-more">
          {t('phone.moreRows', { count: matching.length - shown.length })}
        </PhoneMore>
      )}
      <div style={{ ...PHONE_SUB, textAlign: 'center' }}>{t('log.footnote')}</div>
    </>
  )
}
