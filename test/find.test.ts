import { beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema'
import { FIND_MAX, findHit, findWords } from '../src/lib/format'
import { FIND_FROM } from '../src/routes/public/data'
import { SITE } from '../src/site'
import { FIND_INIT } from '../src/ui/site-behavior'
import { db, okText, resetDb, seedItem, seedMember, touch } from './helpers'

beforeEach(resetDb)

const mainOf = (html: string) => (html.split(/<main[^>]*>/)[1] ?? '').split('</main>')[0] ?? ''

/*
  Projects のページのさがす欄（components.tsx の Finder）。

  サーバーは ?q= の語に当たらない行を隠して描く（JavaScript が無くても、欄は GET のフォームと
  して働く）。補助（src/ui/site-behavior.ts）は打つたびに同じ規則で隠し直す。ここはサーバー側と
  規則そのもの。同じ語をブラウザで両方に当てて比べるのは scripts/check-site.mjs
  （npm test は workerd の中で、補助を実行できない）。
*/
describe('さがす欄の規則', () => {
  it('空白で区切った語が全部入っていれば当たり。全角と半角・大文字と小文字は区別しない', () => {
    const text = 'Sample Mixer Mac の音量ミキサー Personal macOS 2026 Swift SwiftUI'
    expect(findHit(text, findWords('swift'))).toBe(true)
    expect(findHit(text, findWords('ＳＷＩＦＴ　ｕｉ'))).toBe(true)
    expect(findHit(text, findWords('mixer 2026'))).toBe(true)
    expect(findHit(text, findWords('音量'))).toBe(true)
    // 語は全部が要る（どれか1つではない）
    expect(findHit(text, findWords('swift kotlin'))).toBe(false)
    // 空の語は全部の行に当たる（欄を空にしたら全部戻る）
    expect(findWords('  　 ')).toEqual([])
    expect(findHit(text, [])).toBe(true)
    expect(findWords(undefined)).toEqual([])
  })

  it('語は決まった長さで切る（URL と写しの鍵に乗る字）', () => {
    expect(findWords('a'.repeat(FIND_MAX + 20))).toEqual(['a'.repeat(FIND_MAX)])
  })

  it('補助も同じ畳み方と区切り方で比べる', () => {
    // 規則を変えるなら2か所（lib/format.ts と補助）。片方だけ変えると、打った結果と読み込み直した結果が違う
    expect(FIND_INIT).toContain("text.normalize('NFKC').toLowerCase()")
    expect(FIND_INIT).toContain('.split(/\\s+/).filter(Boolean)')
    expect(FIND_INIT).toContain('words.every(')
  })
})

describe('Projects のページのさがす欄', () => {
  const rowOf = (html: string, slug: string) =>
    html.split(`id="item-${slug}"`)[1]?.split('</article>')[0] ?? ''
  const hiddenRow = (html: string, slug: string) =>
    new RegExp(`<article class="entry" id="item-${slug}" hidden=""`).test(html)

  const seedMany = async () => {
    await seedMember()
    await seedItem({
      title: 'Sample Mixer',
      slug: 'mixer',
      summary: 'Mac の音量を変える。',
      year: '2026',
    })
    await seedItem({
      title: 'Pocket Inbox',
      slug: 'inbox',
      summary: 'メモをまとめる。',
      sortOrder: 20,
    })
    await seedItem({
      title: '問い合わせ回答',
      slug: 'answers',
      type: 'work',
      category: '製造業',
      sortOrder: 30,
    })
    for (let at = 0; at < FIND_FROM - 3; at += 1) {
      await seedItem({ title: `作品${at}`, slug: `more-${at}`, sortOrder: 40 + at })
    }
  }

  it('?q= に当たらない行は隠して描く（行は消さない）。件数は「当たり / 全部」、当たりが無ければ知らせる', async () => {
    await seedMany()
    const html = await okText('/projects?q=mixer')
    expect(hiddenRow(html, 'mixer')).toBe(false)
    expect(hiddenRow(html, 'inbox')).toBe(true)
    // 隠した行も HTML には居る（補助が語を消したら、読み込み直さずに戻せる）
    expect(rowOf(html, 'inbox')).toContain('Pocket Inbox')
    const total = String(FIND_FROM).padStart(2, '0')
    expect(html).toContain(`<span data-find-count="">01 / ${total}</span>`)
    expect(html).toContain('<input class="finder__input" type="search" name="q" value="mixer"')
    expect(html).toMatch(/<p class="filter-empty" role="status" data-find-none="" hidden="">/)

    // 説明・区分・業界にも当たる。全角でも同じ
    expect(hiddenRow(await okText('/projects?q=%E9%9F%B3%E9%87%8F'), 'mixer')).toBe(false)
    const work = await okText(`/projects?q=${encodeURIComponent('ＷＯＲＫ 製造')}`)
    expect(hiddenRow(work, 'answers')).toBe(false)
    expect(hiddenRow(work, 'mixer')).toBe(true)

    const none = await okText('/projects?q=zzzz')
    expect(none).toContain(`<span data-find-count="">00 / ${total}</span>`)
    expect(none).toContain(
      '<p class="filter-empty" role="status" data-find-none="">この条件に当てはまるものはまだありません</p>',
    )
  })

  it('語は絞り込みの手の行き先に付いて回る。区分の絞り込みは hidden の欄で持って送る', async () => {
    await seedMany()
    const html = await okText('/projects?kind=app&q=mixer')
    expect(html).toContain('<a href="/projects?q=mixer" lang="en">All')
    expect(html).toContain('<a href="/projects?kind=work&amp;q=mixer" lang="en">Work')
    expect(html).toContain(
      '<form class="finder" method="get" action="/projects" data-finder=""><input type="hidden" name="kind" value="app"/>',
    )
    // 目次と canonical には付けない（さがした結果は、そのページの別の見え方でしかない）
    expect(html).toContain(`<link rel="canonical" href="${SITE.origin}/projects"/>`)
    const toc = html.split('<nav class="toc"')[1]?.split('</nav>')[0] ?? ''
    expect(toc).toContain('href="/projects?kind=app"')
    expect(toc).not.toContain('q=')
  })

  it('さがす欄は作品が決まった数に届いたサイトにだけ出す。語つきの URL では数によらず出す', async () => {
    await seedMember()
    for (let at = 0; at < FIND_FROM - 1; at += 1) {
      await seedItem({ title: `作品${at}`, slug: `few-${at}`, sortOrder: 10 + at })
    }
    expect(await okText('/projects')).not.toContain('class="finder"')
    // 貼られた ?q= の URL で欄が無いと、語を消す手が無い
    expect(await okText('/projects?q=zzzz')).toContain('class="finder"')

    await seedItem({ title: 'もう1つ', slug: 'one-more', sortOrder: 90 })
    expect(await okText('/projects')).toContain('class="finder"')
    // 区分で絞って行が減っても、欄は出たまま（数えるのはサイト全体の作品）
    await db()
      .insert(schema.items)
      .values({ type: 'work', title: '業務', published: 1, sortOrder: 99 })
    await touch()
    expect(await okText('/projects?kind=work')).toContain('class="finder"')
  })

  it('全体ページにはさがす欄も見本も置かず、行は素のまま。語も読まない', async () => {
    await seedMany()
    const whole = mainOf(await okText('/all?q=mixer'))
    expect(whole).toContain('Pocket Inbox')
    expect(whole).not.toMatch(/class="finder"|class="peek"|data-find|hidden=""/)
    // 入口など、一覧の無いページも語を読まない
    expect(mainOf(await okText('/?q=mixer'))).not.toContain('class="finder"')
  })

  it('行は見本に出すものを持つ。画像があればその場所と説明、無ければ字（実績値か、プラットフォーム・業界）', async () => {
    await seedMember()
    await seedItem({
      title: 'Shot',
      slug: 'shot',
      imageUrl: '/images/items/shot-ab12.png',
      imageAlt: '設定の画面',
    })
    await seedItem({
      title: 'Metric',
      slug: 'metric',
      type: 'work',
      category: '製造業',
      metricValue: '20',
      metricUnit: '人日',
      sortOrder: 20,
    })
    await seedItem({ title: 'Bare', slug: 'bare', type: 'work', category: '小売', sortOrder: 30 })
    const html = await okText('/projects')
    expect(html).toContain('data-peek="/images/items/shot-ab12.png" data-peek-alt="設定の画面"')
    expect(html).toMatch(/id="item-metric"[^>]*data-peek-text="20 人日"/)
    expect(html).toMatch(/id="item-bare"[^>]*data-peek-text="小売"/)
    // 見本の枠は空で置く（中身は補助が行から写す）。読み上げには流さず、src の無い img も置かない
    const pane = html.split('<aside class="peek" data-peek-pane="" aria-hidden="true">')[1] ?? ''
    expect(pane.split('</aside>')[0]).not.toContain('<img')
  })
})
