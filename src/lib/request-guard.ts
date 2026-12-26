/*
  書き込みを受ける口の守り。送り元の検査（管理画面の全部の書き込みと、Contact の送信）と、
  回数を数える単位（ログインの入口と、Contact の送信）。
*/

/*
  SameSite=Lax だけに頼らず、書き込みは送り元も見る。
  ログアウトも「書き込み」なので、認証の壁より外側で掛ける（内側だけに置くと、
  壁の手前にあるものを素通りする）。/admin/auth/* は GET だけなのでここには
  掛からない——あちらの CSRF は、クッキーと D1 の state が一致することで止める。

  見る順は Origin → Sec-Fetch-Site → Referer。比べるのは scheme・host・port の
  組（origin）ごと。host だけだと http と https を取り違える。

  - Origin: null は拒む（403）。Referrer-Policy: no-referrer のページや
    サンドボックスの iframe から来ると null になり、どこから来たか分からない。
    以前は new URL('null') が例外を投げて 500 になっていた。このサイトのページは
    Referrer-Policy: strict-origin-when-cross-origin（src/index.tsx）なので、自分の
    フォームからの POST が null になることは無い——no-referrer に変えると、全部ここで止まる
  - 3つとも無いときは通す。今のブラウザは POST に Origin も Sec-Fetch-Site も
    付けるので、どちらも無いのはブラウザ以外（curl など）で、それはそもそも
    ほかの人のクッキーを持てない。しかも管理画面の POST はどれもセッションの
    クッキーが要り、そのクッキーは SameSite=Lax で、別のサイトからの POST には
    付かない。クッキー無しで受ける POST は Contact の送信だけで、あちらは Origin の
    付いていない要求も断る（src/routes/public/contact.ts の receiveMail）
*/
export function writeIsSameOrigin(request: Request): boolean {
  const own = new URL(request.url).origin
  const origin = request.headers.get('origin')
  if (origin !== null) return origin !== 'null' && origin === own

  const site = request.headers.get('sec-fetch-site')
  if (site !== null) return site === 'same-origin' || site === 'none'

  const referer = request.headers.get('referer')
  if (referer !== null) {
    try {
      return new URL(referer).origin === own
    } catch {
      return false
    }
  }
  return true
}

/*
  回数を数える単位。IPv4 はアドレスそのもの、IPv6 は頭の 64 ビット（/64）。
  IPv6 は回線1本に /64 が丸ごと配られるのが普通で、アドレスごとに数えると、
  1台が下の 64 ビットを替えるだけで上限が無いのと同じになる。

  同じ /64 は書き方（0 の省略・::・大小）が違っても同じ鍵にする。IPv4 を写した
  形（::ffff:203.0.113.7）は IPv4 として数える。読めない値はそのままの字で数える
  （例外にすると、ログインの入口ごと落ちる）
*/
export function limitKey(ip: string): string {
  const address = ip.trim().toLowerCase()
  if (!address.includes(':')) return address
  const mapped = address.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)?.[1]
  if (mapped) return mapped
  const halves = address.split('::')
  if (halves.length > 2) return address
  const groups = (part: string | undefined) => (part ? part.split(':') : [])
  const head = groups(halves[0])
  const tail = groups(halves[1])
  const gap = 8 - head.length - tail.length
  if (halves.length === 1 ? gap !== 0 : gap < 1) return address
  const full = [...head, ...Array<string>(halves.length === 2 ? gap : 0).fill('0'), ...tail]
  if (!full.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return address
  const prefix = full.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16))
  return `${prefix.join(':')}::/64`
}
