/*
  OpusHall の字の形（ここが正）。ロゴ（src/ui/logo.ts）と、英字の見出し・札の書体
  OpusHall Display（scripts/font/build.mjs が public/assets に書き出す）が、同じ字をここから描く。
  ロゴの O・P・U・S・Λ・H・L は、この字を線の太さ 2.6 で並べたもの。

  決まりは4つで、どの字もこれだけで組む——
  - 線の太さは字の中で一定（s）。曲線は正円の弧（S だけは上下2つの楕円）
  - 線の端は線に直角に切る（butt）。角は尖らせる（miter）。斜めの線の端は、字の箱の
    上と下の線で水平に切る（Λ の足と同じ。直角に切ると、片方の角が字の底より下へ出る）
  - A は横棒の無い Λ。頂は平らに切る（幅 1.8。尖らせると頂に黒いくさびができる）
  - 丸い字（O・C・G・Q・S・U の底・数字）と Λ の頂は、字の高さから 0.3 はみ出させる。
    そろえると、丸と尖りのほうが小さく見える

  字の高さ 20 の格子（原点は字の左の外形の端と字の底。上が負）。線の芯は字の箱から
  線の太さの半分だけ内に置くので、太さを変えても字の外形（高さと幅）は変わらない。
  JSX を持たない（scripts から読むため）。
*/

const round = (value: number) => Math.round(value * 1000) / 1000

export const CAP = 20
// 丸い字と頂のはみ出し
const OVER = 0.3

type Point = readonly [number, number]
const at = ([x, y]: Point) => `${round(x)} ${round(y)}`
const polyline = (first: Point, ...rest: Point[]) =>
  `M${at(first)}${rest.map((point) => `L${at(point)}`).join('')}`
const polygon = (first: Point, ...rest: Point[]) => `${polyline(first, ...rest)}Z`

/*
  1つの字の描き方。strokes は太さ s の線（端は直角・角は尖らせる）、fills は塗りの形。
  描いたあと、字の箱（x は 0〜width、y は top〜bottom）の外を切り落とす——斜めの線の端と、
  鋭い角の尖りを、箱の線で水平・垂直に切る。
*/
export type Drawn = {
  strokes: string
  fills: string
  top: number
  bottom: number
  // 箱を横に広げる（Q の尾・Ī の長音記号のように、字の幅の外へ出してよいもの）
  left?: number
  right?: number
}

export type Letter = {
  width: (s: number) => number
  // 左右の空き（字の送りは 空き + 幅 + 空き）
  side: readonly [number, number]
  draw: (s: number, x: number) => Drawn
}

const flat = { top: -CAP, bottom: 0 } as const
const roundTop = { top: -CAP - OVER, bottom: OVER } as const

/*
  斜めの線の芯の端を、線の外形の縁が決まった x に来るように決める。斜めの線は水平に
  切るので、高さ y での線の横幅の半分は (s / 2) × 線の長さ / 線の高さ。from は動かさない
  端、edge は縁を合わせる x、side は合わせる縁（左か右）
*/
const toEdge = (from: Point, y: number, edge: number, side: -1 | 1, s: number): Point => {
  const dy = Math.abs(y - from[1])
  let x = edge - (side * s) / 2
  for (let i = 0; i < 30; i++) {
    const half = ((s / 2) * Math.hypot(x - from[0], dy)) / dy
    x = edge - side * half
  }
  return [x, y]
}

/*
  上の縁と下の縁で切る斜めの線。上の端は縁が topEdge に、下の端は縁が bottomEdge に来る
  （それぞれの side の縁）。芯を箱の外まで伸ばしておき、箱で水平に切る
*/
const diagonal = (
  s: number,
  top: { x: number; side: -1 | 1 },
  bottom: { x: number; side: -1 | 1 },
  [yTop, yBottom]: readonly [number, number] = [-CAP, 0],
) => {
  let a: Point = [top.x, yTop]
  let b: Point = [bottom.x, yBottom]
  for (let i = 0; i < 30; i++) {
    a = toEdge(b, yTop, top.x, top.side, s)
    b = toEdge(a, yBottom, bottom.x, bottom.side, s)
  }
  return polyline(extend(b, a), extend(a, b))
}

// from から to へ向かう線を、to の先へ縦に 2 だけ伸ばす（箱で切る分）
const extend = (from: Point, to: Point): Point => {
  const dy = to[1] - from[1]
  const k = 2 / Math.abs(dy)
  return [to[0] + (to[0] - from[0]) * k, to[1] + dy * k]
}

/*
  Λ。外の脚は字の底の両端から、平らに切った頂（幅 1.8）の両端へ。内の脚は外の脚から
  線の太さだけ内へ平行に引き、底と交わる所と、左右が交わる頂を計算で決める（脚の太さが
  字の線の太さとそろう）。塗りの形で描く——線で描くと足の切り口が脚に直角になり、片方の
  角が字の底より下へ出る。flip は上下を返した V
*/
const LAMBDA = { width: 18.4, height: CAP + OVER, apex: 1.8 }
const lambdaFeet = (s: number, width = LAMBDA.width) => {
  const { height, apex } = LAMBDA
  const mid = width / 2
  const run = mid - apex / 2
  const length = Math.hypot(run, height)
  const [nx, ny] = [(height / length) * s, (run / length) * s]
  return { mid, run, foot: nx + run * (ny / height), top: ny - height * ((mid - nx) / run) }
}
export const lambdaShape = (s: number, x = 0, width = LAMBDA.width, flip = false) => {
  const { height } = LAMBDA
  const { mid, run, foot, top } = lambdaFeet(s, width)
  const y = (value: number) => (flip ? -CAP - value : value)
  const first: Point = [x, y(0)]
  const rest: Point[] = [
    [x + run, y(-height)],
    [x + width - run, y(-height)],
    [x + width, y(0)],
    [x + width - foot, y(0)],
    [x + mid, y(top)],
    [x + foot, y(0)],
  ]
  return polygon(first, ...rest)
}

// 縦の線の芯（字の左の縦線と右の縦線）
const stems = (s: number, x: number, width: number) => [x + s / 2, x + width - s / 2] as const

/*
  字。幅は外形の幅（線の太さを変えても同じ）。ロゴの字（O P U S H Λ L）は、ロゴの
  並べ方の数（字の芯の位置）から、外形の左端を引いた形で描いている
*/
const O: Letter = {
  width: () => 2 * (CAP / 2 + OVER),
  side: [1.8, 1.8],
  draw: (s, x) => {
    const radius = CAP / 2 + OVER - s / 2
    const [left, right] = stems(s, x, 2 * (CAP / 2 + OVER))
    return {
      strokes: `M${round(left)} -10A${round(radius)} ${round(radius)} 0 1 0 ${round(right)} -10A${round(radius)} ${round(radius)} 0 1 0 ${round(left)} -10Z`,
      fills: '',
      ...roundTop,
    }
  },
}

// P。縦線の頂から右へ出て、弧で戻る（膨らみの底は字の高さの半ばより少し下）
const pBowl = (s: number, x: number, width: number) => {
  const half = s / 2
  const bowl = (12.3 - s) / 2
  const reach = x + width - half - bowl
  return { bowl, reach, bottom: -CAP + half + bowl * 2 }
}
const P: Letter = {
  width: () => 12.95,
  side: [2.2, 1.6],
  draw: (s, x) => {
    const stem = x + s / 2
    const { bowl, reach, bottom } = pBowl(s, x, 12.95)
    return {
      strokes: `M${round(stem)} 0V${round(-CAP + s / 2)}H${round(reach)}A${round(bowl)} ${round(bowl)} 0 0 1 ${round(reach)} ${round(bottom)}H${round(stem)}`,
      fills: '',
      ...flat,
    }
  },
}

// U。2本の縦線を、底で半円がつなぐ（底は 0.3 はみ出す）
const uBowl = (s: number, width: number) => {
  const radius = (width - s) / 2
  return { radius, turn: -radius - s / 2 + OVER }
}
const U: Letter = {
  width: () => 13.2,
  side: [2.2, 2.2],
  draw: (s, x) => {
    const [left, right] = stems(s, x, 13.2)
    const { radius, turn } = uBowl(s, 13.2)
    return {
      strokes: `M${round(left)} -20V${round(turn)}A${round(radius)} ${round(radius)} 0 0 0 ${round(right)} ${round(turn)}V-20`,
      fills: '',
      top: -CAP,
      bottom: OVER,
    }
  },
}

// S。上下2つの楕円の弧をつないだ形。両端は弧の上で、楕円の中心から同じ向きに切る
const S: Letter = {
  width: () => 13.2,
  side: [1.8, 1.8],
  draw: (s, x) => {
    const rx = (13.2 - s) / 2
    const ry = (CAP / 2 + OVER - s / 2) / 2
    const cx = x + s / 2 + rx
    const [upper, lower] = [-10 - ry, -10 + ry]
    const [ex, ey] = [rx * (4.68 / 5.3), ry * (2.11 / 4.5)]
    const radii = `${round(rx)} ${round(ry)}`
    return {
      strokes: `M${round(cx + ex)} ${round(upper - ey)}A${radii} 0 0 0 ${round(cx - rx)} ${round(upper)}A${radii} 0 0 0 ${round(cx)} -10A${radii} 0 0 1 ${round(cx + rx)} ${round(lower)}A${radii} 0 0 1 ${round(cx - ex)} ${round(lower + ey)}`,
      fills: '',
      ...roundTop,
    }
  },
}

// H。2本の縦線と、字の高さの真ん中の横線
const H: Letter = {
  width: () => 14,
  side: [2.2, 2.2],
  draw: (s, x) => {
    const [left, right] = stems(s, x, 14)
    return {
      strokes: `M${round(left)} -20V0M${round(right)} -20V0M${round(left)} -10H${round(right)}`,
      fills: '',
      ...flat,
    }
  },
}

// L。縦線と、底の横線
const L: Letter = {
  width: () => 12.4,
  side: [2.2, 0.9],
  draw: (s, x) => ({
    strokes: `M${round(x + s / 2)} -20V${round(-s / 2)}H${round(x + 12.4)}`,
    fills: '',
    ...flat,
  }),
}

const A: Letter = {
  width: () => LAMBDA.width,
  side: [0.6, 0.6],
  draw: (s, x) => ({ strokes: '', fills: lambdaShape(s, x), top: -CAP - OVER, bottom: 0 }),
}

const V: Letter = {
  width: () => 17,
  side: [0.6, 0.6],
  draw: (s, x) => ({ strokes: '', fills: lambdaShape(s, x, 17, true), top: -CAP, bottom: OVER }),
}

/*
  M と W は Λ（V）を2つ、内側の足を重ねて並べる。真ん中の頂は字の底（W は字の上）まで届く
*/
const twin = (s: number, x: number, flip: boolean) => {
  const width = 13.4
  const { foot } = lambdaFeet(s, width)
  return `${lambdaShape(s, x, width, flip)}${lambdaShape(s, x + width - foot, width, flip)}`
}
const twinWidth = (s: number) => 2 * 13.4 - lambdaFeet(s, 13.4).foot
const M: Letter = {
  width: twinWidth,
  side: [0.8, 0.8],
  draw: (s, x) => ({ strokes: '', fills: twin(s, x, false), top: -CAP - OVER, bottom: 0 }),
}
const W: Letter = {
  width: twinWidth,
  side: [0.6, 0.6],
  draw: (s, x) => ({ strokes: '', fills: twin(s, x, true), top: -CAP, bottom: OVER }),
}

/*
  B。上の膨らみを下より小さくする（同じにすると、上が重く見える）。真ん中の横線は
  字の高さの半ばより少し上
*/
const B: Letter = {
  width: () => 13.6,
  side: [2.2, 1.8],
  draw: (s, x) => {
    const half = s / 2
    const stem = x + half
    const middle = -10.6
    const upper = (middle - (-CAP + half)) / 2
    const lower = (-half - middle) / 2
    const upperReach = x + 12.8 - half - upper
    const lowerReach = x + 13.6 - half - lower
    return {
      strokes:
        `M${round(stem)} 0V${round(-CAP + half)}H${round(upperReach)}A${round(upper)} ${round(upper)} 0 0 1 ${round(upperReach)} ${round(middle)}H${round(stem)}` +
        `M${round(stem)} ${round(middle)}H${round(lowerReach)}A${round(lower)} ${round(lower)} 0 0 1 ${round(lowerReach)} ${round(-half)}H${round(stem)}`,
      fills: '',
      ...flat,
    }
  },
}

// C・G。O の輪を右で開く（両端は輪に直角——中心から 45° の向き）
const openRing = (s: number, x: number) => {
  const outer = CAP / 2 + OVER
  const radius = outer - s / 2
  const cx = x + outer
  const [dx, dy] = [radius * Math.SQRT1_2, radius * Math.SQRT1_2]
  return { outer, radius, cx, dx, dy }
}
const C: Letter = {
  width: () => (CAP / 2 + OVER) * (1 + Math.SQRT1_2),
  side: [1.8, 1.2],
  draw: (s, x) => {
    const { radius, cx, dx, dy } = openRing(s, x)
    return {
      strokes: `M${round(cx + dx)} ${round(-10 - dy)}A${round(radius)} ${round(radius)} 0 1 0 ${round(cx + dx)} ${round(-10 + dy)}`,
      fills: '',
      ...roundTop,
    }
  },
}
// G。C の下の端を真横（字の高さの半ば）まで回し、そこから中へ横線を入れる
const G: Letter = {
  width: () => 2 * (CAP / 2 + OVER),
  side: [1.8, 1.8],
  draw: (s, x) => {
    const { radius, cx, dx, dy } = openRing(s, x)
    return {
      strokes: `M${round(cx + dx)} ${round(-10 - dy)}A${round(radius)} ${round(radius)} 0 1 0 ${round(cx + radius)} -10H${round(cx + 0.6)}`,
      fills: '',
      ...roundTop,
    }
  },
}
// Q。O に、右下へ抜ける尾（輪の中から出て輪を横切り、字の底の少し下で水平に切る）
const Q: Letter = {
  width: () => 2 * (CAP / 2 + OVER),
  side: [1.8, 1.0],
  draw: (s, x) => {
    const ring = O.draw(s, x)
    const cx = x + CAP / 2 + OVER
    const from: Point = [cx + 2.2, -7.2]
    const right = x + 2 * (CAP / 2 + OVER) + 1.6
    const end = toEdge(from, 1.6, right, 1, s)
    return {
      strokes: `${ring.strokes}${polyline(from, extend(from, end))}`,
      fills: '',
      top: -CAP - OVER,
      bottom: 1.6,
      right,
    }
  },
}

// D。縦線・上の横線・半円・下の横線で閉じる
const D: Letter = {
  width: () => 17.6,
  side: [2.2, 1.8],
  draw: (s, x) => {
    const half = s / 2
    const radius = (CAP - s) / 2
    const reach = x + 17.6 - half - radius
    return {
      strokes: `M${round(x + half)} ${round(-half)}V${round(-CAP + half)}H${round(reach)}A${round(radius)} ${round(radius)} 0 0 1 ${round(reach)} ${round(-half)}Z`,
      fills: '',
      ...flat,
    }
  },
}

// E・F。L と同じ横線の長さ。真ん中の横線は少し短く
const E: Letter = {
  width: () => 12.4,
  side: [2.2, 1.2],
  draw: (s, x) => {
    const half = s / 2
    return {
      strokes: `M${round(x + 12.4)} ${round(-CAP + half)}H${round(x + half)}V${round(-half)}H${round(x + 12.4)}M${round(x + half)} -10H${round(x + 11.2)}`,
      fills: '',
      ...flat,
    }
  },
}
const F: Letter = {
  width: () => 12.4,
  side: [2.2, 1.0],
  draw: (s, x) => {
    const half = s / 2
    return {
      strokes: `M${round(x + 12.4)} ${round(-CAP + half)}H${round(x + half)}V0M${round(x + half)} -10H${round(x + 11.2)}`,
      fills: '',
      ...flat,
    }
  },
}

const I: Letter = {
  width: (s) => s,
  side: [2.2, 2.2],
  draw: (s, x) => ({ strokes: `M${round(x + s / 2)} -20V0`, fills: '', ...flat }),
}

// J。U の右半分——縦線が底で半円に曲がり、左の端は上向きに切る
const J: Letter = {
  width: () => 11.2,
  side: [1.2, 2.2],
  draw: (s, x) => {
    const [left, right] = stems(s, x, 11.2)
    const { radius, turn } = uBowl(s, 11.2)
    return {
      strokes: `M${round(right)} -20V${round(turn)}A${round(radius)} ${round(radius)} 0 0 1 ${round(left)} ${round(turn)}`,
      fills: '',
      top: -CAP,
      bottom: OVER,
    }
  },
}

/*
  K。縦線と、縦線の少し下から右上・右下へ伸ばす2本（つなぎ目は尖らせ、縦線の外へ出た
  尖りは箱で切る）
*/
const K: Letter = {
  width: () => 13.6,
  side: [2.2, 0.6],
  draw: (s, x) => {
    const stem = x + s / 2
    const joint: Point = [stem + 0.3, -8.8]
    const up = toEdge(joint, -CAP, x + 13.6, 1, s)
    const down = toEdge(joint, 0, x + 13.6, 1, s)
    return {
      strokes: `M${round(stem)} -20V0${polyline(extend(joint, up), joint, extend(joint, down))}`,
      fills: '',
      ...flat,
    }
  },
}

// N。2本の縦線と、左上から右下への斜めの線（上と下で水平に切る）
const N: Letter = {
  width: () => 15,
  side: [2.2, 2.2],
  draw: (s, x) => {
    const [left, right] = stems(s, x, 15)
    return {
      strokes: `M${round(left)} -20V0M${round(right)} -20V0${diagonal(s, { x, side: -1 }, { x: x + 15, side: 1 })}`,
      fills: '',
      ...flat,
    }
  },
}

// R。P の膨らみの底から、右下へ脚を出す
const R: Letter = {
  width: () => 13.4,
  side: [2.2, 0.8],
  draw: (s, x) => {
    const stem = x + s / 2
    const { bowl, reach, bottom } = pBowl(s, x, 12.95)
    const joint: Point = [reach - 0.4, bottom]
    const foot = toEdge(joint, 0, x + 13.4, 1, s)
    return {
      strokes: `M${round(stem)} 0V${round(-CAP + s / 2)}H${round(reach)}A${round(bowl)} ${round(bowl)} 0 0 1 ${round(reach)} ${round(bottom)}H${round(stem)}${polyline(joint, extend(joint, foot))}`,
      fills: '',
      ...flat,
    }
  },
}

// T。上の横線と、真ん中の縦線
const T: Letter = {
  width: () => 14.4,
  side: [0.8, 0.8],
  draw: (s, x) => {
    const top = -CAP + s / 2
    return {
      strokes: `M${round(x)} ${round(top)}H${round(x + 14.4)}M${round(x + 7.2)} ${round(top)}V0`,
      fills: '',
      ...flat,
    }
  },
}

// X。左上から右下、右上から左下の2本（上と下で水平に切る）
const X: Letter = {
  width: () => 16,
  side: [0.6, 0.6],
  draw: (s, x) => ({
    strokes:
      diagonal(s, { x, side: -1 }, { x: x + 16, side: 1 }) +
      diagonal(s, { x: x + 16, side: 1 }, { x, side: -1 }),
    fills: '',
    ...flat,
  }),
}

// Y。左上・右上から真ん中の少し下で合わさる2本と、そこから下への縦線
const Y: Letter = {
  width: () => 16.4,
  side: [0.6, 0.6],
  draw: (s, x) => {
    const joint: Point = [x + 8.2, -8.6]
    const left = toEdge(joint, -CAP, x, -1, s)
    const right = toEdge(joint, -CAP, x + 16.4, 1, s)
    return {
      strokes: `${polyline(extend(joint, left), joint, extend(joint, right))}M${round(joint[0])} ${round(joint[1])}V0`,
      fills: '',
      ...flat,
    }
  },
}

// Z。上と下の横線と、右上から左下への斜めの線
const Z: Letter = {
  width: () => 14,
  side: [1.2, 1.2],
  draw: (s, x) => {
    const half = s / 2
    return {
      strokes:
        `M${round(x)} ${round(-CAP + half)}H${round(x + 14)}M${round(x)} ${round(-half)}H${round(x + 14)}` +
        diagonal(s, { x: x + 14, side: 1 }, { x, side: -1 }),
      fills: '',
      ...flat,
    }
  },
}

/*
  数字。どれも同じ送り（表の数が縦にそろう。札の数は tabular-nums で並べる）。
  幅 13.2 の中に描き、狭い 1 は真ん中に置く
*/
const DIGIT = 13.2
const digit = (draw: Letter['draw']): Letter => ({
  width: () => DIGIT,
  side: [1.6, 1.6],
  draw,
})

// 0。O と見分けるため、細い長円（上下の半円を縦線でつなぐ）
const zero = digit((s, x) => {
  const [left, right] = stems(s, x, DIGIT)
  const radius = (DIGIT - s) / 2
  const [top, bottom] = [-CAP - OVER + s / 2 + radius, OVER - s / 2 - radius]
  return {
    strokes: `M${round(left)} ${round(top)}A${round(radius)} ${round(radius)} 0 0 1 ${round(right)} ${round(top)}V${round(bottom)}A${round(radius)} ${round(radius)} 0 0 1 ${round(left)} ${round(bottom)}Z`,
    fills: '',
    ...roundTop,
  }
})

// 1。縦線と、頂から左下へ下ろす旗
const one = digit((_s, x) => {
  const stem = x + DIGIT / 2 + 1.4
  return {
    strokes: `${polyline([stem - 5.4, -14.6], [stem, -20])}V0`,
    fills: '',
    ...flat,
  }
})

/*
  円の外の点から円へ引いた接線の、接する点（side は円の中心から見て点の右か左か）
*/
const tangent = (from: Point, center: Point, radius: number, side: -1 | 1): Point => {
  const [dx, dy] = [from[0] - center[0], from[1] - center[1]]
  const distance = Math.hypot(dx, dy)
  const angle = Math.atan2(dy, dx) + side * Math.acos(radius / distance)
  return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]
}

// 2。上の弧から、接線で左下の角へ下り、底の横線
const two = digit((s, x) => {
  const radius = (DIGIT - s) / 2
  const center: Point = [x + DIGIT / 2, -CAP - OVER + s / 2 + radius]
  const corner: Point = [x + s / 2, -s / 2]
  const touch = tangent(corner, center, radius, -1)
  const start: Point = [center[0] - radius * Math.cos(0.35), center[1] + radius * Math.sin(0.35)]
  return {
    strokes: `M${at(start)}A${round(radius)} ${round(radius)} 0 1 1 ${at(touch)}L${at(corner)}H${round(x + DIGIT)}`,
    fills: '',
    top: -CAP - OVER,
    bottom: 0,
  }
})

// 3。B の右半分——上下2つの弧（上を小さく）を、真ん中の短い横線でつなぐ。左は開ける
const three = digit((s, x) => {
  const half = s / 2
  const joint = -10.8
  const upper = (joint - (-CAP - OVER + half)) / 2
  const lower = (OVER - half - joint) / 2
  const cx = x + DIGIT - half - lower
  const open = (cy: number, radius: number, angle: number): Point => [
    cx - radius * Math.cos(angle),
    cy + radius * Math.sin(angle),
  ]
  const start = open(joint - upper, upper, -0.42)
  const end = open(joint + lower, lower, 0.42)
  return {
    strokes:
      `M${at(start)}A${round(upper)} ${round(upper)} 0 1 1 ${round(cx)} ${round(joint)}H${round(cx - 1.8)}` +
      `M${round(cx - 1.8)} ${round(joint)}H${round(cx)}A${round(lower)} ${round(lower)} 0 1 1 ${at(end)}`,
    fills: '',
    ...roundTop,
  }
})

// 4。縦線の頂から左下へ斜めの線、そこから右への横線
const four = digit((_s, x) => {
  const stem = x + DIGIT - 3.4
  return {
    strokes: `M${round(stem)} 0V-20L${round(x)} -6.4H${round(x + DIGIT)}`,
    fills: '',
    ...flat,
  }
})

// 5。上の横線・左の短い縦線・下の大きな弧
const five = digit((s, x) => {
  const half = s / 2
  const radius = 5.9 - half
  const center: Point = [x + DIGIT - half - radius, OVER - half - radius]
  const top = center[1] - radius
  const end: Point = [center[0] - radius * Math.cos(0.45), center[1] + radius * Math.sin(0.45)]
  return {
    strokes: `M${round(x + DIGIT - 0.4)} ${round(-CAP + half)}H${round(x + half + 0.6)}V${round(top)}H${round(center[0])}A${round(radius)} ${round(radius)} 0 1 1 ${at(end)}`,
    fills: '',
    top: -CAP,
    bottom: OVER,
  }
})

// 6。下の輪と、上から輪の左へ接して下りる斜めの線。9 はこれを上下左右に返したもの
const sixParts = (s: number, x: number) => {
  const radius = (DIGIT - s) / 2
  const center: Point = [x + DIGIT / 2, OVER - s / 2 - radius]
  const from: Point = [x + DIGIT / 2 + 1.8, -CAP]
  const at = tangent(from, center, radius, -1)
  // 接する点の少し先まで引いて、線の端を輪の線の中に埋める（端の角が輪の外へ覗かない）
  const length = Math.hypot(at[0] - from[0], at[1] - from[1])
  const touch: Point = [
    at[0] + ((at[0] - from[0]) / length) * 0.4,
    at[1] + ((at[1] - from[1]) / length) * 0.4,
  ]
  return { radius, center, from, touch }
}
const six = digit((s, x) => {
  const { radius, center, from, touch } = sixParts(s, x)
  const left = center[0] - radius
  const right = center[0] + radius
  return {
    strokes:
      `M${round(left)} ${round(center[1])}A${round(radius)} ${round(radius)} 0 1 0 ${round(right)} ${round(center[1])}A${round(radius)} ${round(radius)} 0 1 0 ${round(left)} ${round(center[1])}Z` +
      polyline(extend(touch, from), touch),
    fills: '',
    top: -CAP,
    bottom: OVER,
  }
})
const nine = digit((s, x) => {
  const { radius, center, from, touch } = sixParts(s, x)
  // 字の箱の真ん中（x + DIGIT / 2, -10）を中心に半回転
  const turn = ([px, py]: Point): Point => [2 * x + DIGIT - px, -CAP - py]
  const [c, f, t] = [turn(center), turn(from), turn(touch)]
  return {
    strokes:
      `M${round(c[0] - radius)} ${round(c[1])}A${round(radius)} ${round(radius)} 0 1 0 ${round(c[0] + radius)} ${round(c[1])}A${round(radius)} ${round(radius)} 0 1 0 ${round(c[0] - radius)} ${round(c[1])}Z` +
      polyline(extend(t, f), t),
    fills: '',
    top: -CAP - OVER,
    bottom: 0,
  }
})

// 7。上の横線と、右上から左下への斜めの線
const seven = digit((s, x) => {
  const half = s / 2
  const corner: Point = [x + DIGIT - half, -CAP + half]
  const foot = toEdge(corner, 0, x + 2.4, -1, s)
  return {
    strokes: `M${round(x)} ${round(-CAP + half)}L${at(corner)}L${at(extend(corner, foot))}`,
    fills: '',
    ...flat,
  }
})

// 8。上下2つの輪（上を小さく）。輪は真ん中で接する
const eight = digit((s, x) => {
  const half = s / 2
  const joint = -10.9
  const upper = (joint - (-CAP - OVER + half)) / 2
  const lower = (OVER - half - joint) / 2
  const cx = x + DIGIT / 2
  const ring = (cy: number, radius: number) =>
    `M${round(cx - radius)} ${round(cy)}A${round(radius)} ${round(radius)} 0 1 0 ${round(cx + radius)} ${round(cy)}A${round(radius)} ${round(radius)} 0 1 0 ${round(cx - radius)} ${round(cy)}Z`
  return {
    strokes: ring(joint - upper, upper) + ring(joint + lower, lower),
    fills: '',
    ...roundTop,
  }
})

// 記号。点は線の太さの四角
const square = (s: number, x: number, y: number) =>
  polygon([x, y - s / 2], [x + s, y - s / 2], [x + s, y + s / 2], [x, y + s / 2])

const period: Letter = {
  width: (s) => s,
  side: [1.6, 1.6],
  draw: (s, x) => ({ strokes: '', fills: square(s, x, -s / 2), ...flat }),
}
const colon: Letter = {
  width: (s) => s,
  side: [1.8, 1.8],
  draw: (s, x) => ({
    strokes: '',
    fills: square(s, x, -s / 2) + square(s, x, -13 - s / 2),
    ...flat,
  }),
}
const middleDot: Letter = {
  width: (s) => s,
  side: [2.2, 2.2],
  draw: (s, x) => ({ strokes: '', fills: square(s, x, -10), ...flat }),
}
const hyphen: Letter = {
  width: () => 7,
  side: [1.4, 1.4],
  draw: (_s, x) => ({ strokes: `M${round(x)} -9H${round(x + 7)}`, fills: '', ...flat }),
}
const apostrophe: Letter = {
  width: (s) => s,
  side: [1.6, 1.6],
  draw: (s, x) => ({ strokes: `M${round(x + s / 2)} -20V-14.6`, fills: '', ...flat }),
}
const slash: Letter = {
  width: () => 9,
  side: [0.4, 0.4],
  draw: (s, x) => ({
    strokes: diagonal(s, { x: x + 9, side: 1 }, { x, side: -1 }),
    fills: '',
    ...flat,
  }),
}
// 括弧。半径 20 の円の弧（字の高さより上下に 1 ずつ出し、両端は水平に切る）
const PAREN = { radius: 20, span: 11 }
const parenBulge = PAREN.radius - Math.sqrt(PAREN.radius ** 2 - PAREN.span ** 2)
const paren = (open: boolean): Letter => ({
  width: (s) => parenBulge + s + 0.6,
  side: open ? [1.8, 0.8] : [0.8, 1.8],
  draw: (s, x) => {
    const { radius, span } = PAREN
    // 膨らみの頂の芯（字の箱の縁から線の太さの半分だけ内）と、そこから半径ぶん離れた円の中心
    const crest = open ? x + s / 2 : x + parenBulge + 0.6 + s / 2
    const center = open ? crest + radius : crest - radius
    // 両端は箱（上下に span）より少し先まで描いて、箱で水平に切る
    const reach = span + 0.8
    const chord = Math.sqrt(radius ** 2 - reach ** 2)
    const end = open ? center - chord : center + chord
    return {
      strokes: `M${round(end)} ${round(-10 - reach)}A${radius} ${radius} 0 0 ${open ? 0 : 1} ${round(end)} ${round(-10 + reach)}`,
      fills: '',
      top: -10 - span,
      bottom: -10 + span,
    }
  },
})

const exclamation: Letter = {
  width: (s) => s,
  side: [2.2, 2.2],
  draw: (s, x) => ({
    strokes: `M${round(x + s / 2)} -20V-6.2`,
    fills: square(s, x, -s / 2),
    ...flat,
  }),
}
const question: Letter = {
  width: () => 11.6,
  side: [1.4, 1.4],
  draw: (s, x) => {
    const radius = (11.6 - s) / 2
    const center: Point = [x + 5.8, -CAP - OVER + s / 2 + radius]
    const stem = x + 5.8
    const start: Point = [center[0] - radius, center[1]]
    return {
      strokes: `M${at(start)}A${round(radius)} ${round(radius)} 0 1 1 ${round(stem)} ${round(center[1] + radius)}V-6.2`,
      fills: square(s, stem - s / 2, -s / 2),
      top: -CAP - OVER,
      bottom: 0,
    }
  },
}
const plus: Letter = {
  width: () => 11,
  side: [1.4, 1.4],
  draw: (_s, x) => ({
    strokes: `M${round(x)} -10H${round(x + 11)}M${round(x + 5.5)} -15.5V-4.5`,
    fills: '',
    ...flat,
  }),
}

/*
  矢印（→ ← ↗ ↑ ↓）。芯の線と、頭の2本の線。頭は直角（頭の線は芯から 45°）で、↗ の頭は
  横と縦の線になる。Λ の脚の傾き（芯から約 22°）にすると、線の太さに対して頭が細すぎて
  2本の線が1つの三角に塗りつぶれ、本文の大きさでは黒い点に見えた。先は尖らせ（miter と
  同じ形）、線の端は直角に切る。先の尖りが外形の端に来るように、頭の線の交わる点を内へ
  引く（引かないと、尖りのぶん矢印が長く見える）
*/
const LEG = Math.PI / 4
const ARROW = { length: 16, head: 7 }

/*
  向き angle（ラジアン。0 が右、y は下が正）の矢印を、外形の箱の真ん中が center に来るように
  描く。返すのは線と外形の箱。サイトの矢印の字と、管理画面の「別のタブで開く」の印が使う
*/
export const arrowShape = (s: number, angle: number, center: Point, { length, head } = ARROW) => {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)]
  // 芯に沿って u、芯に直角に v
  const local = (u: number, v: number): Point => [u * dx - v * dy, u * dy + v * dx]
  const tip = length - s / 2 / Math.sin(LEG)
  const back = tip - head * Math.cos(LEG)
  const spread = head * Math.sin(LEG)
  /*
    頭の線の端の角。side は上（1）か下（-1）の線、edge は外（1）か内（-1）の縁。線の端は
    線に直角に切るので、角は端の芯から線に直角に s / 2
  */
  const legEnd = (side: 1 | -1, edge: 1 | -1): readonly [number, number] => [
    back + edge * (s / 2) * Math.sin(LEG),
    side * (spread + edge * (s / 2) * Math.cos(LEG)),
  ]
  const ends = [legEnd(1, 1), legEnd(1, -1), legEnd(-1, -1), legEnd(-1, 1)] as const
  // 外形の角: 芯の始まりの両角・先の尖り・頭の線の端の角
  const corners = [
    local(0, s / 2),
    local(0, -s / 2),
    local(length, 0),
    ...ends.map(([u, v]) => local(u, v)),
  ]
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ]
  const [shiftX, shiftY] = [center[0] - (left + right) / 2, center[1] - (top + bottom) / 2]
  const place = (u: number, v: number): Point => {
    const [x, y] = local(u, v)
    return [x + shiftX, y + shiftY]
  }
  /*
    頭は塗りの形で描く（線で描くと、狭い V の内側の角で線の縁が折り返し、V の内が塗り
    つぶされた）。外の尖り → 上の線の端の外と内 → 内の角 → 下の線の端の内と外
  */
  const notch = tip - s / 2 / Math.sin(LEG)
  const [upOut, upIn, downIn, downOut] = ends.map(([u, v]) => place(u, v)) as [
    Point,
    Point,
    Point,
    Point,
  ]
  return {
    strokes: polyline(place(0, 0), place(notch, 0)),
    fills: polygon(place(length, 0), upOut, upIn, place(notch, 0), downIn, downOut),
    left: left + shiftX,
    right: right + shiftX,
    top: top + shiftY,
    bottom: bottom + shiftY,
  }
}

/*
  矢印の字。高さの真ん中は字の高さの真ん中より少し下（-9.5）——英字の小文字と和文の真ん中の
  あいだで、本文の書体の字に並べても浮かない
*/
const ARROW_AXIS = -9.5
const arrowLetter = (angle: number): Letter => {
  const width = (s: number) => {
    const { left, right } = arrowShape(s, angle, [0, 0])
    return right - left
  }
  return {
    width,
    side: [1.4, 1.4],
    draw: (s, x) => {
      const shape = arrowShape(s, angle, [x + width(s) / 2, ARROW_AXIS])
      // 箱は外形ちょうどより少しだけ広く（尖りの先を箱で削らない）
      return {
        strokes: shape.strokes,
        fills: shape.fills,
        top: shape.top - 0.01,
        bottom: shape.bottom + 0.01,
        left: shape.left - 0.01,
        right: shape.right + 0.01,
      }
    },
  }
}

// 長音記号つきの母音（ローマ字の名前の Ō・Ū ……）。字の上に横線
const macron = (base: Letter): Letter => ({
  width: base.width,
  side: base.side,
  draw: (s, x) => {
    const drawn = base.draw(s, x)
    const width = base.width(s)
    const length = Math.min(9, Math.max(5, width * 0.6))
    const left = x + (width - length) / 2
    return {
      ...drawn,
      strokes: `${drawn.strokes}M${round(left)} -23.8H${round(left + length)}`,
      top: -23.8 - s / 2,
      left: Math.min(x, left),
      right: Math.max(drawn.right ?? x + width, left + length),
    }
  },
})

export const LETTERS = { O, P, U, S, H, L, A } as const

/*
  書体に入れる字。小文字は大文字と同じ形にする（この書体は大文字だけの書体で、
  text-transform を付け忘れても小文字だけが別の書体に落ちない）
*/
export const GLYPHS: readonly { name: string; chars: string; letter: Letter }[] = [
  ...Object.entries({
    A,
    B,
    C,
    D,
    E,
    F,
    G,
    H,
    I,
    J,
    K,
    L,
    M,
    N,
    O,
    P,
    Q,
    R,
    S,
    T,
    U,
    V,
    W,
    X,
    Y,
    Z,
  }).map(([name, letter]) => ({ name, chars: `${name}${name.toLowerCase()}`, letter })),
  ...(
    [
      ['zero', zero],
      ['one', one],
      ['two', two],
      ['three', three],
      ['four', four],
      ['five', five],
      ['six', six],
      ['seven', seven],
      ['eight', eight],
      ['nine', nine],
    ] as const
  ).map(([name, letter], value) => ({ name, chars: `${value}`, letter })),
  { name: 'period', chars: '.', letter: period },
  { name: 'colon', chars: ':', letter: colon },
  { name: 'periodcentered', chars: '·', letter: middleDot },
  { name: 'hyphen', chars: '-‐–', letter: hyphen },
  { name: 'quotesingle', chars: "'’", letter: apostrophe },
  { name: 'slash', chars: '/', letter: slash },
  { name: 'parenleft', chars: '(', letter: paren(true) },
  { name: 'parenright', chars: ')', letter: paren(false) },
  { name: 'exclam', chars: '!', letter: exclamation },
  { name: 'question', chars: '?', letter: question },
  { name: 'plus', chars: '+', letter: plus },
  { name: 'arrowright', chars: '→', letter: arrowLetter(0) },
  { name: 'arrowleft', chars: '←', letter: arrowLetter(Math.PI) },
  { name: 'arrowup', chars: '↑', letter: arrowLetter(-Math.PI / 2) },
  { name: 'arrowdown', chars: '↓', letter: arrowLetter(Math.PI / 2) },
  { name: 'uni2197', chars: '↗', letter: arrowLetter(-Math.PI / 4) },
  { name: 'Amacron', chars: 'Āā', letter: macron(A) },
  { name: 'Emacron', chars: 'Ēē', letter: macron(E) },
  { name: 'Imacron', chars: 'Īī', letter: macron(I) },
  { name: 'Omacron', chars: 'Ōō', letter: macron(O) },
  { name: 'Umacron', chars: 'Ūū', letter: macron(U) },
]

// 語と語のあいだ
export const SPACE = 7
