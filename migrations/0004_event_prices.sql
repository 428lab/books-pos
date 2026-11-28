-- イベントごとの価格(2026-11-28)。variants.price_jpy は既定の価格で、ここに行があるイベントではこちらを使う。
-- 行が無ければ既定に従う。0 は無償配布。管理画面(/admin/events)から入れる。
CREATE TABLE event_prices (
  event_id    TEXT NOT NULL REFERENCES events(id),
  variant_id  TEXT NOT NULL REFERENCES variants(id),
  price_jpy   INTEGER NOT NULL CHECK (price_jpy >= 0),
  PRIMARY KEY (event_id, variant_id)
);
CREATE INDEX idx_event_prices_variant ON event_prices (variant_id);
