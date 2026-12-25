import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_CHARS } from '../src/blocks'
import * as schema from '../src/db/schema'
import { db, form, resetDb, seedItem, seedMember, signIn } from './helpers'

beforeEach(resetDb)

/*
  作品の一覧（src/routes/admin/items.tsx）。公開ページと同じ1つの並びで、区分は行の札が言う。

  区分のタブ・区分ごとの「追加」・↑↓ は外した——5件の一覧に見方が3つあり、同じ並び順を
  一覧と編集画面の2か所から変えられ、行ごとに押し手が7つ並んでいた。並び順は編集画面の数、
  区分は追加のフォームの中で選ぶ
*/
describe('作品の一覧', () => {
  it('1つの一覧に公開の並びで出し、区分は行の札で言う。足す手は1つで、区分はフォームで選ぶ', async () => {
    await seedItem({ title: '古い個人開発', year: '2024', sortOrder: 10 })
    await seedItem({
      title: '業務の作品',
      type: 'work',
      year: '2026',
      sortOrder: 20,
      category: '金融',
      published: 0,
    })
    await seedItem({ title: '新しい個人開発', year: '2026', sortOrder: 10 })
    const signed = await signIn()
    const all = await (await signed('/admin/items')).text()
    const order = ['新しい個人開発', '業務の作品', '古い個人開発'].map((title) =>
      all.indexOf(`>${title}<`),
    )
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order.every((at) => at > 0)).toBe(true)
    expect(all).toContain('<span class="row__col">個人開発</span>')
    expect(all).toContain('<span class="row__col">業務</span>')
    expect(all).toContain('公開 2 件 · 非公開 1 件')
    // 区分の query を付けても同じ一覧（前のタブの URL を開いても絞らない）
    const apps = await (await signed('/admin/items?type=app')).text()
    expect(apps).toContain('>業務の作品<')
    // 足す手は1つ。区分のタブ・↑↓ は無い
    expect(all.match(/href="\/admin\/items\/new[^"]*"/g)).toEqual(['href="/admin/items/new"'])
    expect(all).not.toContain('class="tabs"')
    expect(all).not.toContain('/move"')
    // 区分は追加のフォームで選ぶ（選ぶと、区分ごとの欄に描き直す）
    const fresh = await (await signed('/admin/items/new')).text()
    expect(fresh).toContain('<a href="/admin/items/new?type=app" aria-current="page">個人開発</a>')
    expect(fresh).toContain('<a href="/admin/items/new?type=work">業務</a>')
    const work = await (await signed('/admin/items/new?type=work')).text()
    expect(work).toContain('<a href="/admin/items/new?type=work" aria-current="page">業務</a>')
    expect(work).toContain('<input type="hidden" name="type" value="work"')
  })

  it('行の手は「見る」と公開のスイッチの2つ。見る先は公開中なら公開ページ、非公開はプレビュー', async () => {
    const live = await seedItem({ title: '公開中', slug: 'live-one' })
    const draft = await seedItem({ title: '非公開中', slug: 'draft-one', published: 0 })
    const signed = await signIn()
    const html = await (await signed('/admin/items')).text()
    const row = (id: number) =>
      html.slice(html.indexOf(`id="item-row-${id}"`)).split('</li>')[0] ?? ''
    expect(row(live.id)).toContain('aria-label="公開中 の公開ページを見る"')
    expect(row(live.id)).not.toContain('data-saved-preview')
    expect(row(draft.id)).toContain(`href="/admin/preview/items/${draft.id}"`)
    expect(row(draft.id)).not.toContain('公開ページを見る')
    // 編集は題のリンク、削除は編集画面の足元（行には置かない）
    for (const id of [live.id, draft.id]) {
      expect(row(id)).toContain(`<a class="row__title" href="/admin/items/${id}/edit">`)
      expect(row(id)).not.toContain('/delete')
      expect(row(id).match(/class="icon-btn[ "]/g)).toHaveLength(2)
    }
    expect(await (await signed(`/admin/items/${live.id}/edit`)).text()).toContain(
      `href="/admin/items/${live.id}/delete?from=edit"`,
    )
    // 動かす口は無い
    const moved = await signed(`/admin/items/${live.id}/move`, {
      method: 'POST',
      body: form({ dir: 'up' }),
    })
    expect(moved.status).toBe(404)
  })

  it('一覧から非公開にできる。公開にするほうは関門を通し、止めたら編集画面で理由を出す', async () => {
    const ready = await seedItem({ title: '説明あり', summary: '説明。', published: 0 })
    const bare = await seedItem({ title: '説明なし', summary: '', published: 0 })
    const signed = await signIn()
    const toggle = (id: number, published: string) =>
      signed(`/admin/items/${id}/publish`, { method: 'POST', body: form({ published }) })
    const stateOf = async (id: number) =>
      (await db().query.items.findFirst({ where: eq(schema.items.id, id) }))?.published

    const html = await (await signed('/admin/items')).text()
    expect(html).toContain(`action="/admin/items/${ready.id}/publish"`)
    expect(html).toContain('aria-checked="false" aria-label="説明あり の公開"')

    const shown = await toggle(ready.id, '1')
    expect(shown.status).toBe(303)
    expect(shown.headers.get('location')).toBe(`/admin/items?saved=1#item-row-${ready.id}`)
    expect(await stateOf(ready.id)).toBe(1)
    const hidden = await toggle(ready.id, '')
    expect(hidden.headers.get('location')).toBe(`/admin/items?saved=draft#item-row-${ready.id}`)
    expect(await stateOf(ready.id)).toBe(0)

    const blocked = await toggle(bare.id, '1')
    expect(blocked.status).toBe(303)
    expect(blocked.headers.get('location')).toBe(`/admin/items/${bare.id}/edit?publish=blocked`)
    expect(await stateOf(bare.id)).toBe(0)
    const edit = await (await signed(`/admin/items/${bare.id}/edit?publish=blocked`)).text()
    expect(edit).toContain('公開できませんでした。下の理由を直して保存すると、公開されます')
    expect(edit).toContain('公開するときは説明文が要ります')
    expect(edit).toMatch(/<input type="checkbox" name="published" value="1" checked=""/)
    // 理由がもう無ければ、ふつうの編集画面
    const fine = await (await signed(`/admin/items/${ready.id}/edit?publish=blocked`)).text()
    expect(fine).not.toContain('公開できませんでした')
  })
})

describe('作品の一覧をさがす欄', () => {
  it('行が増えてから出す。補助が動くまで隠し、行は出していない説明と技術でも当たる字を持つ', async () => {
    /*
      5件の一覧は見れば分かるので、欄を置かない（頭の手を増やさない）。8件からは、指で送って
      探すより打つほうが早い。欄は form-behavior.ts が出す——動かなければ隠れたままで、一覧は
      そのまま全部読める
    */
    const signed = await signIn()
    for (let n = 1; n <= 7; n += 1) {
      await seedItem({ title: `作品${n}`, slug: `item-${n}`, sortOrder: n * 10 })
    }
    expect(await (await signed('/admin/items')).text()).not.toContain('list-search')

    const last = await seedItem({
      title: '作品8',
      slug: 'item-8',
      summary: '音量を分ける常駐アプリ。',
      sortOrder: 80,
    })
    await db().insert(schema.itemTags).values({ itemId: last.id, tag: 'SwiftUI', sortOrder: 0 })
    const html = await (await signed('/admin/items')).text()
    expect(html).toContain('<div class="list-search" data-filter=".row--project" hidden="">')
    expect(html).toContain('aria-label="作品をさがす"')
    // 当たらないときの1文は、最初は隠す
    expect(html).toMatch(
      /<p class="list-search__none" role="status" data-filter-none="" hidden="">/,
    )
    const row = html.slice(html.indexOf(`id="item-row-${last.id}"`)).split('>')[0] ?? ''
    expect(row).toContain('data-search="')
    for (const word of ['作品8', '音量を分ける常駐アプリ。', '個人開発', 'SwiftUI', '公開']) {
      expect(row, word).toContain(word)
    }
    // さがす欄は名前を持たない（どのフォームにも送られない。絞るのは画面の上だけ）
    const input = html.slice(html.indexOf('class="list-search"')).match(/<input\b[^>]*>/)?.[0] ?? ''
    expect(input).toContain('type="search"')
    expect(input).not.toContain('name=')
  })
})

describe('メンバーの一覧', () => {
  it('一覧から公開と非公開を切り替える。前後に動かす手は無い（Team の順は編集画面の並び順）', async () => {
    const first = await seedMember({ slug: 'a', name: '青木', sortOrder: 10 })
    const second = await seedMember({ slug: 'b', name: '石田', sortOrder: 10, published: 0 })
    const third = await seedMember({
      slug: 'c',
      name: '上野',
      sortOrder: 30,
      published: 0,
      headline: 'あ'.repeat(MAX_CHARS.memberHeadline + 1),
    })
    const signed = await signIn()
    const html = await (await signed('/admin/members')).text()
    expect(html).not.toContain('/move"')
    expect(html).toContain('aria-checked="false" aria-label="石田 の公開"')
    // 見る手は1つ: 公開中はその人のページ、非公開は保存済みのプレビュー
    const row = (id: number) =>
      html.slice(html.indexOf(`id="member-row-${id}"`)).split('</li>')[0] ?? ''
    expect(row(first.id)).toContain('href="/members/a"')
    expect(row(first.id)).not.toContain('data-saved-preview')
    expect(row(second.id)).toContain(`href="/admin/preview/members/${second.id}"`)
    expect(row(second.id)).not.toContain('/delete')
    const moved = await signed(`/admin/members/${third.id}/move`, {
      method: 'POST',
      body: form({ dir: 'up' }),
    })
    expect(moved.status).toBe(404)

    const shown = await signed(`/admin/members/${second.id}/publish`, {
      method: 'POST',
      body: form({ published: '1' }),
    })
    expect(shown.headers.get('location')).toBe(`/admin/members?saved=1#member-row-${second.id}`)
    const blocked = await signed(`/admin/members/${third.id}/publish`, {
      method: 'POST',
      body: form({ published: '1' }),
    })
    expect(blocked.headers.get('location')).toBe(`/admin/members/${third.id}/edit?publish=blocked`)
    const states = Object.fromEntries(
      (await db().select().from(schema.members)).map((member) => [member.name, member.published]),
    )
    expect(states).toEqual({ 青木: 1, 石田: 1, 上野: 0 })
    const edit = await (await signed(`/admin/members/${third.id}/edit?publish=blocked`)).text()
    expect(edit).toContain('公開できませんでした')
    expect(edit).toMatch(/<input type="checkbox" name="published" value="1" checked=""/)
  })
})
