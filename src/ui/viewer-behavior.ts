/*
  作品のページの画像を、画面いっぱいで見る（components.tsx の Viewer。<dialog>）。公開ページの補助
  （site-behavior.ts）だけが使う——管理画面のプレビューでは動かさず、「Full size ↗」の別タブのまま。

  - 画像（リンクか .shot__open）を押すと開く。⌘・Ctrl・Shift を押しながらなら、今までどおり別タブ
  - 前後はボタン・左右矢印・Home / End・横のスワイプ。狭い画面では、開く前のショーケースも横に
    送れる（gallery-behavior.ts の前後のボタンを押すだけで、選ぶ規則は持たない）
    矢印は、焦点が枠の外へ外れていても効かせる（Safari は押したボタンに焦点を移さない）
  - 画像を押す（か ＋）と拡大し、押した所を真ん中に出す。拡大中はマウスを動かすと絵が付いてくる。
    指では枠の中を送る
  - 閉じるのは ×・Esc・絵の外。閉じたら、最後に見ていた画像をショーケースで選んでおく
  - 動画は標準の操作のまま枠に入れる（自動では動かさない）。横の払いは、下の操作の列（進める線）
    から始めたときだけ動画に任せる
  - 絵の大きさは、縦横比（--viewer-ratio）だけ渡して CSS が決める。絵の寸法に任せると、読み込む前に
    開いた1枚が Safari で小さいまま残った
  - 開いたら焦点は枠そのものへ（最初の手に置くと、Safari が指でも輪郭を描く）。
    閉じて元の画像へ戻した焦点の輪郭も、キーボードで操作していたときだけ描く

  ユーザーの入力をコードへ埋め込まない。直したら SITE_CSP も直す（test/headers.test.ts）
*/
export const VIEWER_INIT = `(document) => {
  const swipe = (node, go) => {
    let x = 0, y = 0, one = false;
    node.addEventListener('touchstart', event => {
      const box = event.target.getBoundingClientRect();
      one = event.touches.length === 1 &&
        (event.target.tagName !== 'VIDEO' || event.touches[0].clientY < box.bottom - Math.min(56, box.height / 3));
      x = event.touches[0].clientX;
      y = event.touches[0].clientY;
    }, {passive: true});
    node.addEventListener('touchend', event => {
      const dx = event.changedTouches[0].clientX - x;
      const dy = event.changedTouches[0].clientY - y;
      if (one && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      one = false;
    }, {passive: true});
  };
  const show = document.querySelector('.shots--showcase');
  if (show) swipe(show.querySelector('.gallery'), step => show.querySelector(step > 0 ? '[data-gallery-next]' : '[data-gallery-prev]').click());

  const dialog = document.querySelector('[data-viewer]');
  if (!dialog || !dialog.showModal) return;
  const view = document.defaultView;
  const part = name => dialog.querySelector('[data-viewer-' + name + ']');
  const stage = part('stage'), count = part('count'), caption = part('caption'), zoom = part('zoom');
  const items = [...document.querySelectorAll('.gallery__item, .detail .shot')].map(node => ({
    media: node.querySelector('img, video'),
    open: node.querySelector('[data-view]'),
    text: node.querySelector('.gallery__description')?.textContent,
  }));
  if (!items.length) return;
  const thumbs = show ? [...show.querySelectorAll('.gallery__thumb')] : [];
  let current = 0;
  let keyed = false;
  document.addEventListener('pointerdown', () => { keyed = false; });
  const scale = (on, event) => {
    const image = stage.querySelector('img');
    zoom.hidden = !image;
    if (!image) return;
    const box = image.getBoundingClientRect();
    const left = event ? (event.clientX - box.left) / box.width : 0.5;
    const top = event ? (event.clientY - box.top) / box.height : 0.5;
    const width = on ? Math.max(image.naturalWidth / view.devicePixelRatio, box.width * 2) : 0;
    image.style.width = on ? width + 'px' : '';
    stage.toggleAttribute('data-zoomed', on);
    zoom.textContent = on ? '−' : '＋';
    zoom.setAttribute('aria-label', on ? '元の大きさに戻す' : '拡大する');
    if (on) stage.scrollTo(left * stage.scrollWidth - stage.clientWidth / 2, top * stage.scrollHeight - stage.clientHeight / 2);
  };
  const select = index => {
    current = (index + items.length) % items.length;
    const {media, text} = items[current];
    const copy = media.cloneNode(true);
    copy.removeAttribute('loading');
    copy.removeAttribute('fetchpriority');
    const fit = () => {
      const wide = copy.naturalWidth || copy.videoWidth || media.getAttribute('width');
      const tall = copy.naturalHeight || copy.videoHeight || media.getAttribute('height');
      if (wide && tall) copy.style.setProperty('--viewer-ratio', wide / tall);
    };
    ['load', 'loadedmetadata'].forEach(type => copy.addEventListener(type, fit));
    fit();
    stage.replaceChildren(copy);
    scale(false);
    count.textContent = [current + 1, items.length].map(value => String(value).padStart(2, '0')).join(' / ');
    caption.textContent = text || media.alt || '';
  };
  const zoomed = () => stage.hasAttribute('data-zoomed');
  items.forEach(({open}, index) => {
    if (!open) return;
    open.hidden = false;
    open.setAttribute('aria-label', open.dataset.view);
    const label = open.parentElement.querySelector('.gallery__open');
    if (label) label.textContent = 'Full screen';
    open.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      items.forEach(({media}) => { if (media.pause) media.pause(); });
      select(index);
      dialog.showModal();
      dialog.focus();
    });
  });
  dialog.querySelectorAll('[data-viewer-step]').forEach(button => {
    button.hidden = items.length < 2;
    button.addEventListener('click', () => select(current + Number(button.dataset.viewerStep)));
  });
  document.addEventListener('keydown', event => {
    keyed = true;
    if (!dialog.open || event.target.tagName === 'VIDEO' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = {ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: items.length - 1}[event.key];
    if (target === undefined || items.length < 2) return;
    event.preventDefault();
    select(target);
  });
  swipe(stage, step => { if (!zoomed() && items.length > 1 && !(view.visualViewport?.scale > 1)) select(current + step); });
  stage.addEventListener('click', event => {
    if (event.target.tagName === 'IMG') scale(!zoomed(), event);
    else if (event.target === stage) dialog.close();
  });
  stage.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !zoomed()) return;
    const box = stage.getBoundingClientRect();
    stage.scrollTo(
      (event.clientX - box.left) / box.width * (stage.scrollWidth - stage.clientWidth),
      (event.clientY - box.top) / box.height * (stage.scrollHeight - stage.clientHeight));
  });
  zoom.addEventListener('click', () => scale(!zoomed()));
  part('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    stage.replaceChildren();
    if (thumbs[current] && thumbs[current].getAttribute('aria-pressed') !== 'true') thumbs[current].click();
    (items[current].open || thumbs[current])?.focus({preventScroll: true, focusVisible: keyed});
  });
}`
