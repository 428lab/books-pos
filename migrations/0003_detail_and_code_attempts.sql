-- 公開カタログの詳細(長い紹介文・目次・書いた人・正誤表など)と、ダウンロードコード入力の失敗記録
ALTER TABLE books ADD COLUMN detail_json TEXT;   -- JSON。形は src/lib/catalog.ts の BookDetail

-- ダウンロードコードの総当たりを防ぐ。失敗だけを IP のハッシュで記録し、一定時間に一定回数で受け付けを止める
CREATE TABLE code_attempts (
  id            INTEGER PRIMARY KEY,
  ip_hash       TEXT NOT NULL,
  attempted_at  INTEGER NOT NULL
);
CREATE INDEX idx_code_attempts_ip ON code_attempts (ip_hash, attempted_at);
