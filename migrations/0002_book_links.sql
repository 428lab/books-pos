-- 公開カタログ用: 紹介文と購入先のリンク
ALTER TABLE books ADD COLUMN description TEXT;
ALTER TABLE books ADD COLUMN market_url TEXT;   -- 技術書典マーケット
ALTER TABLE books ADD COLUMN booth_url TEXT;    -- BOOTH
