-- 428lab books 初期スキーマ(docs/spec.md のデータモデル)
-- 時刻はすべて unix 秒(INTEGER)。日付は 'YYYY-MM-DD' の TEXT。

CREATE TABLE books (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  subtitle      TEXT,
  event_label   TEXT,            -- 初出イベントの表示名(例: 技術書典21)
  event_no      INTEGER,         -- 技術書典の回数。並び順と表示に使う
  published_on  TEXT,            -- 発行日
  cover_key     TEXT,            -- R2 のキー(covers/...)。公開してよい
  pdf_key       TEXT,            -- R2 のキー(pdf/...)。Worker 経由でしか出さない
  is_active     INTEGER NOT NULL DEFAULT 1,
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE variants (
  id          TEXT PRIMARY KEY,
  book_id     TEXT NOT NULL REFERENCES books(id),
  kind        TEXT NOT NULL CHECK (kind IN ('paper', 'ebook', 'set')),
  price_jpy   INTEGER,           -- NULL は価格未定(POS で選べない)。0 は無償配布
  is_active   INTEGER NOT NULL DEFAULT 1,
  UNIQUE (book_id, kind)
);

CREATE TABLE events (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  starts_on  TEXT,
  ends_on    TEXT
);

CREATE TABLE purchases (
  id              TEXT PRIMARY KEY,   -- 10 文字の乱数 ID
  event_id        TEXT NOT NULL REFERENCES events(id),
  payment_method  TEXT NOT NULL CHECK (payment_method IN ('cash', 'paypay', 'tbf_postpay', 'other')),
  total_jpy       INTEGER NOT NULL,
  note            TEXT,
  created_by      TEXT,
  created_at      INTEGER NOT NULL,
  voided_at       INTEGER,            -- 取り消し。行は消さない
  client_id       TEXT UNIQUE         -- オフラインキューの重複送信を弾く
);
CREATE INDEX idx_purchases_event ON purchases (event_id, created_at);

CREATE TABLE purchase_items (
  purchase_id     TEXT NOT NULL REFERENCES purchases(id),
  variant_id      TEXT NOT NULL REFERENCES variants(id),
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_jpy  INTEGER NOT NULL,
  PRIMARY KEY (purchase_id, variant_id)
);

CREATE TABLE tokens (
  id                       TEXT PRIMARY KEY,   -- 10 文字の乱数 ID。URL の /d/{token}
  purchase_id              TEXT NOT NULL REFERENCES purchases(id),
  exp                      INTEGER NOT NULL,   -- 絶対期限(unix 秒)
  key_id                   INTEGER NOT NULL,   -- 署名に使った鍵の世代
  max_downloads_per_book   INTEGER NOT NULL DEFAULT 5,
  revoked_at               INTEGER,
  created_at               INTEGER NOT NULL,
  claimed_email            TEXT,               -- 第 2 段階(メール紐づけ)で使う
  claimed_at               INTEGER
);
CREATE INDEX idx_tokens_purchase ON tokens (purchase_id);

CREATE TABLE downloads (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id  TEXT NOT NULL REFERENCES tokens(id),
  book_id   TEXT NOT NULL REFERENCES books(id),
  at        INTEGER NOT NULL,
  ip_hash   TEXT,
  ua        TEXT
);
CREATE INDEX idx_downloads_token_book ON downloads (token_id, book_id);

CREATE TABLE mail_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id  TEXT NOT NULL REFERENCES tokens(id),
  to_hash   TEXT NOT NULL,   -- アドレスのハッシュだけ残す
  at        INTEGER NOT NULL
);
CREATE INDEX idx_mail_log_token ON mail_log (token_id, at);
