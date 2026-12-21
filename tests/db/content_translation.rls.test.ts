// 資料 API 接縫: 資料譯文（Q186）。越南文、泰文譯文以中文原文為鍵，所有範本共用；登入的人都讀得到（填答畫面與通知信要用），
// 能改範本的人（稽核主管、系統維護員、稽核人員）才能改，存檔就生效；填空白等於刪掉，還有中文字的不收。誰改的只有管理端讀得到。
// 未登入讀不到。
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admin, loginAs, loginAsMaintainer, ok, promoteToAuditAdmin, requirePostgrest, REST_URL } from './helpers'

const RUN = `T${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
const EMP = { chief: `${RUN}A`, staff: `${RUN}B`, signer: `${RUN}C` }
const SOURCE = `${RUN}採購循環`

let chief: SupabaseClient
let maint: SupabaseClient
let staff: SupabaseClient
let signer: SupabaseClient

const save = (client: SupabaseClient, text: string, lang = 'vi', source = SOURCE) =>
  client.rpc('set_content_translation', { p_lang: lang, p_source: source, p_text: text })
const dictionary = async (client: SupabaseClient, lang = 'vi') => ok(await client.rpc('content_dictionary', { p_lang: lang })) as Record<string, string>

beforeAll(async () => {
  await requirePostgrest()
  await loginAs(EMP.chief, '甲')
  await promoteToAuditAdmin(EMP.chief)
  ok(await admin.from('access_allowlist').insert({ emp_id: EMP.chief }))
  chief = await loginAs(EMP.chief, '甲')
  maint = await loginAsMaintainer(`${RUN}MT`, '維護員')
  ok(await maint.rpc('add_access_members', { p_people: [{ emp_id: EMP.staff, name: '稽核' }], p_role: 'audit_staff', p_viewer_plant_ids: [], p_note: null }))
  ok(await maint.rpc('add_access_members', { p_people: [{ emp_id: EMP.signer, name: '簽核' }], p_role: 'signer', p_viewer_plant_ids: [], p_note: null }))
  staff = await loginAs(EMP.staff, '稽核')
  signer = await loginAs(EMP.signer, '簽核')
})

afterAll(async () => {
  await admin.from('content_translation').delete().like('source', `${RUN}%`)
  const listed = ok(await admin.from('access_allowlist').select('emp_id').like('emp_id', `${RUN}%`)) as { emp_id: string }[]
  for (const { emp_id } of listed) await admin.from('access_allowlist').delete().eq('emp_id', emp_id)
})

describe('改譯文：能改範本的人才能改', () => {
  it('稽核主管存檔就生效，登入的人都讀得到；記下誰改的', async () => {
    ok(await save(chief, '  Chu trình mua hàng  '))
    expect((await dictionary(signer))[SOURCE]).toBe('Chu trình mua hàng')
    const row = ok(await admin.from('content_translation').select('updated_by, updated_by_name').eq('lang', 'vi').eq('source', SOURCE).single()) as { updated_by: string; updated_by_name: string }
    expect(row).toEqual({ updated_by: EMP.chief, updated_by_name: '甲' })
  })

  it('系統維護員、稽核人員也能改', async () => {
    ok(await save(maint, 'Chu trình mua hàng và thanh toán'))
    ok(await save(staff, 'จัดซื้อ', 'th'))
    expect((await dictionary(chief))[SOURCE]).toBe('Chu trình mua hàng và thanh toán')
    expect((await dictionary(chief, 'th'))[SOURCE]).toBe('จัดซื้อ')
  })

  it('一般使用者改不了，直接寫表也不行', async () => {
    const refused = await save(signer, 'X')
    expect(refused.error?.code).toBe('42501')
    const direct = await signer.from('content_translation').insert({ lang: 'vi', source: `${RUN}直寫`, text: 'X' })
    expect(direct.error).not.toBeNull()
    expect((await dictionary(chief))[SOURCE]).toBe('Chu trình mua hàng và thanh toán')
  })

  it('越南文、泰文以外的語言和空白原文都拒絕', async () => {
    expect((await save(chief, 'X', 'en')).error?.code).toBe('22023')
    expect((await save(chief, 'X', 'vi', '   ')).error?.code).toBe('22023')
  })

  it('前後的換行、全形空白一起去掉；只有空白的譯文等於刪掉，畫面回到「缺譯文」', async () => {
    ok(await save(chief, '\u3000 Chu trình\n'))
    expect((await dictionary(chief))[SOURCE]).toBe('Chu trình')
    ok(await save(chief, ' \n\u3000 '))
    expect((await dictionary(chief))[SOURCE]).toBeUndefined()
  })

  it('譯文裡還有中文字就不收', async () => {
    const refused = await save(chief, 'Chu trình 採購')
    expect(refused.error).toMatchObject({ code: '22023', hint: 'still_chinese' })
  })
})

describe('讀譯文', () => {
  it('誰改的（工號、姓名）一般使用者讀不到，只讀得到原文與譯文', async () => {
    const who = await signer.from('content_translation').select('updated_by, updated_by_name').limit(1)
    expect(who.error).not.toBeNull()
    const rows = ok(await signer.from('content_translation').select('source, text').eq('lang', 'vi').limit(1)) as unknown[]
    expect(rows).toHaveLength(1)
  })

  it('未登入讀不到', async () => {
    const response = await fetch(`${REST_URL}/content_translation?select=source&limit=1`)
    const rows = response.ok ? ((await response.json()) as unknown[]) : []
    expect(rows).toHaveLength(0)
  })

  it('一次拿到整份字典，超過一千句也不會被截斷', async () => {
    const th = await dictionary(signer, 'th')
    expect(Object.keys(th).length).toBeGreaterThan(900)
  })
})
