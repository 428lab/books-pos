# 428lab books

四谷ラボ(428lab)がイベントで本を売るための販売基盤。会場のレジ(POS)、電子版のダウンロード券(署名付き URL + QR)、既刊のマスタと公開カタログをひとつにまとめる。
仕様は [docs/spec.md](docs/spec.md)。

- Cloudflare Workers(Hono, TypeScript)+ D1 + R2。メールは Resend
- `/` … 公開面のトップ(旧 books.428lab.net の後継)。新作と既刊一覧、ダウンロードコードの入力欄(`POST /code`)
- `/book/:id` … 書籍詳細(長い紹介文、出展スペース、紙面サンプル、目次、書いた人たち、正誤情報)。id でも slug でも開ける
- `/admin` … POS(本番では Cloudflare Access の後ろに置く)。PWA で、通信できないあいだの確定は端末のキューに積んで後で送る。決済手段のボタン(現金 / PayPay / 後払い / その他)を押すとそのまま確定する(選んでから確定、の 2 段階は無い。間違えたら直後に取り消す)。見た目は業務系(ライト固定、ダークモード無し)。一番上のタブ(レジ / 集計 / 売上入力 / イベントと価格)は管理画面のどのページでも同じ位置にある。商品の上の 1 行に「価格はどのイベントのものか」と「価格を直す」リンクが出る
- `/admin/purchases/:id` … 購入の再表示(QR をもう一度出す、取り消す)
- `/admin/report` … イベント別の集計。会場(POS)の売上と後から入れた売上を並べ、合計を出す。`/admin/report.csv` で 1 購入 1 品目の CSV(後から入れた分は月ごとに 1 行)
- `/admin/sales` … 売上の後入力。技術書典のマーケットや後払いなど POS を通らずに売れた分を「イベント × 月 × 品目 × 数量」で入れる(券は出さない)。単価は入れた時点のそのイベントの価格。API は `/admin/api/sales`
- `/admin/events` … イベントの追加・修正・削除と、イベントごとの価格表(`/admin/events/:id`)。空欄のセルは通常価格(`data/books.yaml` の `prices`)のまま、入れた値がそのイベントだけの価格になる。別のイベントと同じ価格にすることもできる。API は `/admin/api/events`。管理画面はどのページも一番上に同じタブ(レジ / 集計 / 売上入力 / イベントと価格)を固定している イベントの最終日より後に出た本(発行日 `published_on` で判定)は、そのイベントの価格表・レジ・売上入力に並ばない。
- `/d/:token?exp&k&sig&b` … 購入者ページ。`POST /d/:token/files/:bookId` で PDF を配信、`POST /d/:token/mail` で URL を自分に送る。`b` は買った本の id の手がかりで権限には使わない。書き換えた URL は 403「この URL は無効です」、切れた URL は 404「URL が正しくありません」、期限切れ・失効は 410
- `/covers/*`、`/samples/*`、`/site/*` … 表紙・紙面サンプル・ロゴやメインビジュアル(公開)。PDF は Worker を通さないと出ない
- `/assets/*` … 公開面の CSS(`src/styles` を sass でビルドしたもの)、クライアント JS、同梱の Swiper
- `/book/001`〜`/book/005` … 旧サイトの URL。新しい id へ 301

## ローカルで動かす

```bash
npm install
cp .dev.vars.example .dev.vars        # SIGNING_KEYS に 32 バイト以上の乱数(base64)を入れる
npm run db:migrate:local              # D1 のマイグレーション
npm run db:seed:local                 # data/books.yaml → D1(scripts/seed.ts)
scripts/prepare-inbox.sh              # 隣のリポジトリから表紙と PDF を inbox/ に集める(inbox/ はコミットしない)
scripts/upload-pdfs.sh --local        # inbox/ をローカル R2 に入れる(covers / samples / site / pdf)
npm run build:css                     # src/styles(SCSS)→ src/client/site.css。SCSS を直したら必ず
npm run dev                           # http://localhost:8787/admin が POS
npm run dev:lan                       # 同上を 0.0.0.0 で待ち受け。同じ LAN のスマホから http://<Mac の IP>:8787/admin で開ける
```

`dev` と `dev:lan` には `--infer-origin-from-routes=false` を付けてある。付けないと、`wrangler.jsonc` の `routes`(本番の独自ドメイン)から `wrangler dev` がリクエストの origin を `books.428lab.net` に書き換えてしまい、ローカル専用の `/admin` の入口の緩和(localhost と LAN の IP だけ)が効かず、券の URL もローカルで開けないものになる。

鍵の生成例:

```bash
node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))'
```

## テスト

```bash
npm test          # vitest(@cloudflare/vitest-plugin で workerd 上で走る)
npm run typecheck
```

`test/sign.test.ts` が署名の発行と検証、`test/download.test.ts` が購入者ページと配信(期限切れ・署名不一致・失効・回数超過・`b` の書き換え)、`test/purchase.test.ts` が POS の購入 API と取り消し、`test/mail.test.ts` がメール送信と 1 日 3 通の制限、`test/report.test.ts` が集計と CSV、`test/code.test.ts` がダウンロードコードの照合と失敗回数制限、`test/catalog.test.ts` が公開面、`test/access.test.ts` が `/admin` の入口(Access の JWT 検証、未設定なら閉じる、偽のヘッダを信じない)。

## 本のマスタ

[data/books.yaml](data/books.yaml) が既刊のマスタ。タイトル・回・発行日・表紙と PDF のキー・紹介文・購入先リンク・既定の価格(紙+電子 `set` / 電子 `ebook`。技術書典に合わせて紙のみは売らない。イベントごとに変えるときは `/admin/events` で)と、書籍詳細 `detail`(長い紹介文・出展スペース・目次・書いた人・本誌内で紹介したサイト・正誤表・サンプル枚数。形は `src/lib/catalog.ts` の `BookDetail`)を持つ。 標準価格は段階制(紙+電子: 新刊 1,500・それ以前 1,000。電子: 新刊 1,000・1 つ前の回 800・それ以前 500。2026-12-07 に改定)。イベントごとの価格の初期値は `events` の `prices`(`{本の ID: {種類: 円}}`)に書ける(まだ無い組み合わせにだけ入り、管理画面で直した値は上書きしない)。過去の技術書典 14〜21 はイベントとして入っている(日付は会場の開催日。14〜20 には当時の段階制の価格を初期値で入れてある)。
直したら `node scripts/seed.ts --write` で [scripts/seed.sql](scripts/seed.sql) を作り直し、`--apply --local`(本番は `--apply --remote --yes`)で D1 に流す。何度流しても同じ結果になる。

旧サイト(428lab/books、Astro)の内容は `node scripts/import-astro.ts <クローン先>` で tbf14〜18 の `detail` と購入先リンクに取り込める(価格は触らない)。紙面サンプルは `inbox/samples/<id>/<n>.webp` に集まるので `scripts/upload-pdfs.sh --local samples` で R2 に置く。

トップのメインビジュアルとお知らせは [data/site.json](data/site.json) に手で書く(旧サイトの `index.json` と `news.json` に相当)。メインビジュアルの画像は `inbox/site/mv/<id>-pc.(webp|png)`(1600×680)と `<id>-sp.(webp|png)`(800×1019)を `scripts/upload-pdfs.sh --local site` で R2 に置く。新しい本の画像がまだ無いときは `scripts/make-mv-banner.sh tbf21 "題名" "技術書典21 新刊"` で表紙から代用画像を作れる。

## 置き場

| 場所 | 中身 |
|---|---|
| `src/lib/sign.ts` | 署名の発行と検証(URL だけで済む部分) |
| `src/lib/ticket.ts` | 券の検証(署名 + DB の失効・購入の存在)と落とせる本の一覧 |
| `src/lib/purchase.ts` | 購入の記録、券の発行、取り消し |
| `src/routes/download.ts` | `/d/:token` と配信 |
| `src/routes/admin.ts` | POS 画面と管理 API |
| `src/lib/admin-guard.ts` / `src/lib/access.ts` | `/admin` の入口の確認(Cloudflare Access の JWT 検証。通らなければ開かない) |
| `src/routes/catalog.ts` | 公開面(トップ、書籍詳細、`POST /code`)と表紙・サンプル・サイト画像の配信、旧 URL の転送 |
| `src/routes/assets.ts` | `/assets/*`(ビルド済み CSS、クライアント JS、Swiper) |
| `src/styles/` | 旧サイトから持ってきた SCSS。`npm run build:css` で `src/client/site.css` へ |
| `src/client/site.client.js` | 公開面の JS(メインビジュアル、紙面サンプルのモーダル) |
| `src/client/vendor/` | postinstall で node_modules からコピーする Swiper(gitignore) |
| `src/lib/site.ts` / `data/site.json` | トップのメインビジュアルとお知らせ(手書き) |
| `scripts/make-mv-banner.sh` | 表紙からメインビジュアルの代用画像を作る |
| `scripts/issue-ticket.ts` | コマンドで券(署名付き URL + QR)を発行する |
| `scripts/print-tickets.ts` | 発行した券を A4 に 8 枚並べた印刷用 PDF を作る |
| `src/lib/catalog.ts` | 公開面のデータ(本の一覧と `detail_json` の形) |
| `src/lib/code.ts` | ダウンロードコードの正規化・照合・失敗回数制限 |
| `src/routes/report.ts` | 集計と CSV |
| `src/lib/mail.ts` | Resend でのメール送信(MAIL_DRY_RUN=1 でログだけ) |
| `src/client/pos.client.js` | POS のクライアント(オフラインキュー込み)。`/admin/pos.js` として配信 |
| `src/client/sw.client.js` | POS の Service Worker。`/admin/sw.js` |
| `data/books.yaml` | 既刊のマスタ |
| `migrations/` | D1 のスキーマ |
| `scripts/` | seed と素材の投入 |

## secret と設定

- `SIGNING_KEYS`(JSON `{"1":"<base64>"}`)と `SIGNING_KEY_CURRENT`: 署名鍵。ローカルは `.dev.vars`、本番は `wrangler secret put`。リポジトリには入れない
- `RESEND_API_KEY`: Resend の API キー(secret)。ローカルは `MAIL_DRY_RUN=1` で送らずログに出す
- `MAIL_FROM`(wrangler.jsonc の vars): 送信元。428lab.net の DNS が Cloudflare に来るまでは Resend の検証用ドメイン
- `TICKET_TTL_DAYS` / `MAX_DOWNLOADS_PER_BOOK`(vars): 券の期限(日)と本ごとのダウンロード上限(券ごとの値が 0 なら無制限。コマンド発行だけが使う)。券の期限はイベントごとに「この日まで」で上書きできる(管理画面の「イベントと価格」。`events.ticket_until`、日本時間のその日の終わり)。上書きがあるイベントでは POS もコマンド発行もそれに従う
- `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD`(vars): `/admin` を開くための Cloudflare Access の値。未設定なら `/admin` は 403
- `ADMIN_AUTH_DISABLED=1`(`.dev.vars` のみ): ローカルで `/admin` の確認を外す。localhost と LAN の IP で開いたときだけ効く

## 本番(Cloudflare)

2026-11-23 に Shino3 さんの個人アカウントに作成。名前は Worker `books`、D1 `books-db`(APAC)、R2 `books-files`(APAC)。

```bash
npx wrangler whoami                                   # アカウントを確認してから
npx wrangler d1 migrations apply books-db --remote     # スキーマ
node scripts/seed.ts --apply --remote --yes            # 既刊マスタ(data/books.yaml)
scripts/upload-pdfs.sh --remote all                    # 表紙・サンプル・サイト画像・PDF を R2 へ
npx wrangler deploy                                    # デプロイ
```

署名鍵(`SIGNING_KEYS`、`SIGNING_KEY_CURRENT`)は secret に登録済みで、値は Cloudflare にしか無い。鍵を入れ替えるときは新しい世代を足した JSON を `wrangler secret put SIGNING_KEYS` で入れ、`SIGNING_KEY_CURRENT` を進める(古い世代を残せば発行済みの券は生きる)。

### 独自ドメイン(books.428lab.net)

2026-11-28 に 428lab.net の DNS が Cloudflare に戻ったので、`wrangler.jsonc` の `routes` に `{ "pattern": "books.428lab.net", "custom_domain": true }` を入れて Worker の Custom Domain にした(`npx wrangler deploy` で反映。DNS レコードと証明書は Cloudflare が管理する)。旧サイト(Pages プロジェクト `books`、`books-c8x.pages.dev`)からは独自ドメインを外し、旧サイト向きの CNAME はダッシュボードで消した(既存の CNAME があると Custom Domain の API が `code: 100117` で弾くため)。

- `books.shino3.workers.dev` は動作確認用と、発行済みの券の宛先として残す。署名は URL のホストに依らないので、どちらのホストで開いても同じ券が通る
- 別のホスト名に移すときも同じ手順: 先にそのホスト名の DNS レコードを消し、`routes` を書き換えて deploy する

### 管理画面を開く(Cloudflare Access)

**POS の入口**: <https://books.428lab.net/admin>(確認用: <https://books.shino3.workers.dev/admin>)。開くと Access のログイン画面(`shino3.cloudflareaccess.com`)に飛ぶので、許可されているメールアドレスを入れ、届いた 6 桁のコードを入力すると POS に戻る。ログインは 1 か月もつ。チームの App Launcher <https://shino3.cloudflareaccess.com/> からも「books POS」を開ける。スマホでは、ログインしたあとに「ホーム画面に追加」すると PWA(オフラインで購入を溜められる)として使える。

**初期設定**: `/admin` は、Access の設定値が入るまで誰にも開かない(403)。開くには:

1. Cloudflare のダッシュボード → Zero Trust。初めてならチーム名を決めて無料プランで始める(チームのドメインは `<チーム名>.cloudflareaccess.com`)
2. Access → Applications → Add an application → Self-hosted。Application domain は Worker のホスト名(`books.428lab.net`。確認用の `books.<サブドメイン>.workers.dev` も足す)、Path は `admin`
3. Policy は Allow、Include に POS を使うメンバーのメールアドレス。ログイン方法は Google(または One-time PIN)
4. 作ったアプリの Overview にある **Application Audience (AUD) Tag** を控える
5. `wrangler.jsonc` の vars に `ACCESS_TEAM_DOMAIN`(チームのドメイン)と `ACCESS_AUD`(AUD タグ)を入れて `npx wrangler deploy`

宛先は `books.428lab.net/admin` と `books.shino3.workers.dev/admin` の 2 件。どちらも「サブドメイン / ドメイン / パス」の書式で入れる。自由入力(カスタム入力)でホスト名を書くと、そのゾーンが Cloudflare で有効になっていない間は Access が効かず、Worker 側の 403 で閉じたままになる(2026-11-28 に経験。書式入力に直して保存したら効いた)。ホスト名を足しても AUD は変わらないが、別アプリにした場合は `ACCESS_AUD` を更新する。

### コマンドで券を発行する

POS を通さずに電子版を渡したいとき(見本誌、寄贈、サポート対応)は、コマンドで券を作れる。価格 0 の「その他」の購入として記録され、集計にはそのまま載る。

```bash
node scripts/issue-ticket.ts --local --books tbf21 --days 30                       # ローカルで試す
node scripts/issue-ticket.ts --remote --books tbf21,tbf20 --until 2027-03-31        # 本番。期限は日本時間のその日の終わり
node scripts/issue-ticket.ts --remote --all --max 0 --note "見本誌"                 # 全冊、回数無制限
node scripts/issue-ticket.ts --remote --books tbf21 --dry-run                       # 書かずに SQL と URL を見る
```

URL とダウンロードコード、QR(PNG / SVG)、メモ(`.txt` と `.json`)が `tickets/<券 ID>.*` に出る(gitignore 済み)。取り消しは `/admin/purchases/<購入 ID>`。

印刷して配るときは、券を A4 に 8 枚(2 列 × 4 行、表紙・QR・URL・コード・期限、切り取り線つき)並べた PDF を作れる。PDF 化にはヘッドレスの Google Chrome を使う。

```bash
node scripts/print-tickets.ts --tickets ab12cd34ef --copies 8                       # 同じ券を 8 枚
node scripts/print-tickets.ts --tickets a,b,c,d,e,f,g,h --out tickets/print.pdf    # 別々の券を 1 枚ずつ
```
`--remote` には本番の署名鍵が要る。`.secrets/signing-production.env` に `.dev.vars` と同じ形式(`SIGNING_KEYS` と `SIGNING_KEY_CURRENT`)で置く。このファイルはコミットしない。

## POS のオフライン動作

確定した内容はまず端末の IndexedDB に積み、送れたら消す。通信できないときはそのまま残り、回線が戻ると自動で送る(`client_id` でサーバー側が重複を弾く)。
キューにある購入の券(QR)は、送信後に「未送信」ボタンの送信済み一覧 → 購入の再表示ページで出せる。商品一覧は localStorage と Service Worker のキャッシュにも控える。
