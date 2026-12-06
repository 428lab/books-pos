# 428lab books 仕様(第 1 段階)

四谷ラボ(428lab)がイベントで本を売るための小さな販売基盤。
会場のレジ(POS)で現金・PayPay などの売上をその場で記録し、電子版を含む購入にはダウンロード券の QR を発行する。
あわせて既刊の一覧(マスタ)を 1 箇所で管理し、公開カタログとしても見せる。

考え方は「購入証明はこちら(サーバー側)が保有し、こちらの署名が付いた URL だけがそれにアクセスできる」。
既存の配り方(毎回 Dropbox に共有 URL を作り、QR を刷る)の手間をなくすのが動機で、必要なら仕組みごと作り直してよい。

決定日: 2026-11-22。相談の経緯は末尾の「決めた経緯」にある。

## 決定事項

| 項目 | 決定 |
|---|---|
| 基盤 | Cloudflare Workers(Hono, TypeScript)+ D1 + R2。メール送信は Resend |
| 公開ホスト | `books.428lab.net`(2026-11-28 に Worker の Custom Domain として接続)。`books.shino3.workers.dev` は動作確認用と発行済みの券の宛先として残す |
| 購入者の紐づけ | 第 1 段階は券と期限のみ。URL は最初から購入 ID ベースにし、第 2 段階でメール紐づけ(claim)を足す |
| 券の期限 | 購入から 365 日(`TICKET_TTL_DAYS`)。再発行で延長できる。イベントごとに「この日まで」(`events.ticket_until`、日本時間のその日の終わり)で上書きでき、管理画面の「イベントと価格」で入れる。期限を過ぎたイベントでは POS が電子版を含む購入を断る(2026-11-28 追加) |
| オフライン | オンライン前提。POS の購入記録だけはオフラインでも溜められる PWA にする。QR 発行には通信が要る |
| 商品の形 | 本ごとに「紙 + 電子」(`set`)と「電子」(`ebook`)の 2 つのバリアント(2026-11-28 に技術書典へ合わせて紙のみを廃止。`paper` は過去の購入記録のため種類としては残し、品目は無効化)。無償配布物は価格 0 の品目として数だけ記録。価格はイベントごとに変えられる(`event_prices`。無ければ既定の `variants.price_jpy`。2026-11-28 追加) |
| 管理画面の見た目 | 業務系。ライト固定でダークモードは無し。白いパネルと薄い罫線、プライマリは 1 色、角丸と装飾は最小。どのページも「固定ヘッダ(タブ)→ 見出し行 → 本文」の同じ構造にして視線を散らさない(2026-11-28) |
| 管理者の認証 | `/admin` 配下は Cloudflare Access の Google ログイン。メンバーのメールを許可リストに入れる。ログインの仕組みは書かないが、Access を通ってきたこと(JWT)だけは Worker の入口で検証し、通らなければ `/admin` を開かない(2026-11-23 追加。「管理画面の入口」の節) |
| 技術書典後払い | 決済手段のひとつとして数だけ記録し、券は発行しない。配信は技術書典側に任せる |
| 公開面 | 旧サイト `books.428lab.net`(`428lab/books`、Astro 製の既刊紹介ページ)はこの Worker に統合する。見た目と機能は旧サイトをそのまま継承し(SCSS・HTML の構造・Swiper の挙動を移植)、新しいデザインは起こさない。DNS 移管後にカスタムドメインを向ければ旧サイトは役目を終える(2026-11-22 追加、2026-11-23 に継承と決定) |
| ダウンロードコード | QR が読めない人向けに、券のトークン(10 文字)をコードとしてトップの入力欄から打てるようにする。入力は DB で引いて署名付き URL に送り直すだけで、守りは署名付き URL 側の検証をそのまま使う(2026-11-22 追加) |
| sales-aggregator との関係 | 自動連携はしない。イベント別・決済手段別・商品別の集計を CSV で出せるようにして、月次集計は手で転記する |

## 部品

1. **POS(`/admin`)**: イベントを選び、商品(本 × バリアント)をタップして数量と決済手段を選び、確定する。1 回の確定 = 購入レコード 1 件。商品の価格は選んだイベントのもの(イベント別の価格が無ければ既定)。
2. **券の発行**: 電子版を含む購入には券を 1 枚作り、QR を画面に大きく出す。紙だけの購入には出さない。
3. **購入者ページ(`/d/:token`)**: 買った本の一覧、ダウンロードボタン、残り回数と期限、「この URL を自分のメールに送る」フォーム。
4. **配信**: PDF は非公開の R2 バケットに置く。ダウンロードは必ず Worker を通し、検証してから R2 のオブジェクトをストリームで返す。R2 の公開 URL は作らない。
5. **公開面(`/`、`/book/:id`)**: 旧サイト books.428lab.net をそのまま継承する。トップはメインビジュアル(スライド)、お知らせ、新作、既刊一覧に「ダウンロードコードをお持ちの方」の入力欄を添える。書籍詳細は旧サイトの個別ページと同じ項目(長い紹介文、出展スペース、紙面サンプルのモーダル、目次、書いた人たち、本誌内で紹介したサイト、正誤情報、SNS シェア)。表紙は `/covers/*`、紙面サンプルは `/samples/*`、ロゴ・アイコン・メインビジュアルは `/site/*` で配信する。作りは「公開面の作り」の節に。
6. **集計(`/admin/report`)**: イベント別の数と金額。CSV 出力。
8. **売上の後入力(`/admin/sales`、2026-11-28 追加)**: 技術書典のマーケットや後払いなど、POS を通らずに売れた分を「イベント × 月 × 品目 × 数量」で入れる。券は出さない。単価は入れた時点のそのイベントの価格を写す(あとで価格を変えても過去の行は変わらない。数量を直すと新しい価格)。0 にすると行が消える。集計に会場の売上と並べて載せ、CSV には月ごとに 1 行で続ける。後入力のあるイベントは消せない。
7. **イベントと価格(`/admin/events`、2026-11-28 追加)**: イベントの追加・名前と日付と券の期限の修正・削除(購入の記録があるものは消せない)と、イベントごとの価格表。券の期限は開催日(終了日、無ければ開始日)より前にはできない。期限を過ぎたイベントは一覧と価格表に赤く出し、POS の価格の行にも「券の期限○日を過ぎています」と出す。本 × 3 種類のセルに入れた値がそのイベントの価格になり、空欄は既定(`data/books.yaml` の `prices`)に従う。別のイベントの価格を丸ごとコピーできる(作るときも、あとからも)。品目がまだ無い組み合わせ(seed の `prices` に無い種類)に価格を入れると既定 null の品目が作られる。 イベントの最終日(無ければ開始日)より後に出た本(`books.published_on` がそれより後)は、そのイベントの価格表・レジ・売上入力に並べず、購入も記録しない(2026-11-28 追加。過去の技術書典 14〜20 をイベントとして起こしたときに、後の回の本を出さないため。発行日かイベントの日付が無ければ並べる)。標準価格は段階制で、紙+電子は新刊 1,500 円・それ以前 1,000 円、電子は新刊 1,000 円・1 つ前の回 800 円・それ以前 500 円(2026-12-07 に改定。電子は技術書典マーケットの販売価格と同じ)。過去の技術書典 14〜20 には当時の段階制(その回の新刊 1,500 / 1,000、1 つ前の巻の電子 800)をイベントの価格の初期値として入れ、技術書典21 の既刊(tbf18〜20)は当日のお品書きどおり 1,000 / 500。

## データモデル(D1)

```sql
books          (id TEXT PK, slug TEXT UNIQUE, title TEXT, subtitle TEXT, event_label TEXT,
                event_no INTEGER, published_on TEXT, cover_key TEXT, pdf_key TEXT,
                is_active INTEGER, sort INTEGER,
                description TEXT, market_url TEXT, booth_url TEXT,   -- 公開面の紹介文と購入先(0002)
                detail_json TEXT)   -- 書籍詳細(長い紹介文・目次・書いた人など)の JSON。形は src/lib/catalog.ts の BookDetail(0003)
code_attempts  (id INTEGER PK, ip_hash TEXT, attempted_at INTEGER)   -- ダウンロードコード入力の失敗記録(0003)
variants       (id TEXT PK, book_id TEXT, kind TEXT CHECK(kind IN ('paper','ebook','set')),
                price_jpy INTEGER, is_active INTEGER)
events         (id TEXT PK, name TEXT, starts_on TEXT, ends_on TEXT, ticket_until TEXT)   -- ticket_until: 券のリクエスト期限 'YYYY-MM-DD'(日本時間のその日の終わり)。NULL なら購入から TICKET_TTL_DAYS 日(0006)
event_prices   (event_id TEXT, variant_id TEXT, price_jpy INTEGER CHECK(>= 0), PK(event_id, variant_id))   -- イベントごとの価格。行が無ければ variants.price_jpy(0004)。seed はイベントの `prices` を初期値として入れ、既にある行は触らない
sales_entries  (id INTEGER PK, event_id TEXT, month TEXT 'YYYY-MM', variant_id TEXT, quantity INTEGER CHECK(> 0),
                unit_price_jpy INTEGER, updated_at INTEGER, updated_by TEXT, UNIQUE(event_id, month, variant_id))   -- 後から入れる売上(0005)
purchases      (id TEXT PK, event_id TEXT, payment_method TEXT
                  CHECK(payment_method IN ('cash','paypay','tbf_postpay','other')),
                total_jpy INTEGER, note TEXT, created_by TEXT, created_at INTEGER,
                client_id TEXT UNIQUE)            -- オフラインキューの重複送信を弾く
purchase_items (purchase_id TEXT, variant_id TEXT, quantity INTEGER, unit_price_jpy INTEGER)
tokens         (id TEXT PK, purchase_id TEXT, exp INTEGER, key_id INTEGER,
                max_downloads_per_book INTEGER DEFAULT 5,
                revoked_at INTEGER, created_at INTEGER,
                claimed_email TEXT, claimed_at INTEGER)   -- 第 2 段階で使う
downloads      (id INTEGER PK, token_id TEXT, book_id TEXT, at INTEGER, ip_hash TEXT, ua TEXT)
mail_log       (id INTEGER PK, token_id TEXT, to_hash TEXT, at INTEGER)
```

- `purchases.id` と `tokens.id` は `crypto.getRandomValues` から作る 10 文字(小文字英数、紛らわしい文字を除く)。推測できない値にするが、守りは署名と DB 照合で持つ。
- 券と購入を分けるのは、再発行(期限延長、漏洩時の差し替え)で同じ購入に新しい券を出すため。
- 表紙は R2 に置いて `/covers/:key` で公開する。PDF と同じバケットでよいが、公開してよいのは表紙だけ。

## 署名付き URL

```text
https://books.428lab.net/d/{token}?exp={unixtime}&k={keyId}&sig={sig}
sig = base64url( HMAC-SHA256( keys[keyId], token + "|" + exp ) ) の先頭 22 文字(128 bit)
```

- `exp` は発行時に計算した絶対時刻。イベントに券の期限(`events.ticket_until`)があれば日本時間のその日の 23:59:59、無ければ「購入日から 365 日」。検証は `exp > now` と署名一致だけ。購入時刻は `purchases.created_at` にある。
- `k` は鍵の世代番号。鍵は `SIGNING_KEYS`(JSON `{"1":"<base64>"}`)と `SIGNING_KEY_CURRENT` を wrangler の secret に持つ。入れ替えても古い券は死なない。
- 発行する URL の末尾には `&b=tbf21,tbf20` のように買った電子版の本の id を付ける(2026-11-22 追加)。これは URL を見れば何の券か分かるための手がかりで、署名には含めず、権限の判断にも使わない。落とせる本は必ず `tokens → purchases → purchase_items` から引くので、`b` を書き換えても落とせる本は増えない(テストあり)。価格は載せない。
- **署名だけで完結させず、必ず DB を引く**。署名は偽造を防ぎ、DB は失効(`revoked_at`)と回数制限を可能にする。
- 検証の順番: 形式 → `exp > now` → 署名(定数時間比較)→ `tokens` にあり失効していない → 購入が存在 → ページ表示。
- 失敗の見せ方(2026-11-28): 署名が合わない(`sig`・`exp`・`k`・token のどれかを書き換えた、DB の記録と食い違う)は **403「この URL は無効です」**、形が崩れている(途中で切れた、パラメータが無い)は **404「URL が正しくありません」**。どちらも見出しを「Invalid URL」にして、QR を読み直す・URL をそのまま開く・ダウンロードコードを入れる、の順に案内する。期限切れ・失効・購入の取り消しは 410、署名は正しいが記録が無い券は 404「券が見つかりません」。署名の検証は DB を引く前に済むので、無効と答えても券の有無は漏れない。
- ファイル取得は `POST /d/{token}/files/{bookId}`。同じ検証に加えて `downloads` の件数が `max_downloads_per_book` 未満なら、R2 から `Content-Disposition: attachment` でストリームする。PDF は 24〜89 MB あるので、バッファせずストリームで返す。
- `tokens.max_downloads_per_book` が 0 の券は回数無制限(2026-11-28 追加)。POS は常に既定値(5)で発行し、無制限はコマンド発行(下記)だけが使う。購入者ページでは残り回数を出さない。
- **コマンドでの発行**(2026-11-28 追加): 見本誌・寄贈・サポート対応など POS を通さない配布は `scripts/issue-ticket.ts` で券を作る。価格 0 の「その他」の購入(`created_by` は `cli:<ユーザー>`)として記録し、期限(日数か日付)・本ごとの回数(0 で無制限)・渡す本を指定できる。URL と QR(PNG / SVG)とメモを `tickets/`(コミットしない)に出す。署名は Worker と同じ式で、鍵はローカルが `.dev.vars`、本番が `.secrets/signing-production.env`(secret と同じ値。コミットしない)。取り消しは POS の購入の再表示から。印刷して配るときは `scripts/print-tickets.ts` が A4 に 8 枚(表紙・QR・URL・コード・期限)を並べた PDF を作る。
- 券の URL が漏れた場合の止め方: 管理画面で `revoked_at` を入れる(即時)。回数上限(本ごと 5 回)。再発行して旧券を失効。第 2 段階でメール紐づけ。

## POS の流れ

1. イベントを選ぶ(既定は開催中のもの。価格表から戻ったときは `?event=` のもの)。イベントを切り替えると価格もそのイベントのものに変わる(価格未定になった品目はカートから外す)。商品の上に「価格は○○のもの(通常と違う価格 N 件)」と「価格を直す」の 1 行を出し、管理画面はどのページも一番上に同じタブ(レジ / 集計 / 売上入力 / イベントと価格)を固定し、POS のヘッダはイベントの選択と履歴だけにする(行き先を探させない、視線を散らさない)。商品一覧の API は品目ごとに既定の `price_jpy` と `event_prices {イベント ID: 価格}` を返し、POS 側で引くので、オフラインでも切り替えられる。
2. 商品グリッド(本 × バリアント)。タップで数量 +1。長押しで −1 か数量入力。
3. 合計を見て、決済手段のボタン(現金 / PayPay / 技術書典後払い / その他)を押す。押したらそのまま確定(選んでから確定、の 2 段階にしない。2026-11-28 変更)。間違えたら直後の取り消しで戻す。
4. 確定は `POST /admin/api/purchases`。価格はクライアントを信じず、サーバーがイベントと品目から引く(`event_prices` → `variants.price_jpy` の順)。電子版を含めば券を作り、QR(URL)を画面いっぱいに出す。券の期限はイベントの `ticket_until`(日本時間のその日の終わり)、無ければ購入から `TICKET_TTL_DAYS` 日。期限を過ぎたイベントでは 400 で断り、購入も記録しない(お客さまが開いた時点で 410 になる券を出さない)。「次の客」で戻る。
5. オフライン時は確定内容を IndexedDB のキューに積み、復帰時に送る。`client_id` で重複を弾く。キューにある間は QR を出せない旨を表示する。
6. 直前の購入の取り消し(数量ミス対応)。取り消しは `purchases` を消さず `note` と `voided_at` を付ける(列を追加する)。

## 管理画面の入口(2026-11-23 追加)

Access を設定し終える前にデプロイすると POS が誰でも開け、購入を作って券を出せてしまう。設定後も、Access が掛かっていないホスト名から同じ Worker に届く経路が残りうる。そこで `/admin` は「確かめられなければ開かない」を既定にする。

- `/admin` 配下のすべて(画面、API、POS の JS、集計、CSV)の手前で、Access が付ける JWT(ヘッダ `Cf-Access-Jwt-Assertion`、無ければクッキー `CF_Authorization`)を検証する。RS256 の署名(チームの公開鍵 `https://<チーム>.cloudflareaccess.com/cdn-cgi/access/certs`)、`iss`、`aud`(Access アプリの AUD タグ)、`exp`。
- 設定は `wrangler.jsonc` の vars に `ACCESS_TEAM_DOMAIN` と `ACCESS_AUD`(どちらも secret ではない)。**2 つそろうまで `/admin` は誰にも開かない**(403)。公開面と購入者ページ(`/`、`/book/*`、`/code`、`/d/*`)は影響を受けない。
- 購入の記録者(`purchases.created_by`)は検証済みの JWT のメールアドレス。クライアントが送ってくる `Cf-Access-Authenticated-User-Email` ヘッダは信じない。
- 公開鍵は 1 時間使い回し、知らない `kid` が来たら 60 秒以上空けて取り直す。取れないときは 503 で通さない。
- ローカルは `.dev.vars` の `ADMIN_AUTH_DISABLED=1` で確認を外す。効くのは localhost と LAN の IP(10/8、172.16/12、192.168/16)で開いたときだけで、本番のホスト名では値が入っていても開かない。
- 公開ホストは `books.428lab.net`(`routes` の `custom_domain: true`。DNS と証明書は Cloudflare 管理)。`workers_dev: true` も残し、`preview_urls: false`(版ごとのプレビュー URL は出さない)。
- Access 側の設定(Zero Trust のチーム作成、`/admin` を対象にしたアプリ、許可するメールアドレス)は Shino3 さんがダッシュボードで行う。手順は README の「管理画面を開く」。

## 購入者ページ

- 買った本の一覧(表紙、タイトル)、本ごとにダウンロードボタンと残り回数、券の期限。
- 「この URL を自分に送る」: メールアドレスを入れると Resend で同じ URL を送る。第 1 段階では紐づけはせず、送るだけ。券ごとに 1 日 3 通まで。`mail_log` にはアドレスのハッシュだけ残す。Resend の API キーが未設定のあいだは、このフォーム自体を出さない。
- Resend の送信元ドメインは 428lab.net の DNS が Cloudflare に来てから設定する。それまでは Resend の検証用ドメインで動作確認のみ。

## ダウンロードコード

- コードは券のトークンそのもの(10 文字、`abcdefghjkmnpqrstuvwxyz23456789` の文字だけ)。画面では `vzeck-q7dmk` のように 5-5 で区切って出す。POS の QR の下、購入の再表示ページ、購入者ページに出す。
- 入力はトップの `POST /code`。大文字・ハイフン・空白・全角は吸収する。形が違えば 400、DB に無ければ 404(どちらもトップを入力つきで返す)。
- 合えば `tokens.exp` と `tokens.key_id` から署名付き URL を組み直し(`b` 付き)、303 で `/d/...` に送る。失効・期限切れ・購入の取り消しはそこで判定し 410 になる。コード側で先回りして判定しない(どの URL から来ても同じ検証を通す)。
- 守り: トークンは 31^10 ≈ 2^49 通りで推測できないが、署名無しで DB を引く入口になるので失敗回数で止める。失敗は IP のハッシュで `code_attempts` に記録し、15 分に 10 回失敗した IP は 429(正しいコードでも)。成功は記録しない。古い記録は失敗を記録するついでに消す。
- `GET /?code=xxxxx-xxxxx` で入力欄を埋めておける(キャッシュしない)。QR が読めない人に口頭で伝える、メールに書く、といった使い方のため。

## 公開面の作り(旧サイトの継承)

- **スタイル**: 旧サイトの SCSS(FLOCSS 風、約 1,700 行)を `src/styles/` に置き、`npm run build:css`(sass)で `src/client/site.css` にコンパイルする。Worker はこれをテキストモジュールとして読み、`/assets/site.css` で配信する(ETag は内容のハッシュ。テンプレートは `assetUrl()` で `?v=` 付きの URL を使う)。コンパイル結果もコミットする。
- **HTML**: 旧サイトのコンポーネント(Header / MainVisual / News / NewBook / Backno / 書籍詳細の各セクション / Sample モーダル / フッタ)をクラス名と入れ子ごと `hono/html` に写す。
- **JS**: メインビジュアル(fade、自動送り)と紙面サンプルのモーダルは旧サイトと同じ Swiper。`npm install` の postinstall で `node_modules/swiper` から `src/client/vendor/`(gitignore)にコピーし、`/assets/swiper.js` と `/assets/swiper.css` で配信する。CDN は使わない。ページ固有の JS は `src/client/site.client.js` → `/assets/site.js`。
- **画像**: ロゴ・アイコン・背景・OGP・favicon・メインビジュアル・本ごとの OGP は R2 の `site/` に置き(`scripts/upload-pdfs.sh site`、元は `inbox/site/`)、`/site/*` と `/favicon.ico` で配信する。公開するのは `covers/`・`samples/`・`site/` の 3 つの prefix だけ。
- **トップのデータ**: 本のマスタ以外(メインビジュアルの画像一覧、お知らせ)は旧サイトと同じく手書きの `data/site.json`。Worker にバンドルされるので、直したらデプロイで反映する。
- **メインビジュアル画像**: 旧サイトの画像(tbf15〜18)は `inbox/site/mv/` に取り込んだ。新しい本の画像ができるまでは `scripts/make-mv-banner.sh <id> "<題名>" "<ラベル>"` が表紙から 1600×680 と 800×1019 の代用画像を作る。
- **旧 URL**: `/book/001`〜`/book/005`(末尾スラッシュ付きも)は新しい id へ 301。共有済みのリンクと検索結果を生かす。
- 管理画面(POS・集計・購入の再表示)は公開面のスタイルを使わず、今までどおり小さな組み込み CSS のまま。

## 初期データ

- 本のマスタ: `~/Project/techbookfest-21-oshinagaki/books.yaml`(tbf18〜21。タイトル、表紙、仕様、確定価格)と `~/Project/techbookfest-qr/data.yaml`(tbf14〜19 の PDF とサムネイル)。
- 価格(お品書きで確定済み): 新刊 tbf21 は紙 1,500 円・電子 1,000 円。tbf18〜20 は紙 1,000 円・電子 500 円。tbf14〜17 の価格とセット価格は未確定。
- PDF: `~/Project/techbookfest-21/ebook.pdf`、`~/Project/techbookfest-20/ebook.pdf`、`~/Project/techbookfest-19/ebook.pdf`、`~/Project/techbookfest-qr/books/tbf14〜19.pdf`。
- 投入は `scripts/seed.ts`(D1)と `scripts/upload-pdfs.sh`(R2、wrangler r2 object put)で行う。PDF 自体はリポジトリに入れない。
- 旧サイト(`428lab/books`、Astro)の書籍データは `scripts/import-astro.ts <クローン先>` で `data/books.yaml` の `detail`(長い紹介文・出展スペース・目次・書いた人・リンク・正誤表・サンプル枚数)と `market_url` / `booth_url` / `description`(未設定のときだけ)に取り込む。紙面サンプル画像は `inbox/samples/<id>/<n>.webp` に集め、`scripts/upload-pdfs.sh samples` で R2 の `samples/` に置く。対応は 001→tbf14、002→tbf15、003→tbf16、004→tbf17、005→tbf18。価格は取り込まない(`prices` が正)。

## 第 1 段階でやらないこと

購入者のアカウントとログイン、決済サービスとの連携、紙の在庫管理、sales-aggregator への自動連携、漏洩検知の通知。(`books.428lab.net` も当初はここに入れていたが、2026-11-28 に接続した)

## 第 2 段階(URL は変えずに足せるように作る)

- メール紐づけ(claim): 購入者がメールアドレスを入れ、確認リンクを踏んだら `tokens.claimed_email` に入れる。以降のダウンロードはそのメール経由のリンクか、確認時のブラウザだけに絞る。紐づけ後の生の券は無効化できる。
- 紐づけ前に複数の端末からアクセスがあったら管理者に通知。
- 鍵ローテーションの運用手順。
- (済)`books.428lab.net` への切り替え(2026-11-28)。

## 実装の順番

1. `wrangler` プロジェクト(Hono + TypeScript)。D1 のマイグレーション、R2 バケット、secret の用意。`wrangler dev` で動く骨組み。
2. 署名ユーティリティ(発行・検証)と `/d/:token` の検証、`POST /d/:token/files/:bookId` の配信。ここは単体テストを書く(期限切れ、署名不一致、失効、回数超過)。
3. 管理 API と POS 画面(最小)。確定 → 券 → QR 表示まで通す。
4. 公開カタログ。
5. Resend 送信。
6. 初期データ投入スクリプト。
7. オフラインキュー(PWA)。
8. 公開面の作り込み(2026-11-22 追加): 旧サイトからの移行(書籍詳細、`import-astro.ts`)、ダウンロードコード入力、券の URL の `b`。2026-11-23 に「新デザイン 3 案」ではなく旧サイトの見た目と機能をそのまま継承すると決め、SCSS・Swiper・画像・お知らせの移植に切り替えた。

## 決めた経緯(2026-11-22 の相談から)

- 既刊の配布は `techbookfest-qr` の Dropbox 共有リンク + QR で、全員同じ URL のため漏れたら誰でも落とせ、期限も効いていなかった。本仕様はこれの置き換え。
- `sales-aggregator`(Next.js + Firestore)は月次の集計アプリで 1 件ずつの購入は持たない。POS は別に作る。
- `books.428lab.net` は未使用。確認時点で 428lab.net のネームサーバーが お名前.com の失効用(`dns1.onamae-expired.com`)のままで、全ホストがパーキングに向いていた。更新は 2026-11-21 に済んでいる。ネームサーバーの復旧は Shino3 さんがレジストラ側で行う。2026-11-27 に復旧し、11-28 に Worker を接続した。
