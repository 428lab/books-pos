-- イベントごとの券(ダウンロード)のリクエスト期限。'YYYY-MM-DD' なら日本時間のその日の終わりまで、NULL なら通常(購入から TICKET_TTL_DAYS 日)。
-- 管理画面 /admin/events から入れる。seed は触らない(ON CONFLICT の更新対象に入れない)。
ALTER TABLE events ADD COLUMN ticket_until TEXT;
