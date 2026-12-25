/*
  公開ページの補助（src/ui/site-behavior.ts）の実ブラウザ検査。使い捨ての D1 / KV で、
  作品のページのショーケース、Projects のページのさがす欄・横の見本、Contact の写す手・相談の
  下書き、入口の作品と帯の受付状況の出し分けを、操作・JS 無効・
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
  // Contact: アドレスを写す・相談の下書き。JS 無しではどちらも出さず、表のメールだけが残る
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
    const topic = draft.locator('input')
    const text = draft.locator('textarea')
    const subject = draft.locator('[data-draft-subject]')
    const href = async (hand) => new URL(await draft.locator(hand).getAttribute('href'))
    const mail = () => href('[data-draft-open]')
    const gmail = () => href('[data-draft-gmail]')
    assert.equal((await mail()).pathname, address)
    assert.equal((await mail()).searchParams.has('body'), false)
    const example = await text.getAttribute('placeholder')
    // 種類を選ぶと、紙の件名・書き出しの例・手がかり・3つの送る手が一緒に替わる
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
    const crlf = written.replaceAll('\n', '\r\n')
    assert.equal((await mail()).searchParams.get('subject'), named)
    assert.equal((await mail()).searchParams.get('body'), crlf)
    assert.equal((await gmail()).origin, 'https://mail.google.com')
    for (const [name, value] of [
      ['to', address],
      ['su', named],
      ['body', crlf],
    ])
      assert.equal((await gmail()).searchParams.get(name), value)
    await draft.locator('.draft__copy').click()
    await draft.getByText('Copied').waitFor()
    assert.equal(await copied(), `To: ${address}\nSubject: ${named}\n\n${written}`)
    // 種類は矢印キーでも選べる
    await topic.nth(1).press('ArrowRight')
    assert.equal((await mail()).searchParams.get('subject'), await topic.nth(2).inputValue())
    // 作品を見に行って戻っても、書いた文と種類が残る（このタブのあいだだけ）
    await page.goto(`${server.base}/projects`)
    await page.goto(`${server.base}/contact`)
    assert.equal(await text.inputValue(), written)
    assert.equal(await topic.nth(2).isChecked(), true)
    assert.equal(await subject.textContent(), await topic.nth(2).inputValue())
    // メールのアプリが開かなかった（画面が離れない）ら、ほかの手を知らせる
    assert.equal(await draft.locator('.draft__help').isVisible(), false)
    await draft.locator('[data-draft-open]').evaluate((node) => {
      node.addEventListener('click', (event) => event.preventDefault())
      node.click()
    })
    await draft.locator('.draft__help').getByText('Gmail').waitFor()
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
      await page.locator('.featured').click()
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
    '✓ 公開ページの補助: ショーケース（3寸法・サムネイル・キーボード・前後・動画の停止・印刷・JS無し）、さがす欄（打った語とサーバーの ?q= が同じ行・件数・0件・URL と絞り込みの手に残る・JS無しの送信）、横の見本（出し分け・行に重ねる・画像の無い作品・キーボード）、Contact（写す・下書きの件名と本文と手がかり・送る3つの手・戻っても残る・キーボード・印刷・JS無し）、入口（1画面・作品と受付状況の出し分け）、CSP を確認',
  )
} finally {
  await browser?.close()
  await server?.stop()
  await state.cleanup()
}
