import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../../env'
import { accountLabel, getSessionUser, sessionCookie } from '../../lib/auth'
import { writeIsSameOrigin } from '../../lib/request-guard'
import { db } from './request'

/*
  管理画面の入口の守り。送り元の検査（sameOrigin）と認証の壁（requireAuth）。
  組み合わせる順は src/routes/admin/index.ts。
*/

/* 書き込みは送り元も見る（src/lib/request-guard.ts の writeIsSameOrigin） */
export const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !writeIsSameOrigin(c.req.raw)) {
    return c.text('別のサイトからの送信は受け付けません', 403)
  }
  await next()
})

/*
  ログイン後の戻り先。管理画面の中の経路だけを通す。
  外の URL や //host を通すと、ログイン画面が他サイトへの踏み台になる。
  ログインの往復そのもの（/admin/login・/admin/auth/…）とログアウトも
  戻り先にしない——戻った先でまたログインが始まる・すぐ抜ける、の輪になる
*/
export function safeNext(value: string | null | undefined): string | null {
  if (!value || !/^\/admin(\/[\w\-./?=&%]*)?$/.test(value)) return null
  if (value.includes('..') || value.includes('//')) return null
  // ブラウザが正規化する %2e の階層移動と、ルーターが読む %61uth なども同じ検査に通す
  let path: string
  try {
    path = decodeURIComponent(new URL(value, 'https://opusmeum.invalid').pathname)
  } catch {
    return null
  }
  if (!/^\/admin(?:\/[\w.-]*)*$/.test(path) || path.includes('..') || path.includes('//')) {
    return null
  }
  if (/^\/admin\/(login|logout|auth)/.test(path)) return null
  return value
}

/*
  クッキーの Secure は https のときだけ。本番（opusmeum.dev）は常に https なので
  必ず付く。http://localhost の開発では、Secure のクッキーを捨てるブラウザが
  あり（Safari）、付けるとログインの往復そのものが通らなくなる
*/
export const isHttps = (c: Context<AppEnv>) => new URL(c.req.url).protocol === 'https:'

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, sessionCookie(c.req.url))
  // 放置の期限を数え直すのは、管理画面を開いたときだけ（getSessionUser の touch）
  const user = token ? await getSessionUser(db(c), token, { touch: true }) : null
  if (!user) {
    // GET なら行き先を持ち回す（POST の宛先は開き直せないので持たない）
    const url = new URL(c.req.url)
    const next = c.req.method === 'GET' ? safeNext(url.pathname + url.search) : null
    return c.redirect(next ? `/admin/login?next=${encodeURIComponent(next)}` : '/admin/login', 303)
  }
  /*
    管理画面に入れるのは owner だけ。users の role は member も取れるが（src/db/schema.ts）、
    「本人が自分のページだけを直す」権限の分け方はまだ無い。分けないまま通すと、member の
    セッションで全部を消せ、「すべての端末からログアウト」も押せる。分けるときは、ここと
    各ルートの書き込みを一緒に決める
  */
  if (user.role !== 'owner') {
    return c.text('この管理画面に入れるのは持ち主だけです', 403)
  }
  c.set('user', user)
  c.set('account', (await accountLabel(db(c), user.id)) ?? 'アカウント')
  await next()
})
