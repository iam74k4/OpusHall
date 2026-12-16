/*
  OpusHall のロゴの形（ここが正）。ページのロゴは src/ui/icons.tsx の Wordmark がここから直に
  SVG を描く。素材のファイル（public/assets の opushall-wordmark.svg・favicon.svg と、
  favicon・iPhone のホーム画面・共有カードの PNG）は scripts/logo/export.mjs がここから書き出す。

  ロゴは「字で組む OPUSHΛLL」。横棒の無い A（Λ）と、線の太さをそろえた幾何の大文字。
  絵も飾りも持たない——O はただの輪で、字はどれも同じ太さの線と、Λ の塗りだけ。
  上の帯・ログイン・読み込みの幕・共有カード・素材のどれもこの1つの形で、大きさで形を
  変えない。

  - Λ だけは塗りの形で描く。線で描くと足の切り口が脚に直角になり、片方の角が
    字の底より下へ出る。塗りなら足を水平に切れる
  - Λ の頂は平らに切る（幅 1.8）。2本の脚が約 49° で交わるので、尖らせたままだと頂に
    高さ 6.3（字の高さの3割）の黒いくさびができ、小さい字で頂だけ重く見えた
  - 丸い字（O・S・U の底）と尖った頂（Λ）は字の高さから少しはみ出させる（0.3）。
    そろえると、丸と尖りのほうが小さく見える
  - 字間は字の高さの 0.3 前後を土台に、組み合わせごとに目で詰める。脚の開いた Λ の両脇と、
    右の空いた L のあとはいちばん詰める（足の所で測ると、上が広く空いて見える）

  字の高さ 20 の格子（原点は左下、上が負）。JSX を持たない（scripts から読むため）。
*/

const round = (value: number) => Math.round(value * 1000) / 1000

// 線の太さ。字の箱から線の半分ぶんだけ内に線の芯を置く
const STROKE = 2.6
const HALF = STROKE / 2

/*
  字の芯の位置（左の縦線の芯の x）。字の外形の左端は芯から線の半分ぶん左
  - O: 輪の中心（半径 9。線の太さの半分ぶん、字の高さからはみ出す）
  - S: 上の弧の左端（下の弧の始まりは 0.62 右）
  - Λ: 塗りの形の左の足の端（芯ではない）
*/
const X = { o: 10.3, p: 27.5, u: 45.85, s: 64.65, h: 83.65, lambda: 100.35, l1: 124.05, l2: 141.05 }

// 字の箱（上の帯・ログイン画面のワードマークは、この箱の高さで置く）。右端は2つめの L の横線の端
const BOX = { top: -20.31, bottom: 0.31, width: round(X.l2 + 11.1) }

const O_RING = { cx: X.o, cy: -10, r: 9 }
const oPath = () => {
  const { cx, cy, r } = O_RING
  return `M${round(cx - r)} ${cy}A${r} ${r} 0 1 0 ${round(cx + r)} ${cy}A${r} ${r} 0 1 0 ${round(cx - r)} ${cy}Z`
}

// P。縦線の頂から右へ出て、半径 4.85 の弧で戻る（膨らみの底は字の高さの半ばより少し下）
const pPath = () => {
  const x = X.p
  const bowl = 4.85
  const reach = round(x + 5.5)
  return `M${x} 0V${-20 + HALF}H${reach}A${bowl} ${bowl} 0 0 1 ${reach} ${round(-20 + HALF + bowl * 2)}H${x}`
}

// S。上下2つの楕円の弧（5.3 × 4.5）をつないだ形
const sPath = () => {
  const x = X.s
  const at = (dx: number) => round(x + dx)
  return `M${at(9.98)} -16.61A5.3 4.5 0 0 0 ${x} -14.5A5.3 4.5 0 0 0 ${at(5.3)} -10A5.3 4.5 0 0 1 ${at(10.6)} -5.5A5.3 4.5 0 0 1 ${at(0.62)} -3.39`
}

// U。2本の縦線を、底で半径 5.3 の半円がつなぐ（底は 0.3 はみ出す）
const uPath = () => {
  const x = X.u
  const r = 5.3
  const turn = round(-r - HALF + 0.3)
  return `M${x} -20V${turn}A${r} ${r} 0 0 0 ${round(x + r * 2)} ${turn}V-20`
}

// H。2本の縦線と、字の高さの真ん中の横線
const hPath = () => {
  const x = X.h
  const right = round(x + 11.4)
  return `M${x} -20V0M${right} -20V0M${x} -10H${right}`
}

// L。縦線と、底の横線（長さ 11.1）
const lPath = (x: number) => `M${x} -20V${-HALF}H${round(x + 11.1)}`

/*
  Λ。外の脚は字の底の両端から、平らに切った頂（幅 APEX）の両端へ。内の脚は外の脚から
  線の太さだけ内へ平行に引き、底と交わる所と、左右が交わる頂を計算で決める
  （脚の太さが字の線の太さとそろう）。x は左の足の端
*/
const LAMBDA = { width: 18.4, height: 20.3, apex: 1.8, stroke: STROKE }
const lambdaPath = (x = 0) => {
  const { width, height, apex, stroke } = LAMBDA
  const mid = width / 2
  const run = mid - apex / 2
  const length = Math.hypot(run, height)
  const [nx, ny] = [(height / length) * stroke, (run / length) * stroke]
  const foot = nx + run * (ny / height)
  const top = ny - height * ((mid - nx) / run)
  const at = (dx: number) => round(x + dx)
  return `M${at(0)} 0L${at(run)} ${-height}L${at(width - run)} ${-height}L${at(width)} 0L${at(width - foot)} 0L${at(mid)} ${round(top)}L${at(foot)} 0Z`
}

export const WORDMARK = {
  viewBox: `0 ${BOX.top} ${BOX.width} ${round(BOX.bottom - BOX.top)}`,
  // Λ は塗りの形
  lambda: lambdaPath(X.lambda),
  // ほかの字は同じ太さの線
  strokes: `${oPath()}${pPath()}${uPath()}${sPath()}${hPath()}${lPath(X.l1)}${lPath(X.l2)}`,
  stroke: STROKE,
} as const

/*
  印だけのとき（favicon・iPhone のホーム画面）は Λ を1つで使う。字の中でいちばん形が立ち、
  16px のタブでも潰れない。

  数は 1024px で作図したアイコンの比（角を丸めた四角の辺 824 に、角の半径 184・Λ の高さ 426）を、
  字の格子（Λ の高さ 20.3）に直したもの。地は上から下へ暗くなる墨（上 #3a3a3c・下 #0e0e10。
  四角の上端から下端まで）
*/
export const ICON = {
  edge: 39.3,
  radius: 8.78,
  ground: [
    { offset: 0, color: '#3a3a3c' },
    { offset: 1, color: '#0e0e10' },
  ],
} as const

/*
  素材のファイルの文字と地に焼き込む色。ファイルは貼る先の字の色を継げない
  （currentColor が効くのはページに直に描いた SVG だけで、<img> や favicon では黒になる）ので、
  色を決め打つ。サイトの塗りの押し手と同じ組——墨の面（--mono）に白い字（--accent-ink）。
  貼る先の地が白でも黒でも札として立つ（test/theme.test.ts が :root の段と突き合わせる）
*/
export const LOGO_COLORS = { ink: '#ffffff', ground: '#222226' } as const

const svg = (viewBox: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><title>OpusHall</title>${body}</svg>\n`

const wordmarkPaths = (ink: string) =>
  `<path d="${WORDMARK.lambda}" fill="${ink}"/>` +
  `<path d="${WORDMARK.strokes}" fill="none" stroke="${ink}" stroke-width="${WORDMARK.stroke}"/>`

// ワードマークのファイル。暗い地に貼る素材
export const wordmarkSvg = () => svg(WORDMARK.viewBox, wordmarkPaths(LOGO_COLORS.ink))

/*
  アイコン（favicon.svg と、favicon・iPhone のホーム画面の PNG）。墨の地（ICON）に白い Λ を
  真ん中に載せる——地を敷くのは、字が白いから（透明のままだと明るいタブの帯で字が消える）。
  - favicon（rounded）は角を丸め、角の外は透明。枠いっぱいに描く（作図のアイコンの
    まわりの透明な余白は持たない。16px のタブでは Λ が細るだけ）
  - iPhone のホーム画面（square）は角を丸めない。iOS が同じ角丸で切り抜き、透明の角は
    黒く塗るので、こちらで丸めると黒い角が覗く
*/
export const iconSvg = (shape: 'rounded' | 'square' = 'rounded') => {
  const half = round(ICON.edge / 2)
  const corner = shape === 'rounded' ? ` rx="${ICON.radius}"` : ''
  const stops = ICON.ground
    .map((stop) => `<stop offset="${stop.offset}" stop-color="${stop.color}"/>`)
    .join('')
  return svg(
    `${-half} ${-half} ${ICON.edge} ${ICON.edge}`,
    `<defs><linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>` +
      `<rect x="${-half}" y="${-half}" width="${ICON.edge}" height="${ICON.edge}"${corner} fill="url(#ground)"/>` +
      // Λ の箱の中心を枠の中心へ（字の格子は原点が左下）
      `<path d="${lambdaPath()}" transform="translate(${-LAMBDA.width / 2} ${round(LAMBDA.height / 2)})" fill="${LOGO_COLORS.ink}"/>`,
  )
}

/*
  共有カード（og:image。1200×630）の SVG。サイトの1枚で、個人の名前や顔は焼き込まない
  （空の DB で個人の情報を公開しない。人の名前はページの <title> と本文が言う）。
  ワードマークを左に大きく、下にサイトの所在（opushall.dev）を置く。字は輪郭で描くので、
  書き出す環境の書体に左右されない——所在だけはワードマークと同じ線の字ではないので、
  scripts/logo/export.mjs が HTML の字として重ねて撮る
*/
export const CARD = { width: 1200, height: 630, pad: 96, wordmarkHeight: 72 } as const
export const cardSvg = () => {
  const scale = round(CARD.wordmarkHeight / (BOX.bottom - BOX.top))
  return svg(
    `0 0 ${CARD.width} ${CARD.height}`,
    `<rect width="${CARD.width}" height="${CARD.height}" fill="${LOGO_COLORS.ground}"/>` +
      `<g transform="translate(${CARD.pad} ${round(CARD.height / 2 + CARD.wordmarkHeight / 2 - BOX.bottom * scale)}) scale(${scale})">${wordmarkPaths(LOGO_COLORS.ink)}</g>`,
  )
}
