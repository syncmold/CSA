// 權限名單上的人補一次廠區（Q182，scripts/db/fill-plants.mjs）：廠區空白的人向 OMS 通道問主檔廠區補上。OMS 通道用假的，
// 只認這裡新建的人（共用資料庫裡別的測試檔的人一律「不是工號」，不會被動到），最後刪掉。
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ChannelRow, OmsChannel } from '../../exchange/omsChannel'
// @ts-expect-error: a plain .mjs script without types
import { fillPlants } from '../../scripts/db/fill-plants.mjs'
import { withSuperuser } from './helpers'

const P = {
  active: 'ZZ182F1', hasPlant: 'ZZ182F2', departed: 'ZZ182F3', noPlant: 'ZZ182F4', unknown: 'ZZ182F5',
  noRef: 'ZZ182F6', // 在權限名單上、還沒有員工參照那一列（部署指令 allow 加的人）
  offList: 'ZZ182F7', // 不在權限名單上：不問
}
const LISTED = [P.active, P.hasPlant, P.departed, P.noPlant, P.unknown, P.noRef]
const ALL = Object.values(P)

const row = (asked: string, over: Partial<ChannelRow> = {}): ChannelRow => ({
  asked, found: true, emp_id: asked, status: '在職', factory_code: 'FQ', posting_factory: null, concurrent_factories: [],
  name: '假的人', has_account: true, account_active: true, csa: true, ...over,
})
const answers: Record<string, ChannelRow> = {
  [P.active]: row(P.active),
  [P.hasPlant]: row(P.hasPlant, { factory_code: 'GT' }),
  [P.departed]: row(P.departed, { status: '離職' }),
  [P.noPlant]: row(P.noPlant, { factory_code: null }),
  [P.unknown]: { ...row(P.unknown), found: false, status: null },
  [P.noRef]: row(P.noRef, { factory_code: 'TC', name: '還沒來過' }),
  [P.offList]: row(P.offList),
}
const asked: string[][] = []
const channel: OmsChannel = async (ids) => {
  asked.push([...ids])
  return new Map(ids.flatMap((id) => (answers[id] ? [[id, answers[id]] as const] : [])))
}

const refs = () =>
  withSuperuser(async (sql) =>
    Object.fromEntries(
      (await sql.query('select emp_id, name, factory_code from public.employee_ref where emp_id = any($1)', [ALL])).rows.map((r) => [r.emp_id, r.factory_code]),
    ),
  )
interface FillResult { empty: number; filled: number; left: Record<string, number> }
const run = (dryRun: boolean) => withSuperuser((sql): Promise<FillResult> => fillPlants(sql, { channel, dryRun, log: () => {} }))

beforeAll(() =>
  withSuperuser(async (sql) => {
    await sql.query(
      `insert into public.employee_ref (emp_id, name, factory_code) select id, '假的人', case when id = $2 then 'SY' end from unnest($1::text[]) id`,
      [ALL.filter((id) => id !== P.noRef), P.hasPlant],
    )
    await sql.query(`insert into public.access_allowlist (emp_id, note) select unnest($1::text[]), 'Q182 測試'`, [LISTED])
  }),
)
afterAll(() =>
  withSuperuser(async (sql) => {
    await sql.query('delete from public.access_allowlist where emp_id = any($1)', [ALL])
    await sql.query('delete from public.employee_ref where emp_id = any($1)', [ALL])
  }),
)

describe('fill-plants：權限名單上廠區空白的人補 OMS 主檔廠區', () => {
  it('--dry-run 只看結果，什麼都不寫', async () => {
    const result = await run(true)
    expect(result.filled).toBeGreaterThanOrEqual(2)
    expect(await refs()).toEqual({
      [P.active]: null, [P.hasPlant]: 'SY', [P.departed]: null, [P.noPlant]: null, [P.unknown]: null, [P.offList]: null,
    })
  })

  it('只補名單上在職、有主檔廠區、原本空白的人（沒有員工參照的建一列）；已有廠區的與名單外的不問也不改', async () => {
    asked.length = 0
    const result = await run(false)
    expect(await refs()).toEqual({
      [P.active]: 'FQ', [P.hasPlant]: 'SY', [P.departed]: null, [P.noPlant]: null, [P.unknown]: null, [P.noRef]: 'TC', [P.offList]: null,
    })
    expect(asked.flat()).not.toContain(P.hasPlant)
    expect(asked.flat()).not.toContain(P.offList)
    expect(result.left).toMatchObject({ 離職: 1, 查無此人: 1, OMS沒有主檔廠區: 1 })
  })
})
