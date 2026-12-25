// 管理画面の実フォーム・ブラウザ標準送信を検査する。使い捨て D1/KV 以外には触らない。
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { devServer, ROOT, scratchState } from './lib/dev-server.mjs'

const token = randomBytes(32).toString('hex')
const hash = createHash('sha256').update(token).digest('hex')
const fixture = `INSERT INTO users(id,role) VALUES(9001,'owner'); INSERT INTO sessions(id,user_id,expires_at) VALUES('${hash}',9001,'${new Date(Date.now() + 3_600_000).toISOString()}'); INSERT INTO user_identities(user_id,provider,subject,label) VALUES(9001,'github','check-admin','画面検査'); INSERT INTO items(type,member_id,platform_key,title,slug,year,summary,published,sort_order) VALUES('app',1,'web','説明の無い作品','no-summary','2020','',0,900);`
const state = await scratchState('admin-check', [
  await readFile(join(ROOT, 'seed.sql'), 'utf8'),
  fixture,
])
let dev, browser
const errors = []
let screens = 0
const screenshotDir = join(ROOT, 'dist', 'admin-check')
const paths = [
  '/admin/items',
  '/admin/members',
  '/admin/blocks',
  '/admin/site',
  '/admin/account',
  '/admin/items/new',
  '/admin/items/new?type=work',
  '/admin/members/new',
  '/admin/items/1/edit',
  '/admin/members/1/edit',
  '/admin/blocks/new?type=numbers',
  '/admin/blocks/new?type=links',
  '/admin/blocks/new?type=now',
  '/admin/blocks/1/edit',
  '/admin/items/1/delete',
  '/admin/members/1/delete',
  '/admin/platforms',
  '/admin/platforms/web/delete',
  '/admin/media',
]
try {
  dev = await devServer(undefined, Number(process.env.ADMIN_PORT ?? 8816), state.dir)
  browser = await chromium.launch()
  await mkdir(screenshotDir, { recursive: true })
  const contextFor = async (width, javaScriptEnabled = true) => {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      javaScriptEnabled,
      hasTouch: width < 900,
    })
    await context.addCookies([
      { name: 'opusmeum_session', value: token, url: dev.base, httpOnly: true, sameSite: 'Lax' },
    ])
    context.on('page', (page) => {
      page.on('pageerror', (error) => errors.push(String(error)))
      page.on('console', (message) => {
        if (message.text().includes('Content Security Policy')) errors.push(message.text())
      })
    })
    return context
  }
  const go = async (page, path) => {
    const response = await page.goto(dev.base + path, { waitUntil: 'networkidle' })
    assert.equal(response.status(), 200, path)
  }
  /*
    欄を見える所へ出す。フォームは部品に分かれていて（AdminForm.tsx の FormParts）、補助が動いて
    いれば選んだ部品だけが出る——その欄のある部品の切り替えを押す。動いていなければ、欄を畳んで
    いる頭（summary）を押す。どちらも人が押すのと同じ手で開く
  */
  const reveal = async (page, selector) => {
    const field = page.locator(selector).first()
    const tab = await field.evaluate((node) => node.closest('[data-part]')?.dataset.part)
    if (tab && (await page.locator(`#tab-${tab}`).isVisible()))
      await page.locator(`#tab-${tab}`).click()
    if (await field.isVisible()) return
    await page
      .locator('details:not([open])')
      .filter({ has: page.locator(selector) })
      .last()
      .locator('> summary')
      .click()
    await field.waitFor()
  }
  const submit = async (page, status = 303) => {
    const response = page.waitForResponse(
      (r) => r.request().method() === 'POST' && !r.url().includes('/preview'),
    )
    await page.locator('.form-actions button[type=submit]:not([formaction])').click()
    assert.equal((await response).status(), status)
    await page.waitForLoadState('networkidle')
  }
  for (const width of [390, 768, 1440]) {
    const context = await contextFor(width)
    const page = await context.newPage()
    for (const path of paths) {
      await go(page, path)
      assert.equal(await page.locator('main h1').count(), 1, path)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${width}: ${path} 横はみ出し`,
      )
      if (path.includes('/new') && !path.includes('/blocks/')) {
        assert.ok(
          (await page.locator('input:not([type=hidden])').first().boundingBox()).y < 600,
          `${width}: ${path} 最初の入力が遠い`,
        )
      }
      if (path === '/admin/items') {
        assert.ok(
          await page
            .locator('.icon-btn')
            .evaluateAll((buttons) =>
              buttons.every((button) => button.scrollWidth <= button.clientWidth + 1),
            ),
          '操作ラベルが枠からはみ出す',
        )
      }
      if (path === '/admin/items/1/edit') {
        const field = page.locator('[name=summary]')
        await field.focus()
        const box = await field.boundingBox()
        const bar = await page.locator('.form-foot').boundingBox()
        assert.ok(box.y + box.height <= bar.y + 1, `${width}: 入力欄が保存バーに隠れる`)
        // 保存の帯はどの幅でも1段（公開の切り替え・保存・保存前にプレビュー）
        assert.ok(bar.height <= 72, `${width}: 保存バーが2段になっている ${bar.height}px`)
        // 部品の切り替えは横に送る1行で、的は指の大きさ
        const tabs = await page.locator('[data-parts]').boundingBox()
        assert.ok(tabs.height >= 40 && tabs.height <= 48, `${width}: 部品の切り替えが1行でない`)
      }
      await page.screenshot({
        path: join(screenshotDir, `${width}-${path.replace(/[^a-z0-9]+/gi, '-')}.png`),
        fullPage: true,
      })
      screens++
    }
    // 保存前プレビューは同じ画面で開き、ESC で入力とフォーカスを保持して戻る。
    await go(page, '/admin/members/1/edit')
    await page.locator('[name=name]').fill('プレビューだけの名前')
    const beforeVersion = await page.locator('[name=_version]').inputValue()
    await page.locator('button[formaction]').click()
    await page.locator('#editor-preview[open]').waitFor()
    await page
      .frameLocator('#editor-preview iframe')
      .getByText('プレビューだけの名前', { exact: true })
      // 名前は2か所にある（本文の名札と、900 以上でだけ見える左の柱の名札）。見えているほうを待つ
      .filter({ visible: true })
      .first()
      .waitFor()
    assert.equal(context.pages().length, 1)
    /*
      見る幅の切り替え（PC / スマホ）。広い画面でだけ出て、「スマホ」は枠を電話の幅にする——
      中の公開ページは枠の幅で組み直る（描き直さない）。狭い画面では出さない（もう電話の幅）
    */
    const views = page.locator('.editor-preview__views')
    if (width >= 900) {
      const inner = () =>
        page.locator('#editor-preview iframe').evaluate((frame) => frame.contentWindow.innerWidth)
      const wide = await inner()
      assert.ok(wide >= 900, `${width}: プレビューの枠が広い姿でない ${wide}`)
      await page.locator('button[data-view=phone]').click()
      assert.equal(await inner(), 390, `${width}: 「スマホ」で枠が電話の幅にならない`)
      assert.equal(
        await page.locator('button[data-view=phone]').getAttribute('aria-pressed'),
        'true',
      )
      assert.equal(
        await page.locator('button[data-view=wide]').getAttribute('aria-pressed'),
        'false',
      )
      await page.locator('button[data-view=wide]').click()
      assert.equal(await inner(), wide)
    } else {
      assert.ok(!(await views.isVisible()), `${width}: 狭い画面に見る幅の切り替えが出ている`)
    }
    await page.keyboard.press('Escape')
    await page.locator('#editor-preview[open]').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('[name=name]').inputValue(), 'プレビューだけの名前')
    assert.equal(await page.locator('[name=_version]').inputValue(), beforeVersion)
    assert.ok(
      await page.locator('button[formaction]').evaluate((node) => node === document.activeElement),
    )
    await go(page, '/admin/members/1/edit')
    assert.notEqual(await page.locator('[name=name]').inputValue(), 'プレビューだけの名前')
    /*
      アバターの調整（Discord のアイコンの調整と同じ。src/ui/crop-behavior.ts）。画像を選ぶと
      ダイアログが開き、ドラッグと大きさで合わせて「適用」すると、切り抜いた正方形の画像がファイル欄へ
      入る。やめる（Esc）と欄は空に戻り、元の画像は送られない。blob: の画像が CSP に止められない
      ことは、上の console の監視（Content Security Policy）が拾う。
    */
    await go(page, '/admin/members/1/edit')
    await reveal(page, '[name=avatar]')
    const crop = page.locator('dialog.crop')
    const picked = page.locator('[name=avatar]')
    const wide = join(ROOT, 'scripts/fixtures/media/sample-screen-01.jpg')
    assert.equal(await crop.evaluate((node) => node.open), false, '調整のダイアログが初めから開く')
    assert.ok(await page.locator('[data-crop-current]').isVisible(), '調整のボタンが出ない')
    await picked.setInputFiles(wide)
    await crop.waitFor()
    const stage = await crop.locator('.crop__stage').boundingBox()
    assert.ok(Math.abs(stage.width - stage.height) < 1, `${width}: 調整の枠が正方形でない`)
    assert.ok(stage.x >= 0 && stage.x + stage.width <= width, `${width}: 調整の枠がはみ出す`)
    const place = () => crop.locator('.crop__image').evaluate((node) => node.style.transform)
    const first = await place()
    await crop.locator('.crop__zoom input').fill('600')
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width / 2 + 50, stage.y + stage.height / 2 + 30, {
      steps: 4,
    })
    await page.mouse.up()
    assert.notEqual(await place(), first, '拡大してドラッグしても画像が動かない')
    await page.keyboard.press('Escape')
    await crop.waitFor({ state: 'hidden' })
    assert.equal(await picked.evaluate((input) => input.files.length), 0, 'やめても元の画像が残る')
    await picked.setInputFiles(wide)
    await crop.waitFor()
    await crop.locator('[data-crop-apply]').click()
    await crop.waitFor({ state: 'hidden' })
    const made = await picked.evaluate(async (input) => {
      const file = input.files[0]
      const bitmap = await createImageBitmap(file)
      return {
        count: input.files.length,
        type: file.type,
        size: file.size,
        w: bitmap.width,
        h: bitmap.height,
      }
    })
    assert.equal(made.count, 1)
    assert.equal(made.type, 'image/jpeg', '写真（JPEG）は JPEG のまま')
    assert.equal(made.w, made.h, '切り抜いた画像が正方形でない')
    assert.ok(
      made.w <= 512 && made.size <= 1_000_000,
      `切り抜いた画像が大きい ${made.w}px ${made.size}B`,
    )
    // 保存前の完成形はこの画像で描き直される（見ている人の「適用した」の手応え）
    await go(page, '/admin/members/1/edit')
    // 一覧の「見る」は、非公開の行では保存済みのプレビュー。同じ画面のダイアログで開く（別タブを開かない）。
    await go(page, '/admin/items')
    const savedLink = page.locator('[data-saved-preview]').first()
    const savedTitle = await savedLink.evaluate(
      (node) => node.closest('li').querySelector('.row__title').textContent,
    )
    await savedLink.click()
    const modal = page.frameLocator('#editor-preview iframe')
    await modal.locator('h1').filter({ hasText: savedTitle.trim() }).waitFor()
    assert.equal(context.pages().length, 1)
    assert.equal(
      await page.locator('#editor-preview [role=status]').textContent(),
      '保存済みの内容',
    )
    await page.keyboard.press('Escape')
    await page.locator('#editor-preview[open]').waitFor({ state: 'hidden' })
    assert.ok(await savedLink.evaluate((node) => node === document.activeElement))
    // 保存前のプレビューと横の完成形は、公開と同じショーケースで操作できる。
    await go(page, '/admin/items/1/edit')
    const itemVersion = await page.locator('[name=_version]').inputValue()
    const live = page.frameLocator('iframe[name=live-preview]')
    if (width === 1440) {
      await live.locator('.shots--showcase').waitFor()
      await live.locator('.gallery__thumb').nth(2).click()
      await page.locator('[name=summary]').fill('ショーケースの保存前検査。')
      await live.getByText('ショーケースの保存前検査。', { exact: true }).waitFor()
      assert.equal(await live.locator('[data-gallery-count]').textContent(), '03 / 05')
    }
    await reveal(page, '[name^="shotAlt-"]')
    await page.locator('[name^="shotAlt-"]').nth(1).fill('保存前に変えた画像の説明')
    await page.locator('[name^="shotOrder-"]').nth(1).fill('1')
    await page.locator('[name^="shotRemove-"]').first().check()
    await page.locator('[name=newShotAlt]').first().fill('保存前に追加した画像')
    await page
      .locator('[name=newShot]')
      .first()
      .setInputFiles(join(ROOT, 'scripts/fixtures/media/sample-icon-mixer.png'))
    await page.locator('button[formaction]').click()
    await modal.locator('.shots--showcase').waitFor()
    await modal.locator('.gallery__thumb').nth(1).click()
    assert.equal(
      await modal.locator('.gallery__item[data-active=true] .gallery__description').textContent(),
      '保存前に変えた画像の説明',
    )
    await modal.locator('.gallery__thumb').last().click()
    assert.equal(
      await modal.locator('.gallery__item[data-active=true] .gallery__description').textContent(),
      '保存前に追加した画像',
    )
    assert.match(
      await modal.locator('.gallery__item[data-active=true] img').getAttribute('src'),
      /^data:image\/png;base64,/,
    )
    // iframe内へ実行scriptを加えず、親の許可済みコードからDOMを初期化する。
    assert.equal(await modal.locator('script').count(), 0)
    assert.ok(
      !(await page.locator('#editor-preview iframe').getAttribute('sandbox')).includes(
        'allow-scripts',
      ),
    )
    assert.equal(await page.locator('[name=_version]').inputValue(), itemVersion)
    await page.keyboard.press('Escape')
    await page.locator('#editor-preview[open]').waitFor({ state: 'hidden' })
    assert.ok(
      await page.locator('button[formaction]').evaluate((node) => node === document.activeElement),
    )
    await go(page, '/admin/items/1/edit')
    assert.equal(await page.locator('[name=_version]').inputValue(), itemVersion)
    assert.notEqual(
      await page.locator('[name^="shotAlt-"]').nth(1).inputValue(),
      '保存前に変えた画像の説明',
    )
    /*
      部品の切り替え（form-behavior.ts）。選んだ部品だけが出て、矢印でも移れる。字数は打つたびに
      変わる。保存して戻ってきたら、選んでいた部品のまま（基本に戻されて探し直さない）。
    */
    const selected = () =>
      page.locator('[data-tab][aria-selected=true]').evaluate((tab) => tab.dataset.tab)
    assert.equal(await selected(), 'basic', `${width}: 初めの部品が基本でない`)
    assert.ok(await page.locator('[name=title]').isVisible())
    assert.ok(
      !(await page.locator('[name=linkUrl]').first().isVisible()),
      '選んでいない部品が出ている',
    )
    await page.locator('[name=title]').fill('字数を数える題')
    assert.equal(await page.locator('#field-title-count').textContent(), '7 / 32')
    await page.locator('#tab-basic').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await selected(), 'images')
    assert.ok(await page.locator('#tab-images').evaluate((tab) => tab === document.activeElement))
    await page.keyboard.press('End')
    assert.equal(await selected(), 'settings')
    assert.ok(await page.locator('[name=slug]').isVisible())
    assert.ok(!(await page.locator('[name=title]').isVisible()))
    // 削除は保存の帯ではなく、いちばん後ろの部品の足元
    assert.equal(await page.locator('.form-foot .btn--danger').count(), 0)
    assert.ok(await page.locator('.delete-link').isVisible())
    await page.locator('#tab-links').click()
    await page.locator('[name=linkLabel]').first().focus()
    await submit(page)
    assert.equal(await selected(), 'links', `${width}: 保存のあと、選んでいた部品に戻らない`)
    assert.equal(await page.locator('[name=title]').inputValue(), '字数を数える題')
    /*
      ブラウザが送信を止めた欄（必須の題）が隠れた部品に居たら、その部品へ替える。隠れたままだと
      ブラウザは欄へ移れず、保存を押しても何も起きないように見える
    */
    await go(page, '/admin/items/new')
    await page.locator('#tab-settings').click()
    await page.locator('.form-actions button[type=submit]:not([formaction])').click()
    assert.equal(await selected(), 'basic', `${width}: 必須の欄のある部品へ替わらない`)
    assert.ok(
      await page.locator('[name=title]').evaluate((field) => field === document.activeElement),
    )
    // サイト設定は、部品を選ぶと横の完成形の画面も替わる
    await go(page, '/admin/site')
    await page.locator('#tab-availability').click()
    assert.equal(await page.locator('[name=previewScreen]').inputValue(), 'contact')
    assert.ok(await page.locator('[name=availabilityReply]').isVisible())
    // 一覧をさがす欄（行が多いときだけ出る）。行に出していない技術の名前でも当たる
    await go(page, '/admin/items')
    const rows = page.locator('.row--project')
    const all = await rows.count()
    await page.locator('.list-search input').fill('ｓｗｉｆｔ')
    const hits = await rows.filter({ visible: true }).count()
    assert.ok(hits > 0 && hits < all, `${width}: さがす欄が行を絞らない ${hits}/${all}`)
    await page.locator('.list-search input').fill('どこにも無い語')
    assert.equal(await rows.filter({ visible: true }).count(), 0)
    assert.ok(await page.locator('[data-filter-none]').isVisible())
    await page.locator('.list-search input').fill('')
    assert.equal(await rows.filter({ visible: true }).count(), all)
    /*
      公開のスイッチ。隣の「見る」と同じ高さで、押すと画面を移らずに切り替わる——さがす欄の語と
      位置が残り、件数と「見る」の先（公開ページ / プレビュー）も変わる。続けて押したぶんも全部届く
    */
    await page.locator('.list-search input').fill('swift')
    const shownRows = rows.filter({ visible: true })
    const row = page.locator(`#${await shownRows.first().getAttribute('id')}`)
    const publish = row.getByRole('switch')
    const [see, toggle] = await row
      .locator('.icon-btn')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height))
    assert.equal(see, toggle, `${width}: スイッチと隣の押し手の高さが違う`)
    const counted = await page.locator('.crumbs').textContent()
    const address = page.url()
    assert.equal(await publish.getAttribute('aria-checked'), 'true')
    await publish.click()
    await row.getByText('プレビュー').waitFor()
    assert.equal(await publish.getAttribute('aria-checked'), 'false')
    assert.ok(await publish.getByText('非公開', { exact: true }).isVisible())
    assert.notEqual(await page.locator('.crumbs').textContent(), counted)
    assert.equal(await page.locator('.list-search input').inputValue(), 'swift')
    assert.equal(await shownRows.count(), hits)
    assert.equal(page.url(), address)
    assert.ok(await publish.evaluate((node) => node === document.activeElement))
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await publish.getAttribute('aria-checked'), 'false', '切り替えが保存されていない')
    // 1度に3回（公開 → 非公開 → 公開）。返事を待たずに押しても順に届き、最後の姿で残る
    await publish.evaluate((node) => {
      for (let press = 0; press < 3; press++) node.click()
    })
    await row.getByText('公開ページ').waitFor()
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await publish.getAttribute('aria-checked'), 'true')
    assert.equal(await page.locator('.crumbs').textContent(), counted)
    // 公開の関門で止まったら、理由の出る編集画面へ移る
    await page.getByRole('switch', { name: '説明の無い作品 の公開' }).click()
    await page.waitForURL('**/edit?publish=blocked')
    assert.ok(await page.getByText('公開するときは説明文が要ります').first().isVisible())
    if (width === 1440) {
      /*
        押して開くプレビューと、横の完成形の描き直しがぶつかる並び。どちらも同じフォームを別の枠へ
        送り、フォームが予定している送信は1つだけなので、後から送ったほうが前の予定を取り消す。
        「印を変える（横が送る）→ 押す → 横の枠の読み込みが届いて、待たせていた描き直しを送る」の順に
        なると、ダイアログへの送信が取り消されて空のまま開いた（CI でだけ時々落ちた。本番前の検査が
        これで止まった）。同じ並びをここで必ず起こす——読み込みの知らせは、届く順をこちらで決める
      */
      await go(page, '/admin/items/1/edit')
      await live.locator('.shots--showcase').waitFor()
      await page.evaluate(() => {
        const form = document.querySelector('.live__edit form[method=post]')
        const mark = form.querySelector('[name=leadLink]')
        mark.click() // 横の完成形が送る
        mark.click() // 送っている最中なので、次の描き直しを待たせる
        form.querySelector('button[formaction]').click() // 押して開く
        document.querySelector('iframe[name=live-preview]').dispatchEvent(new Event('load'))
      })
      await modal.locator('.shots--showcase').waitFor()
      await page.keyboard.press('Escape')
      await page.locator('#editor-preview[open]').waitFor({ state: 'hidden' })
      // 待たせた横の描き直しも、ダイアログが読み込まれたあとで送られる（止まったままにならない）
      await page.locator('.live__status').filter({ hasText: 'まだ保存されていません' }).waitFor()
      await live.locator('.shots--showcase').waitFor()
    }
    await context.close()
  }
  const forced = await contextFor(390)
  const forcedPage = await forced.newPage()
  await forcedPage.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await go(forcedPage, '/admin/members/1/edit')
  assert.ok(
    await forcedPage
      .locator('.toggle input')
      .evaluateAll(
        (inputs) =>
          inputs.length > 0 && inputs.every((input) => getComputedStyle(input).opacity === '1'),
      ),
    '強制色で公開の切り替えが消える',
  )
  await forced.close()
  const context = await contextFor(390)
  const page = await context.newPage()
  // サーバー検証の失敗が、閉じた詳細欄に埋もれない。
  await go(page, '/admin/members/new')
  await page.locator('[name=name]').fill('消えない入力')
  await reveal(page, '[name=sortOrder]')
  await page.locator('[name=sortOrder]').fill('bad')
  await submit(page, 400)
  // 弾かれて描き直した画面は、直す欄のある部品から開く
  assert.equal(
    await page.locator('[data-tab][aria-selected=true]').evaluate((tab) => tab.dataset.tab),
    'settings',
  )
  assert.equal(await page.locator('[name=name]').inputValue(), '消えない入力')
  assert.ok(await page.locator('.form-errors').evaluate((node) => node === document.activeElement))
  await page.locator('.form-errors a[href="#field-sortOrder-error"]').click()
  assert.ok(await page.locator('#field-sortOrder-error').isVisible())

  // 2枚の実際の編集画面。サーバーの版と hidden フィールドまで含めて検査する。
  const other = await context.newPage()
  for (const one of [page, other]) await go(one, '/admin/items/1/edit')
  await page.locator('[name=title]').fill('先に保存した作品')
  await submit(page)
  await other.locator('[name=title]').fill('後からの入力は保持')
  await submit(other, 409)
  assert.equal(await other.locator('[name=title]').inputValue(), '後からの入力は保持')
  assert.ok(await other.getByRole('link', { name: '最新の編集画面と比較する ↗' }).isVisible())
  await go(page, '/admin/items/1/edit')
  assert.equal(await page.locator('[name=title]').inputValue(), '先に保存した作品')

  await go(page, '/admin/blocks/new?type=links')
  await page.locator('[name=title]').fill('項目別のリンク')
  await page.getByRole('textbox', { name: '1件目のラベル', exact: true }).fill('Example')
  await page.getByRole('textbox', { name: '1件目のURL', exact: true }).fill('https://example.test/')
  await page.getByRole('textbox', { name: '1件目の補足', exact: true }).fill('入力した補足')
  // 行は保存せずに足せる（AddRow。足した行は空で、番号と読み上げの名前が続きになる）
  assert.equal(await page.locator('.block-fields__row').count(), 3)
  await page.getByRole('button', { name: '＋ 行を足す' }).click()
  assert.equal(await page.locator('.block-fields__row').count(), 4)
  assert.equal(await page.locator('.block-fields__number').last().textContent(), '04')
  await page.getByRole('textbox', { name: '4件目のラベル', exact: true }).fill('Fourth')
  await page
    .getByRole('textbox', { name: '4件目のURL', exact: true })
    .fill('https://example.test/4')
  await submit(page)
  // 編集は行の名前のリンク（行の「編集」の印は外した）
  await page.getByRole('link', { name: '項目別のリンク', exact: true }).click()
  assert.equal(
    await page.getByRole('textbox', { name: '1件目のURL', exact: true }).inputValue(),
    'https://example.test/',
  )
  // 空の2行は捨てられ、足した行は2件目として残る
  assert.equal(
    await page.getByRole('textbox', { name: '2件目のURL', exact: true }).inputValue(),
    'https://example.test/4',
  )
  // 作品のリンクも同じ手で足せる
  await go(page, '/admin/items/1/edit')
  await reveal(page, '[name=linkUrl]')
  const linkRows = await page.locator('.link-row').count()
  await page.getByRole('button', { name: '＋ 行を足す' }).click()
  assert.equal(await page.locator('.link-row').count(), linkRows + 1)
  assert.equal(await page.locator('.link-row').last().locator('input').first().inputValue(), '')
  await context.close()

  const native = await contextFor(390, false)
  const nativePage = await native.newPage()
  await go(nativePage, '/admin/members/1/edit')
  await nativePage.locator('[name=name]').fill('JSなしのプレビュー')
  const popupEvent = native.waitForEvent('page')
  await nativePage.locator('button[formaction]').click()
  const popup = await popupEvent
  await popup.waitForLoadState('networkidle')
  assert.equal(
    // 名前は本文の名札と左の柱の名札（900 以上でだけ見える）にある。見えているほうを確かめる
    await popup
      .getByText('JSなしのプレビュー', { exact: true })
      .filter({ visible: true })
      .first()
      .isVisible(),
    true,
  )
  assert.equal(await nativePage.locator('[name=name]').inputValue(), 'JSなしのプレビュー')
  /*
    補助が動かなければ、部品の切り替えとさがす欄は出ず、部品は上から順に全部並ぶ。畳んだ欄は
    頭を押して開け、その中の欄もそのまま送られる
  */
  await go(nativePage, '/admin/items/1/edit')
  assert.ok(!(await nativePage.locator('[data-parts]').isVisible()), 'JS なしで切り替えが出ている')
  assert.ok(await nativePage.locator('[name=title]').isVisible())
  assert.ok(!(await nativePage.locator('[name=slug]').isVisible()))
  await reveal(nativePage, '[name=slug]')
  await nativePage.locator('[name=sortOrder]').fill('15')
  await submit(nativePage)
  await reveal(nativePage, '[name=sortOrder]')
  assert.equal(await nativePage.locator('[name=sortOrder]').inputValue(), '15')
  await go(nativePage, '/admin/items')
  assert.ok(!(await nativePage.locator('.list-search').isVisible()), 'JS なしでさがす欄が出ている')
  // 公開のスイッチは、補助が無ければふつうの送信。押した行へ戻り、状態が変わっている
  const nativeSwitch = nativePage.locator('.row--project').first().getByRole('switch')
  for (const next of ['false', 'true']) {
    await nativeSwitch.click()
    await nativePage.waitForURL(next === 'true' ? '**/items?saved=1#*' : '**/items?saved=draft#*')
    assert.equal(await nativeSwitch.getAttribute('aria-checked'), next)
  }
  await native.close()
  assert.deepEqual(errors, [])
  console.log(
    `✓ 管理画面 ${screens} 画面: 3寸法・入力位置・保存バー・部品の切り替え・字数・さがす欄・公開のスイッチ・画像・キーボード・プレビュー・競合・エラー・項目別入力・JS無しを確認`,
  )
} finally {
  await browser?.close()
  await dev?.stop()
  await state.cleanup()
}
