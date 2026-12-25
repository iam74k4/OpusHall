import { count, like } from 'drizzle-orm'
import { Hono } from 'hono'
import * as schema from '../../db/schema'
import type { AppEnv } from '../../env'
import { timeInJapan } from '../../lib/format'
import { isMediaType } from '../../lib/image'
import {
  archiveImage,
  MEDIA_ARCHIVE_PREFIX,
  MEDIA_RETENTION_SECONDS,
} from '../../lib/media-retention'
import { MEDIA_QUOTA_BYTES, mediaUsage, megabytes } from '../../lib/media-usage'
import { AdminLayout } from '../../ui/AdminLayout'
import { db } from './request'

/*
  外した画像の控え（KV の archive/。src/lib/media-retention.ts）を、管理画面から見て取り出す。

  作品やメンバーから外した・差し替えた・一緒に消した画像は、公開の置き場から消す前に控えへ移し、
  90日持つ。削除の確認もそう言うのに、取り出す口が管理画面に無く、
  戻すには wrangler で KV を直に読むしかなかった。ここで一覧して保存し、編集画面で選び直す
  ——どの作品のどの欄へ戻すかは人が決める（消した作品は行ごと無いので、自動では戻せない）。

  控えは公開の /images/* からは読めない（キーの形で弾く。src/routes/public/images.ts）。
  ここは認証の壁の内側で、同じキーの形だけを通す。
*/
export const mediaRoutes = new Hono<AppEnv>()

// 控えのキー。公開の置き場のキー（images.ts の IMAGE_KEY）の頭に archive/ を付けた形だけ
const ARCHIVE_KEY = /^archive\/(avatars|items|music)\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/

const PLACE_LABEL = { avatars: 'アバター', items: '作品の画像', music: '音楽のジャケット' } as const

type ArchiveMeta = { contentType?: string; size?: number; archivedAt?: string }

type Archived = {
  place: keyof typeof PLACE_LABEL
  name: string
  type: string | undefined
  size: number | undefined
  archivedAt: string | undefined
  // 消える時刻（KV の期限。秒）
  expiration: number | undefined
}

async function listArchive(kv: KVNamespace): Promise<Archived[]> {
  const found: Archived[] = []
  let cursor: string | undefined
  do {
    const page = await kv.list<ArchiveMeta>({ prefix: MEDIA_ARCHIVE_PREFIX, cursor })
    for (const key of page.keys) {
      const parts = key.name.match(ARCHIVE_KEY)
      if (!parts) continue
      found.push({
        place: parts[1] as Archived['place'],
        name: parts[2] ?? '',
        type: key.metadata?.contentType,
        size: key.metadata?.size,
        archivedAt: key.metadata?.archivedAt,
        expiration: key.expiration,
      })
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  // 外したのが新しい順（外した直後に探しに来る）
  return found.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''))
}

const fileHref = (one: Pick<Archived, 'place' | 'name'>) =>
  `/admin/media/file/${one.place}/${one.name}`

// 「2026-11-12」。日本の日付で言う（外した日・消える日）
const day = (iso: string | undefined) => (iso ? timeInJapan(iso).slice(0, 10) : '')

/*
  画像と容量。容量（上限で保存を止める。src/lib/media-usage.ts）と、外した画像の控えと、
  外した音楽の札の片付けを1画面に置く。入口はサイト設定の足元（たまにしか開かない）。
  片付けた直後（?music=）は残りを読まない——KV の一覧は最大 60 秒ほど遅れ、消した
  ジャケットがまだ並んで、節がまた出る
*/
mediaRoutes.get('/media', async (c) => {
  const cleared = c.req.query('music')
  const [archived, usage, music] = await Promise.all([
    listArchive(c.env.MEDIA),
    mediaUsage(c.env.MEDIA),
    cleared === undefined ? leftoverMusic(db(c), c.env.MEDIA) : null,
  ])
  const days = Math.round(MEDIA_RETENTION_SECONDS / 86_400)
  const clearedImages = Number.parseInt(cleared ?? '', 10)
  const left = [
    music?.settings ? 'その設定' : '',
    music?.images.length ? `ジャケット ${music.images.length} 枚` : '',
  ].filter(Boolean)
  return c.html(
    <AdminLayout
      title="画像と容量"
      active="site"
      account={c.get('account')}
      flash={
        cleared === undefined
          ? null
          : clearedImages > 0
            ? `外した音楽の札を片付けました。ジャケット ${clearedImages} 枚は外した画像の控えへ移しました（${days}日で消えます）`
            : '外した音楽の札を片付けました'
      }
    >
      <div class="admin-head">
        <div class="admin-head__title">
          <a class="crumbs" href="/admin/site">
            ← サイト設定
          </a>
          <h1>画像と容量</h1>
        </div>
      </div>
      <section class="usage" aria-labelledby="usage-title">
        <h2 id="usage-title">容量</h2>
        <p class="usage__figure">
          <strong>{megabytes(usage.used)}</strong> / {megabytes(MEDIA_QUOTA_BYTES)}（
          {Math.min(100, Math.round((usage.used / MEDIA_QUOTA_BYTES) * 100))}%）
          {usage.used >= MEDIA_QUOTA_BYTES * 0.9 ? (
            <span class="usage__state">残りわずか</span>
          ) : null}
        </p>
        <p class="usage__note">
          上限に達すると、新しい画像と動画を保存できません。
          {usage.archived > 0
            ? `外した画像の控えが ${megabytes(usage.archived)} ありますが、容量には数えません。`
            : ''}
        </p>
      </section>
      {/* 外した音楽の札の残り。残っているときだけ出す、1回きりの片付けの口（下の /media/music） */}
      {music ? (
        <section class="usage" aria-labelledby="usage-music-title">
          <div class="usage__head">
            <h2 id="usage-music-title">外した音楽の札を片付ける</h2>
            <p>
              {left.join('と、')}
              が残っています。片付けると設定を消し、ジャケットは下の控えへ移します。
            </p>
          </div>
          <form method="post" action="/admin/media/music">
            <button class="btn btn--ghost" type="submit">
              残りを片付ける
            </button>
          </form>
        </section>
      ) : null}
      <section class="usage" aria-labelledby="usage-archive-title">
        <div class="usage__head">
          <h2 id="usage-archive-title">外した画像</h2>
          <p>
            外した・差し替えた画像と動画の控えです。容量には数えず、{days}
            日で消えます。戻すときは保存してから、編集画面で選び直してください。
          </p>
        </div>
        {archived.length === 0 ? (
          <div class="empty-state">
            <p>外した画像の控えはありません</p>
          </div>
        ) : (
          <ul class="rows">
            {archived.map((one) => {
              const image = isMediaType(one.type) && one.type.startsWith('image/')
              return (
                <li class="row row--project" key={`${one.place}/${one.name}`}>
                  {image ? (
                    <img
                      class="row__thumb"
                      src={fileHref(one)}
                      alt=""
                      width={112}
                      height={70}
                      loading="lazy"
                    />
                  ) : (
                    <span class="row__thumb row__thumb--empty" aria-hidden="true" />
                  )}
                  <span class="row__main">
                    <strong>{one.name}</strong>
                    <span class="row__sub">
                      {PLACE_LABEL[one.place]}
                      {one.type?.startsWith('video/') ? ' · 動画' : ''}
                      {typeof one.size === 'number' ? ` · ${megabytes(one.size)}` : ''}
                    </span>
                  </span>
                  {one.archivedAt ? (
                    <span class="row__col">{day(one.archivedAt)} に外した</span>
                  ) : null}
                  {one.expiration ? (
                    <span class="row__col">
                      {day(new Date(one.expiration * 1000).toISOString())} に消える
                    </span>
                  ) : null}
                  <span class="row__actions">
                    <a
                      class="icon-btn"
                      href={`${fileHref(one)}?download=1`}
                      aria-label={`${one.name} を保存する`}
                    >
                      <span class="icon-btn__text">保存する</span>
                    </a>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </AdminLayout>,
  )
})

/*
  控えの中身。一覧の見本（<img>）と、保存（?download=1 で添付として返す）。公開の /images/* と
  同じ守りを付ける——nosniff、文書として開かれても何も走らない CSP、画像と動画の許可リストに
  無い種類は添付の application/octet-stream。写しは持たせない（認証の壁の内側）
*/
mediaRoutes.get('/media/file/:place/:name', async (c) => {
  const key = `${MEDIA_ARCHIVE_PREFIX}${c.req.param('place')}/${c.req.param('name')}`
  const parts = key.match(ARCHIVE_KEY)
  if (!parts) return c.notFound()
  const object = await c.env.MEDIA.getWithMetadata<ArchiveMeta>(key, 'arrayBuffer')
  if (!object.value) return c.notFound()
  const type = object.metadata?.contentType
  const known = isMediaType(type)
  const attach = !known || c.req.query('download') === '1'
  return new Response(object.value, {
    headers: {
      'content-type': known ? type : 'application/octet-stream',
      // 名前はこちらが付けた形（英数字と . _ -）だけなので、そのまま載せてよい
      ...(attach ? { 'content-disposition': `attachment; filename="${parts[2]}"` } : {}),
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': 'private, no-store',
    },
  })
})

/*
  外した音楽の札の残りを片付ける、1回きりの口。札は機能ごと外し、新しく music/ に置く口は無い。
  残っているのは、設定の行（site.musicUrl など）と KV の music/ のジャケット。KV は wrangler で
  直に書かないので、ここから消す。順はほかの削除と同じ D1 → 控え → 原本で、控えに失敗したら
  原本を残して 500 にする（もう一度押せば続きから。行はもう無く、画像だけが残って節も残る）。
  ジャケットは「外した画像」に90日出て、そのあと消える。片付けたあとの次のリリースで、この口と
  置き場の名前 music を外す
*/
const LEFTOVER_MUSIC_SETTINGS = 'site.music%'
const LEFTOVER_MUSIC_PREFIX = 'music/'

export async function leftoverMusic(
  database: ReturnType<typeof db>,
  kv: KVNamespace,
): Promise<{ settings: number; images: string[] } | null> {
  const [{ settings } = { settings: 0 }] = await database
    .select({ settings: count() })
    .from(schema.settings)
    .where(like(schema.settings.key, LEFTOVER_MUSIC_SETTINGS))
  const images: string[] = []
  let cursor: string | undefined
  do {
    const page = await kv.list({ prefix: LEFTOVER_MUSIC_PREFIX, cursor })
    images.push(...page.keys.map((key) => key.name))
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return settings || images.length ? { settings, images } : null
}

mediaRoutes.post('/media/music', async (c) => {
  const database = db(c)
  const left = await leftoverMusic(database, c.env.MEDIA)
  await database.delete(schema.settings).where(like(schema.settings.key, LEFTOVER_MUSIC_SETTINGS))
  for (const key of left?.images ?? []) {
    await archiveImage(c.env.MEDIA, key)
    await c.env.MEDIA.delete(key)
  }
  return c.redirect(`/admin/media?music=${left?.images.length ?? 0}`, 303)
})
