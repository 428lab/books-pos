# 428lab books

四谷ラボ(428lab)がイベントで本を売るための販売基盤。会場のレジ(POS)、電子版のダウンロード券(署名付き URL + QR)、既刊のマスタと公開カタログをひとつにまとめる。
仕様は [docs/spec.md](docs/spec.md)。

- Cloudflare Workers(Hono, TypeScript)+ D1 + R2。メールは Resend
- `/` … 公開カタログ(表紙、タイトル、回、価格、購入先リンク)
- `/admin` … POS(本番では Cloudflare Access の後ろに置く)。PWA で、通信できないあいだの確定は端末のキューに積んで後で送る
- `/admin/purchases/:id` … 購入の再表示(QR をもう一度出す、取り消す)
- `/admin/report` … イベント別の集計。`/admin/report.csv` で 1 購入 1 品目の CSV
- `/d/:token?exp&k&sig` … 購入者ページ。`POST /d/:token/files/:bookId` で PDF を配信、`POST /d/:token/mail` で URL を自分に送る
- `/covers/*` … 表紙(公開)。PDF は Worker を通さないと出ない

## ローカルで動かす

```bash
npm install
cp .dev.vars.example .dev.vars        # SIGNING_KEYS に 32 バイト以上の乱数(base64)を入れる
npm run db:migrate:local              # D1 のマイグレーション
npm run db:seed:local                 # data/books.yaml → D1(scripts/seed.ts)
scripts/prepare-inbox.sh              # 隣のリポジトリから表紙と PDF を inbox/ に集める(inbox/ はコミットしない)
scripts/upload-pdfs.sh --local        # inbox/ をローカル R2 に入れる
npm run dev                           # http://localhost:8787/admin が POS
```

鍵の生成例:

```bash
node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))'
```

## テスト

```bash
npm test          # vitest(@cloudflare/vitest-plugin で workerd 上で走る)
npm run typecheck
```

`test/sign.test.ts` が署名の発行と検証、`test/download.test.ts` が購入者ページと配信(期限切れ・署名不一致・失効・回数超過)、`test/purchase.test.ts` が POS の購入 API と取り消し、`test/mail.test.ts` がメール送信と 1 日 3 通の制限、`test/report.test.ts` が集計と CSV。

## 本のマスタ

[data/books.yaml](data/books.yaml) が既刊のマスタ。タイトル・回・発行日・表紙と PDF のキー・紹介文・購入先リンク・価格(紙 / 電子 / セット)を持つ。
直したら `node scripts/seed.ts --write` で [scripts/seed.sql](scripts/seed.sql) を作り直し、`--apply --local`(本番は `--apply --remote --yes`)で D1 に流す。何度流しても同じ結果になる。

## 置き場

| 場所 | 中身 |
|---|---|
| `src/lib/sign.ts` | 署名の発行と検証(URL だけで済む部分) |
| `src/lib/ticket.ts` | 券の検証(署名 + DB の失効・購入の存在)と落とせる本の一覧 |
| `src/lib/purchase.ts` | 購入の記録、券の発行、取り消し |
| `src/routes/download.ts` | `/d/:token` と配信 |
| `src/routes/admin.ts` | POS 画面と管理 API |
| `src/routes/catalog.ts` | 公開カタログと表紙の配信 |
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
- `TICKET_TTL_DAYS` / `MAX_DOWNLOADS_PER_BOOK`(vars): 券の期限(日)と本ごとのダウンロード上限

## POS のオフライン動作

確定した内容はまず端末の IndexedDB に積み、送れたら消す。通信できないときはそのまま残り、回線が戻ると自動で送る(`client_id` でサーバー側が重複を弾く)。
キューにある購入の券(QR)は、送信後に「未送信」ボタンの送信済み一覧 → 購入の再表示ページで出せる。商品一覧は localStorage と Service Worker のキャッシュにも控える。
