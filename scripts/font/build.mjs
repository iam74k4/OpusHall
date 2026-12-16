/*
  英字の見出しと札の書体 OpusHall Display を組み直す。`node scripts/font/build.mjs`

  字の形の正は src/ui/letters.ts（ロゴと同じ字）。ここはその字を太さごとに描いて
  scripts/font/outline.py に渡し、woff2 にして public/assets に置く。手で描き直さない。

  - 太さは2つ。500 はロゴと同じ線の太さ（2.6）で、小さな札に。700 は節の見出しに
  - ファイルの名前は中身の版（SHA-256 の頭8桁）を持つ（1年・immutable で配るため。
    public/_headers）。名前が変わったら、前の名前を書いている所（app.css の @font-face・
    _headers・Stylesheets の preload）を新しい名前に書き換え、前のファイルを消す
  - 全部の太さを組み終えてから書く——途中で落ちたときに、片方だけ新しい書体が残らないように

  Python の fonttools・skia-pathops・brotli が要る（README の「見出しの書体を組み直す」）。
  python3 以外を使うなら FONT_PYTHON で渡す。
*/

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from '../lib/dev-server.mjs'
import { importTs } from '../lib/ts-import.mjs'

const { GLYPHS, SPACE } = await importTs('src/ui/letters.ts')

const FAMILY = 'OpusHall Display'
// 書体の単位（1em = 1000）で、字の高さ 20 の格子の 1 がいくつか（字の高さ 700。Poppins は 705）
const SCALE = 35
export const WEIGHTS = [
  { weight: 500, style: 'Medium', stroke: 2.6 },
  { weight: 700, style: 'Bold', stroke: 3.5 },
]
const ASSETS = `${ROOT}public/assets/`
// 書体の名前（版つき）を書いている所
const REFERENCES = ['public/app.css', 'public/_headers', 'src/ui/components.tsx']
const PYTHON = process.env.FONT_PYTHON ?? 'python3'

const fileOf = (weight) => new RegExp(`^opushall-display-${weight}\\.[0-9a-f]{8}\\.woff2$`)

// 字を1つの太さで描く。字の左の空きの位置から描き、字の箱は空きを除いた字の外形
const glyphsAt = (stroke) =>
  GLYPHS.map(({ name, chars, letter }) => {
    const width = letter.width(stroke)
    const [before, after] = letter.side
    const drawn = letter.draw(stroke, before)
    return {
      name,
      chars,
      advance: before + width + after,
      strokes: drawn.strokes,
      fills: drawn.fills,
      box: [drawn.left ?? before, drawn.top, drawn.right ?? before + width, drawn.bottom],
    }
  })

const outline = (input, output) =>
  new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [`${ROOT}scripts/font/outline.py`, output], {
      stdio: ['pipe', 'inherit', 'inherit'],
    })
    child.once('error', reject)
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`outline.py が ${code} で落ちた`)),
    )
    child.stdin.end(JSON.stringify(input))
  })

const temp = await mkdtemp(join(tmpdir(), 'opushall-font-'))
try {
  const built = []
  for (const { weight, style, stroke } of WEIGHTS) {
    const output = join(temp, `${weight}.woff2`)
    await outline(
      {
        family: FAMILY,
        style,
        weight,
        stroke,
        scale: SCALE,
        space: SPACE,
        copyright: 'OpusHall. Drawn from src/ui/letters.ts',
        glyphs: glyphsAt(stroke),
      },
      output,
    )
    const bytes = await readFile(output)
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 8)
    built.push({ weight, bytes, file: `opushall-display-${weight}.${version}.woff2` })
  }

  const present = await readdir(ASSETS)
  for (const { weight, bytes, file } of built) {
    await writeFile(`${ASSETS}${file}`, bytes)
    for (const old of present.filter((name) => fileOf(weight).test(name) && name !== file)) {
      await rm(`${ASSETS}${old}`)
    }
    console.log(`public/assets/${file}（${bytes.length} バイト）`)
  }

  /*
    書いている名前は、いまのファイルの名前にそろえる。消した前のファイルの名前だけを
    書き換えると、それより前の名前を指したまま残った所（途中で手で直した所）が直らない
  */
  for (const path of REFERENCES) {
    const text = await readFile(`${ROOT}${path}`, 'utf8')
    let next = text
    for (const { weight, file } of built) {
      next = next.replace(new RegExp(fileOf(weight).source.slice(1, -1), 'g'), file)
    }
    if (next !== text) {
      await writeFile(`${ROOT}${path}`, next)
      console.log(`${path} の書体の名前を書き換えた`)
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
