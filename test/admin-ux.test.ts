import { beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema'
import { ADMIN_BEHAVIOR } from '../src/ui/admin-behavior'
import { db, form, get, resetDb, seedItem, seedMember, signIn } from './helpers'

beforeEach(resetDb)

const details = (html: string, title: string) =>
  (html.match(/<details\b[^>]*>[\s\S]*?<\/details>/g) ?? []).find((block) =>
    block.includes(`>${title}<`),
  ) ?? ''

describe('管理フォームの入力とプレビュー導線', () => {
  it('共通ナビを飛ばし、管理内容へキーボードのフォーカスを移せる入口を先頭に置く', async () => {
    const signed = await signIn()
    for (const path of ['/admin/items', '/admin/members/new', '/admin/site']) {
      const response = await signed(path)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain('href="#admin-main"')
      expect(html).toContain('管理内容へスキップ')
      expect(html.indexOf('href="#admin-main"')).toBeLessThan(html.indexOf('class="admin-shell"'))
      // 書きながら横に完成形を置く画面（フォームの画面）は live の印を足す
      expect(html).toMatch(
        /<main class="admin-main( admin-main--live)?" id="admin-main" tabindex="-1">/,
      )
    }
  })

  it('新規の主要入力を先頭に出し、任意の項目は畳んでも送信できる欄として残す', async () => {
    const signed = await signIn()
    for (const [path, firstField, optionalTitle] of [
      ['/admin/members/new', 'name', 'About'],
      ['/admin/items/new?type=app', 'title', '画像'],
    ] as const) {
      const response = await signed(path)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html.indexOf(`name="${firstField}"`)).toBeLessThan(
        html.indexOf('<details class="form-details"'),
      )
      expect(details(html, optionalTitle)).not.toMatch(/^<details[^>]*\bopen\b/)
      const advanced = details(html, '設定')
      expect(advanced).toContain('name="slug"')
      expect(advanced).toContain('name="sortOrder"')
      expect(advanced).not.toContain('disabled')
      expect(advanced).not.toMatch(/^<details[^>]*\bopen\b/)
      if (firstField === 'name') {
        // ブラウザが閉じた欄の検証で送信を止めると、修正する欄へ移れない。
        for (const [name, mode] of [
          ['github', 'url'],
          ['email', 'email'],
        ]) {
          const input = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0] ?? ''
          expect(input).toContain('type="text"')
          expect(input).toContain(`inputmode="${mode}"`)
        }
      }
      expect(html).toContain('保存前にプレビュー')
      expect(html).toContain(
        `formaction="/admin/preview/${firstField === 'name' ? 'members' : 'items'}"`,
      )
      expect(html).toContain('formtarget="_blank"')
      expect(html).toContain('formnovalidate')
      expect(html).not.toMatch(/href="\/admin\/preview\/(members|items)\//)
    }
  })

  /*
    見る手は1つにする。一覧の行は、公開中なら公開ページ、非公開なら保存済みのプレビュー（2つ並べると、
    公開中の行では同じものが2回開いた）。編集画面は公開ページだけ——保存済みの内容は、開いた直後の
    横の完成形と「保存前にプレビュー」が同じものを描く
  */
  it('一覧の「見る」は、公開中は公開ページ・非公開は保存済みのプレビュー。編集画面は保存前プレビュー', async () => {
    const member = await seedMember({ published: 0, slug: 'draft-member' })
    const item = await seedItem({ published: 0, slug: 'draft-app' })
    const publicMember = await seedMember({ name: '公開メンバー', slug: 'public-member' })
    const publicItem = await seedItem({ title: '公開作品', slug: 'public-app' })
    const signed = await signIn()
    for (const [kind, draft, published, publicHref] of [
      ['members', member, publicMember, '/members/public-member'],
      ['items', item, publicItem, '/apps/item/public-app'],
    ] as const) {
      const list = await signed(`/admin/${kind}`)
      expect(list.status).toBe(200)
      const html = await list.text()
      // 非公開の行: 同じダイアログで開く保存済みのプレビュー（JavaScript が無ければ別タブ）
      expect(html).toContain(
        `href="/admin/preview/${kind}/${draft.id}" data-saved-preview="" target="_blank" rel="noreferrer"`,
      )
      expect(html).not.toContain(`href="/admin/preview/${kind}/${published.id}"`)
      expect(html).toContain(`href="${publicHref}"`)
      expect(html).not.toContain(
        `href="${kind === 'members' ? '/members/draft-member' : '/apps/item/draft-app'}"`,
      )
      for (const [row, live] of [
        [draft, false],
        [published, true],
      ] as const) {
        const formHtml = await (await signed(`/admin/${kind}/${row.id}/edit`)).text()
        expect(formHtml).toContain(`formaction="/admin/preview/${kind}/${row.id}"`)
        expect(formHtml).not.toContain('保存済み内容をプレビュー')
        expect(formHtml.includes('公開ページを見る ↗')).toBe(live)
      }
    }
    // ブロックの編集画面も同じ（保存前プレビューの1つ）
    const [block] = await db()
      .insert(schema.blocks)
      .values({ type: 'note', title: 'メモ', body: '本文', published: 1 })
      .returning()
    const blockForm = await (await signed(`/admin/blocks/${block?.id}/edit`)).text()
    expect(blockForm).toContain(`formaction="/admin/preview/blocks/${block?.id}"`)
    expect(blockForm).not.toContain('data-saved-preview=""')
  })

  /*
    管理画面の中の 404。公開ページの 404 を出していたころは、消した作品の編集画面を開いただけで
    管理画面の目次が消え、戻る手が公開サイトの「Home」しか無かった
  */
  it('管理画面の中で見つからないページは、管理画面の外枠のまま出す', async () => {
    const signed = await signIn()
    for (const path of ['/admin/items/99999/edit', '/admin/no-such-screen']) {
      const response = await signed(path)
      expect(response.status, path).toBe(404)
      const html = await response.text()
      expect(html, path).toContain('<aside class="admin-nav">')
      expect(html, path).toContain('<h1>ページが見つかりません</h1>')
      // 戻る手は作品の一覧（管理画面の入口。概要の画面は無い）
      expect(html, path).toMatch(
        /<a class="btn btn--primary" href="\/admin\/items">\s*作品の一覧へ/,
      )
      expect(html.match(/<h1\b/g), path).toHaveLength(1)
      // 目次のどの行にも「いまのページ」の印を付けない
      expect(html, path).not.toContain('aria-current="page"')
    }
    // プレビューの枠の中（script を許さない）と、公開ページの 404 は今までの形
    for (const response of [
      await signed('/admin/preview/items/99999'),
      await get('/no-such-page'),
    ]) {
      expect(response.status).toBe(404)
      const html = await response.text()
      expect(html).not.toContain('admin-nav')
      expect(html).not.toContain('<script>')
    }
    // ログインしていなければ、今までどおりログインへ
    expect((await get('/admin/no-such-screen')).status).toBe(303)
  })

  it('メンバーの名前のローマ字を保存し、編集画面に戻す', async () => {
    const signed = await signIn()
    const response = await signed('/admin/members', {
      method: 'POST',
      body: form({ name: 'テスト', nameLatin: 'Tesuto Taro' }),
    })
    expect(response.status).toBe(303)
    const [member] = await db().select().from(schema.members)
    expect(member?.nameLatin).toBe('Tesuto Taro')
    const edit = await (await signed(`/admin/members/${member?.id}/edit`)).text()
    expect(edit).toContain('name="nameLatin"')
    expect(edit).toContain('value="Tesuto Taro"')
  })

  it('畳んだメンバーの設定で入力が止まったら、該当するまとまりを開く', async () => {
    const signed = await signIn()
    for (const [values, title, field] of [
      [{ name: 'テスト', sortOrder: 'bad' }, '設定', 'sortOrder'],
      [{ name: 'テスト', github: 'http://github.com/example' }, '設定', 'github'],
    ] as const) {
      const response = await signed('/admin/members', { method: 'POST', body: form(values) })
      expect(response.status).toBe(400)
      const section = details(await response.text(), title)
      expect(section).toMatch(/^<details[^>]*\bopen\b/)
      expect(section).toContain(`id="field-${field}-error"`)
    }
  })

  it('作品の分類・リンク・画像のエラーを閉じたまま返さない', async () => {
    const item = await seedItem({
      published: 0,
      slug: 'image-draft',
      imageUrl: '/images/items/test.jpg',
    })
    const signed = await signIn()
    for (const [path, values, title] of [
      ['/admin/items', { type: 'app', title: 'テスト', memberId: '999' }, '設定'],
      [
        '/admin/items',
        { type: 'app', title: 'テスト', linkLabel: 'Repository', linkUrl: '' },
        'リンク',
      ],
      [`/admin/items/${item.id}`, { title: 'テスト', summary: '説明。', published: '1' }, '画像'],
    ] as const) {
      const response = await signed(path, { method: 'POST', body: form(values) })
      expect(response.status).toBe(400)
      const section = details(await response.text(), title)
      expect(section).toMatch(/^<details[^>]*\bopen\b/)
      expect(section).toContain('field__error')
    }
  })

  it('サイト設定には保存前プレビューがあり、確かめる画面を頭で選べる', async () => {
    const signed = await signIn()
    for (const name of ['site']) {
      const response = await signed(`/admin/${name}`)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain(`action="/admin/${name}"`)
      expect(html).toContain(`formaction="/admin/preview/${name}"`)
      expect(html).toContain('formtarget="_blank"')
      expect(html).toContain('formnovalidate')
      expect(html).toContain('name="previewScreen"')
      for (const screen of ['hero', 'projects', 'contact', 'all']) {
        expect(html).toContain(`value="${screen}"`)
      }
    }
  })

  it('アカウントには利用者の操作と公開連絡先への入口を示す', async () => {
    const signed = await signIn()
    const response = await signed('/admin/account')
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('action="/admin/account/logout-all"')
    expect(html).toContain('href="/admin/site"')
    expect(html).not.toContain('OWNER_GITHUB_ID')
    expect(html).not.toContain('OWNER_GOOGLE_EMAIL')
    expect(html).not.toContain('owner_claims')
    expect(html).not.toContain('D1')
  })
})

/*
  書くそばから横で完成形が変わる編集画面（AdminLayout の live）。編集の枠が広いときだけ右に
  完成形の枠を出し、admin-behavior.ts が入力の止まるたびに「保存前にプレビュー」と同じ送り先へ
  ?live=1 を付けて送り直す。?live=1 の完成形は動きを止めて描く（書くたびに幕開けが動かない）
*/
describe('書きながら横に完成形を置く', () => {
  it('保存前にプレビューできるフォームの画面にだけ、完成形の枠を置く', async () => {
    const member = await seedMember()
    await seedMember({ slug: 'second', name: '星野' })
    const item = await seedItem()
    const [block] = await db()
      .insert(schema.blocks)
      .values({ type: 'note', title: 'メモ', body: '本文', published: 1 })
      .returning()
    const signed = await signIn()
    for (const path of [
      `/admin/members/${member.id}/edit`,
      '/admin/members/new',
      `/admin/items/${item.id}/edit`,
      `/admin/blocks/${block?.id}/edit`,
      '/admin/site',
    ]) {
      const html = await (await signed(path)).text()
      expect(html, path).toContain('<main class="admin-main admin-main--live"')
      expect(html, path).toContain('<iframe name="live-preview"')
      // 送り先はフォームの「保存前にプレビュー」（その画面のプレビューの口）
      expect(html, path).toMatch(/formaction="\/admin\/preview\//)
    }
    for (const path of ['/admin', '/admin/members', '/admin/items', '/admin/blocks']) {
      expect(await (await signed(path)).text(), path).not.toContain('<iframe name="live-preview"')
    }
  })

  it('?live=1 の完成形は動きを止めて描き、ふつうのプレビューは止めない', async () => {
    const member = await seedMember()
    const signed = await signIn()
    const body = () => form({ name: member.name, slug: member.slug, headline: '書きかけの見出し' })
    const live = await (
      await signed(`/admin/preview/members/${member.id}?live=1`, { method: 'POST', body: body() })
    ).text()
    expect(live).toContain('data-still=""')
    expect(live).toContain('書きかけの見出し')
    const plain = await (
      await signed(`/admin/preview/members/${member.id}`, { method: 'POST', body: body() })
    ).text()
    expect(plain).not.toContain('data-still')
    // 横の完成形では長い案内を出さない（枠の頭が、保存前か保存済みかを言う）
    expect(live).not.toContain('編集中の内容です')
    expect(plain).toContain('編集中の内容です')
    // サイト設定の完成形も同じ
    const site = await (
      await signed('/admin/preview/site?live=1', {
        method: 'POST',
        body: form({ heroLead: '入口の紹介文です。', previewScreen: 'hero' }),
      })
    ).text()
    expect(site).toContain('data-still=""')
  })

  /*
    横の完成形は入力が止まるたびに勝手に送るので、何も打っていない追加のフォームからも届く。
    そこで「入力を確認してください」を 400 で返していたころは、新しい作品を開いた瞬間に右の枠が
    エラーになり、枠の頭は「保存済みの内容」と言っていた（保存したものはまだ無い）
  */
  it('描けない書きかけは、横の完成形ではエラーにせず待つ。押して開くプレビューは 400 のまま', async () => {
    const signed = await signIn()
    const empty = () => form({ type: 'app', title: '' })
    const live = await signed('/admin/preview/items?live=1', { method: 'POST', body: empty() })
    expect(live.status).toBe(200)
    const waiting = await live.text()
    expect(waiting).toContain('ここに完成形が出ます')
    expect(waiting).toContain('タイトルは必須です')
    expect(waiting).not.toContain('入力を確認してください')
    const pressed = await signed('/admin/preview/items', { method: 'POST', body: empty() })
    expect(pressed.status).toBe(400)
    expect(await pressed.text()).toContain('入力を修正してから、もう一度プレビューしてください')
    // 追加のフォームは一度きりの札を持つ。補助はそれを見て、枠の頭を「まだ保存されていません」にする
    expect(await (await signed('/admin/items/new?type=app')).text()).toContain('name="formKey"')
    expect(ADMIN_BEHAVIOR).toContain(
      "document.querySelector('.form-errors')||form.elements.formKey",
    )
  })
})

describe('編集画面の部品と保存の帯', () => {
  /*
    編集画面は部品に分かれ（AdminForm.tsx の FormParts / FormPart）、補助が動けば選んだ部品だけを
    出す。どの欄もどれか1つの部品の中に居る——部品の外に欄を置くと、切り替えても消えない欄が
    部品の上か下に残る
  */
  const partIds = (html: string) =>
    [...html.matchAll(/<div class="part" id="part-([a-z]+)" data-part="\1">/g)].map((m) => m[1])
  const tabIds = (html: string) => [...html.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1])

  it('切り替えの並びと部品の並びは同じ。作品・メンバー・サイト設定のどれも', async () => {
    const member = await seedMember()
    const item = await seedItem({ memberId: member.id })
    const signed = await signIn()
    for (const [path, ids] of [
      [
        `/admin/items/${item.id}/edit`,
        ['basic', 'images', 'story', 'links', 'documents', 'settings'],
      ],
      [
        '/admin/items/new?type=work',
        ['basic', 'images', 'story', 'links', 'documents', 'settings'],
      ],
      [`/admin/members/${member.id}/edit`, ['basic', 'about', 'skills', 'career', 'settings']],
      ['/admin/site', ['hero', 'contact', 'availability', 'steps']],
    ] as const) {
      const html = await (await signed(path)).text()
      expect(tabIds(html), path).toEqual(ids)
      expect(partIds(html), path).toEqual(ids)
      // 名前のある欄は、どれも部品の中（隠し欄と、完成形の画面を選ぶ欄は別）
      const first = html.indexOf('<div class="part"')
      const foot = html.search(/<div class="form-(foot|actions)"/)
      const outside = `${html.slice(html.indexOf('<form'), first)}${html.slice(foot)}`
      const loose = [...outside.matchAll(/<(?:input|select|textarea)\b[^>]*\bname="([^"]+)"/g)]
        .map((m) => m[1])
        .filter(
          (name) =>
            !['_version', 'formKey', 'type', 'previewScreen', 'published'].includes(name ?? ''),
        )
      expect(loose, path).toEqual([])
    }
  })

  it('保存の帯に居るのは公開の切り替え・保存・保存前にプレビューだけ。削除は最後の部品の足元', async () => {
    const member = await seedMember()
    const item = await seedItem({ memberId: member.id })
    const signed = await signIn()
    for (const [path, remove] of [
      [`/admin/items/${item.id}/edit`, `/admin/items/${item.id}/delete?from=edit`],
      [`/admin/members/${member.id}/edit`, `/admin/members/${member.id}/delete?from=edit`],
    ] as const) {
      const html = await (await signed(path)).text()
      // 帯はフォームの最後の子（フォームの後ろには、プレビューのダイアログなど別の部品が続く）
      const foot = html.slice(html.indexOf('<div class="form-foot">')).split('</form>')[0] ?? ''
      expect(foot.match(/<button\b/g), path).toHaveLength(2)
      expect(foot, path).not.toContain('キャンセル')
      expect(foot, path).not.toContain(remove)
      // 削除は「設定」の部品の中に1つだけ（確認の画面へ行くリンク。その場では消さない）
      const settings = html.slice(
        html.indexOf('id="part-settings"'),
        html.indexOf('<div class="form-foot">'),
      )
      expect(settings, path).toContain(
        `class="btn btn--link btn--danger delete-link" href="${remove}"`,
      )
      expect(html.split(`href="${remove}"`), path).toHaveLength(2)
    }
    // 追加のフォームには削除が無い
    expect(await (await signed('/admin/items/new?type=app')).text()).not.toContain('delete-link')
  })

  it('弾いた保存は、直す欄のある部品を開いた姿で返す（補助はそこから開く）', async () => {
    /*
      補助は「エラーの欄を持つ部品」から開く（form-behavior.ts）。その印は aria-invalid と
      .field__error なので、畳んだ欄が開いて返ること（FormDetails）と、欄が印を持つことの両方が要る
    */
    const signed = await signIn()
    const response = await signed('/admin/items', {
      method: 'POST',
      body: form({ type: 'app', title: 'テスト', sortOrder: 'bad' }),
    })
    expect(response.status).toBe(400)
    const html = await response.text()
    const settings = html.slice(
      html.indexOf('id="part-settings"'),
      html.indexOf('<div class="form-foot">'),
    )
    expect(settings).toMatch(/<details[^>]*\bopen\b/)
    expect(settings).toMatch(/name="sortOrder"[^>]*aria-invalid="true"/)
    expect(html.slice(0, html.indexOf('id="part-settings"'))).not.toContain('aria-invalid="true"')
    expect(ADMIN_BEHAVIOR).toContain('[aria-invalid="true"], .input--error, .field__error')
  })
})

describe('プレビューのダイアログ', () => {
  it('見る幅を選ぶ2つの押し手を持つ。初めは PC', async () => {
    const signed = await signIn()
    const html = await (await signed('/admin/site')).text()
    const dialog =
      html.slice(html.indexOf('<dialog id="editor-preview"')).split('</dialog>')[0] ?? ''
    expect(dialog).toContain('<div class="editor-preview__views">')
    // 何を替える手かは、手それぞれの読み上げの名前が言う（見た目の字を含める）
    expect(dialog).toMatch(
      /data-view="wide" aria-pressed="true" aria-label="PC の幅で見る">\s*PC\s*</,
    )
    expect(dialog).toMatch(
      /data-view="phone" aria-pressed="false" aria-label="スマホの幅で見る">\s*スマホ\s*</,
    )
    // どちらも type=button（ダイアログの外のフォームを送らない）
    expect(dialog.match(/<button\b/g)).toHaveLength(dialog.match(/type="button"/g)?.length ?? 0)
  })
})

describe('見出しの欄は、どこに出るかで名前を変える', () => {
  /*
    1人のサイトでは、見出しは入口にも個人ページにも出ず、全体ページ（/all）の Profile にだけ出る
    （入口の大見出しは職種。持ち主が一文を外した）。欄の名前で言わないと、直しても横の完成形に
    何も出ず、直せていないように見える
  */
  it('1人のサイトでは「全体ページの見出し」、2人以上では「ページの見出し」', async () => {
    const member = await seedMember()
    const signed = await signIn()
    const solo = await (await signed(`/admin/members/${member.id}/edit`)).text()
    expect(solo).toContain('全体ページの見出し')
    expect(solo).toContain('全体ページ（/all）の Profile にだけ出る')
    // 肩書きは、打ち替える言葉が空なら入口の大見出しになる
    expect(solo).toContain('「入口で打ち替える言葉」が空なら、入口の大見出しになる')
    // まだ誰もいないときの追加は、その人が1人目になる
    await db().delete(schema.members)
    expect(await (await signed('/admin/members/new')).text()).toContain('全体ページの見出し')
    const again = await seedMember()
    await seedMember({ slug: 'second', name: '星野' })
    const team = await (await signed(`/admin/members/${again.id}/edit`)).text()
    expect(team).toContain('ページの見出し')
    expect(team).not.toContain('全体ページの見出し')
    expect(team).not.toContain('入口の大見出し')
  })

  /*
    ローマ字と肩書きは名札に出る。1人のサイトでは左の柱にも名札が立つのに、案内が
    「個人ページの名前の下」としか言わず、直した字がどこに出るのか分からなかった
  */
  it('ローマ字と肩書きの欄は、名札が出る場所を人数で言い分ける', async () => {
    const member = await seedMember()
    const signed = await signIn()
    const solo = await (await signed(`/admin/members/${member.id}/edit`)).text()
    expect(solo).toContain('氏名（ローマ字）')
    expect(solo).toContain('左の柱と個人ページの名札で、氏名のすぐ下に出る')
    expect(solo).toContain('役割 / 肩書き')
    expect(solo).toContain('左の柱と個人ページの名札で、氏名の下に出る。')

    await seedMember({ slug: 'second', name: '星野' })
    const team = await (await signed(`/admin/members/${member.id}/edit`)).text()
    expect(team).not.toContain('左の柱')
    expect(team).toContain('個人ページの名札で、氏名のすぐ下に出る')
    expect(team).toContain('個人ページの名札と Team のカードで、氏名の下に出る')
  })
})
