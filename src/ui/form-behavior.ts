/*
  管理画面のフォームの補助（部品の切り替え・字数・一覧をさがす）。admin-behavior.ts が、管理画面の
  補助の頭で1度だけ動かす。**どれも上に乗せる補助で、動かなくてもフォームは今までどおり使える**
  （切り替えとさがす欄は初め hidden。動いてから出す）。

  - 部品の切り替え（AdminForm.tsx の FormParts / FormPart）: 選んだ部品だけを出す（タブ。矢印と
    Home / End でも移る）。部品の中の畳んだ欄（FormDetails）は開いておき、頭（summary）は CSS が
    隠す（data-parted）。**隠した部品の欄も送られる**（hidden でも form の一部）。
    - 弾かれて描き直した画面は、直す欄のある部品から開く
    - ブラウザが送信を止めた欄（required）が隠れた部品に居たら、その部品へ替える——隠れたままだと、
      ブラウザは欄へ移れず、保存を押しても何も起きないように見える
    - 選んだ部品は onPick へ渡す（サイト設定の横の完成形を、その部品の画面へ替える）
  - 字数（AdminForm.tsx の FieldHead の data-count）: 「32 字まで」を、打つたびに「12 / 32」へ。
    数えるのはサーバーと同じコードポイント
  - 一覧をさがす（data-filter）: 打った語（空白で区切って全部）を含む行だけを残す。全角と半角・
    大文字と小文字は区別しない。当てる字は行の data-search（行に出していない説明や技術も入る）で、
    無ければ行の字

  返すのは、部品を外から扱う3つ（show: その要素が見えるように部品を選び、畳んだ欄を開く /
  of: いま選んでいる部品 / pick: 名前で選ぶ）。

  ユーザーの入力をコードへ埋め込まない。CSP は ADMIN_BEHAVIOR 全文の SHA-256 だけを許すので、
  ここを変えたら ADMIN_CSP も直す（test/headers.test.ts が突き合わせる）
*/
export const FORM_INIT = `(document, onPick) => {
  const sets = new Map()
  document.querySelectorAll('[data-parts]').forEach((list) => {
    const form = list.closest('form')
    const tabs = [...list.querySelectorAll('[data-tab]')]
    const panel = (tab) => document.getElementById('part-' + tab.dataset.tab)
    if (!form || tabs.length < 2 || !tabs.every(panel)) return
    const holding = (node) => tabs.find((tab) => panel(tab).contains(node))
    const pick = (tab, by) => {
      tabs.forEach((one) => {
        const on = one === tab
        one.setAttribute('aria-selected', String(on))
        one.tabIndex = on ? 0 : -1
        panel(one).hidden = !on
      })
      if (by === 'key') tab.focus()
      if (by) onPick(panel(tab))
    }
    tabs.forEach((tab, index) => {
      const part = panel(tab)
      part.setAttribute('role', 'tabpanel')
      part.setAttribute('aria-labelledby', tab.id)
      part.querySelectorAll(':scope > details').forEach((details) => {
        details.open = true
      })
      tab.addEventListener('click', () => pick(tab, 'click'))
      tab.addEventListener('keydown', (event) => {
        const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key]
        if (to === undefined) return
        event.preventDefault()
        pick(tabs[(to + tabs.length) % tabs.length], 'key')
      })
    })
    form.dataset.parted = ''
    list.hidden = false
    const bad = form.querySelector('[aria-invalid="true"], .input--error, .field__error')
    pick((bad && holding(bad)) || tabs[0])
    form.addEventListener('invalid', (event) => {
      const tab = holding(event.target)
      if (tab) pick(tab)
    }, true)
    sets.set(form, { tabs, pick, holding })
  })
  document.querySelectorAll('[data-count]').forEach((out) => {
    const field = out.closest('.field')?.querySelector('input, textarea')
    const max = Number(out.dataset.count)
    if (!field || !max) return
    const show = () => {
      const size = [...field.value].length
      out.textContent = size + ' / ' + max
      out.classList.toggle('field__count--over', size > max)
    }
    field.addEventListener('input', show)
    show()
  })
  document.querySelectorAll('[data-filter]').forEach((box) => {
    const input = box.querySelector('input')
    const none = box.querySelector('[data-filter-none]')
    const rows = [...document.querySelectorAll(box.dataset.filter)]
    if (!input || !rows.length) return
    const fold = (text) => text.normalize('NFKC').toLowerCase()
    input.addEventListener('input', () => {
      const words = fold(input.value).split(/\\s+/).filter(Boolean)
      let shown = 0
      rows.forEach((row) => {
        const text = fold(row.dataset.search || row.textContent)
        row.hidden = !words.every((word) => text.includes(word))
        if (!row.hidden) shown += 1
      })
      if (none) none.hidden = shown > 0
    })
    box.hidden = false
  })
  return {
    show: (node) => {
      const set = sets.get(node.closest('form'))
      const tab = set?.holding(node)
      if (tab) set.pick(tab)
      for (let details = node.closest('details'); details; details = details.parentElement?.closest('details')) details.open = true
    },
    of: (form) => sets.get(form)?.tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.dataset.tab ?? null,
    pick: (form, id) => {
      const set = sets.get(form)
      const tab = set?.tabs.find((one) => one.dataset.tab === id)
      if (tab) set.pick(tab)
    },
  }
}`
