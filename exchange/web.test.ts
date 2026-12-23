import { describe, expect, it } from 'vitest'
import { DEPLOY_PROBE_TOKEN, type ExchangeDeps, type LoginAttempt } from './core'
import { createWebExchangeHandler } from './web'

// The Edge Function's HTTP shell: what it writes to the 使用紀錄 (Q163) for each sign-in, and that it answers the same
// whether or not the record could be written.

const SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'
const never = () => {
  throw new Error('not used')
}

function handlerWith(recordAttempt: (attempt: LoginAttempt) => Promise<void>, admitted: boolean, omsDown = false) {
  const deps: ExchangeDeps = {
    oms: {
      getUser: async (token) => {
        if (token === 'boom' || omsDown) throw new Error('OMS unreachable')
        return token === 'good' ? { id: 'uuid-1', email: 'fq0123@id.syncmold.com.tw' } : null
      },
      getAccess: async () => ({ emp_id: 'FQ0123', name: '王小明', factory_code: 'FQ', active: true, systems: ['CSA'] }),
      channel: never,
    },
    csa: {
      recordEmployee: async () => ({ name: '王小明', factory_code: 'FQ' }),
      isAdmitted: async () => admitted,
      recordAttempt,
    },
    config: { accessAll: false, jwtSecret: SECRET, tokenTtlSeconds: 3600, devLogin: false, csaRequired: false },
  }
  const unused = { canAssignPlant: never, matcher: never, csaRequired: false, lookupLimit: never, channel: never, recordPeople: never }
  return createWebExchangeHandler(deps, { allowedOrigins: [] }, unused as never, unused as never)
}

const post = (body: object, headers: Record<string, string> = {}) =>
  new Request('https://x.test/functions/v1/csa-exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'TestBrowser/1', ...headers },
    body: JSON.stringify(body),
  })

describe('web exchange handler and the 使用紀錄', () => {
  it('records a sign-in, a renewal, a refusal and a broken exchange with where they came from', async () => {
    const attempts: LoginAttempt[] = []
    const record = async (attempt: LoginAttempt) => void attempts.push(attempt)
    expect((await handlerWith(record, true)(post({ oms_token: 'good' }))).status).toBe(200)
    expect((await handlerWith(record, true)(post({ oms_token: 'good', renewal: true }))).status).toBe(200)
    const refused = await handlerWith(record, false)(post({ oms_token: 'good' }))
    expect(refused.status).toBe(403)
    // The refused 工號 goes to the 使用紀錄, not to the browser.
    expect(await refused.json()).toEqual({ error: 'not_authorized' })
    expect((await handlerWith(record, true)(post({ oms_token: 'boom' }))).status).toBe(502)

    const from = { ip: '203.0.113.9', userAgent: 'TestBrowser/1' }
    expect(attempts).toEqual([
      { ok: true, reason: null, empId: 'FQ0123', renewal: false, ...from },
      { ok: true, reason: null, empId: 'FQ0123', renewal: true, ...from },
      { ok: false, reason: 'not_authorized', empId: 'FQ0123', renewal: false, ...from },
      { ok: false, reason: 'exchange_failed', empId: null, renewal: false, ...from },
    ])
  })

  it('takes the address from the gateway\'s own header before x-forwarded-for, whose start the caller can make up', async () => {
    const attempts: LoginAttempt[] = []
    const record = async (attempt: LoginAttempt) => void attempts.push(attempt)
    await handlerWith(record, true)(post({ oms_token: 'good' }, { 'cf-connecting-ip': '198.51.100.7' }))
    await handlerWith(record, true)(post({ oms_token: 'good' }, { 'x-real-ip': '198.51.100.8' }))
    expect(attempts.map((a) => a.ip)).toEqual(['198.51.100.7', '198.51.100.8'])
  })

  it("marks the deploy command's own probe, answers it like any bad token, and keeps other bad tokens as they are", async () => {
    const attempts: LoginAttempt[] = []
    const record = async (attempt: LoginAttempt) => void attempts.push(attempt)
    const probed = await handlerWith(record, true)(post({ oms_token: DEPLOY_PROBE_TOKEN }))
    expect(probed.status).toBe(401)
    expect(await probed.json()).toEqual({ error: 'oms_token_invalid' })
    expect((await handlerWith(record, true)(post({ oms_token: 'bad' }))).status).toBe(401)
    // OMS not reachable is what the probe looks for: that one is a real failure.
    expect((await handlerWith(record, true, true)(post({ oms_token: DEPLOY_PROBE_TOKEN }))).status).toBe(502)
    const from = { empId: null, renewal: false, ip: '203.0.113.9', userAgent: 'TestBrowser/1' }
    expect(attempts).toEqual([
      { ok: false, reason: 'deploy_probe', ...from },
      { ok: false, reason: 'oms_token_invalid', ...from },
      { ok: false, reason: 'exchange_failed', ...from },
    ])
  })

  it('signs in all the same when the record cannot be written', async () => {
    const failing = async () => {
      throw new Error('database down')
    }
    const response = await handlerWith(failing, true)(post({ oms_token: 'good' }))
    expect(response.status).toBe(200)
    expect(((await response.json()) as { csa_token?: string }).csa_token).toBeTruthy()
  })
})
