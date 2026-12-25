/*
  アイコンはインライン SVG のみ。絵文字は使わない。currentColor を継ぐので、置いた
  場所の文字色になる。
*/

import { arrowShape } from './letters'
import { WORDMARK } from './logo'

/*
  ワードマーク（OPUSMEUM）。形は logo.ts が正で、字の色を継ぐ（currentColor）。大きさは CSS の
  高さで決める（幅は viewBox の縦横比から）。上の帯・ログイン画面・読み込みの幕が同じ1つを
  置く（class だけ替える）。読み上げには出さない——名前は置く側が字で持つ
  （.sr-only の OpusMeum）
*/
export const Wordmark = ({ class: className }: { class: string }) => (
  <svg
    class={className}
    viewBox={WORDMARK.viewBox}
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <path d={WORDMARK.fills} />
    <path d={WORDMARK.strokes} fill="none" stroke="currentColor" stroke-width={WORDMARK.stroke} />
  </svg>
)

/*
  管理画面の印（鉛筆・ごみ箱・別のタブ）と足元のメールの印。ロゴの字と同じ決まりで描く——
  線の太さは1つ（16 の格子で 1.5。14px で字の高さに対するロゴの線の比とそろう）、線の端は
  直角に切り（butt）、角は尖らせる（miter）。線は直線だけで、丸めない。サービスの印
  （GitHub・Instagram・X・Discord）はそれぞれの形のまま
*/
const ICON_STROKE = 1.5
const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': `${ICON_STROKE}`,
  'stroke-linecap': 'butt' as const,
  'stroke-linejoin': 'miter' as const,
}

const round = (value: number) => Math.round(value * 100) / 100
const pathOf = (points: readonly (readonly [number, number])[], close = false) =>
  `${points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join('')}${close ? 'Z' : ''}`

/*
  鉛筆。左下の芯の先から右上へ、45° に傾けた軸（幅 4.5）と、先の三角（長さ 4.5。傾き 1:2）。
  軸と先の境に1本
*/
const PENCIL = (() => {
  const along = [Math.SQRT1_2, -Math.SQRT1_2] as const
  const across = [Math.SQRT1_2, Math.SQRT1_2] as const
  const tip = [2.2, 13.8] as const
  const at = (u: number, v: number) =>
    [tip[0] + u * along[0] + v * across[0], tip[1] + u * along[1] + v * across[1]] as const
  const [length, half, point] = [14.2, 2.25, 4.5]
  return (
    pathOf([tip, at(point, half), at(length, half), at(length, -half), at(point, -half)], true) +
    pathOf([at(point, half), at(point, -half)])
  )
})()

export const PencilIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" {...stroke}>
    <path d={PENCIL} />
  </svg>
)

/*
  別のタブで開くもの（公開ページへ）。右上の欠けた四角と、そこから出る ↗（サイトの矢印の字と
  同じ形。letters.ts の arrowShape）。頭は塗りの形なので fill で描く
*/
const EXTERNAL_ARROW = arrowShape(ICON_STROKE, -Math.PI / 4, [10.6, 5.4], {
  length: 9.5,
  head: 4.5,
})

export const ExternalIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
    <path d="M7 3H3V13H13V9" {...stroke} />
    <path d={EXTERNAL_ARROW.strokes} {...stroke} />
    <path d={EXTERNAL_ARROW.fills} fill="currentColor" />
  </svg>
)

// 虫めがね（公開ページの一覧をさがす欄）。正円と、右下へ出る1本の柄
export const SearchIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" {...stroke}>
    <circle cx="6.75" cy="6.75" r="4.5" />
    <path d="M10 10L14.25 14.25" />
  </svg>
)

// ごみ箱。蓋の線・取っ手・まっすぐな箱と、中の2本
export const TrashIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" {...stroke}>
    <path d="M1.75 4H14.25M5.75 4V1.75H10.25V4M3.75 4V14.25H12.25V4M6.75 6.75V11.5M9.25 6.75V11.5" />
  </svg>
)

export const GithubIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
)

// Instagram の印（角の丸い枠・レンズ・光の点）。線で描き、字の色を継ぐ
export const InstagramIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <rect
      x="1.6"
      y="1.6"
      width="12.8"
      height="12.8"
      rx="3.8"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
    />
    <circle cx="8" cy="8" r="3.1" fill="none" stroke="currentColor" stroke-width="1.4" />
    <circle cx="11.9" cy="4.1" r="0.95" fill="currentColor" />
  </svg>
)

// X の印
export const XIcon = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
)

// Discord の印（Simple Icons の形。CC0）。塗りで描き、字の色を継ぐ
export const DiscordIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.11 13.11 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
  </svg>
)

// メール。角の立った封筒（四角と、上の角から真ん中へ下りる V のふた）
export const MailIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false" {...stroke}>
    <path d="M1 3.25H15V12.75H1ZM1 3.25L8 9.25L15 3.25" />
  </svg>
)
