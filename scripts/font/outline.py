"""
OpusHall Display の woff2 を組む（scripts/font/build.mjs が呼ぶ）。

字の形は src/ui/letters.ts が正で、build.mjs がそこから描いた骨組み（線の path と塗りの
path、字の箱）を JSON で標準入力に渡す。ここは輪郭にして書体の形にするだけで、形を決めない。

  1. 字の高さ 20 の格子を書体の単位（1em = 1000。字の高さ 700）へ移す。上下も返す
     （格子は上が負、書体は上が正）
  2. 線を太さ s の輪郭にする（端は直角・角は尖らせる。skia-pathops の stroke）
  3. 塗りの形と合わせ、字の箱で切る（斜めの線の端と、鋭い角の尖りを、箱の線で水平・垂直に切る）

単位を移してから輪郭にする——stroke は曲線を決まった長さの誤差で近似するので、高さ 20 の
格子のまま太らせると、O の輪が八角形に見えるほど粗くなった。

作った日時は書かない（同じ形から同じバイト列ができる——ファイルの名前が中身の版を持つ）。

使い方: python3 scripts/font/outline.py <出力の woff2> < 骨組みの JSON
要るもの: fonttools・skia-pathops・brotli（README の「見出しの書体を組み直す」）
"""

import json
import sys

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.timeTools import timestampFromString
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path


def path_of(d, scale):
    """格子の path を、書体の単位の path にする（上下を返す）"""
    path = pathops.Path()
    if d:
        parse_path(d, TransformPen(path.getPen(), (scale, 0, 0, -scale, 0, 0)))
    return path


def rectangle(x0, y0, x1, y1, scale):
    """格子の箱（上が負）を、書体の単位の四角にする"""
    path = pathops.Path()
    pen = path.getPen()
    left, right = sorted((x0 * scale, x1 * scale))
    bottom, top = sorted((-y0 * scale, -y1 * scale))
    pen.moveTo((left, bottom))
    pen.lineTo((right, bottom))
    pen.lineTo((right, top))
    pen.lineTo((left, top))
    pen.closePath()
    return path


def outline(glyph, stroke, scale):
    lines = path_of(glyph["strokes"], scale)
    lines.stroke(stroke * scale, pathops.LineCap.BUTT_CAP, pathops.LineJoin.MITER_JOIN, 4)
    shape = pathops.op(lines, path_of(glyph["fills"], scale), pathops.PathOp.UNION, fix_winding=True)
    # 外形は反時計回り（CFF の向き）
    return pathops.op(
        shape,
        rectangle(*glyph["box"], scale),
        pathops.PathOp.INTERSECTION,
        fix_winding=True,
        clockwise=False,
    )


def main():
    source = json.load(sys.stdin)
    scale = source["scale"]
    stroke = source["stroke"]
    glyphs = source["glyphs"]

    order = [".notdef", "space"] + [glyph["name"] for glyph in glyphs]
    cmap = {32: "space", 0xA0: "space"}
    metrics = {}
    charstrings = {}

    # 無い字の印（字の高さの四角の枠）
    notdef = T2CharStringPen(round(14 * scale), None)
    box = rectangle(1.5, -20, 12.5, 0, scale)
    inner = rectangle(1.5 + stroke, -20 + stroke, 12.5 - stroke, -stroke, scale)
    hollow = pathops.op(box, inner, pathops.PathOp.DIFFERENCE, fix_winding=True, clockwise=False)
    hollow.draw(notdef)
    charstrings[".notdef"] = notdef.getCharString()
    metrics[".notdef"] = (round(14 * scale), round(1.5 * scale))

    space = T2CharStringPen(round(source["space"] * scale), None)
    charstrings["space"] = space.getCharString()
    metrics["space"] = (round(source["space"] * scale), 0)

    for glyph in glyphs:
        advance = round(glyph["advance"] * scale)
        pen = T2CharStringPen(advance, None)
        shape = outline(glyph, stroke, scale)
        shape.draw(pen)
        charstrings[glyph["name"]] = pen.getCharString()
        bounds = shape.bounds
        metrics[glyph["name"]] = (advance, round(bounds[0]) if bounds else 0)
        for char in glyph["chars"]:
            cmap[ord(char)] = glyph["name"]

    weight = source["weight"]
    style = source["style"]
    family = source["family"]
    ps_name = f"{family.replace(' ', '')}-{style}"

    builder = FontBuilder(1000, isTTF=False)
    builder.font.recalcTimestamp = False
    # 日時は決まった1つ（組むたびに変わると、同じ形でもファイルの版が変わる）
    fixed = timestampFromString("Wed Dec 16 00:00:00 2026")
    builder.updateHead(created=fixed, modified=fixed, macStyle=1 if weight >= 700 else 0)
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap(cmap)
    builder.setupCFF(ps_name, {"FullName": f"{family} {style}", "Weight": style}, charstrings, {})
    builder.setupHorizontalMetrics(metrics)
    # 行の高さの数は Poppins と同じ（同じ行に並んでも、行の箱が変わらない）
    builder.setupHorizontalHeader(ascent=1050, descent=-350, lineGap=100)
    builder.setupNameTable(
        {
            "familyName": family,
            "styleName": style,
            "uniqueFontIdentifier": f"{ps_name}",
            "fullName": f"{family} {style}",
            "psName": ps_name,
            "copyright": source["copyright"],
        }
    )
    builder.setupOS2(
        version=4,
        usWeightClass=weight,
        sTypoAscender=1050,
        sTypoDescender=-350,
        sTypoLineGap=100,
        usWinAscent=1135,
        usWinDescent=627,
        sCapHeight=round(20 * scale),
        sxHeight=round(20 * scale),
        achVendID="NONE",
        # 7 = USE_TYPO_METRICS、5 = BOLD、6 = REGULAR
        fsSelection=(1 << 7) | ((1 << 5) if weight >= 700 else (1 << 6)),
    )
    builder.setupPost()
    builder.font.flavor = "woff2"
    builder.save(sys.argv[1])


main()
