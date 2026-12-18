/*
  OpusHall のロゴ（ここが正）。ページのロゴは src/ui/icons.tsx の Wordmark がここから直に
  SVG を描く。素材のファイル（public/assets の opushall-wordmark.svg・favicon.svg と、
  favicon・iPhone のホーム画面・共有カードの PNG）は scripts/logo/export.mjs がここから書き出す。

  ロゴは「字で組む OPUSHΛLL」。横棒の無い A（Λ）と、線の太さをそろえた幾何の大文字。
  絵も飾りも持たない——O はただの輪で、字はどれも同じ太さの線と、Λ の塗りだけ。
  上の帯・ログイン・読み込みの幕・共有カード・素材のどれもこの1つの形で、大きさで形を
  変えない。

  字の形（線の太さ・弧・Λ の頂・丸い字のはみ出し）は src/ui/letters.ts が正で、英字の
  見出しの書体 OpusHall Display と同じ字を描く。ここが決めるのは並べ方（字間）と、印・
  共有カード・素材の色。JSX を持たない（scripts から読むため）。
*/

import { LETTERS, lambdaShape } from './letters'

const round = (value: number) => Math.round(value * 1000) / 1000

// 線の太さ（見出しの書体 OpusHall Display の 500 と同じ）
const STROKE = 2.6

/*
  字の置き場（字の外形の左端の x）。字の形は letters.ts が正で、ここが決めるのは並べ方
  ——字間は字の高さの 0.3 前後を土台に、組み合わせごとに目で詰める。脚の開いた Λ の両脇と、
  右の空いた L のあとはいちばん詰める（足の所で測ると、上が広く空いて見える）
*/
const X = { o: 0, p: 26.2, u: 44.55, s: 63.35, h: 82.35, lambda: 100.35, l1: 122.75, l2: 139.75 }

// 字の箱（上の帯・ログイン画面のワードマークは、この箱の高さで置く）。右端は2つめの L の横線の端
const BOX = {
  top: -20.31,
  bottom: 0.31,
  width: round(X.l2 + LETTERS.L.width(STROKE)),
}

const strokesOf = (letter: keyof typeof LETTERS, x: number) =>
  LETTERS[letter].draw(STROKE, x).strokes

export const WORDMARK = {
  viewBox: `0 ${BOX.top} ${BOX.width} ${round(BOX.bottom - BOX.top)}`,
  // Λ は塗りの形
  lambda: lambdaShape(STROKE, X.lambda),
  // ほかの字は同じ太さの線
  strokes: [
    strokesOf('O', X.o),
    strokesOf('P', X.p),
    strokesOf('U', X.u),
    strokesOf('S', X.s),
    strokesOf('H', X.h),
    strokesOf('L', X.l1),
    strokesOf('L', X.l2),
  ].join(''),
  stroke: STROKE,
} as const

/*
  印だけのとき（favicon・iPhone のホーム画面・Projects の OpusHall のアイコン）は、入れ子の Λ。
  ロゴの Λ を3つ、同じ傾きのまま内へ重ねた形で、切妻の広間（Hall）を内から見た奥行き
  （持ち主が見比べて選んだ）。直線だけで、頂は尖らせ、足は地の線で水平に切る（ロゴの Λ と
  同じ足）。真ん中の Λ だけ白を沈めて、3本が1つの塊に潰れないようにする——16px のタブでも
  外と内の Λ が見分けられる。

  数は 1024px の作図の単位（角を丸めた四角の辺 824・角の半径 184）。Λ は外の足の外側の x
  （feet。外から内へ）で決まり、高さは傾き（rise = 高さ / 半幅）から出るので、3つは平行に並ぶ。
  線の幅（width）は横に測る。地は上から下へ暗くなる墨（上 #3a3a3c・下 #0e0e10。四角の上端から
  下端まで）。足の線（base）を真ん中より下に置くのは、三角は重さが下に寄り、箱の真ん中に
  置くと沈んで見えるから
*/
export const ICON = {
  edge: 824,
  radius: 184,
  ground: [
    { offset: 0, color: '#3a3a3c' },
    { offset: 1, color: '#0e0e10' },
  ],
  feet: [275, 185, 95],
  width: 50,
  rise: 1.88,
  base: 210,
  // 真ん中の Λ の白の濃さ
  dim: 0.42,
} as const

// 入れ子の Λ の1つ。外の足の外側の x（outer）から、外の縁と内の縁の6点を結ぶ
const chevron = (outer: number) => {
  const { base, rise, width } = ICON
  const inner = outer - width
  const at = (x: number, y: number) => `${round(x)} ${round(y)}`
  return (
    `M${at(-outer, base)}L${at(0, base - rise * outer)}L${at(outer, base)}` +
    `L${at(inner, base)}L${at(0, base - rise * inner)}L${at(-inner, base)}Z`
  )
}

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
  アイコン（favicon.svg と、favicon・iPhone のホーム画面の PNG）。墨の地（ICON）に白い入れ子の
  Λ を載せる——地を敷くのは、Λ が白いから（透明のままだと明るいタブの帯で Λ が消える）。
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
  const [outer = 0, middle = 0, inner = 0] = ICON.feet
  return svg(
    `${-half} ${-half} ${ICON.edge} ${ICON.edge}`,
    `<defs><linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>` +
      `<rect x="${-half}" y="${-half}" width="${ICON.edge}" height="${ICON.edge}"${corner} fill="url(#ground)"/>` +
      `<path d="${chevron(outer)}${chevron(inner)}" fill="${LOGO_COLORS.ink}"/>` +
      `<path d="${chevron(middle)}" fill="${LOGO_COLORS.ink}" fill-opacity="${ICON.dim}"/>`,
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
