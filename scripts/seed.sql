-- このファイルは scripts/seed.ts が data/books.yaml から生成する。直接編集せず、YAML を直して `node scripts/seed.ts --write`。
-- 何度流しても同じ結果になる(ON CONFLICT で上書き)。

INSERT INTO events (id, name, starts_on, ends_on) VALUES
  ('tbf21', '技術書典21(2026-11-23 池袋)', '2026-11-23', '2026-11-23'),
  ('other', 'その他の販売', NULL, NULL)
ON CONFLICT(id) DO UPDATE SET name = excluded.name, starts_on = excluded.starts_on, ends_on = excluded.ends_on;

INSERT INTO books (id, slug, title, subtitle, event_label, event_no, published_on, cover_key, pdf_key, description, market_url, booth_url, is_active, sort) VALUES
  ('tbf21', 'tbf21', '未来を掴め！AIと分散型と楽しい仲間たち', NULL, '技術書典21', 21, '2026-11-23', 'covers/tbf21.png', 'pdf/tbf21.pdf', 'Bluesky チームに聞く atproto の設計判断、紙とペンで届ける Nostr、AI エージェント時代のプロトコル構想まで。2004 年の mixi から 2026 年までをたどる「分散型SNS年表」も出典付きで収録。', NULL, NULL, 1, 21),
  ('tbf20', 'tbf20', 'More 分散型SNS！', 'Architectureのもっと深いトコロ', '技術書典20', 20, '2026-04-11', 'covers/tbf20.png', 'pdf/tbf20.pdf', 'Nostr リレー strfry のインデクス戦略、Bluesky クライアントを作って考えた「意味を剥がす」、LLM にデスクトップアプリを作らせる話。技術寄りの 3 本。', NULL, NULL, 1, 20),
  ('tbf19', 'tbf19', 'もっと! 分散型SNS', 'Mission: Next generation', '技術書典19', 19, '2025-11-16', 'covers/tbf19.png', 'pdf/tbf19.pdf', '応用編。NixOS と strfry で建てる Nostr リレー、Nostr イベントの DB 設計、AT Protocol を拡張した自作アプリ、分散型投稿ツール UniPoster、Concrnt 入門。', NULL, NULL, 1, 19),
  ('tbf18', 'tbf18', 'Enjoy! 分散型SNS', 'メタクソ化の特効薬は分散型だけ！', '技術書典18', 18, '2025-05-31', 'covers/tbf18.png', 'pdf/tbf18.pdf', 'Nostr・Bluesky・Concrnt のガイドブック。メタクソ化と分散型プラットフォーム、NIP-01 を読む、OpenSats 申請記、Nostrasia 2025 開催記など 16 本。', NULL, NULL, 1, 18),
  ('tbf17', 'tbf17', 'Hello Nostr, Yo Bluesky 3', '未来を描け！分散SNS', '技術書典17', 17, NULL, 'covers/tbf17.jpg', 'pdf/tbf17.pdf', NULL, NULL, NULL, 1, 17),
  ('tbf16', 'tbf16', 'Hello Nostr, Yo Bluesky 2', NULL, '技術書典16', 16, NULL, 'covers/tbf16.jpg', 'pdf/tbf16.pdf', NULL, NULL, NULL, 1, 16),
  ('tbf15', 'tbf15', 'Hello, Nostr! Yo Bluesky!', '分散SNSの最前線', '技術書典15', 15, NULL, 'covers/tbf15.jpg', 'pdf/tbf15.pdf', NULL, NULL, NULL, 1, 15),
  ('tbf14', 'tbf14', 'Hello, Nostr!', '先住民が教えるNostrの歩き方', '技術書典14', 14, NULL, 'covers/tbf14.jpg', 'pdf/tbf14.pdf', NULL, NULL, NULL, 1, 14),
  ('tbf21-sheet', 'bunsan-sns-sheet', '分散型SNSってなんですか？', 'A3 両面シート(無償配布)', '技術書典21', 21, '2026-11-23', NULL, 'pdf/tbf21-sheet.pdf', NULL, NULL, NULL, 1, 1)
ON CONFLICT(id) DO UPDATE SET
  slug = excluded.slug, title = excluded.title, subtitle = excluded.subtitle, event_label = excluded.event_label,
  event_no = excluded.event_no, published_on = excluded.published_on, cover_key = excluded.cover_key, pdf_key = excluded.pdf_key,
  description = excluded.description, market_url = excluded.market_url, booth_url = excluded.booth_url,
  is_active = excluded.is_active, sort = excluded.sort;

INSERT INTO variants (id, book_id, kind, price_jpy, is_active) VALUES
  ('tbf21-paper', 'tbf21', 'paper', 1500, 1),
  ('tbf21-ebook', 'tbf21', 'ebook', 1000, 1),
  ('tbf21-set', 'tbf21', 'set', NULL, 1),
  ('tbf20-paper', 'tbf20', 'paper', 1000, 1),
  ('tbf20-ebook', 'tbf20', 'ebook', 500, 1),
  ('tbf20-set', 'tbf20', 'set', NULL, 1),
  ('tbf19-paper', 'tbf19', 'paper', 1000, 1),
  ('tbf19-ebook', 'tbf19', 'ebook', 500, 1),
  ('tbf19-set', 'tbf19', 'set', NULL, 1),
  ('tbf18-paper', 'tbf18', 'paper', 1000, 1),
  ('tbf18-ebook', 'tbf18', 'ebook', 500, 1),
  ('tbf18-set', 'tbf18', 'set', NULL, 1),
  ('tbf17-paper', 'tbf17', 'paper', NULL, 1),
  ('tbf17-ebook', 'tbf17', 'ebook', NULL, 1),
  ('tbf17-set', 'tbf17', 'set', NULL, 1),
  ('tbf16-paper', 'tbf16', 'paper', NULL, 1),
  ('tbf16-ebook', 'tbf16', 'ebook', NULL, 1),
  ('tbf16-set', 'tbf16', 'set', NULL, 1),
  ('tbf15-paper', 'tbf15', 'paper', NULL, 1),
  ('tbf15-ebook', 'tbf15', 'ebook', NULL, 1),
  ('tbf15-set', 'tbf15', 'set', NULL, 1),
  ('tbf14-paper', 'tbf14', 'paper', NULL, 1),
  ('tbf14-ebook', 'tbf14', 'ebook', NULL, 1),
  ('tbf14-set', 'tbf14', 'set', NULL, 1),
  ('tbf21-sheet-paper', 'tbf21-sheet', 'paper', 0, 1),
  ('tbf21-sheet-ebook', 'tbf21-sheet', 'ebook', 0, 1)
ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, kind = excluded.kind, price_jpy = excluded.price_jpy, is_active = excluded.is_active;
