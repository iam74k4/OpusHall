import { drizzle } from 'drizzle-orm/d1'
import type { Context } from 'hono'
import { loadSiteSettings } from '../../db/queries'
import * as schema from '../../db/schema'
import type { AppEnv, Env } from '../../env'
import { limitKey, writeIsSameOrigin } from '../../lib/request-guard'
import {
  isContactEmail,
  MAIL_FROM,
  MAIL_TEXT_MAX,
  MAIL_TOPICS,
  MAIL_TRAP,
  SITE,
  type SiteSettings,
} from '../../site'

/*
  Contact の送信（POST /contact）。components.tsx の MailForm が送る1通を、持ち主のアドレスへ
  メールで届ける（Cloudflare Email Service。宛先と差出人は wrangler.toml の [[send_email]] が1つに縛る）。

  **中身はどこにも残さない。** D1 にも KV にも書かず、ログにも出さない（失敗のログは理由の符号だけ）。
  書いた人のアドレスは返信先（Reply-To）と本文の足元に入れる。

  自動の送信を止めるのは4つ——このサイトのページから来たか（Origin）、1つの送り元の回数
  （CONTACT_RATE_LIMIT）、人には見えない欄（MAIL_TRAP）、大きさ。外の読み込みを足す確かめ
  （Turnstile など）は、公開ページの CSP（自分の補助1本だけ）を緩めるので、迷惑な送信が実際に
  来てから考える。

  返すのは1文の字だけ。補助（site-behavior.ts の CONTACT_INIT）がそのまま欄の下に出す。
*/

// 本文（1字は % 付きで最大 9 バイト）とほかの欄が入り、それより大きいものは読まずに断る
const BODY_MAX = 16 * 1024

const RETRY = 'Copy text で文面を写して、上のメールのアドレスへお送りください。'

// 送る欄を出すか。受付を止めているあいだと、送る口の無い環境では出さない
export const takesMail = (env: Env, site: Pick<SiteSettings, 'availability' | 'email'>) =>
  Boolean(env.CONTACT_MAIL && env.CONTACT_TO) &&
  site.availability !== 'closed' &&
  isContactEmail(site.email)

export async function receiveMail(c: Context<AppEnv>) {
  // ブラウザは POST に必ず Origin を付ける。付いていないものは、このページからではない
  if (c.req.header('origin') === undefined || !writeIsSameOrigin(c.req.raw))
    return c.text('別のサイトからの送信は受け付けません', 403)
  if (!/^application\/x-www-form-urlencoded\b/i.test(c.req.header('content-type') ?? ''))
    return c.text('送信の形が違います', 415)
  if (Number(c.req.header('content-length') ?? 0) > BODY_MAX) return c.text('文が長すぎます', 413)

  const ip = c.req.header('cf-connecting-ip')
  if (c.env.CONTACT_RATE_LIMIT && ip) {
    const { success } = await c.env.CONTACT_RATE_LIMIT.limit({ key: `contact:${limitKey(ip)}` })
    if (!success) return c.text('続けて送られています。1分ほど待ってからお送りください。', 429)
  }

  // content-length は付いていないことがあるので、読んだあとの大きさでも見る
  const raw = await c.req.arrayBuffer()
  if (raw.byteLength > BODY_MAX) return c.text('文が長すぎます', 413)
  const form = new URLSearchParams(new TextDecoder().decode(raw))
  if (form.get(MAIL_TRAP)) return c.text(`送れませんでした。${RETRY}`, 400)

  const topic = MAIL_TOPICS.find(({ subject }) => subject === form.get('topic'))
  const email = (form.get('email') ?? '').trim()
  const message = (form.get('message') ?? '').replace(/\r\n?/g, '\n').trim()
  if (!topic) return c.text('ご相談の種類を選んでください。', 400)
  if (email.length > 254 || !isContactEmail(email))
    return c.text('返信先のメールアドレスを確かめてください。', 400)
  if (!message) return c.text('本文を入力してください。', 400)
  if (message.length > MAIL_TEXT_MAX)
    return c.text(`本文は ${MAIL_TEXT_MAX} 字までで入力してください。`, 400)

  const site = await loadSiteSettings(drizzle(c.env.DB, { schema }))
  const { CONTACT_MAIL: mail, CONTACT_TO: to } = c.env
  if (!mail || !to || !takesMail(c.env, site))
    return c.text('いまは、ここからの送信を受け付けていません。', 503)

  try {
    await mail.send({
      from: { email: MAIL_FROM, name: SITE.name },
      to,
      replyTo: email,
      subject: topic.subject,
      text: `${message}\n\n--\n返信先: ${email}\n${SITE.origin}/contact から送られました\n`,
    })
  } catch (error) {
    // 書いた文やアドレスが理由の文に混ざることがあるので、符号だけを残す
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown'
    console.error(`contact: 送れなかった（${code}）`)
    return c.text(`いま送れませんでした。${RETRY}`, 502)
  }
  const reply = site.availabilityReply ? `\n返信の目安は${site.availabilityReply}です。` : ''
  return c.text(`お送りしました。${email} へ返信します。${reply}`)
}
