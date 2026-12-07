// 題庫停用、流程帶到自評範本（Q165）：自評範本管理取代題庫管理時跑一次。
//
//   npm run tpl:carry-routes [-- --dry-run] [--fit-units]   本機 .env 的資料庫（演練用）
//   npm run deploy -- test carry-routes --yes [--dry-run] [--fit-units]   網站（部署指令先完整備份）
//
// 在一個交易裡做，任何一步失敗整個退回：
//   1. 範本選用裡每個「廠區 × 自評範本」（每個有選用的年度都算）還沒有流程的，找這個廠區在題庫那一邊的流程照抄一份過來
//      （關卡、分流、已經指派的簽核人、連動標記都照抄；題庫的流程原樣留著，不刪不改）。找法：
//        甲. 自評範本第 1 版記的「由哪幾份舊題庫合併而來」（tpl_version.source_codes）裡，這個廠區有流程的那一份；
//        乙. 甲找不到時，這個廠區還沒被帶走的題庫流程裡，題庫名稱（去掉括號裡的字）和評估類別同名的那一份
//            （要素類比組成要素）——稽核者把這個廠區改選別種寫法的範本時，source_codes 裡沒有它自己的舊題庫。
//      甲或乙找到不只一份時不帶（不替使用者挑），列在結果裡；一份都找不到的也列出來，要在「簽核設定」新建流程。
//      簽核人不在放行名單上的關卡照抄成還沒指派（資料庫不收名單外的人），列出來。
//   2. 題庫全部改成停用：題庫那一邊的發起名單、待指派、追蹤總覽的適用範本從此是空的。已發出的自評表不動。
//      （題庫的內容不動；狀態改了，所以它的最後修改時間是停用的這一刻、修改人是空的。）
//   3. --fit-units（選用）：帶過去的流程照這個廠區在自評範本實際會用的自評單位調整分流——表上有、流程沒有的單位補一條
//      分流（自行檢查人員 → 部門主管，還沒指派，同簽核設定的「建立分流」）；流程有、表上沒有的分流，上面一個人都還沒
//      指派才刪，已經指派了人的留著讓稽核者自己決定。不加這個選項就原樣照抄。
// 最後列出：帶過去的流程各自的發起檢查結果（已就緒／待指派幾關／流程要調整的原因），以及沒有帶過去的題庫流程。
// --dry-run 做完全部再退回，只看結果。重跑不會重複帶：已經有流程的組合會跳過，它當初對到的題庫流程也照樣算被帶走了
// （每次都把全部組合重新對一遍，所以上次沒帶的組合不會因為重跑而對到別人帶走的那一條）。
import pg from 'pg'
import { pathToFileURL } from 'node:url'

const PAIRS = `
  select distinct s.plant_id, p.factory_code, s.template_id, t.code as template_code, t.name as template_name,
         c.component, c.cycle, c.position as category_position,
         (select v.source_codes from public.tpl_version v where v.template_id = t.id and v.no = 1) as source_codes,
         exists (select 1 from public.approval_route ar where ar.tpl_template_id = s.template_id and ar.plant_id = s.plant_id) as has_route
  from public.tpl_selection s
  join public.plant p on p.id = s.plant_id
  join public.tpl_template t on t.id = s.template_id
  join public.tpl_category c on c.id = t.category_id
  order by p.factory_code, c.position, t.code`

const OLD_ROUTES = `
  select ar.id, ar.plant_id, p.factory_code, qt.code, qt.name, qt.component,
         (select count(*)::int from public.route_step rs where rs.route_id = ar.id) as steps,
         (select count(*)::int from public.route_step rs where rs.route_id = ar.id and rs.link is null and rs.signer_emp_id is not null) as assigned
  from public.approval_route ar
  join public.plant p on p.id = ar.plant_id
  join public.questionnaire_template qt on qt.id = ar.template_id
  order by p.factory_code, qt.code`

/** 「研發循環（沖壓）」→「研發循環」：題庫名稱和評估類別比對時不看括號裡的字。 */
const baseName = (name) => name.replace(/[（(].*?[）)]/g, '').trim()

/** 發起檢查沒過，而且不只是還沒指派：流程本身要調整。 */
const needsFixing = (check) =>
  check.no_steps || check.no_merge_steps || check.audit_chief_not_last || check.pending_unit_points > 0 ||
  check.missing_units.length > 0 || check.unused_units.length > 0 ||
  check.branch_first_step_not_editable.length > 0 || check.missing_links.length > 0

/** 發起檢查的結果用一句話說。 */
function checkInWords(check) {
  if (check.ready) return '已就緒'
  const faults = []
  if (check.no_steps) faults.push('沒有關卡')
  if (check.no_merge_steps) faults.push('沒有匯流後的關卡')
  if (check.missing_units.length) faults.push(`缺分流：${check.missing_units.map((u) => u.name).join('、')}`)
  if (check.unused_units.length) faults.push(`多的分流：${check.unused_units.map((u) => u.name).join('、')}`)
  if (check.branch_first_step_not_editable.length) faults.push('分流第一關不是填寫關卡')
  if (check.missing_links.length) faults.push('缺稽核主管關卡')
  if (check.audit_chief_not_last) faults.push('稽核主管不是最後一關')
  if (check.pending_unit_points) faults.push(`${check.pending_unit_points} 個控制要點還是待指定單位`)
  if (!faults.length) return `待指派 ${check.unassigned_steps.length} 關`
  if (check.unassigned_steps.length) faults.push(`待指派 ${check.unassigned_steps.length} 關`)
  return `流程要調整（${faults.join('；')}）`
}

/**
 * @param {import('pg').Client} client 以資料庫擁有者（或 superuser）連線
 * @param {{ dryRun?: boolean, fitUnits?: boolean, log?: (line: string) => void }} [options]
 */
export async function carryRoutes(client, { dryRun = false, fitUnits = false, log = console.log } = {}) {
  await client.query('begin')
  try {
    // 發起檢查、建立分流要有稽核端的身分：以管理員帳號的身分做（沒有工號，最後修改人是空的）。
    await client.query(`select set_config('request.jwt.claims', '{"role":"authenticated","app_metadata":{"admin_account":"true"}}', true)`)
    // 全部組合都對一遍（已經有流程的也對），帶的只有還沒有流程的。
    const allPairs = (await client.query(PAIRS)).rows
    const pairs = allPairs.filter((p) => !p.has_route)
    const oldRoutes = (await client.query(OLD_ROUTES)).rows
    const byPlant = Map.groupBy(oldRoutes, (r) => r.plant_id)
    const listed = new Set((await client.query('select emp_id from public.access_allowlist')).rows.map((r) => r.emp_id.toUpperCase()))

    // 甲：source_codes。先全部找完，乙才知道哪些題庫流程還沒被帶走。
    const plan = allPairs.map((pair) => {
      const found = (byPlant.get(pair.plant_id) ?? []).filter((r) => (pair.source_codes ?? []).includes(r.code))
      return { pair, rule: '甲', found }
    })
    const taken = new Set(plan.flatMap((p) => (p.found.length === 1 ? [p.found[0].id] : [])))
    for (const item of plan) {
      if (item.found.length) continue
      const { pair } = item
      item.rule = '乙'
      item.found = (byPlant.get(pair.plant_id) ?? []).filter(
        (r) => !taken.has(r.id) && (pair.cycle ? r.component === 'control_activities' && baseName(r.name) === pair.cycle : r.component === pair.component),
      )
    }

    const carried = []
    const unlisted = []
    for (const { pair, rule, found } of plan) {
      if (found.length !== 1) continue
      if (pair.has_route) {
        taken.add(found[0].id)
        continue
      }
      const from = found[0]
      taken.add(from.id)
      const route = (await client.query(
        'insert into public.approval_route (tpl_template_id, plant_id, updated_by) values ($1, $2, null) returning id',
        [pair.template_id, pair.plant_id],
      )).rows[0].id
      const steps = (await client.query(
        `select position, name, step_group, signer_emp_id, editable_unit_id, branch_unit_id, link
         from public.route_step where route_id = $1 order by position`,
        [from.id],
      )).rows
      for (const s of steps) {
        // 連動關卡的人跟著權限管理走，照抄；一般關卡的人要在放行名單上。
        const keep = s.link !== null || s.signer_emp_id === null || listed.has(s.signer_emp_id.toUpperCase())
        if (!keep) unlisted.push({ pair, from, step: s })
        await client.query(
          `insert into public.route_step (route_id, position, name, step_group, signer_emp_id, editable_unit_id, branch_unit_id, link)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [route, s.position, s.name, s.step_group, keep ? s.signer_emp_id : null, s.editable_unit_id, s.branch_unit_id, s.link],
        )
      }
      const fit = { added: [], removed: [] }
      if (fitUnits) {
        const { missing_units: missing, unused_units: unused } = (await client.query(
          'select public.launch_check(ar) as c from public.approval_route ar where ar.id = $1', [route],
        )).rows[0].c
        for (const unit of unused) {
          const gone = await client.query(
            `delete from public.route_step rs where rs.route_id = $1 and rs.branch_unit_id = $2
               and not exists (select 1 from public.route_step x
                               where x.route_id = $1 and x.branch_unit_id = $2 and x.signer_emp_id is not null)`,
            [route, unit.id],
          )
          if (gone.rowCount) fit.removed.push(unit.name)
        }
        for (const unit of missing) {
          await client.query('select public.add_route_branch($1, $2)', [route, unit.id])
          fit.added.push(unit.name)
        }
      }
      carried.push({ pair, rule, from, route, fit })
    }

    const deactivated = (await client.query(
      `update public.questionnaire_template set status = 'inactive' where status = 'active' returning id`,
    )).rowCount

    const checks = new Map(
      (await client.query(
        'select ar.id, public.launch_check(ar) as result from public.approval_route ar where ar.id = any($1::uuid[])',
        [carried.map((c) => c.route)],
      )).rows.map((r) => [r.id, r.result]),
    )

    const label = (pair) => `${pair.factory_code} × ${pair.template_code} ${pair.template_name}`
    const words = carried.map((c) => ({ ...c, check: checks.get(c.route), words: checks.get(c.route) ? checkInWords(checks.get(c.route)) : '（讀不到發起檢查）' }))
    const ready = words.filter((c) => c.check?.ready)
    const onlyUnassigned = words.filter((c) => c.check && !c.check.ready && !needsFixing(c.check))
    const faulty = words.filter((c) => !c.check || needsFixing(c.check))
    const ambiguous = plan.filter((p) => !p.pair.has_route && p.found.length > 1)
    const none = plan.filter((p) => !p.pair.has_route && p.found.length === 0)
    const left = oldRoutes.filter((r) => !taken.has(r.id))

    log(`範本選用裡還沒有流程的「廠區 × 自評範本」：${pairs.length} 個`)
    log(`  帶過去 ${carried.length} 條（甲 照合併來源 ${carried.filter((c) => c.rule === '甲').length}、乙 照同名的評估類別 ${carried.filter((c) => c.rule === '乙').length}）`)
    log(`    已就緒 ${ready.length}、只差指派 ${onlyUnassigned.length}、流程要調整 ${faulty.length}`)
    log(`    連同已指派的簽核人 ${carried.reduce((n, c) => n + c.from.assigned, 0) - unlisted.length} 關`)
    if (fitUnits) {
      const added = carried.reduce((n, c) => n + c.fit.added.length, 0)
      const removed = carried.reduce((n, c) => n + c.fit.removed.length, 0)
      log(`    照自評單位調整分流：補了 ${added} 條、刪掉沒有指派過人的 ${removed} 條（動到 ${carried.filter((c) => c.fit.added.length || c.fit.removed.length).length} 條流程）`)
    }
    log(`  找到不只一份、沒有帶 ${ambiguous.length} 個；找不到來源、要新建流程 ${none.length} 個`)
    log(`題庫改成停用：${deactivated} 份`)
    log(`沒有帶過去的題庫流程：${left.length} 條（其中已指派的簽核人 ${left.reduce((n, r) => n + r.assigned, 0)} 關）`)

    if (carried.some((c) => c.rule === '乙')) {
      log('\n照同名的評估類別帶過去的（乙）：')
      for (const c of carried.filter((x) => x.rule === '乙')) log(`  ${label(c.pair)} ← ${c.from.code} ${c.from.name}（已指派 ${c.from.assigned} 關）`)
    }
    if (faulty.length) {
      log('\n帶過去之後流程要調整的：')
      for (const c of faulty) log(`  ${label(c.pair)} ← ${c.from.code}：${c.words}`)
    }
    if (ambiguous.length) {
      log('\n找到不只一份題庫流程、沒有帶的：')
      for (const a of ambiguous) log(`  ${label(a.pair)}：${a.found.map((r) => `${r.code} ${r.name}（已指派 ${r.assigned} 關）`).join('、')}`)
    }
    if (none.length) {
      log('\n找不到來源、要在簽核設定新建流程的：')
      for (const n of none) log(`  ${label(n.pair)}`)
    }
    if (unlisted.length) {
      log('\n簽核人不在放行名單上、照抄成還沒指派的關卡：')
      for (const u of unlisted) log(`  ${label(u.pair)}：${u.step.name}（${u.step.signer_emp_id}）`)
    }
    if (left.length) {
      log('\n沒有帶過去的題庫流程（原樣留在資料庫，畫面上不再出現）：')
      for (const r of left) log(`  ${r.factory_code} × ${r.code} ${r.name}（${r.steps} 關，已指派 ${r.assigned} 關）`)
    }

    if (dryRun) {
      await client.query('rollback')
      log('\n（--dry-run：以上都沒有寫入）')
    } else {
      await client.query('commit')
      log('\n已寫入。')
    }
    return { pairs: pairs.length, carried: carried.length, ready: ready.length, onlyUnassigned: onlyUnassigned.length, faulty: faulty.length, ambiguous: ambiguous.length, none: none.length, left: left.length, deactivated }
  } catch (error) {
    await client.query('rollback')
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { required } = await import('../db/env.mjs')
  const dbUrl = new URL(required('CSA_DB_URL'))
  const adminUrl = new URL(required('CSA_DB_ADMIN_URL'))
  adminUrl.pathname = dbUrl.pathname // superuser, but on the CSA database (same as migrate.mjs)
  const client = new pg.Client({ connectionString: adminUrl.toString() })
  await client.connect()
  try {
    await carryRoutes(client, { dryRun: process.argv.includes('--dry-run'), fitUnits: process.argv.includes('--fit-units') })
  } finally {
    await client.end()
  }
}
