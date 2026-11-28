-- 後から入れる売上(2026-11-28)。技術書典のマーケットや後払いなど、POS を通らずに売れた分を
-- 「イベント × 月 × 品目 × 数量」で記録する。券は出さない。単価は入れた時点のそのイベントの価格を写す。
-- 同じイベント・月・品目は 1 行で、数量を直すときは上書きする(0 にしたら行を消す)。
CREATE TABLE sales_entries (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id        TEXT NOT NULL REFERENCES events(id),
  month           TEXT NOT NULL,                        -- 'YYYY-MM'
  variant_id      TEXT NOT NULL REFERENCES variants(id),
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_jpy  INTEGER NOT NULL CHECK (unit_price_jpy >= 0),
  updated_at      INTEGER NOT NULL,
  updated_by      TEXT,
  UNIQUE (event_id, month, variant_id)
);
CREATE INDEX idx_sales_entries_event_month ON sales_entries (event_id, month);
