// 題庫停用、流程帶到自評範本（Q165，scripts/tpl/carry-routes.mjs），以及切換之後照「下次發起年度」算的幾個讀取：
// 待指派（my_assignment_todo）、追蹤總覽的範本（tracking_template）、移除放行名單前的影響（access_removal_impact）。
// 轉換會把全庫的題庫改成停用，「下次發起年度」也是全庫一個值，在共用的資料庫裡做會改到別的測試檔正在用的資料，
// 所以在自己的資料庫上測（migratedDb）。要能以超級使用者直接連 Postgres 並建資料庫：連不到時跳過（同 audit_chief_sync）。
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error 部署指令共用的 .mjs，沒有型別宣告
import { carryRoutes } from '../../scripts/tpl/carry-routes.mjs'
import { migratedDb } from './helpers'

const EMP = { chief: 'CHIEF', auditor: 'TAIPEI', s1: 'S1', s2: 'S2', gone: 'GONE', coord: 'COORD' }

let temp: Awaited<ReturnType<typeof migratedDb>> = null
let db: Client | null = null
const ID: Record<string, string> = {}

const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db!.query(sql, params)).rows as T[]
const id = async (sql: string, params: unknown[] = []): Promise<string> => (await rows<{ id: string }>(`${sql} returning id`, params))[0]!.id

/** Read as the signed-in `empId`, the way PostgREST runs a request. */
async function readAs<T = Record<string, unknown>>(empId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db!.query('begin')
  try {
    await db!.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', app_metadata: { emp_id: empId } })])
    await db!.query('set local role authenticated')
    return (await db!.query(sql, params)).rows as T[]
  } finally {
    await db!.query('rollback')
  }
}

type Branch = [unit: string, checker: string | null, manager?: string | null]

/** 一條流程的關卡：每個單位一條分流（自行檢查人員 → 部門主管），匯流後台北稽核人員、稽核主管。 */
async function steps(routeId: string, branches: Branch[]): Promise<void> {
  let position = 0
  for (const [unit, checker, manager = null] of branches) {
    await db!.query(
      `insert into public.route_step (route_id, position, name, step_group, signer_emp_id, editable_unit_id, branch_unit_id)
       values ($1, $2, '自行檢查人員', 'plant', $4, $3, $3), ($1, $2 + 1, '部門主管', 'plant', $5, null, $3)`,
      [routeId, position + 1, ID[unit], checker, manager],
    )
    position += 2
  }
  await db!.query(
    `insert into public.route_step (route_id, position, name, step_group, signer_emp_id, link)
     values ($1, $2, '台北稽核人員', 'audit_review', $3, 'taipei_auditor'), ($1, $2 + 1, '稽核主管', 'audit_review', $4, 'audit_chief')`,
    [routeId, position + 1, EMP.auditor, EMP.chief],
  )
}

/** 一份題庫（一章、每個單位一題）和它在這個廠區的流程。 */
async function oldTemplate(key: string, code: string, name: string, plant: string, branches: Branch[]): Promise<void> {
  ID[key] = await id(
    `insert into public.questionnaire_template (code, name, layout, status, all_plants, component)
     values ($1, $2, 'control_activity', 'active', false, 'control_activities')`,
    [code, name],
  )
  await db!.query(`insert into public.template_plant (template_id, factory_code) values ($1, $2)`, [ID[key], plant.toUpperCase()])
  const section = await id(`insert into public.template_section (template_id, position, name) values ($1, 1, '第一章')`, [ID[key]])
  for (const [i, [unit]] of branches.entries()) {
    const point = await id(`insert into public.control_point (section_id, position, text) values ($1, $2, $3)`, [section, i + 1, `${code} 第 ${i + 1} 題`])
    await db!.query(`insert into public.control_point_unit (control_point_id, position, assessing_unit_id) values ($1, 1, $2)`, [point, ID[unit]])
  }
  ID[`${key}Route`] = await id(`insert into public.approval_route (template_id, plant_id) values ($1, $2)`, [ID[key], ID[plant]])
  await steps(ID[`${key}Route`]!, branches)
}

/** 一份自評範本，第 1 版生效：一章，每個單位一題（要素類給整份的單位）。 */
async function tplTemplate(key: string, code: string, component: string, cycle: string | null, units: string[], sourceCodes: string[], elementUnit: string | null = null): Promise<void> {
  const category = (await rows<{ id: string }>(
    `select id from public.tpl_category where component = $1::public.control_component and cycle is not distinct from $2`, [component, cycle],
  ))[0]!.id
  ID[`${key}Category`] = category
  ID[key] = await id(`insert into public.tpl_template (code, name, category_id) values ($1, $2, $3)`, [code, `${code} 範本`, category])
  const version = await id(
    `insert into public.tpl_version (template_id, no, status, element_unit_id, source_codes) values ($1, 1, 'effective', $2, $3)`,
    [ID[key], elementUnit ? ID[elementUnit] : null, sourceCodes],
  )
  const section = await id(`insert into public.tpl_section (version_id, key, position, name) values ($1, gen_random_uuid(), 1, '第一章')`, [version])
  for (const [i, unit] of (units.length ? units : [null]).entries()) {
    const point = await id(
      `insert into public.tpl_control_point (section_id, key, position, text) values ($1, gen_random_uuid(), $2, $3)`, [section, i + 1, `${code} 第 ${i + 1} 題`],
    )
    if (unit) await db!.query(`insert into public.tpl_control_point_unit (control_point_id, position, assessing_unit_id) values ($1, 1, $2)`, [point, ID[unit]])
  }
}

const choose = (plant: string, tpl: string) =>
  db!.query(`insert into public.tpl_selection (year, plant_id, category_id, template_id) values (2031, $1, $2, $3)`, [ID[plant], ID[`${tpl}Category`], ID[tpl]])

/** 這個廠區 × 自評範本的流程：[分流的單位（匯流後是 null）, 關卡, 簽核人]，照關卡順序。 */
async function tplRoute(plant: string, tpl: string): Promise<[string | null, string, string | null][] | null> {
  const found = await rows<{ id: string }>(`select id from public.approval_route where plant_id = $1 and tpl_template_id = $2`, [ID[plant], ID[tpl]])
  if (!found.length) return null
  const list = await rows<{ position: number; unit: string | null; name: string; signer_emp_id: string | null }>(
    `select rs.position, u.name as unit, rs.name, rs.signer_emp_id
     from public.route_step rs left join public.assessing_unit u on u.id = rs.branch_unit_id
     where rs.route_id = $1 order by rs.position`,
    [found[0]!.id],
  )
  expect(list.map((s) => s.position)).toEqual(list.map((_, i) => i + 1)) // 關卡順序沒有空號
  return list.map((s) => [s.unit, s.name, s.signer_emp_id])
}

/** 啟用中的題庫有幾份（migration 自己也種了一份）。 */
const activeTemplates = async () => (await rows<{ n: number }>(`select count(*)::int as n from public.questionnaire_template where status = 'active'`))[0]!.n

const audit: [null, string, string][] = [[null, '台北稽核人員', EMP.auditor], [null, '稽核主管', EMP.chief]]
const log: string[] = []

beforeAll(async () => {
  temp = await migratedDb('csa_cutover')
  if (!temp) return
  db = temp.db

  // 種子直接寫表（關掉觸發器與外鍵檢查，只在這個暫時的資料庫），所以流程上可以放一個不在放行名單上的人。
  await db.query(`set session_replication_role = replica`)
  ID.company = await id(`insert into public.company (name) values ('公司')`)
  ID.p1 = await id(`insert into public.plant (factory_code, name, company_id) values ('P1', '一廠', $1)`, [ID.company])
  ID.p2 = await id(`insert into public.plant (factory_code, name, company_id) values ('P2', '二廠', $1)`, [ID.company])
  for (const [key, name] of [['a', '資材'], ['b', '品保'], ['c', '倉管']] as const) ID[key] = await id(`insert into public.assessing_unit (name) values ($1)`, [name])
  await db.query(
    `insert into public.employee_ref (emp_id, name, audit_role) values
       ($1, '主管', 'audit_admin'), ($2, '稽核', 'audit_staff'), ($3, '甲', 'signer'), ($4, '乙', 'signer'), ($5, '走了', 'signer'), ($6, '管理員', 'signer')`,
    [EMP.chief, EMP.auditor, EMP.s1, EMP.s2, EMP.gone, EMP.coord],
  )
  await db.query(`insert into public.access_allowlist (emp_id) select unnest($1::text[])`, [[EMP.chief, EMP.auditor, EMP.s1, EMP.s2, EMP.coord]])
  await db.query(`insert into public.plant_coordinator (plant_id, emp_id) values ($1, $2)`, [ID.p1, EMP.coord])

  // 題庫那一邊：一廠有採購、存貨、兩份生產；二廠有採購。
  await oldTemplate('o1Purchase', 'P1-02', '採購及付款循環', 'p1', [['a', EMP.s1], ['b', EMP.gone]])
  await oldTemplate('o2Purchase', 'P2-02', '採購及付款循環', 'p2', [['a', EMP.s2], ['b', EMP.s2, EMP.s2]])
  await oldTemplate('o1Stock', 'P1-07', '存貨循環（成品）', 'p1', [['a', EMP.s1, EMP.s2]])
  await oldTemplate('o1Press', 'P1-03', '生產循環（沖壓）', 'p1', [['a', EMP.s1]])
  await oldTemplate('o1Plastic', 'P1-03B', '生產循環（塑膠）', 'p1', [['a', null]])
  await oldTemplate('o1Sales', 'P1-01', '銷售及收款循環', 'p1', [['a', EMP.s2, EMP.s2]])

  // 自評範本這一邊：採購由兩廠的舊題庫合併而來，題目由資材、倉管作答（舊題庫是資材、品保）；存貨、生產沒有記來源；
  // 控制環境是要素類，題庫那一邊沒有對應的流程。
  await tplTemplate('purchase', 'EPR', 'control_activities', '採購及付款循環', ['a', 'c'], ['P1-02', 'P2-02', 'P9-02'])
  await tplTemplate('stock', 'EIT', 'control_activities', '存貨循環', ['a'], [])
  await tplTemplate('production', 'EPD', 'control_activities', '生產循環', ['a'], [])
  await tplTemplate('environment', 'C00', 'control_environment', null, [], [], 'a')
  // 投資的範本記的來源是一廠那份叫「銷售及收款循環」的舊題庫；銷售的範本沒有記來源——同名的那一條已經被投資帶走，
  // 所以銷售沒有來源可帶（重跑時也一樣）。
  await tplTemplate('invest', 'EIV', 'control_activities', '投資循環', ['a'], ['P1-01'])
  await tplTemplate('sales', 'ESA', 'control_activities', '銷售及收款循環', ['a'], [])
  await db.query(`insert into public.tpl_selection_year (year) values (2031)`)
  for (const tpl of ['purchase', 'stock', 'production', 'environment', 'invest', 'sales']) await choose('p1', tpl)
  await choose('p2', 'purchase')

  // 已經發出的一張舊自評表（2030 年度，所以下次發起是 2031）。
  ID.cycle = await id(`insert into public.annual_cycle (year, plant_due_date, due_date) values (2030, '2030-11-30', '2030-12-31')`)
  ID.oldForm = await id(
    `insert into public.assessment (cycle_id, plant_id, template_id, template_code, template_name, template_layout)
     values ($1, $2, $3, 'P1-02', '採購及付款循環', 'control_activity')`,
    [ID.cycle, ID.p1, ID.o1Purchase],
  )
  await db.query(`set session_replication_role = origin`)
}, 120_000)

afterAll(() => temp?.drop())

describe('題庫停用、流程帶到自評範本', () => {
  it('試跑只算不寫', async ({ skip }) => {
    if (!db) return skip()
    const result = await carryRoutes(db, { dryRun: true, fitUnits: true, log: () => undefined })
    expect(result).toMatchObject({ pairs: 7, carried: 4, ambiguous: 1, none: 2, left: 2, deactivated: await activeTemplates() })
    expect(await rows(`select 1 from public.approval_route where tpl_template_id is not null`)).toEqual([])
    expect(await rows(`select 1 from public.questionnaire_template where status = 'inactive'`)).toEqual([])
  })

  it('照合併來源帶過去，關卡與已指派的人照抄；名單外的人抄成還沒指派；照自評單位補分流、刪沒指派過的分流', async ({ skip }) => {
    if (!db) return skip()
    const active = await activeTemplates()
    expect(active).toBeGreaterThanOrEqual(6)
    const result = await carryRoutes(db, { fitUnits: true, log: (line: string) => log.push(line) })
    expect(result).toMatchObject({ pairs: 7, carried: 4, ambiguous: 1, none: 2, left: 2, deactivated: active })

    // 一廠 × 採購：品保分流上只有一個不在名單上的人 → 抄成沒指派 → 表上沒有品保的題目，整條分流刪掉；補上倉管。
    expect(await tplRoute('p1', 'purchase')).toEqual([
      ['資材', '自行檢查人員', EMP.s1], ['資材', '部門主管', null],
      ['倉管', '自行檢查人員－倉管', null], ['倉管', '部門主管－倉管', null],
      ...audit,
    ])
    // 二廠 × 採購：品保分流已經指派了人，留著讓稽核者決定；倉管照樣補上。
    expect(await tplRoute('p2', 'purchase')).toEqual([
      ['資材', '自行檢查人員', EMP.s2], ['資材', '部門主管', null],
      ['品保', '自行檢查人員', EMP.s2], ['品保', '部門主管', EMP.s2],
      ['倉管', '自行檢查人員－倉管', null], ['倉管', '部門主管－倉管', null],
      ...audit,
    ])
    expect(log.join('\n')).toContain('P1 × EPR EPR 範本：自行檢查人員（GONE）')
    expect(log.join('\n')).toMatch(/P2 × EPR EPR 範本 ← P2-02：流程要調整（多的分流：品保/)
  })

  it('合併來源找不到時照同名的評估類別帶（不看括號裡的字）；不只一份就不帶，列出來；沒有來源的也列出來', async ({ skip }) => {
    if (!db) return skip()
    expect(await tplRoute('p1', 'stock')).toEqual([['資材', '自行檢查人員', EMP.s1], ['資材', '部門主管', EMP.s2], ...audit])
    expect(await tplRoute('p1', 'production')).toBeNull()
    expect(await tplRoute('p1', 'environment')).toBeNull()
    const text = log.join('\n')
    expect(text).toMatch(/P1 × EIT EIT 範本 ← P1-07 存貨循環（成品）/)
    expect(text).toMatch(/P1 × EPD EPD 範本：P1-03 生產循環（沖壓）（已指派 1 關）、P1-03B 生產循環（塑膠）（已指派 0 關）/)
    // 銷售：同名的舊流程已經照合併來源給了投資，不再給第二份範本
    expect(await tplRoute('p1', 'invest')).toEqual([['資材', '自行檢查人員', EMP.s2], ['資材', '部門主管', EMP.s2], ...audit])
    expect(await tplRoute('p1', 'sales')).toBeNull()
    expect(text).toMatch(/要在簽核設定新建流程的：\n {2}P1 × C00 C00 範本\n {2}P1 × ESA ESA 範本/)
    expect(text).toMatch(/沒有帶過去的題庫流程：2 條（其中已指派的簽核人 1 關）/)
  })

  it('題庫全部停用，題庫的流程與已發出的自評表原樣留著', async ({ skip }) => {
    if (!db) return skip()
    expect(await rows(`select 1 from public.questionnaire_template where status = 'active'`)).toEqual([])
    expect((await rows(`select count(*)::int as n from public.approval_route where template_id is not null`))[0]).toEqual({ n: 6 })
    expect(await rows(`select signer_emp_id from public.route_step where route_id = $1 and name = '自行檢查人員' order by position`, [ID.o1PurchaseRoute]))
      .toEqual([{ signer_emp_id: EMP.s1 }, { signer_emp_id: EMP.gone }])
    expect(await rows(`select template_id, tpl_template_id, template_code from public.assessment where id = $1`, [ID.oldForm]))
      .toEqual([{ template_id: ID.o1Purchase, tpl_template_id: null, template_code: 'P1-02' }])
  })

  it('重跑不會重複帶：上次沒帶的組合不會對到別人已經帶走的那一條', async ({ skip }) => {
    if (!db) return skip()
    const again = await carryRoutes(db, { fitUnits: true, log: () => undefined })
    expect(again).toMatchObject({ pairs: 3, carried: 0, ambiguous: 1, none: 2, deactivated: 0 })
    expect((await rows(`select count(*)::int as n from public.approval_route where tpl_template_id is not null`))[0]).toEqual({ n: 4 })
  })
})

describe('切換之後照下次發起年度的範本選用', () => {
  it('下次發起年度是發起過的最新年度的下一年', async ({ skip }) => {
    if (!db) return skip()
    expect(await readAs(EMP.chief, `select public.tpl_next_launch_year() as year`)).toEqual([{ year: 2031 }])
  })

  it('廠區管理員的待指派列的是自評範本的流程，題庫的流程不再列', async ({ skip }) => {
    if (!db) return skip()
    const todo = await readAs<{ kind: string; factory_code: string; forms: number; steps: number; pending: { template_code: string; name: string; branch_unit_name: string | null }[] }>(
      EMP.coord, `select kind, factory_code, forms, steps, pending from public.my_assignment_todo`,
    )
    expect(todo).toHaveLength(1)
    expect(todo[0]).toMatchObject({ kind: 'route', factory_code: 'P1', forms: 1, steps: 3 })
    expect(todo[0]!.pending).toEqual([
      { template_code: 'EPR', name: '部門主管', branch_unit_name: '資材' },
      { template_code: 'EPR', name: '自行檢查人員－倉管', branch_unit_name: '倉管' },
      { template_code: 'EPR', name: '部門主管－倉管', branch_unit_name: '倉管' },
    ])
    // 管理員讀得到自己流程是哪一份自評範本，別的範本讀不到
    expect((await readAs<{ code: string }>(EMP.coord, `select code from public.tpl_template order by code`)).map((r) => r.code)).toEqual(['EIT', 'EIV', 'EPR'])
  })

  it('簽核設定的清單 plant_next_templates：稽核室看到這一廠選用的每一份，廠區管理員只看到自己廠區已經有流程的', async ({ skip }) => {
    if (!db) return skip()
    const list = (who: string, plant: string) =>
      readAs<{ id: string; code: string; component: string; cycle: string | null }>(who, `select id, code, component, cycle from public.plant_next_templates('${ID[plant]}')`)
    // 照評估類別的順序：控制環境在控制作業前面；還沒有流程的（控制環境、生產、銷售）也列，讓稽核室在簽核設定新增
    const all = await list(EMP.chief, 'p1')
    expect([...all.map((t) => t.code)].sort()).toEqual(['C00', 'EIT', 'EIV', 'EPD', 'EPR', 'ESA'])
    expect(all[0]).toEqual({ id: ID.environment, code: 'C00', component: 'control_environment', cycle: null })
    expect(all.find((t) => t.code === 'EPR')).toEqual({ id: ID.purchase, code: 'EPR', component: 'control_activities', cycle: '採購及付款循環' })
    expect((await list(EMP.chief, 'p2')).map((t) => t.code)).toEqual(['EPR'])
    // 稽核人員和稽核主管看到的一樣（Q144：看得到每一廠的流程）
    expect((await list(EMP.auditor, 'p1')).map((t) => t.code)).toEqual(all.map((t) => t.code))
    // 廠區管理員：自己的廠區只有已經有流程的三份，別的廠區與一般簽核人什麼都沒有
    expect((await list(EMP.coord, 'p1')).map((t) => t.code).sort()).toEqual(['EIT', 'EIV', 'EPR'])
    expect(await list(EMP.coord, 'p2')).toEqual([])
    expect(await list(EMP.s1, 'p1')).toEqual([])
  })

  it('追蹤總覽的範本：自評範本照選用算適用廠區，題庫只留已發出自評表用到的', async ({ skip }) => {
    if (!db) return skip()
    const list = await readAs<{ template_id: string; template_code: string; template_component: string; applies_to: string[] | null }>(
      EMP.chief, `select * from public.tracking_template()`,
    )
    const byCode = Object.fromEntries(list.map((t) => [t.template_code, { ...t, applies_to: [...(t.applies_to ?? [])].sort() }]))
    expect(Object.keys(byCode).sort()).toEqual(['C00', 'EIT', 'EIV', 'EPD', 'EPR', 'ESA', 'P1-02'])
    expect(byCode.EPR).toMatchObject({ template_id: ID.purchase, template_component: 'control_activities', applies_to: [ID.p1, ID.p2].sort() })
    expect(byCode.C00).toMatchObject({ template_component: 'control_environment', applies_to: [ID.p1] })
    // 停用的題庫：已發出的自評表還要列，但不再適用任何廠區（不會多出「未發起」的格子）
    expect(byCode['P1-02']).toMatchObject({ template_id: ID.o1Purchase, applies_to: [] })
  })

  it('移除放行名單前只列現行流程上的關卡：自評範本的流程算，停用題庫的流程不算', async ({ skip }) => {
    if (!db) return skip()
    const impact = await readAs<{ kind: string; template_code: string; factory_code: string; step_name: string }>(
      EMP.chief, `select kind, template_code, factory_code, step_name from public.access_removal_impact($1) order by template_code`, [EMP.s1],
    )
    expect(impact).toEqual([
      { kind: 'route', template_code: 'EIT', factory_code: 'P1', step_name: '自行檢查人員' },
      { kind: 'route', template_code: 'EPR', factory_code: 'P1', step_name: '自行檢查人員' },
    ])
  })
})
