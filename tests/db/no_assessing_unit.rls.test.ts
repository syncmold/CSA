// 資料 API 接縫: 保留的自評單位與「無自評單位」（Q166）。保留單位不能改名、不能刪除；無自評單位只能單獨掛，要素類不能選。
// 發起時怎麼略過它在 tpl_launch.rls.test.ts。都以稽核主管的 CSA session 走 PostgREST；service_role 只用來準備與清理，
// 以及確認連它也擋得住。不發起年度作業，不佔年度區間。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admin, directDb, insertRow, loginAs, makeTplTemplate, noUnitId, ok, pendingUnitId, promoteToAuditAdmin, requirePostgrest, tplCategoryId, unlistPeople } from './helpers'

const RUN = `NU${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { chief: `${RUN}A` }
const UNIT = { a: `${RUN}資材`, b: `${RUN}品保` }
const ID: Record<string, string> = {}

let chief: SupabaseClient

async function latestVersion(templateId: string): Promise<{ id: string; updated_at: string }> {
  const rows = ok(await admin.from('tpl_version').select('id,updated_at').eq('template_id', templateId).order('no', { ascending: false }).limit(1)) as { id: string; updated_at: string }[]
  return rows[0]!
}

const save = async (templateId: string, sections: unknown, elementUnit: string | null = null) => {
  const v = await latestVersion(templateId)
  return chief.rpc('tpl_save_version', { p_version_id: v.id, p_expected: v.updated_at, p_element_unit_id: elementUnit, p_sections: sections })
}

beforeAll(async () => {
  await requirePostgrest()
  await loginAs(EMP.chief, '丙')
  await promoteToAuditAdmin(EMP.chief)
  chief = await loginAs(EMP.chief, '丙')

  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.plant = (await insertRow('plant', { factory_code: `${RUN}P`, name: `${RUN}廠`, company_id: ID.company })).id
  for (const [key, name] of Object.entries(UNIT)) ID[key] = (await insertRow('assessing_unit', { name })).id
  ID.none = await noUnitId()
  ID.pending = await pendingUnitId()

  ID.cyc = await makeTplTemplate(chief, `${RUN}cyc`, await tplCategoryId('control_activities', '採購及付款循環'), [
    { name: '一、請購', points: [{ text: '要點一', unit_ids: [ID.a] }, { text: '要點二', unit_ids: [ID.b] }] },
  ], { effective: false })
  ID.env = await makeTplTemplate(chief, `${RUN}env`, await tplCategoryId('control_environment', null), [
    { name: '誠信', points: [{ text: '環境一' }] },
  ], { elementUnit: ID.a!, effective: false })
})

afterAll(async () => {
  await admin.from('tpl_template').delete().like('code', `${RUN}%`)
  await unlistPeople(RUN)
  if (ID.plant) await admin.from('plant').delete().eq('id', ID.plant)
  await admin.from('assessing_unit').delete().in('name', Object.values(UNIT))
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
})

describe('保留單位：待指定單位與無自評單位', () => {
  it('資料庫裡有「無自評單位」', () => {
    expect(ID.none).toBeTruthy()
  })

  it('不能改名、不能刪除，稽核主管與 service_role 都一樣', async () => {
    for (const id of [ID.none!, ID.pending!]) {
      expect((await chief.from('assessing_unit').update({ name: `${RUN}改名` }).eq('id', id)).error).toMatchObject({ hint: 'unit_reserved' })
      expect((await chief.from('assessing_unit').delete().eq('id', id)).error).toMatchObject({ hint: 'unit_reserved' })
      expect((await admin.from('assessing_unit').delete().eq('id', id)).error).toMatchObject({ hint: 'unit_reserved' })
    }
    const names = ok(await admin.from('assessing_unit').select('name').in('id', [ID.none, ID.pending])) as { name: string }[]
    expect(names.map((n) => n.name).sort()).toEqual(['待指定單位', '無自評單位'].sort())
  })

  it('其他單位照舊能改名、能刪除', async () => {
    const extra = (await insertRow('assessing_unit', { name: `${RUN}臨時` })).id
    ok(await chief.from('assessing_unit').update({ name: `${RUN}臨時2` }).eq('id', extra))
    ok(await chief.from('assessing_unit').delete().eq('id', extra))
  })
})

describe('無自評單位只能單獨掛', () => {
  it('範本版本的預設單位：單獨掛可以，和其他單位一起就拒絕', async () => {
    ok(await save(ID.cyc!, [{ name: '一、請購', points: [{ text: '要點一', unit_ids: [ID.none] }, { text: '要點二', unit_ids: [ID.b] }] }]))
    expect((await save(ID.cyc!, [{ name: '一、請購', points: [{ text: '要點一', unit_ids: [ID.a, ID.none] }, { text: '要點二', unit_ids: [ID.b] }] }])).error)
      .toMatchObject({ hint: 'no_unit_alone' })
  })

  it('廠區另外指定的單位：單獨掛可以，和其他單位一起就拒絕', async () => {
    const v = await latestVersion(ID.cyc!)
    const key = (ok(await admin.from('tpl_control_point').select('key,tpl_section!inner(version_id)').eq('tpl_section.version_id', v.id).eq('text', '要點二').single()) as { key: string }).key
    const set = (units: string[]) => chief.rpc('tpl_set_plant_units', { p_plant_id: ID.plant, p_template_id: ID.cyc, p_point_key: key, p_unit_ids: units })
    ok(await set([ID.none!]))
    expect(ok(await admin.from('tpl_plant_unit').select('assessing_unit_id').eq('plant_id', ID.plant).eq('point_key', key))).toEqual([{ assessing_unit_id: ID.none }])
    expect((await set([ID.none!, ID.a!])).error).toMatchObject({ hint: 'no_unit_alone' })
    expect((await set([ID.a!, ID.none!])).error).toMatchObject({ hint: 'no_unit_alone' })
    // 被拒絕的那次什麼都沒改
    expect(ok(await admin.from('tpl_plant_unit').select('assessing_unit_id').eq('plant_id', ID.plant).eq('point_key', key))).toEqual([{ assessing_unit_id: ID.none }])
    ok(await set([]))
  })

  it('同一筆交易裡先改成無自評單位、再換成其他單位：看交易結束時的樣子，不誤擋', async (ctx) => {
    const db = await directDb()
    if (!db) return ctx.skip()
    const v = await latestVersion(ID.cyc!)
    const key = (ok(await admin.from('tpl_control_point').select('key,tpl_section!inner(version_id)').eq('tpl_section.version_id', v.id).eq('text', '要點二').single()) as { key: string }).key
    const at = [ID.plant, ID.cyc, key]
    try {
      await db.query('begin')
      await db.query('insert into tpl_plant_unit (plant_id, template_id, point_key, position, assessing_unit_id) values ($1, $2, $3, 1, $4)', [...at, ID.none])
      await db.query('delete from tpl_plant_unit where plant_id = $1 and template_id = $2 and point_key = $3', at)
      await db.query('insert into tpl_plant_unit (plant_id, template_id, point_key, position, assessing_unit_id) values ($1, $2, $3, 1, $4), ($1, $2, $3, 2, $5)', [...at, ID.a, ID.b])
      await db.query('commit')
      expect(ok(await admin.from('tpl_plant_unit').select('assessing_unit_id').eq('plant_id', ID.plant).eq('point_key', key).order('position'))).toEqual([{ assessing_unit_id: ID.a }, { assessing_unit_id: ID.b }])
    } finally {
      await db.query('rollback').catch(() => undefined)
      await db.query('delete from tpl_plant_unit where plant_id = $1 and template_id = $2 and point_key = $3', at)
      await db.end()
    }
  })
})

describe('要素類範本不能選無自評單位', () => {
  it('版本整份的單位與廠區另外指定的單位都拒絕', async () => {
    expect((await save(ID.env!, [{ name: '誠信', points: [{ text: '環境一' }] }], ID.none!)).error).toMatchObject({ hint: 'no_unit_element' })
    expect((await chief.rpc('tpl_set_plant_element_unit', { p_plant_id: ID.plant, p_template_id: ID.env, p_unit_id: ID.none })).error)
      .toMatchObject({ hint: 'no_unit_element' })
    ok(await chief.rpc('tpl_set_plant_element_unit', { p_plant_id: ID.plant, p_template_id: ID.env, p_unit_id: ID.b }))
  })
})
