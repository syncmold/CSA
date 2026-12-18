// 權限名單上的人補一次廠區（Q182，#264）：廠區是空的人，向 OMS 的 CSA 專用查詢通道問主檔廠區補上。
//
//   npm run db:fill-plants [-- --dry-run]          本機 .env 的資料庫（要 VITE_OMS_URL 與 OMS_CHANNEL_KEY）
//   npm run deploy -- test fill-plants --yes [--dry-run]   網站（部署指令先完整備份）
//
// #218 起「加入人員」與指派表匯入只記姓名，廠區要等本人登入才有；20270110000000 之後新查到的人會連廠區一起記，
// 這支補的是在那之前就進來的人。只問權限名單（放行名單）上、廠區空白的人（包括還沒有員工參照那一列的，例如部署指令
// allow 加的），不耗 OMS 額度去問名單外的人。寫入和查人時一樣經過 record_people（姓名與廠區以 OMS 為準，角色、
// 檢視廠區、放行名單不動，不進權限異動紀錄），所以只送 OMS 說在職、而且有主檔廠區的人；離職、留停、轉調、
// OMS 查不到的維持空白。管理員帳號（Email，沒有工號）通道不問，算「不是工號」。
// 先問 OMS 再開交易（不讓交易等網路），--dry-run 做完再退回。只印工號與廠區，不印姓名。
import pg from 'pg'
import { pathToFileURL } from 'node:url'
import { employmentOf, namesToKeep, omsChannelFromEnv } from '../../exchange/omsChannel.ts'

const EMPTY = `
  select a.emp_id
    from public.access_allowlist a
    left join public.employee_ref e on e.emp_id = a.emp_id
   where nullif(btrim(coalesce(e.factory_code, '')), '') is null
   order by a.emp_id`

const WHY = { not_found: '查無此人', departed: '離職', on_leave: '留停', transferred: '轉調' }

/**
 * @param {pg.Client} client
 * @param {{ channel: import('../../exchange/omsChannel.ts').OmsChannel, dryRun?: boolean, log?: (line: string) => void }} options
 */
export async function fillPlants(client, { channel, dryRun = false, log = console.log }) {
  const empIds = (await client.query(EMPTY)).rows.map((r) => r.emp_id)
  log(`權限名單上廠區空白的人：${empIds.length} 位`)
  const rows = empIds.length ? await channel(empIds) : new Map()

  /** @type {Record<string, string[]>} */
  const left = { 不是工號: [], 查無此人: [], 離職: [], 留停: [], 轉調: [], OMS沒有主檔廠區: [] }
  for (const empId of empIds) {
    const row = rows.get(empId.trim().toUpperCase())
    const status = row ? employmentOf(row) : null
    if (!row) left.不是工號.push(empId)
    else if (status !== 'active') left[WHY[status]].push(empId)
    else if (!row.factory_code?.trim()) left.OMS沒有主檔廠區.push(empId)
  }
  const people = namesToKeep(rows.values()).filter((p) => p.factory_code)

  await client.query('begin')
  try {
    if (people.length) await client.query('select public.record_people($1::jsonb)', [JSON.stringify(people)])
    if (dryRun) await client.query('rollback')
    else await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  }

  const byPlant = Map.groupBy(people, (p) => p.factory_code)
  log(`\n補上廠區：${people.length} 位`)
  for (const [plant, ps] of [...byPlant].sort(([a], [b]) => a.localeCompare(b))) log(`  ${plant}：${ps.length} 位`)
  const notFilled = Object.entries(left).filter(([, ids]) => ids.length)
  if (notFilled.length) {
    log('\n維持空白：')
    for (const [why, ids] of notFilled) log(`  ${why} ${ids.length} 位：${ids.join('、')}`)
  }
  log(dryRun ? '\n（--dry-run：以上都沒有寫入）' : '\n已寫入。')
  return { empty: empIds.length, filled: people.length, left: Object.fromEntries(Object.entries(left).map(([k, ids]) => [k, ids.length])) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { required } = await import('./env.mjs')
  const dbUrl = new URL(required('CSA_DB_URL'))
  const adminUrl = new URL(required('CSA_DB_ADMIN_URL'))
  adminUrl.pathname = dbUrl.pathname // superuser, but on the CSA database (same as migrate.mjs)
  const client = new pg.Client({ connectionString: adminUrl.toString() })
  const channel = omsChannelFromEnv({ OMS_URL: process.env.VITE_OMS_URL ?? '', OMS_CHANNEL_KEY: process.env.OMS_CHANNEL_KEY ?? '' })
  await client.connect()
  try {
    await fillPlants(client, { channel, dryRun: process.argv.includes('--dry-run') })
  } finally {
    await client.end()
  }
}
