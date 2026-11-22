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
| 公開ホスト | 第 1 段階は `*.workers.dev`。428lab.net の DNS を Cloudflare に移管したあと `books.428lab.net` をカスタムドメインに割り当てる |
| 購入者の紐づけ | 第 1 段階は券と期限のみ。URL は最初から購入 ID ベースにし、第 2 段階でメール紐づけ(claim)を足す |
| 券の期限 | 購入から 365 日。再発行で延長できる |
| オフライン | オンライン前提。POS の購入記録だけはオフラインでも溜められる PWA にする。QR 発行には通信が要る |
| 商品の形 | 本ごとに「紙」「電子」「紙 + 電子セット」のバリアント。無償配布物は価格 0 の品目として数だけ記録 |
| 管理者の認証 | `/admin` 配下は Cloudflare Access の Google ログイン。メンバーのメールを許可リストに入れる。認証コードは書かない |
| 技術書典後払い | 決済手段のひとつとして数だけ記録し、券は発行しない。配信は技術書典側に任せる |
| sales-aggregator との関係 | 自動連携はしない。イベント別・決済手段別・商品別の集計を CSV で出せるようにして、月次集計は手で転記する |

## 部品

1. **POS(`/admin`)**: イベントを選び、商品(本 × バリアント)をタップして数量と決済手段を選び、確定する。1 回の確定 = 購入レコード 1 件。
2. **券の発行**: 電子版を含む購入には券を 1 枚作り、QR を画面に大きく出す。紙だけの購入には出さない。
3. **購入者ページ(`/d/:token`)**: 買った本の一覧、ダウンロードボタン、残り回数と期限、「この URL を自分のメールに送る」フォーム。
4. **配信**: PDF は非公開の R2 バケットに置く。ダウンロードは必ず Worker を通し、検証してから R2 のオブジェクトをストリームで返す。R2 の公開 URL は作らない。
5. **公開カタログ(`/`)**: 本の一覧(表紙、タイトル、回、価格、購入先のリンク)。既刊管理の見せ場。
6. **集計(`/admin/report`)**: イベント別の数と金額。CSV 出力。

## データモデル(D1)

```sql
books          (id TEXT PK, slug TEXT UNIQUE, title TEXT, subtitle TEXT, event_label TEXT,
                event_no INTEGER, published_on TEXT, cover_key TEXT, pdf_key TEXT,
                is_active INTEGER, sort INTEGER)
variants       (id TEXT PK, book_id TEXT, kind TEXT CHECK(kind IN ('paper','ebook','set')),
                price_jpy INTEGER, is_active INTEGER)
events         (id TEXT PK, name TEXT, starts_on TEXT, ends_on TEXT)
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

- `exp` は発行時に「購入日から 365 日」を計算した絶対時刻。検証は `exp > now` と署名一致だけ。購入時刻は `purchases.created_at` にある。
- `k` は鍵の世代番号。鍵は `SIGNING_KEYS`(JSON `{"1":"<base64>"}`)と `SIGNING_KEY_CURRENT` を wrangler の secret に持つ。入れ替えても古い券は死なない。
- URL に本の ID や価格は載せない。すべて `tokens → purchases → purchase_items` から引く。
- **署名だけで完結させず、必ず DB を引く**。署名は偽造を防ぎ、DB は失効(`revoked_at`)と回数制限を可能にする。
- 検証の順番: 形式 → `exp > now` → 署名(定数時間比較)→ `tokens` にあり失効していない → 購入が存在 → ページ表示。
- ファイル取得は `POST /d/{token}/files/{bookId}`。同じ検証に加えて `downloads` の件数が `max_downloads_per_book` 未満なら、R2 から `Content-Disposition: attachment` でストリームする。PDF は 24〜89 MB あるので、バッファせずストリームで返す。
- 券の URL が漏れた場合の止め方: 管理画面で `revoked_at` を入れる(即時)。回数上限(本ごと 5 回)。再発行して旧券を失効。第 2 段階でメール紐づけ。

## POS の流れ

1. イベントを選ぶ(既定は開催中のもの)。
2. 商品グリッド(本 × バリアント)。タップで数量 +1。長押しで −1 か数量入力。
3. 決済手段を選ぶ(現金 / PayPay / 技術書典後払い / その他)。合計を確認して確定。
4. 確定で `POST /admin/api/purchases`。電子版を含めば券を作り、QR(URL)を画面いっぱいに出す。「次の客」で戻る。
5. オフライン時は確定内容を IndexedDB のキューに積み、復帰時に送る。`client_id` で重複を弾く。キューにある間は QR を出せない旨を表示する。
6. 直前の購入の取り消し(数量ミス対応)。取り消しは `purchases` を消さず `note` と `voided_at` を付ける(列を追加する)。

## 購入者ページ

- 買った本の一覧(表紙、タイトル)、本ごとにダウンロードボタンと残り回数、券の期限。
- 「この URL を自分に送る」: メールアドレスを入れると Resend で同じ URL を送る。第 1 段階では紐づけはせず、送るだけ。券ごとに 1 日 3 通まで。`mail_log` にはアドレスのハッシュだけ残す。
- Resend の送信元ドメインは 428lab.net の DNS が Cloudflare に来てから設定する。それまでは Resend の検証用ドメインで動作確認のみ。

## 初期データ

- 本のマスタ: `~/Project/techbookfest-21-oshinagaki/books.yaml`(tbf18〜21。タイトル、表紙、仕様、確定価格)と `~/Project/techbookfest-qr/data.yaml`(tbf14〜19 の PDF とサムネイル)。
- 価格(お品書きで確定済み): 新刊 tbf21 は紙 1,500 円・電子 1,000 円。tbf18〜20 は紙 1,000 円・電子 500 円。tbf14〜17 の価格とセット価格は未確定。
- PDF: `~/Project/techbookfest-21/ebook.pdf`、`~/Project/techbookfest-20/ebook.pdf`、`~/Project/techbookfest-19/ebook.pdf`、`~/Project/techbookfest-qr/books/tbf14〜19.pdf`。
- 投入は `scripts/seed.ts`(D1)と `scripts/upload-pdfs.sh`(R2、wrangler r2 object put)で行う。PDF 自体はリポジトリに入れない。

## 第 1 段階でやらないこと

購入者のアカウントとログイン、決済サービスとの連携、紙の在庫管理、sales-aggregator への自動連携、`books.428lab.net` 本番ドメイン(DNS 移管後)、漏洩検知の通知。

## 第 2 段階(URL は変えずに足せるように作る)

- メール紐づけ(claim): 購入者がメールアドレスを入れ、確認リンクを踏んだら `tokens.claimed_email` に入れる。以降のダウンロードはそのメール経由のリンクか、確認時のブラウザだけに絞る。紐づけ後の生の券は無効化できる。
- 紐づけ前に複数の端末からアクセスがあったら管理者に通知。
- 鍵ローテーションの運用手順。
- `books.428lab.net` への切り替え。

## 実装の順番

1. `wrangler` プロジェクト(Hono + TypeScript)。D1 のマイグレーション、R2 バケット、secret の用意。`wrangler dev` で動く骨組み。
2. 署名ユーティリティ(発行・検証)と `/d/:token` の検証、`POST /d/:token/files/:bookId` の配信。ここは単体テストを書く(期限切れ、署名不一致、失効、回数超過)。
3. 管理 API と POS 画面(最小)。確定 → 券 → QR 表示まで通す。
4. 公開カタログ。
5. Resend 送信。
6. 初期データ投入スクリプト。
7. オフラインキュー(PWA)。

## 決めた経緯(2026-11-22 の相談から)

- 既刊の配布は `techbookfest-qr` の Dropbox 共有リンク + QR で、全員同じ URL のため漏れたら誰でも落とせ、期限も効いていなかった。本仕様はこれの置き換え。
- `sales-aggregator`(Next.js + Firestore)は月次の集計アプリで 1 件ずつの購入は持たない。POS は別に作る。
- `books.428lab.net` は未使用。確認時点で 428lab.net のネームサーバーが お名前.com の失効用(`dns1.onamae-expired.com`)のままで、全ホストがパーキングに向いていた。更新は 2026-11-21 に済んでいる。ネームサーバーの復旧は Shino3 さんがレジストラ側で行う。
