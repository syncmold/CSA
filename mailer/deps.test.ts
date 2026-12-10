import { describe, expect, it } from 'vitest'
import { cronKey, mailerDepsFromEnv, readMailEnv } from './deps.ts'

describe('寄信程式的設定', () => {
  it('排程鑰匙由 CSA_JWT_SECRET 推出：固定、看不出原本的密鑰', async () => {
    const secret = 'x'.repeat(40)
    const key = await cronKey(secret)
    expect(key).toBe(await cronKey(secret))
    expect(key).not.toBe(await cronKey('y'.repeat(40)))
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(key).not.toContain(secret)
  })

  it('CSA_JWT_SECRET 太短就不啟動', () => {
    expect(() => mailerDepsFromEnv(readMailEnv({ CSA_JWT_SECRET: 'short' }))).toThrow(/CSA_JWT_SECRET/)
  })

  it('live 模式的 Email 來自 OMS 通道的 email 欄位；OMS 沒有這一欄時是 null', async () => {
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const ids = JSON.parse(String(init.body)).emp_ids as string[]
      return Response.json({ ok: true, rows: ids.map((id) => ({ asked: id, found: true, ...(id === 'A1' ? { email: 'a1@example.com' } : {}) })) })
    }) as unknown as typeof fetch
    const deps = mailerDepsFromEnv(readMailEnv({ CSA_JWT_SECRET: 'x'.repeat(40), VITE_OMS_URL: 'https://oms', OMS_CHANNEL_KEY: 'k' }), fetchImpl)
    expect(await deps.emails(['a1', 'B2'])).toEqual(new Map([['A1', 'a1@example.com'], ['B2', null]]))
  })
})
