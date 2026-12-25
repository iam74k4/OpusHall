/*
  公開ページの補助（src/ui/site-behavior.ts）の実ブラウザ検査。使い捨ての D1 / KV で、
  作品のページのショーケース、Projects のページのさがす欄・横の見本、Contact の写す手・相談の
  メールの送信、入口の作品と帯の受付状況の出し分けを、操作・JS 無効・
  印刷・CSP について確かめる（npm test は workerd の中で、DOM も版面も持たない）。
*/
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { devServer, ROOT, scratchState } from './lib/dev-server.mjs'

const state = await scratchState('site', [await readFile(`${ROOT}seed.sql`, 'utf8')])

// いま見えている行の id（さがす欄が隠していない行）
const shownRows = (page) =>
  page
    .locator('.entry')
    .evaluateAll((rows) => rows.filter((row) => !row.hidden).map((row) => row.id))
const watch = (page) => {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to execute/.test(message.text()))
      errors.push(message.text())
  })
  return errors
}
let server
let browser
try {
  server = await devServer(undefined, Number(process.env.SITE_PORT ?? 8791), state.dir)
  browser = await chromium.launch({ headless: true })
  for (const width of [390, 768, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 1000 },
      reducedMotion: 'reduce',
    })
    const errors = watch(page)
    await page.goto(`${server.base}/apps/item/sample-mixer`)
    const root = page.locator('.shots--showcase')
    await root.waitFor()
    const thumbs = root.locator('.gallery__thumb')
    const slides = root.locator('.gallery__item')
    assert.equal(await slides.count(), 5)
    assert.equal(await root.locator('.gallery__item:visible').count(), 1)
    await root.scrollIntoViewIfNeeded()
    const toolbarY = await root
      .locator('.gallery__toolbar')
      .evaluate((el) => el.getBoundingClientRect().top + scrollY)
    await thumbs.nth(2).click()
    assert.equal(await slides.nth(2).getAttribute('data-active'), 'true')
    assert.equal(await root.locator('[data-gallery-count]').textContent(), '03 / 05')
    await thumbs.nth(2).press('End')
    assert.equal(await thumbs.nth(4).getAttribute('aria-pressed'), 'true')
    await thumbs.nth(4).press('ArrowRight')
    assert.equal(await thumbs.nth(0).getAttribute('aria-pressed'), 'true')
    await root.locator('[data-gallery-prev]').click()
    assert.equal(await slides.nth(4).getAttribute('data-active'), 'true')
    await root.locator('[data-gallery-next]').click()
    assert.equal(await slides.nth(0).getAttribute('data-active'), 'true')
    assert.ok(
      Math.abs(
        toolbarY -
          (await root
            .locator('.gallery__toolbar')
            .evaluate((el) => el.getBoundingClientRect().top + scrollY)),
      ) < 1,
    )
    assert.equal(await slides.nth(1).evaluate((el) => el.inert), true)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.equal(
      await root
        .locator('.gallery__frame')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
      'none',
    )
    // 動画の上でも横の払いは効く。下の操作の列から始めたときだけ、動画に任せる
    const onVideo = (up) =>
      slides.nth(0).evaluate((el, up) => {
        const video = document.createElement('video')
        video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
        el.querySelector('.gallery__frame').append(video)
        const y = video.getBoundingClientRect().bottom - up
        const at = (x) => [new Touch({ identifier: 1, target: video, clientX: x, clientY: y })]
        const send = (type, x, touches) =>
          video.dispatchEvent(
            new TouchEvent(type, { bubbles: true, touches, changedTouches: at(x) }),
          )
        send('touchstart', 200, at(200))
        send('touchend', 60, [])
        video.remove()
      }, up)
    await onVideo(10)
    assert.equal(await slides.nth(0).getAttribute('data-active'), 'true')
    await onVideo(120)
    assert.equal(await slides.nth(1).getAttribute('data-active'), 'true')
    await thumbs.nth(0).click()
    // 動画を含む図でも、切り替えが標準の pause() を呼ぶこと（映像のコーデックには依存しない）。
    await slides.nth(0).evaluate((el) => {
      const video = document.createElement('video')
      video.pause = () => {
        video.dataset.paused = 'true'
      }
      el.append(video)
    })
    await thumbs.nth(1).click()
    assert.equal(await slides.nth(0).locator('video').getAttribute('data-paused'), 'true')
    await slides
      .nth(0)
      .locator('video')
      .evaluate((el) => el.remove())
    await thumbs.nth(0).click()
    if (process.env.GALLERY_SCREENSHOTS) {
      await mkdir(process.env.GALLERY_SCREENSHOTS, { recursive: true })
      await root.screenshot({ path: `${process.env.GALLERY_SCREENSHOTS}/gallery-${width}.png` })
    }
    /*
      画面いっぱいで見る枠。開く・前後・拡大・閉じる。閉じたら、最後に見ていた画像が
      ショーケースでも選ばれ、そこへ焦点が戻る。修飾キー付きの押下は、今までどおり別タブに任せる
    */
    const viewer = page.locator('.viewer')
    const stage = viewer.locator('[data-viewer-stage]')
    const shown = () => stage.locator('img').getAttribute('src')
    const source = (index) => slides.nth(index).locator('img').getAttribute('src')
    const modified = await slides.nth(0).evaluate((el) => {
      const link = el.querySelector('a')
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })
      window.addEventListener('click', (e) => e.preventDefault(), { once: true })
      let kept
      link.addEventListener('click', (e) => (kept = !e.defaultPrevented), { once: true })
      link.dispatchEvent(event)
      return kept
    })
    assert.equal(modified, true)
    assert.equal(await viewer.isVisible(), false)
    await slides.nth(0).locator('.gallery__image').click()
    assert.equal(await viewer.isVisible(), true)
    assert.equal(await shown(), await source(0))
    assert.equal(await viewer.locator('[data-viewer-count]').textContent(), '01 / 05')
    const box = await viewer.boundingBox()
    assert.deepEqual([box.width, box.height], [width, 1000])
    // 絵は枠いっぱい（幅か高さのどちらかがそろい、はみ出さない）。焦点は枠そのものにある
    const fits = await stage.evaluate((el) => {
      const [a, b] = [el.getBoundingClientRect(), el.firstElementChild.getBoundingClientRect()]
      const [x, y] = [a.width - b.width, a.height - b.height]
      return x > -1 && y > -1 && Math.min(x, y) < 1
    })
    assert.equal(fits, true, `${width}: 絵が枠いっぱいに収まらない`)
    assert.equal(await viewer.evaluate((el) => el === document.activeElement), true)
    await page.evaluate(() => document.activeElement.blur())
    await page.keyboard.press('ArrowRight')
    assert.equal(await shown(), await source(1))
    await viewer.locator('[data-viewer-step="1"]').click()
    assert.equal(await shown(), await source(2))
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await shown(), await source(4))
    const zoom = viewer.locator('[data-viewer-zoom]')
    const before = (await stage.locator('img').boundingBox()).width
    await zoom.click()
    assert.ok((await stage.locator('img').boundingBox()).width >= before * 1.9)
    assert.equal(await zoom.getAttribute('aria-label'), '元の大きさに戻す')
    assert.ok(await stage.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollLeft > 0))
    await stage.locator('img').click()
    assert.ok(Math.abs((await stage.locator('img').boundingBox()).width - before) < 1)
    // 横に払うと前後へ。縦の払いでは動かない
    const swipe = (selector, dx, dy) =>
      page.locator(selector).evaluate(
        (el, [dx, dy]) => {
          const at = (x, y) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: y })]
          const from = at(200, 300)
          el.dispatchEvent(new TouchEvent('touchstart', { touches: from, changedTouches: from }))
          el.dispatchEvent(new TouchEvent('touchend', { changedTouches: at(200 + dx, 300 + dy) }))
        },
        [dx, dy],
      )
    await swipe('.viewer__stage', 20, 160)
    assert.equal(await shown(), await source(4))
    await swipe('.viewer__stage', 120, 10)
    assert.equal(await shown(), await source(3))
    if (process.env.GALLERY_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.GALLERY_SCREENSHOTS}/viewer-${width}.png` })
    await page.keyboard.press('Escape')
    assert.equal(await viewer.isVisible(), false)
    await stage.locator('img').waitFor({ state: 'detached' })
    assert.equal(await slides.nth(3).getAttribute('data-active'), 'true')
    assert.equal(
      await slides.nth(3).evaluate((el) => el.contains(document.activeElement)),
      true,
      '閉じたあとの焦点',
    )
    await swipe('.shots--showcase .gallery', -120, 10)
    assert.equal(await slides.nth(4).getAttribute('data-active'), 'true')
    await page.emulateMedia({ media: 'print' })
    assert.equal(await root.locator('.gallery__item:visible').count(), 5)
    assert.equal(await root.locator('.gallery__controls').isVisible(), false)
    assert.deepEqual(errors, [])
    await page.close()
  }
  const noJS = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  })
  await noJS.goto(`${server.base}/apps/item/sample-mixer`)
  assert.equal(await noJS.locator('.gallery__item:visible').count(), 5)
  assert.equal(await noJS.locator('.gallery__controls').isVisible(), false)
  assert.equal(await noJS.locator('.gallery__image').first().getAttribute('target'), '_blank')
  assert.equal(await noJS.locator('.viewer').isVisible(), false)
  // 画像が1枚の作品: 絵を押すと開く。前後の手は出さない。JS 無しでは押す手ごと出ない
  await noJS.goto(`${server.base}/works/item/portfolio`)
  assert.equal(await noJS.locator('.shot__open').isVisible(), false)
  const single = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await single.goto(`${server.base}/works/item/portfolio`)
  await single.locator('.shot__open').click()
  assert.equal(await single.locator('.viewer').isVisible(), true)
  assert.equal(await single.locator('[data-viewer-step]:visible').count(), 0)
  await single.locator('[data-viewer-close]').click()
  await single.locator('.viewer img').waitFor({ state: 'detached' })
  assert.equal(
    await single.evaluate(() => document.activeElement.className),
    'shot__open',
    '閉じたあとの焦点（1枚）',
  )
  await single.close()
  await noJS.close()

  /*
    Projects のページのさがす欄。打った語とサーバーの ?q= で、同じ行が残ること（規則は
    lib/format.ts の findWords / findHit と補助の2か所にある）。全角・大文字・2語・和文・0件
  */
  const QUERIES = ['swift', 'ＳＷＩＦＴ　ui', '製造', 'Personal 2026', 'zzzz']
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    })
    const errors = watch(page)
    const plain = await browser.newPage({
      javaScriptEnabled: false,
      viewport: { width, height: 900 },
    })
    await page.goto(`${server.base}/projects`)
    const input = page.locator('.finder__input')
    const total = await page.locator('.entry').count()
    assert.ok(total >= 6, `さがす欄が出る件数の作品が無い（${total}）`)
    assert.equal(await input.isVisible(), true)
    for (const query of QUERIES) {
      await input.fill(query)
      await plain.goto(`${server.base}/projects?q=${encodeURIComponent(query)}`)
      const typed = await shownRows(page)
      assert.deepEqual(
        typed,
        await shownRows(plain),
        `${width}: 「${query}」で残る行がサーバーと違う`,
      )
      for (const hook of ['[data-find-count]', '[data-find-none]']) {
        assert.equal(
          await page.locator(hook).textContent(),
          await plain.locator(hook).textContent(),
          `${width}: 「${query}」の ${hook}`,
        )
      }
      assert.equal(await page.locator('[data-find-none]').isVisible(), typed.length === 0)
      assert.equal(await plain.locator('[data-find-none]').isVisible(), typed.length === 0)
      // JS 無しでも欄に語が残り、絞り込みの手が語を持って回る
      assert.equal(await plain.locator('.finder__input').inputValue(), query.trim())
    }
    await input.fill('swift')
    assert.equal(
      await page.locator('[data-find-count]').textContent(),
      `02 / ${String(total).padStart(2, '0')}`,
    )
    // 語は URL と絞り込みの手の行き先に残る（読み込み直しても、区分を替えても同じ一覧）
    await page.waitForFunction(() => new URL(location.href).searchParams.get('q') === 'swift')
    const hands = await page.locator('.filters a').evaluateAll((links) => links.map((a) => a.href))
    assert.ok(
      hands.length >= 2 && hands.every((href) => new URL(href).searchParams.get('q') === 'swift'),
    )
    await page.reload()
    assert.equal((await shownRows(page)).length, 2)
    await page.locator('.finder__input').fill('')
    assert.equal((await shownRows(page)).length, total)
    assert.equal(
      await page.locator('[data-find-count]').textContent(),
      String(total).padStart(2, '0'),
    )
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('q'))
    // JS 無しでは Enter で送る（GET のフォーム）
    await plain.goto(`${server.base}/projects?kind=app`)
    await plain.locator('.finder__input').fill('swift')
    await plain.locator('.finder__input').press('Enter')
    await plain.waitForURL(/[?&]q=swift/)
    assert.equal(new URL(plain.url()).searchParams.get('kind'), 'app')
    assert.equal((await shownRows(plain)).length, 2)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    /*
      横の見本。広い枠でマウスのあるときだけ出て、行に重ねるとその作品に替わる。出ていない幅
      （電話）と JS 無しでは枠ごと出ず、絵も読みに行かない
    */
    const pane = page.locator('.peek')
    const wide = width >= 900
    assert.equal(await pane.isVisible(), wide, `${width}: 見本の出し分け`)
    assert.equal(await plain.locator('.peek').isVisible(), false)
    if (wide) {
      const rows = page.locator('.entry')
      const withShot = page.locator('.entry[data-peek]').first()
      const bare = page.locator('.entry[data-peek-text]').first()
      await withShot.hover()
      assert.equal(
        await pane.locator('img').getAttribute('src'),
        await withShot.getAttribute('data-peek'),
      )
      assert.equal(await pane.locator('img').isVisible(), true)
      assert.equal(await pane.locator('[data-peek-big]').isVisible(), false)
      assert.equal(
        await pane.locator('[data-peek-title]').textContent(),
        await withShot.locator('.entry__link').textContent(),
      )
      // 画像の無い作品に、前の作品の絵を残さない（字に替わる）
      await bare.hover()
      assert.equal(await pane.locator('img').isVisible(), false)
      assert.equal(
        await pane.locator('[data-peek-big]').textContent(),
        await bare.getAttribute('data-peek-text'),
      )
      assert.equal(await bare.getAttribute('data-peeked'), '')
      // キーボードで題に止まっても替わる
      await rows.nth(0).locator('.entry__link').focus()
      assert.equal(await rows.nth(0).getAttribute('data-peeked'), '')
      // 見本が出ているあいだ、行は札を題の上に並べた形（狭い枠の形）で、横にはみ出さない
      const columns = await rows.nth(0).evaluate((el) => getComputedStyle(el).gridTemplateAreas)
      assert.match(columns, /"meta go"/)
      // 見本に出している行が語に当たらなくなったら、残った先頭の行に替わる
      await input.fill('製造')
      const [left] = await shownRows(page)
      assert.equal(await page.locator(`#${left}`).getAttribute('data-peeked'), '')
      await input.fill('zzzz')
      assert.equal(await pane.isVisible(), false)
    } else {
      assert.equal(await pane.locator('img').count(), 0)
    }
    await page.emulateMedia({ media: 'print' })
    assert.equal(await page.locator('.finder').isVisible(), false)
    assert.deepEqual(errors, [])
    await page.close()
    await plain.close()
  }
  /*
    見本の動画。とどまると絵の上で1回だけ流れ、一覧を離れると止めて捨てる。動きを減らす設定では
    動かさない（映像のコーデックには依存しない——読み込みと再生は置き換えて、出し入れだけを見る）
  */
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion })
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.resolve()
    })
    await page.route('**/peek-clip.mp4', (route) => route.fulfill({ status: 204 }))
    await page.goto(`${server.base}/projects`)
    const row = page.locator('.entry[data-peek]').first()
    await row.evaluate((el) => {
      el.dataset.peekClip = '/images/items/peek-clip.mp4'
      el.dataset.peekClipAlt = '見本の動画'
    })
    const clip = page.locator('.peek video')
    await row.hover()
    if (reducedMotion === 'reduce') {
      await page.waitForTimeout(600)
      assert.equal(await clip.count(), 0)
    } else {
      await clip.waitFor({ state: 'attached' })
      assert.equal(await clip.evaluate((el) => el.muted && !el.loop), true)
      await clip.evaluate((el) => el.dispatchEvent(new Event('playing')))
      assert.equal(await page.locator('[data-peek-note]').textContent(), '見本の動画')
      await page.locator('.head').first().hover()
      assert.equal(await clip.count(), 0)
      assert.equal(await page.locator('.peek img').isVisible(), true)
    }
    await page.close()
  }
  // Contact: アドレスを写す・相談のメールを送る。JS 無しではどちらも出さず、表のメールだけが残る。
  // 手元の wrangler は送信を模擬するだけで、外へは出さない
  for (const width of [390, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const page = await context.newPage()
    const errors = watch(page)
    await page.goto(`${server.base}/contact`)
    const copy = page.locator('.contact-list__copy')
    const address = await copy.getAttribute('data-copy')
    const copied = () => page.evaluate(() => navigator.clipboard.readText())
    await copy.click()
    await copy.getByText('Copied').waitFor()
    assert.equal(await copied(), address)
    await copy.getByText('Copy', { exact: true }).waitFor()
    const draft = page.locator('.draft')
    const topic = draft.locator('[name=topic]')
    const from = draft.locator('[name=email]')
    const text = draft.locator('textarea')
    const subject = draft.locator('[data-draft-subject]')
    const send = draft.locator('[data-draft-send]')
    const help = draft.locator('[data-draft-help]')
    const example = await text.getAttribute('placeholder')
    // 種類を選ぶと、紙の件名・書き出しの例・手がかりが一緒に替わる
    await topic.nth(1).check()
    const named = await topic.nth(1).inputValue()
    assert.equal(await subject.textContent(), named)
    assert.notEqual(await text.getAttribute('placeholder'), example)
    assert.equal(await draft.locator('.draft__cues').filter({ visible: true }).count(), 1)
    await text.fill('受注の集計を\n自動で & 毎朝')
    // 手がかりを押すと本文の終わりに行が足され、続きから打てる。書いたものはもう押せない
    const cue = draft.locator('.draft__cue').filter({ visible: true }).first()
    const word = await cue.getAttribute('data-cue')
    await cue.click()
    await page.keyboard.type('店員3人')
    const written = `受注の集計を\n自動で & 毎朝\n${word}：店員3人`
    assert.equal(await text.inputValue(), written)
    assert.equal(await cue.isDisabled(), true)
    assert.equal(await draft.locator('[data-draft-count]').textContent(), String(written.length))
    await draft.locator('.draft__copy').click()
    await draft.getByText('Copied').waitFor()
    assert.equal(await copied(), `To: ${address}\nSubject: ${named}\n\n${written}`)
    // 種類は矢印キーでも選べる
    await topic.nth(1).press('ArrowRight')
    assert.equal(await subject.textContent(), await topic.nth(2).inputValue())
    await from.fill('reader@example.com')
    // 作品を見に行って戻っても、書いた文と種類と返信先が残る（このタブのあいだだけ）
    await page.goto(`${server.base}/projects`)
    await page.goto(`${server.base}/contact`)
    assert.equal(await text.inputValue(), written)
    assert.equal(await topic.nth(2).isChecked(), true)
    assert.equal(await subject.textContent(), await topic.nth(2).inputValue())
    assert.equal(await from.inputValue(), 'reader@example.com')
    // 人には見えない欄は、見えず、Tab でも止まらない
    const trap = await draft.locator('.draft__trap').boundingBox()
    assert.ok(trap.width <= 1 && trap.height <= 1)
    assert.equal(await draft.locator('.draft__trap input').getAttribute('tabindex'), '-1')
    // 返信先が無ければ送らない（ブラウザの検査）
    let posts = 0
    page.on('request', (request) => {
      if (request.method() === 'POST') posts += 1
    })
    assert.equal(await help.isVisible(), false)
    await from.fill('')
    await send.click()
    assert.equal(posts, 0)
    assert.equal(await help.isVisible(), false)
    await from.fill('reader@example.com')
    // 届かなかったとき・答えが返らないときは、書いた文を残して、次の手を言う
    await page.route('**/contact', (route) => route.abort())
    await send.click()
    await help.getByText('確かめられませんでした').waitFor()
    assert.equal(await text.inputValue(), written)
    await page.unroute('**/contact')
    // 送っているあいだに何度押しても、送るのは1回だけ
    posts = 0
    await page.route('**/contact', async (route) => {
      await page.waitForTimeout(300)
      await route.continue()
    })
    await send.click()
    assert.equal(await send.getAttribute('aria-disabled'), 'true')
    await send.click()
    await help.getByText('お送りしました').waitFor()
    assert.equal(posts, 1)
    assert.ok((await help.textContent()).includes('reader@example.com'))
    assert.equal(await text.inputValue(), '')
    assert.equal(await send.getAttribute('aria-disabled'), null)
    await page.unroute('**/contact')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.emulateMedia({ media: 'print' })
    assert.equal(await draft.isVisible(), false)
    assert.equal(await copy.isVisible(), false)
    assert.deepEqual(errors, [])
    await context.close()
    const plain = await browser.newPage({
      javaScriptEnabled: false,
      viewport: { width, height: 900 },
    })
    await plain.goto(`${server.base}/contact`)
    assert.equal(await plain.locator('.draft').isVisible(), false)
    assert.equal(await plain.locator('.contact-list__copy').isVisible(), false)
    assert.equal(await plain.locator('.contact-list__link[href^="mailto:"]').isVisible(), true)
    await plain.close()
  }
  // 入口: 作品と帯の受付状況は広い画面だけ。どの幅でも1画面に収まる
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    await page.goto(server.base)
    assert.equal(await page.locator('.featured').isVisible(), width === 1440, `${width}: 作品`)
    assert.equal(await page.locator('.top__status').isVisible(), width === 1440, `${width}: 状況`)
    const tall = await page.evaluate(() => document.documentElement.scrollHeight)
    assert.ok(tall <= height, `${width}: 入口が1画面に収まらない（${tall} > ${height}）`)
    if (width === 1440) {
      // 番号に重ねる・止まると、その作品に替わる。見えるのはいつも1件
      const works = page.locator('.featured__item')
      const hands = page.locator('.featured__hand')
      assert.equal(await works.filter({ visible: true }).count(), 1)
      await hands.nth(1).hover()
      assert.equal(await works.nth(1).isVisible(), true)
      assert.equal(await works.filter({ visible: true }).count(), 1)
      assert.equal(await hands.nth(1).getAttribute('aria-pressed'), 'true')
      await hands.nth(0).focus()
      assert.equal(await works.nth(0).isVisible(), true)
      await hands.nth(1).click()
      const goal = await works.nth(1).getAttribute('href')
      await works.nth(1).click()
      assert.equal(new URL(page.url()).pathname, goal)
      assert.match(new URL(page.url()).pathname, /^\/(apps|works)\/item\//)
      await page.locator('.top__status').click()
      assert.equal(new URL(page.url()).pathname, '/contact')
    }
    await page.close()
  }
  // 全体ページにはさがす欄も見本も置かない（中身を全部載せる場所）
  const whole = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await whole.goto(`${server.base}/all`)
  assert.equal(await whole.locator('.finder, .peek, .draft, .contact-list__copy').count(), 0)
  await whole.close()
  console.log(
    '✓ 公開ページの補助: ショーケース（3寸法・サムネイル・キーボード・前後・動画の停止・印刷・JS無し）、画面いっぱいの画像（前後・拡大・払い・閉じたあとの焦点・1枚の作品・JS無し）、さがす欄（打った語とサーバーの ?q= が同じ行・件数・0件・URL と絞り込みの手に残る・JS無しの送信）、横の見本（出し分け・行に重ねる・画像の無い作品・キーボード・動画の出し入れ）、Contact（写す・種類と件名と手がかり・送る・送れないとき・二重に送らない・戻っても残る・キーボード・印刷・JS無し）、入口（1画面・作品と受付状況の出し分け・番号で替える）、CSP を確認',
  )
} finally {
  await browser?.close()
  await server?.stop()
  await state.cleanup()
}
