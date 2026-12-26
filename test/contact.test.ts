import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import wranglerToml from 'virtual:repo:wrangler.toml'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSiteSettings } from '../src/db/queries'
import app from '../src/index'
import { MAIL_FROM, MAIL_TEXT_MAX, MAIL_TOPICS, MAIL_TRAP, SITE } from '../src/site'
import { db, resetDb, seedMember, TEST_SITE, touch, uncachedEnv } from './helpers'

/*
  Contact の送信（POST /contact。src/routes/public/contact.ts）。本物の口（Email Service）へは送らず、
  渡した中身を控える口に差し替えて見る
*/
const ORIGIN = SITE.origin
const TO = 'owner@example.test'
const GOOD = {
  topic: MAIL_TOPICS[1].subject,
  email: 'reader@example.test',
  message: '店の在庫を数えたい\r\n使う人：店員3人',
}

type Sent = Parameters<SendEmail['send']>[0]
let sent: Sent[]
let send: (message: Sent) => Promise<EmailSendResult>

const post = async (
  values: Record<string, string>,
  headers: Record<string, string> = {},
  overrides: Partial<Cloudflare.Env> = {},
) => {
  const ctx = createExecutionContext()
  const response = await app.fetch(
    new Request(`${ORIGIN}/contact`, {
      method: 'POST',
      headers: { origin: ORIGIN, ...headers },
      body: new URLSearchParams(values),
    }),
    uncachedEnv({ CONTACT_MAIL: { send } as SendEmail, CONTACT_TO: TO, ...overrides }),
    ctx,
  )
  await waitOnExecutionContext(ctx)
  return { status: response.status, text: await response.text() }
}

beforeEach(async () => {
  await resetDb()
  sent = []
  send = async (message) => {
    sent.push(message)
    return { messageId: 'test' }
  }
})

describe('Contact の送信', () => {
  it('持ち主へ1通を届け、返信先に書いた人のアドレスを入れる', async () => {
    await saveSiteSettings(db(), { ...TEST_SITE, availabilityReply: '2日以内' })
    const { status, text } = await post(GOOD)
    expect(status).toBe(200)
    expect(text).toBe(
      'お送りしました。reader@example.test へ返信します。\n返信の目安は2日以内です。',
    )
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      from: { email: MAIL_FROM, name: SITE.name },
      to: TO,
      replyTo: 'reader@example.test',
      subject: MAIL_TOPICS[1].subject,
    })
    expect((sent[0] as { text: string }).text).toMatch(
      /^店の在庫を数えたい\n使う人：店員3人\n\n--\n返信先: reader@example\.test\n/,
    )
  })

  it('このサイトのページから来たものだけを受ける', async () => {
    for (const origin of ['https://example.com', 'null', 'http://opusmeum.dev'])
      expect((await post(GOOD, { origin })).status, origin).toBe(403)
    const bare = await app.fetch(
      new Request(`${ORIGIN}/contact`, { method: 'POST', body: new URLSearchParams(GOOD) }),
      uncachedEnv({ CONTACT_MAIL: { send } as SendEmail, CONTACT_TO: TO }),
      createExecutionContext(),
    )
    expect(bare.status).toBe(403)
    expect(sent).toEqual([])
  })

  it.each([
    ['知らない種類', { topic: '好きな件名\r\nBcc: a@example.com' }],
    ['アドレスでない返信先', { email: 'reader' }],
    ['宛先を2つにする返信先', { email: 'a@example.com,b@example.com' }],
    ['改行を混ぜた返信先', { email: 'a@example.com\r\nBcc: b@example.com' }],
    ['長すぎる返信先', { email: `${'a'.repeat(250)}@example.com` }],
    ['空の本文', { message: ' \n ' }],
    ['長すぎる本文', { message: 'あ'.repeat(MAIL_TEXT_MAX + 1) }],
    ['人には見えない欄が埋まっている', { [MAIL_TRAP]: 'https://example.com' }],
  ])('届けない: %s', async (_, wrong) => {
    expect((await post({ ...GOOD, ...wrong })).status).toBe(400)
    expect(sent).toEqual([])
  })

  it('いちばん長い本文は届き、大きすぎる要求は読まずに断る', async () => {
    expect((await post({ ...GOOD, message: 'あ'.repeat(MAIL_TEXT_MAX) })).status).toBe(200)
    expect((await post({ ...GOOD, message: 'あ'.repeat(4000) })).status).toBe(413)
    expect(sent).toHaveLength(1)
  })

  it('1つの送り元からは 60 秒に 3 回まで。数えるのは IP ごと', async () => {
    const counts = new Map<string, number>()
    const CONTACT_RATE_LIMIT: RateLimit = {
      limit: async ({ key }) => {
        counts.set(key, (counts.get(key) ?? 0) + 1)
        return { success: (counts.get(key) ?? 0) <= 3 }
      },
    }
    const from = async (ip: string) =>
      (await post(GOOD, { 'cf-connecting-ip': ip }, { CONTACT_RATE_LIMIT })).status
    const statuses = []
    for (let i = 0; i < 4; i += 1) statuses.push(await from('203.0.113.7'))
    expect(statuses).toEqual([200, 200, 200, 429])
    expect(await from('198.51.100.1')).toBe(200)
    expect(wranglerToml).toMatch(
      /name = "CONTACT_RATE_LIMIT"\nnamespace_id = "\d+"\nsimple = \{ limit = 3, period = 60 \}/,
    )
  })

  it('送れなかったら、書いた文を写して送る道を伝える。ログには中身を出さない', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    send = async () => {
      throw Object.assign(new Error('reader@example.test'), { code: 'E_DELIVERY_FAILED' })
    }
    const { status, text } = await post(GOOD)
    expect(status).toBe(502)
    expect(text).toContain('Copy text')
    expect(log.mock.calls.flat().join('\n')).toContain('E_DELIVERY_FAILED')
    expect(log.mock.calls.flat().join('\n')).not.toMatch(/reader@|在庫/)
    log.mockRestore()
  })

  it('受付を止めているあいだと、送る口の無い環境では、欄を出さず、届けもしない', async () => {
    await seedMember()
    const page = async (overrides: Partial<Cloudflare.Env>) => {
      const response = await app.fetch(
        new Request(`${ORIGIN}/contact`),
        uncachedEnv({ CONTACT_MAIL: { send } as SendEmail, CONTACT_TO: TO, ...overrides }),
        createExecutionContext(),
      )
      return response.text()
    }
    expect(await page({})).toContain('<form class="draft"')
    expect(await page({ CONTACT_MAIL: undefined })).not.toContain('class="draft"')
    expect((await post(GOOD, {}, { CONTACT_MAIL: undefined })).status).toBe(503)

    await saveSiteSettings(db(), { ...TEST_SITE, availability: 'closed' })
    await touch()
    expect(await page({})).not.toContain('class="draft"')
    expect((await post(GOOD)).status).toBe(503)
    expect(sent).toEqual([])
  })

  it('宛先と差出人は、設定で1つに縛る', () => {
    expect(wranglerToml).toContain(`allowed_sender_addresses = ["${MAIL_FROM}"]`)
    expect(wranglerToml).toContain(`destination_address = "${env.CONTACT_TO}"`)
    expect(MAIL_FROM.endsWith(`@${new URL(ORIGIN).hostname}`)).toBe(true)
  })
})
