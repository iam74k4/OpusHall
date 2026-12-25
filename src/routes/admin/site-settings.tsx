import { Hono } from 'hono'
import { EDIT_CONFLICT, isEditConflict, settingsVersion } from '../../db/edit'
import { loadSiteSettings, saveSiteSettings } from '../../db/queries'
import type { AppEnv } from '../../env'
import { parsePairs, str } from '../../lib/format'
import {
  SITE_SETTING_KEYS,
  SITE_SETTING_LIMITS,
  type SiteSettings,
  siteSettingsErrors,
} from '../../site'
import {
  Area,
  AvailabilityFields,
  Field,
  FormActions,
  FormPart,
  FormParts,
  FormSection,
  FormVersion,
  PairRows,
  readPairRows,
  Select,
} from '../../ui/AdminForm'
import { AdminLayout } from '../../ui/AdminLayout'
import { db } from './request'

export const siteSettingsRoutes = new Hono<AppEnv>()

/*
  サイト設定のフォームを読む（保存と「保存前にプレビュー」の2か所が読む）。相談の流れは組ごとの
  欄（PairRows）で受けて1行1件に畳み、ほかは欄の名前のまま。知らせはサイト設定の検査
  （siteSettingsErrors）と、組の欄の何行目か（readPairRows）を合わせたもの。
*/
export function readSiteForm(form: FormData): {
  site: SiteSettings
  errors: Record<string, string> | null
} {
  const steps = readPairRows(form, 'step')
  const site = Object.fromEntries(
    SITE_SETTING_KEYS.map((key) => [key, key === 'contactSteps' ? steps.text : str(form.get(key))]),
  ) as SiteSettings
  const errors = {
    ...siteSettingsErrors(site),
    ...(steps.error ? { contactSteps: steps.error } : {}),
  }
  return { site, errors: Object.keys(errors).length ? errors : null }
}

const SiteSettingsPage = (props: {
  account: string
  site: SiteSettings
  version: string
  flash?: string | null
  errors?: Record<string, string> | null
}) => (
  <AdminLayout
    title="サイト設定"
    active="site"
    account={props.account}
    flash={props.flash}
    errors={props.errors}
    latestHref="/admin/site"
    live
  >
    <div class="admin-head">
      <h1>サイト設定</h1>
    </div>
    <form method="post" action="/admin/site" class="form">
      <FormVersion value={props.version} />
      {/*
        どの画面で確かめるかは、フォームの頭で選ぶ（横の完成形と「保存前にプレビュー」の行き先）。
        いちばん下に置いていたころは、欄を直して完成形を見るたびに、下まで送って画面を選び直していた
      */}
      <Select
        label="プレビューする画面"
        name="previewScreen"
        value="hero"
        options={[
          { value: 'hero', label: '入口' },
          { value: 'projects', label: 'Projects' },
          { value: 'team', label: 'Profile / Team' },
          { value: 'contact', label: 'Contact' },
          { value: 'all', label: '全体' },
        ]}
      />
      {/*
        部品は公開ページの画面ごと（AdminForm.tsx の FormParts）。部品を選ぶと、横の完成形もその画面へ
        替わる（FormSection の preview。admin-behavior.ts）。補助が動かなければ部品は上から順に全部並ぶ
      */}
      <FormParts
        label="編集する内容"
        parts={[
          { id: 'hero', label: '入口' },
          { id: 'contact', label: '連絡先' },
          { id: 'availability', label: '受付状況' },
          { id: 'steps', label: '相談の流れ', count: parsePairs(props.site.contactSteps).length },
        ]}
      />
      <FormPart id="hero">
        <FormSection title="入口" preview="hero">
          <Area
            rows={4}
            label="入口で打ち替える言葉"
            name="heroRoles"
            value={props.site.heroRoles}
            placeholder={'System Engineer\nWeb Developer'}
            hint="1行に1つ、4つまで。入口の大見出しで1字ずつ打ち替わる。空ならメンバーの肩書きが大見出し"
            maxlength={SITE_SETTING_LIMITS.heroRoles}
            error={props.errors?.heroRoles}
          />
          <Area
            rows={3}
            label="入口の紹介文"
            name="heroLead"
            value={props.site.heroLead}
            hint="職種の一覧の下のリード文。検索結果の説明文にも使う。空なら出さない"
            maxlength={SITE_SETTING_LIMITS.heroLead}
            count
            error={props.errors?.heroLead}
          />
          <Field
            label="サイトの一言"
            name="tagline"
            value={props.site.tagline}
            hint="公開中のメンバーが2人以上で、打ち替える言葉が空のときの入口の大見出し"
            required
            maxlength={SITE_SETTING_LIMITS.tagline}
            count
            wide
            error={props.errors?.tagline}
          />
        </FormSection>
      </FormPart>
      <FormPart id="contact">
        <FormSection
          title="連絡先"
          note="Contact と足元に出します（ログイン用のアカウントとは別）。空の欄は出しません。"
          preview="contact"
        >
          <Area
            rows={3}
            label="Contact の案内文"
            name="contactLead"
            value={props.site.contactLead}
            hint="どのような相談を受けるかを「です・ます」の1文で。検索結果の説明文にも使う"
            required
            maxlength={SITE_SETTING_LIMITS.contactLead}
            count
            error={props.errors?.contactLead}
          />
          <Field
            label="公開するメールアドレス"
            name="email"
            type="email"
            value={props.site.email}
            maxlength={SITE_SETTING_LIMITS.email}
            error={props.errors?.email}
          />
          <Field
            label="公開する GitHub URL"
            name="github"
            type="url"
            value={props.site.github}
            placeholder="https://github.com/…"
            maxlength={SITE_SETTING_LIMITS.github}
            error={props.errors?.github}
          />
          <Field
            label="公開する Instagram URL"
            name="instagram"
            type="url"
            value={props.site.instagram}
            placeholder="https://www.instagram.com/…"
            maxlength={SITE_SETTING_LIMITS.instagram}
            error={props.errors?.instagram}
          />
          <Field
            label="公開する X URL"
            name="x"
            type="url"
            value={props.site.x}
            placeholder="https://x.com/…"
            maxlength={SITE_SETTING_LIMITS.x}
            error={props.errors?.x}
          />
          <Field
            label="公開する Discord のユーザー名"
            name="discord"
            value={props.site.discord}
            hint="@ は付けない。下の URL が空なら、足元の印は Contact のこの行へ移る"
            maxlength={SITE_SETTING_LIMITS.discord}
            error={props.errors?.discord}
          />
          <Field
            label="公開する Discord URL"
            name="discordUrl"
            type="url"
            value={props.site.discordUrl}
            placeholder="https://discord.com/users/…"
            hint="プロフィール（末尾は数字の ID。Discord の開発者モードで「ユーザーIDをコピー」）か招待リンク（https://discord.gg/…）"
            maxlength={SITE_SETTING_LIMITS.discordUrl}
            error={props.errors?.discordUrl}
          />
        </FormSection>
      </FormPart>
      <FormPart id="availability">
        <FormSection
          title="受付状況"
          note="Contact の連絡先の表の横に出します。空の欄は出しません。"
          preview="contact"
        >
          <AvailabilityFields site={props.site} errors={props.errors} />
        </FormSection>
      </FormPart>
      <FormPart id="steps">
        <FormSection
          title="相談の流れ"
          note="Contact の下に、連絡から始まる手順を番号（01・02…）を付けて並べます。"
          preview="contact"
        >
          <PairRows
            legend="手順"
            name="contactSteps"
            field="step"
            pairs={parsePairs(props.site.contactSteps)}
            rows={4}
            titlePlaceholder="見出し（例: ご連絡）"
            textPlaceholder="説明（例: メールで、やりたいことを一言いただければ十分です。）"
            hint="説明は「です・ます」の1文"
            error={props.errors?.contactSteps}
          />
        </FormSection>
      </FormPart>
      <FormActions previewAction="/admin/preview/site" />
    </form>
    {/*
      たまにしか開かない2つの画面への入口。目次には並べない（目次は毎回使う3つだけ）
    */}
    <nav class="more-links" aria-label="そのほかの設定">
      <a href="/admin/blocks">ページ構成 →</a>
      <a href="/admin/media">画像と容量 →</a>
    </nav>
  </AdminLayout>
)

siteSettingsRoutes.get('/site', async (c) =>
  c.html(
    <SiteSettingsPage
      account={c.get('account')}
      version={await settingsVersion(db(c), 'site.')}
      site={await loadSiteSettings(db(c))}
      flash={c.req.query('saved') ? '保存しました' : null}
    />,
  ),
)

siteSettingsRoutes.post('/site', async (c) => {
  const form = await c.req.formData()
  const { site, errors } = readSiteForm(form)
  const version = String(form.get('_version') ?? '')
  const back = (errors: Record<string, string>, status: 400 | 409) =>
    c.html(
      <SiteSettingsPage account={c.get('account')} site={site} version={version} errors={errors} />,
      status,
    )
  if (version !== (await settingsVersion(db(c), 'site.')))
    return back({ _version: EDIT_CONFLICT }, 409)
  if (errors) return back(errors, 400)
  try {
    await saveSiteSettings(db(c), site, version)
  } catch (error) {
    if (isEditConflict(error)) return back({ _version: EDIT_CONFLICT }, 409)
    throw error
  }
  return c.redirect('/admin/site?saved=1', 303)
})
