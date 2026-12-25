import { GALLERY_INIT } from './gallery-behavior'

/*
  公開ページの補助（1本）。内容と導線は HTML だけで成り立たせたうえで、動けば足す手触りだけを持つ
  （CLAUDE.md「JavaScript とリンク」）。足すのは次の2つと、作品のページのショーケース
  （gallery-behavior.ts の GALLERY_INIT）。

  - さがす欄（components.tsx の Finder）: 打つたびに、語に当たらない行をその場で隠す。規則は
    サーバーと同じ（lib/format.ts の findWords / findHit。全角と半角・大文字と小文字を区別せず、
    空白で区切った語が全部入っていれば当たり）。語は URL（?q=）と絞り込みの手の行き先にも
    持たせる——読み込み直しても、区分を替えても、貼っても同じ一覧になる
  - 横の見本（components.tsx の Peek）: 行に重ねるか題に止まると、その作品の画像（無ければ
    大きな字）と題を横の枠に出す。枠を出すかどうかは CSS が決める（広い枠でマウスのあるとき
    だけ）ので、見えていないあいだは絵を読みに行かず、絵の要素も作らない（src の無い img を
    ページに置かない）

  どのページにも同じ全文を置く（該当する部品が無ければ何もしない）。CSP は下の全文の
  SHA-256 だけを許す。ユーザーの入力をコードへ埋め込まない。プレビューでは実行しない。
*/
export const FIND_INIT = `(document) => {
  const list = document.querySelector('[data-listing]');
  if (!list) return;
  const view = document.defaultView;
  const rows = [...list.querySelectorAll('[data-find]')];
  const pane = list.querySelector('[data-peek-pane]');
  const shot = pane.querySelector('[data-peek-shot]');
  let image = null;
  const big = pane.querySelector('[data-peek-big]');
  const title = pane.querySelector('[data-peek-title]');
  const note = pane.querySelector('[data-peek-note]');
  let current = null;
  let filled = null;
  const fill = () => {
    if (!current || filled === current || !pane.offsetWidth) return;
    filled = current;
    const src = current.dataset.peek;
    if (src && !image) {
      image = document.createElement('img');
      image.alt = '';
      image.decoding = 'async';
      shot.prepend(image);
    }
    if (image) image.hidden = !src;
    big.hidden = Boolean(src);
    if (src && image.getAttribute('src') !== src) image.src = src;
    big.textContent = current.dataset.peekText || '';
    title.textContent = current.querySelector('a').textContent;
    note.textContent = current.dataset.peekAlt || '';
  };
  const peek = row => {
    if (row === current) return;
    if (current) delete current.dataset.peeked;
    current = row;
    list.toggleAttribute('data-peek', Boolean(row));
    if (!row) return;
    row.dataset.peeked = '';
    fill();
  };
  const first = () => { if (!current || current.hidden) peek(rows.find(row => !row.hidden) || null); };
  const over = event => {
    const row = event.target.closest('[data-find]');
    if (row && !row.hidden) peek(row);
  };
  list.addEventListener('mouseover', over);
  list.addEventListener('focusin', over);
  view.addEventListener('resize', fill);
  first();

  const form = document.querySelector('[data-finder]');
  if (!form) return;
  const input = form.querySelector('input[type="search"]');
  const count = document.querySelector('[data-find-count]');
  const none = document.querySelector('[data-find-none]');
  const hands = [...document.querySelectorAll('[data-find-keep] a')];
  const fold = text => text.normalize('NFKC').toLowerCase();
  const texts = rows.map(row => fold(row.dataset.find));
  const two = value => String(value).padStart(2, '0');
  let timer;
  const keep = () => {
    const query = input.value.trim();
    const put = url => {
      if (query) url.searchParams.set('q', query);
      else url.searchParams.delete('q');
      return url;
    };
    try { view.history.replaceState(view.history.state, '', put(new URL(view.location.href))); } catch {}
    hands.forEach(hand => { hand.href = put(new URL(hand.href)).href; });
  };
  const apply = () => {
    const words = fold(input.value).split(/\\s+/).filter(Boolean);
    let shown = 0;
    rows.forEach((row, index) => {
      const hit = words.every(word => texts[index].includes(word));
      row.hidden = !hit;
      if (hit) shown += 1;
    });
    if (count) count.textContent = shown === rows.length ? two(shown) : two(shown) + ' / ' + two(rows.length);
    if (none) none.hidden = shown > 0;
    first();
    view.clearTimeout(timer);
    timer = view.setTimeout(keep, 300);
  };
  input.addEventListener('input', apply);
  form.addEventListener('submit', event => { event.preventDefault(); apply(); });
  view.addEventListener('pageshow', apply);
}`

export const SITE_BEHAVIOR = `(()=>{(${GALLERY_INIT})(document);(${FIND_INIT})(document);})();`

export const SITE_CSP = 'sha256-tUBEYZ0w14IJePY+P4UQnoKYdKm73hh8UcjCYNjV1Nk='
