// 匯出空白表單（範本版本庫）的各廠自評單位在瀏覽器裡用 formUnitIds 算，發起凍結進自評表的是資料庫的 tpl_form_units。
// 兩邊各寫一份（docs/前端技術選型說明.md 列的例外），這裡用同一份範本與廠區指定比對兩邊，規則一改就會在這裡分歧。
// 以稽核主管的 CSA session 走 PostgREST 讀頁面讀的那些表；tpl_form_units 不開放給網頁，以超級使用者呼叫。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PlantElementUnitRow, PlantPerPointRow, PlantUnitRow, SectionRow } from '../../src/api/templateVersions'
import { formUnitIds } from '../../src/domain/blankForm'
import { admin, insertRow, loginAs, makeTplTemplate, noUnitId, ok, promoteToAuditAdmin, requirePostgrest, tplCategoryId, unlistPeople, withSuperuser } from './helpers'

const RUN = `BF${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { chief: `${RUN}A` }
const UNIT = { a: `${RUN}資材`, b: `${RUN}品保`, c: `${RUN}生管` }
const ID: Record<string, string> = {}

let chief: SupabaseClient

const versionId = async (templateId: string) =>
  (ok(await admin.from('tpl_version').select('id').eq('template_id', templateId).eq('no', 1).single()) as { id: string }).id

/** What the page reads for the export, through the 稽核主管's session. */
async function pageRead(templateId: string) {
  const version = await versionId(templateId)
  const content = ok(
    await chief
      .from('tpl_section')
      .select('id,key,position,name,level,code,tpl_control_point(id,key,position,text,code,is_reverse,tpl_control_point_unit(position,assessing_unit_id))')
      .eq('version_id', version),
  ) as SectionRow[]
  const plantUnits = ok(await chief.from('tpl_plant_unit').select('plant_id,point_key,position,assessing_unit_id').eq('template_id', templateId)) as PlantUnitRow[]
  const plantElementUnits = ok(await chief.from('tpl_plant_element_unit').select('plant_id,assessing_unit_id').eq('template_id', templateId)) as PlantElementUnitRow[]
  const plantPerPoint = ok(await chief.from('tpl_plant_per_point').select('plant_id').eq('template_id', templateId)) as PlantPerPointRow[]
  const elementUnitId = (ok(await chief.from('tpl_version').select('element_unit_id').eq('id', version).single()) as { element_unit_id: string | null }).element_unit_id
  return { version, content, plantUnits, plantElementUnits, plantPerPoint, elementUnitId }
}

/** tpl_form_units for this plant and version: each 控制要點's units in order (none listed: an empty list). */
async function databaseUnits(templateId: string, plantId: string, version: string, pointIds: string[]): Promise<Map<string, string[]>> {
  const { rows } = await withSuperuser((sql) =>
    sql.query<{ control_point_id: string; assessing_unit_id: string }>(
      'select control_point_id, assessing_unit_id from public.tpl_form_units($1, $2, $3) order by control_point_id, unit_position',
      [templateId, plantId, version],
    ),
  )
  const units = new Map(pointIds.map((id) => [id, [] as string[]]))
  for (const r of rows) units.get(r.control_point_id)!.push(r.assessing_unit_id)
  return units
}

async function compare(templateId: string, perPoint: boolean) {
  const read = await pageRead(templateId)
  const pointIds = read.content.flatMap((s) => s.tpl_control_point.map((p) => p.id))
  for (const plantId of [ID.own!, ID.plain!]) {
    const browser = formUnitIds({ ...read, perPoint, plantId })
    expect(browser, `plant ${plantId === ID.own ? 'with' : 'without'} its own units`).toEqual(await databaseUnits(templateId, plantId, read.version, pointIds))
  }
}

beforeAll(async () => {
  await requirePostgrest()
  await loginAs(EMP.chief, '丙')
  await promoteToAuditAdmin(EMP.chief)
  chief = await loginAs(EMP.chief, '丙')

  ID.company = (await insertRow('company', { name: `${RUN}公司` })).id
  ID.own = (await insertRow('plant', { factory_code: `${RUN}O`, name: `${RUN}指定廠`, company_id: ID.company })).id
  ID.plain = (await insertRow('plant', { factory_code: `${RUN}P`, name: `${RUN}預設廠`, company_id: ID.company })).id
  for (const [key, name] of Object.entries(UNIT)) ID[key] = (await insertRow('assessing_unit', { name })).id
  ID.none = await noUnitId()

  ID.cyc = await makeTplTemplate(chief, `${RUN}cyc`, await tplCategoryId('control_activities', '採購及付款循環'), [
    { name: '一、請購', points: [{ text: '要點一', unit_ids: [ID.a] }, { text: '要點二', unit_ids: [ID.a, ID.b] }] },
    { name: '二、驗收', points: [{ text: '要點三', unit_ids: [ID.b] }] },
  ])
  // The plant sets two 控制要點 its own way: the same two units in another order, and 無自評單位.
  const keys = ok(await admin.from('tpl_control_point').select('key,text,tpl_section!inner(version_id)').eq('tpl_section.version_id', await versionId(ID.cyc))) as { key: string; text: string }[]
  const keyOf = (text: string) => keys.find((k) => k.text === text)!.key
  ok(await chief.rpc('tpl_set_plant_units', { p_plant_id: ID.own, p_template_id: ID.cyc, p_point_key: keyOf('要點二'), p_unit_ids: [ID.b, ID.a] }))
  ok(await chief.rpc('tpl_set_plant_units', { p_plant_id: ID.own, p_template_id: ID.cyc, p_point_key: keyOf('要點三'), p_unit_ids: [ID.none] }))

  ID.env = await makeTplTemplate(chief, `${RUN}env`, await tplCategoryId('control_environment', null), [
    { name: '誠信', points: [{ text: '環境一' }, { text: '環境二' }] },
  ], { elementUnit: ID.a! })
  ok(await chief.rpc('tpl_set_plant_element_unit', { p_plant_id: ID.own, p_template_id: ID.env, p_unit_id: ID.c }))

  // 逐題指定 (Q170): the plant has its own unit for the whole template, and sets two 控制要點 another way.
  ID.split = await makeTplTemplate(chief, `${RUN}split`, await tplCategoryId('information_communication', null), [
    { name: '溝通', points: [{ text: '溝通一' }, { text: '溝通二' }, { text: '溝通三' }] },
  ], { elementUnit: ID.a! })
  ok(await chief.rpc('tpl_set_plant_element_unit', { p_plant_id: ID.own, p_template_id: ID.split, p_unit_id: ID.c }))
  ok(await chief.rpc('tpl_set_plant_per_point', { p_plant_id: ID.own, p_template_id: ID.split, p_on: true }))
  const splitKeys = ok(await admin.from('tpl_control_point').select('key,text,tpl_section!inner(version_id)').eq('tpl_section.version_id', await versionId(ID.split))) as { key: string; text: string }[]
  ok(await chief.rpc('tpl_set_plant_units_many', {
    p_plant_id: ID.own, p_template_id: ID.split, p_point_keys: splitKeys.filter((k) => k.text !== '溝通一').map((k) => k.key), p_unit_ids: [ID.b, ID.a],
  }))
  ok(await chief.rpc('tpl_set_plant_units', { p_plant_id: ID.own, p_template_id: ID.split, p_point_key: splitKeys.find((k) => k.text === '溝通三')!.key, p_unit_ids: [ID.b] }))

  ID.bare = await makeTplTemplate(chief, `${RUN}bare`, await tplCategoryId('risk_assessment', null), [
    { name: '風險', points: [{ text: '風險一' }] },
  ], { effective: false })
})

afterAll(async () => {
  await admin.from('tpl_template').delete().like('code', `${RUN}%`)
  await unlistPeople(RUN)
  await admin.from('plant').delete().in('id', [ID.own, ID.plain].filter(Boolean))
  await admin.from('assessing_unit').delete().in('name', Object.values(UNIT))
  if (ID.company) await admin.from('company').delete().eq('id', ID.company)
})

describe('formUnitIds agrees with tpl_form_units', () => {
  it('控制作業: the plant’s own units in its order, 無自評單位, and the 預設單位 for a plant that set none', async () => {
    await compare(ID.cyc!, true)
  })

  it('要素類: the plant’s one unit for the whole template, else the version’s', async () => {
    await compare(ID.env!, false)
  })

  it('要素類 on 逐題指定: the plant’s own 控制要點, the rest on its one unit; the other plant on the version’s', async () => {
    await compare(ID.split!, false)
    const read = await pageRead(ID.split!)
    const ids = formUnitIds({ ...read, perPoint: false, plantId: ID.own! })
    const byText = new Map(read.content.flatMap((s) => s.tpl_control_point.map((p) => [p.text, ids.get(p.id)] as const)))
    expect([byText.get('溝通一'), byText.get('溝通二'), byText.get('溝通三')]).toEqual([[ID.c], [ID.b, ID.a], [ID.b]])
  })

  it('要素類 without a unit yet: no units on either side', async () => {
    await compare(ID.bare!, false)
  })
})
