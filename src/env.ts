/** Worker に渡る binding と secret。wrangler.jsonc と .dev.vars に対応する */
export type Bindings = {
  DB: D1Database;
  FILES: R2Bucket;
  /** secret: 署名鍵の束 {"<世代番号>": "<base64>"} */
  SIGNING_KEYS: string;
  /** secret: いま発行に使う世代番号 */
  SIGNING_KEY_CURRENT: string;
  /** 券の期限(日)。既定 365 */
  TICKET_TTL_DAYS?: string;
  /** 本ごとのダウンロード上限。既定 5 */
  MAX_DOWNLOADS_PER_BOOK?: string;
  /** 券の URL の基点。未設定ならリクエストの origin を使う */
  PUBLIC_BASE_URL?: string;
  /** secret: Resend の API キー(第 5 段階) */
  RESEND_API_KEY?: string;
  /** 送信元。428lab.net の DNS が Cloudflare に来るまでは Resend の検証用ドメイン */
  MAIL_FROM?: string;
  /** "1" なら送らずログに出す(ローカル用) */
  MAIL_DRY_RUN?: string;
};

export type AppEnv = { Bindings: Bindings };

export function ticketTtlSeconds(env: Bindings): number {
  const days = Number(env.TICKET_TTL_DAYS ?? 365);
  return (Number.isFinite(days) && days > 0 ? days : 365) * 86400;
}

export function maxDownloadsPerBook(env: Bindings): number {
  const n = Number(env.MAX_DOWNLOADS_PER_BOOK ?? 5);
  return Number.isInteger(n) && n > 0 ? n : 5;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}
