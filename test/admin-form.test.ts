import { describe, expect, it } from 'vitest'
import {
  Area,
  Field,
  FormActions,
  FormDetails,
  FormPart,
  FormParts,
  Select,
} from '../src/ui/AdminForm'

describe('管理フォームの入力と説明', () => {
  it.each([
    [
      'input',
      () =>
        Field({ label: '名前', name: 'title', error: '名前が必要です', hint: '作品名を書きます' }),
    ],
    [
      'textarea',
      () => Area({ label: '説明', name: 'title', error: '説明が必要です', hint: '2文で書きます' }),
    ],
    [
      'select',
      () =>
        Select({
          label: '種類',
          name: 'title',
          error: '選び直してください',
          hint: '一覧から選びます',
          options: [],
        }),
    ],
  ])('%s のエラーとヒントがその欄へ結び付く', async (tag, component) => {
    const html = await component().toString()
    const input = html.match(new RegExp(`<${tag}\\b[^>]*>`))?.[0] ?? ''
    expect(input).toContain('aria-invalid="true"')
    expect(input).toContain('aria-labelledby="field-title-label"')
    expect(input).toContain('aria-describedby="field-title-error field-title-hint"')
    expect(html).toContain('id="field-title-error"')
    expect(html).toContain('id="field-title-hint"')
  })

  it('注意だけの欄はエラーと名乗らず、説明の無い欄は存在しない説明を指さない', async () => {
    const warned = await Field({
      label: '年',
      name: 'year',
      warning: '並びに使われません',
    }).toString()
    expect(warned).toContain('aria-describedby="field-year-warning"')
    expect(warned).not.toContain('aria-invalid')
    expect(warned).not.toContain('field-year-error')
    const plain = await Field({ label: '名前', name: 'name' }).toString()
    expect(plain).not.toContain('aria-describedby')
    expect(plain).not.toContain('aria-invalid')
  })

  it('任意の設定は最初は畳み、その中のエラーがあるときだけ開いて返す', async () => {
    const props = { title: '設定', fields: ['slug', 'sortOrder'] }
    expect(await FormDetails(props).toString()).not.toMatch(/<details[^>]*\bopen\b/)
    expect(
      await FormDetails({ ...props, errors: { title: '名前が必要です' } }).toString(),
    ).not.toMatch(/<details[^>]*\bopen\b/)
    expect(
      await FormDetails({ ...props, errors: { slug: '別の URL を選んでください' } }).toString(),
    ).toMatch(/<details[^>]*\bopen\b/)
  })

  it('保存前プレビューは同じフォームを別タブへ送り、保存先は変えない', async () => {
    const html = await FormActions({ previewAction: '/admin/preview/site' }).toString()
    const preview = html.match(/<button[^>]*formaction[^>]*>/)?.[0] ?? ''
    expect(preview).toContain('type="submit"')
    expect(preview).toContain('formaction="/admin/preview/site"')
    expect(preview).toContain('formtarget="_blank"')
    expect(preview).toContain('formnovalidate')
    expect(html).toContain('保存前にプレビュー')
    expect(html).toContain('<button class="btn btn--primary" type="submit">保存</button>')
    expect(html.match(/<button[^>]*>/)?.[0]).toContain('class="btn btn--primary"')
    // 帯に置くのは保存とプレビューだけ（キャンセルと削除は置かない。狭い画面で2段になり欄を隠した）
    expect(html).not.toContain('キャンセル')
    expect(html).not.toContain('btn--danger')
  })

  it('部品の切り替えは補助が動くまで隠し、部品は名前で結ぶ', async () => {
    /*
      切り替え（タブ）は form-behavior.ts が動かす。動かなければ hidden のまま出ず、部品は上から順に
      全部並ぶ（欄はどちらでも送られる）。切り替えの aria-controls と部品の id は同じ名前から作る
    */
    const tabs = await FormParts({
      label: '編集する内容',
      parts: [
        { id: 'basic', label: '基本' },
        { id: 'images', label: '画像', count: 5 },
        { id: 'links', label: 'リンク', count: 0 },
      ],
    }).toString()
    expect(tabs).toMatch(
      /^<div class="parts" role="tablist" aria-label="編集する内容" data-parts="" hidden="">/,
    )
    expect(tabs).toContain('id="tab-images" data-tab="images" aria-controls="part-images"')
    expect(tabs).toContain('画像<span class="parts__count">5</span>')
    // 0 件の数は出さない（「リンク 0」と言わない）
    expect(tabs).toContain('>リンク</button>')
    // どれも type=button（フォームを送らない）
    expect(tabs.match(/<button/g)).toHaveLength(tabs.match(/type="button"/g)?.length ?? 0)
    const part = await FormPart({ id: 'images', children: 'x' }).toString()
    expect(part).toBe('<div class="part" id="part-images" data-part="images">x</div>')
  })

  it('上限のある欄は、頭に字数を出す（補助が動くまでは上限だけ）', async () => {
    const html = await Field({
      label: 'タイトル',
      name: 'title',
      maxlength: 32,
      count: true,
    }).toString()
    expect(html).toContain(
      '<span class="field__count" id="field-title-count" data-count="32">32 字まで</span>',
    )
    // 字数は欄の説明として結ぶ（読み上げで上限が分かる）
    expect(html).toContain('aria-describedby="field-title-count"')
    // count を付けない欄には出さない
    expect(await Field({ label: '年', name: 'year', maxlength: 20 }).toString()).not.toContain(
      'field__count',
    )
  })
})
