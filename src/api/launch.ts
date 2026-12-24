// 自評表發起 (#12；讀自評範本 Q165): the 發起畫面's reads and the launch itself. Which combinations exist (the year's
// 範本選用), which 版本 each would issue, whether each one's route can be launched (every 關卡 指派 on the route, Q147),
// who may launch and the once-a-year-per-combination rule are all decided in the database (`tpl_launch_candidates`,
// `tpl_launch_cycle`, Q89, Q119, Q158 (4)(5)); this file shapes requests and, since the database cannot reach OMS,
// asks OMS's channel who on the routes has left (Q147 (4)).
import { notEmployed } from '../domain/employment'
import type { LaunchCheck } from './approvalRoutes'
import type { TemplateComponent } from './templates'
import { lookUpPeople, omsCouldNotAnswer } from './people'
import { supabase } from './supabase'

/** Why a combination cannot be launched, as the database says it; null＝it can be (or already was this year). */
export type LaunchProblem = 'unset' | 'no_effective' | 'no_route' | 'not_ready' | 'no_coordinator'

/**
 * One 廠區 × 評估類別 of a year: the 自評範本 the plant chose for it and whether it can be launched. A row the plant has
 * not chosen a template for yet (`unset`) has no template; one marked 本廠沒有 is not listed at all.
 */
export interface LaunchCandidate {
  category_id: string
  /** The 評估類別: its 組成要素 and, under 控制作業, the 作業循環 (null for the other four). */
  component: TemplateComponent
  cycle: string | null
  category_position: number
  /** The chosen 自評範本; all three null while the plant has not chosen (`unset`). */
  template_id: string | null
  template_code: string | null
  template_name: string | null
  /** The 版本 a launch issues (the 生效 one), or the one issued when this year was launched; null without one. */
  version_no: number | null
  plant_id: string
  factory_code: string
  plant_name: string
  /** The 範本 × 廠區's route (one at most, Q137 (6)), or null when there is none. */
  route_id: string | null
  /** How many 關卡 the route has (0 without one). */
  step_count: number
  /**
   * null＝can be launched; `unset`＝no 自評範本 chosen; `no_effective`＝the template has no 生效 version; `no_route`＝no
   * route; `not_ready`＝the route fails the 發起檢查; `no_coordinator`＝the plant has no 廠區管理員.
   */
  problem: LaunchProblem | null
  /** The route's 發起檢查; null when there is no route. */
  launch_check: LaunchCheck | null
  /** The years this 廠區 × 評估類別 has been launched in; each year once (Q119). */
  launched_years: number[]
}

/**
 * A 年度作業's two 截止日 (Q195): `plant` for the 關卡 before 台北稽核人員, `audit` from that 關卡 to 結案. Which one a
 * 自評表 or a person goes by is the database's to say (step_due_date); here they are only entered and shown.
 */
export interface DueDates {
  plant: string
  audit: string
}

/** A launched 年度作業 and how many 自評表 it issued. */
export interface LaunchedCycle {
  year: number
  due: DueDates
  assessments: number
}

export interface Combo {
  template_id: string
  plant_id: string
}

/** A 關卡 on a route whose 簽核人 OMS says is not 在職: the launch is refused until someone else is 分派 there (Q147 (4)). */
export interface DepartedSigner {
  template_id: string
  template_code: string
  template_name: string
  plant_id: string
  factory_code: string
  plant_name: string
  step_id: string
  /** The 關卡's name and 分流 (null＝匯流後). */
  step: string
  branch_unit_name: string | null
  /** 連動標記: a 連動關卡's 簽核人 is changed in 權限管理, not on the route. */
  link: string | null
  emp_id: string
  /** CSA's own copy of the name; null when CSA has never had it. */
  name: string | null
}

/** What a launch comes to: `tpl_launch_cycle`'s answer. A refusal changes nothing. */
export type LaunchResult =
  | {
      ok: true
      cycle_id: string
      /** The year already had its 年度作業: these were added to it, with its two 截止日. */
      top_up: boolean
      plant_due_date: string
      due_date: string
      assessments: number
      /** false when OMS did not answer: launched all the same, without checking who has left (Q147 (4)). */
      checked: boolean
    }
  | { ok: false; error: 'no_combos' }
  | { ok: false; error: 'already_launched'; launched: LaunchCandidate[] }
  | { ok: false; error: 'missing_route'; missing: LaunchCandidate[] }
  | { ok: false; error: 'invalid_combo'; invalid: unknown[] }
  | { ok: false; error: 'departed_signers'; departed: DepartedSigner[] }

/** `year`'s candidates in 廠區代碼, 評估類別 order; empty for anyone who cannot read the 自評範本 (RLS). */
export async function fetchLaunchCandidates(year: number): Promise<LaunchCandidate[]> {
  const { data, error } = await supabase.rpc('tpl_launch_candidates', { p_year: year })
  if (error) throw error
  return data as LaunchCandidate[]
}

/** Every launched 年度作業, latest first. */
export async function fetchLaunchedCycles(): Promise<LaunchedCycle[]> {
  const { data, error } = await supabase
    .from('annual_cycle')
    .select('year,plant_due_date,due_date,assessment(count)')
    .order('year', { ascending: false })
    .returns<{ year: number; plant_due_date: string; due_date: string; assessment: { count: number }[] }[]>()
  if (error) throw error
  return data.map((c) => ({ year: c.year, due: { plant: c.plant_due_date, audit: c.due_date }, assessments: c.assessment[0]?.count ?? 0 }))
}

/**
 * How many 工號 go to OMS's channel in one request: what the CSA backend lets a 稽核主管 ask at once (people_lookup_limit,
 * and the backend's MAX_LOOKUP). A whole year's routes take a few requests out of OMS's daily allowance.
 */
const LOOKUP_BATCH = 200

/** Of these 工號, the ones OMS says are not 在職; null when OMS could not answer (down, over its daily limit, key trouble). */
async function notEmployedOf(empIds: readonly string[]): Promise<string[] | null> {
  try {
    const left: string[] = []
    for (let i = 0; i < empIds.length; i += LOOKUP_BATCH) left.push(...notEmployed(await lookUpPeople(empIds.slice(i, i + LOOKUP_BATCH))))
    return left
  } catch (error) {
    // Only OMS not answering launches without the check; CSA refusing (not_allowed, too_many…) stops the launch.
    if (omsCouldNotAnswer(error)) return null
    throw error
  }
}

/**
 * Launches `year` for exactly these combinations, or tops it up when it already has its 年度作業 (then `due` is not
 * used: a year keeps its two 截止日). The database checks everything again and copies each route's 簽核人 onto the 自評表
 * (Q147). It cannot reach OMS, so the people those routes would put on the 自評表 are looked up here, once, and whoever
 * is not 在職 goes along: the database then refuses, naming them. With no answer from OMS it launches all the same,
 * unchecked, and says so (`checked`).
 */
export async function launchCycle(year: number, due: DueDates, combos: Combo[]): Promise<LaunchResult> {
  const signers = await supabase.rpc('tpl_launch_signers', { p_combos: combos })
  if (signers.error) throw signers.error
  const departed = await notEmployedOf(signers.data as string[])

  const { data, error } = await supabase.rpc('tpl_launch_cycle', {
    p_year: year, p_plant_due_date: due.plant, p_due_date: due.audit, p_combos: combos, p_departed: departed ?? [], p_checked: departed !== null,
  })
  if (error) throw error
  return data as LaunchResult
}
