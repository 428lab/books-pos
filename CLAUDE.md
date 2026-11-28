# 428lab-books

四谷ラボ(428lab)がイベントで本を売るための販売基盤。会場のレジ(POS)、電子版のダウンロード券(署名付き URL + QR)、既刊のマスタと公開カタログをひとつにまとめる。
仕様は [docs/spec.md](docs/spec.md) にある。迷ったら仕様を読み、仕様に無いことは Shino3 さんに聞く。

- 作成: 2026-11-22。GitHub は [428lab/books-pos](https://github.com/428lab/books-pos)(2026-11-28 に公開。それまでは private)。公開リポジトリなので、本番で生きている券のコード・購入 ID・署名付き URL は README・コメント・テスト・PR に書かない(例は `ab12cd34ef` のようなダミーにする)。`428lab/books` は別物(Astro 製の既刊紹介ページ、2024〜2025)なので触らない
- 基盤: Cloudflare Workers(Hono, TypeScript)+ D1 + R2、メールは Resend
- 公開: `books.428lab.net`(2026-11-28 に接続。`wrangler.jsonc` の `routes`)。`books.shino3.workers.dev` は確認用と発行済みの券の宛先として残す

## 約束事

- 返答・コメント・コミットメッセージは日本語
- wrangler を触る前に `wrangler` スキルを読む。`wrangler whoami` でアカウントを確認してから作る
- secret(署名鍵、Resend の API キー)は wrangler secret に置く。リポジトリにも `.dev.vars` のコミットにも入れない。`.dev.vars.example` を置く
- PDF と表紙の原本はリポジトリに入れない。`inbox/` は素材の置き場で、コミットしない
- 署名検証とダウンロード制限は単体テストを書く。期限切れ・署名不一致・失効・回数超過の 4 つは必ず
- 画面の確認はスクリーンショットを撮って送る(モバイル幅 375px を基準。POS はスマホで使う)
- push・PR・マージ・コミットは頼まれたときだけ。頼まれたら ブランチ → PR → マージ の流れで main に入れる
- 先に作り込まず、仕様の「実装の順番」に沿って動くものを小さく見せながら進める

## 関連リポジトリ

- `~/Project/techbookfest-21-oshinagaki`: お品書き。`books.yaml` に tbf18〜21 のタイトル・表紙・確定価格がある
- `~/Project/techbookfest-qr`: 現行の配布方法(Dropbox + QR)。`data.yaml` と `books/*.pdf`(tbf14〜19)
- `~/Project/techbookfest-18` 〜 `-21`: 各回の原稿。`ebook.pdf` が電子版
- `~/Project/sales-aggregator`: 月次の売上集計(Next.js + Firestore)。自動連携はしない
- `~/Project/428lab-website`: 本体サイト(Astro + Firebase Hosting)

## 最初の指示(相談したセッションから引き継ぎ)

1. `docs/spec.md` を読む
2. `wrangler whoami` でどの Cloudflare アカウントにログインしているかを確認する
3. Shino3 さんに一度にまとめて聞く(選択肢つきで、決め打ちしない): どのアカウントに作るか、Worker・D1・R2 の名前(案: `books` / `books-db` / `books-files`)、tbf14〜17 の価格と「紙 + 電子セット」の価格、Resend のアカウントがあるか
4. 回答が来るまでは Cloudflare のアカウントに何も作らず、ローカルで `wrangler dev` が動く骨組み(Hono + D1 マイグレーション)までを進める
5. 以降は仕様の「実装の順番」どおり。第 1 の区切りは順番 1〜3 がローカルで動き、テストが通り、POS で購入を記録 → QR → 購入者ページからファイルが落ちるところまでをスクリーンショットで示せること。そこで報告し、デプロイに進むか確認する
