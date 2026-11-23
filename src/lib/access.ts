/**
 * Cloudflare Access が付ける JWT(ヘッダ Cf-Access-Jwt-Assertion)の検証。
 *
 * /admin は Cloudflare Access(Google ログイン)の後ろに置く。ログインそのものは Access に任せ、ここでは
 * 「本当に Access を通ってきたリクエストか」だけを確かめる。Access の設定前や、Access を通らない経路
 * (別のホスト名など)から来たリクエストを通さないための確認で、通らなければ /admin は開かない(既定で閉じる)。
 *
 * 検証: RS256 の署名(チームの公開鍵)、iss(チームのドメイン)、aud(Access アプリの AUD タグ)、exp。
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
import { base64Decode } from "./sign";

export type AccessConfig = {
  /** 例: 428lab.cloudflareaccess.com */
  teamDomain: string;
  /** Access アプリの Application Audience (AUD) Tag */
  aud: string;
};

export type AccessFailure =
  | "missing"
  | "malformed"
  | "unknown_key"
  | "bad_signature"
  | "wrong_issuer"
  | "wrong_audience"
  | "expired"
  | "keys_unavailable";

export type AccessResult = { ok: true; email: string } | { ok: false; reason: AccessFailure };

type Jwk = JsonWebKey & { kid?: string };
/** チームの公開鍵(JWKS)を取ってくる関数。テストで差し替える */
export type KeyLoader = (teamDomain: string) => Promise<Jwk[]>;

const TEAM_DOMAIN_RE = /^[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/;

/** "428lab" / "428lab.cloudflareaccess.com" / "https://428lab.cloudflareaccess.com/" を同じ形にそろえる */
export function normalizeTeamDomain(v: string | undefined | null): string | null {
  if (!v) return null;
  let s = v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!s) return null;
  if (!s.includes(".")) s = `${s}.cloudflareaccess.com`;
  return TEAM_DOMAIN_RE.test(s) ? s : null;
}

/** 環境変数から設定を組む。どちらかが欠けていれば null(= 未設定) */
export function accessConfig(env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }): AccessConfig | null {
  const teamDomain = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN);
  const aud = env.ACCESS_AUD?.trim();
  return teamDomain && aud ? { teamDomain, aud } : null;
}

const defaultLoader: KeyLoader = async (teamDomain) => {
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Access の公開鍵を取得できません(${res.status})`);
  const body = (await res.json()) as { keys?: Jwk[] };
  if (!Array.isArray(body.keys)) throw new Error("Access の公開鍵の形が想定外です");
  return body.keys;
};

/** 公開鍵のキャッシュ。Access は鍵を定期的に入れ替えるので、知らない kid が来たら取り直す */
const KEY_TTL_SEC = 3600;
const REFETCH_MIN_SEC = 60;
const cache = new Map<string, { keys: Map<string, CryptoKey>; fetchedAt: number }>();

export function clearAccessKeyCache(): void {
  cache.clear();
}

async function loadKeys(teamDomain: string, loader: KeyLoader, now: number): Promise<Map<string, CryptoKey>> {
  const jwks = await loader(teamDomain);
  const keys = new Map<string, CryptoKey>();
  for (const jwk of jwks) {
    if (!jwk.kid || jwk.kty !== "RSA") continue;
    try {
      keys.set(jwk.kid, await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    } catch {
      // 読めない鍵は飛ばす
    }
  }
  cache.set(teamDomain, { keys, fetchedAt: now });
  return keys;
}

async function findKey(teamDomain: string, kid: string, loader: KeyLoader, now: number): Promise<CryptoKey | null> {
  const hit = cache.get(teamDomain);
  if (hit && now - hit.fetchedAt < KEY_TTL_SEC) {
    const key = hit.keys.get(kid);
    if (key) return key;
    // 鍵の入れ替え直後かもしれない。取り直しは間隔を空ける(でたらめな kid を連打されても外に問い合わせ続けない)
    if (now - hit.fetchedAt < REFETCH_MIN_SEC) return null;
  }
  return (await loadKeys(teamDomain, loader, now)).get(kid) ?? null;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(base64Decode(part)));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Access の JWT を検証し、通ればログインした人のメールアドレスを返す */
export async function verifyAccessJwt(
  token: string | undefined | null,
  cfg: AccessConfig,
  now: number,
  loader: KeyLoader = defaultLoader,
): Promise<AccessResult> {
  if (!token) return { ok: false, reason: "missing" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return { ok: false, reason: "malformed" };
  const [h, p, s] = parts as [string, string, string];
  const header = decodeJson(h);
  const payload = decodeJson(p);
  if (!header || !payload) return { ok: false, reason: "malformed" };
  // alg は RS256 だけを受ける("none" や HS256 へのすり替えを通さない)
  if (header.alg !== "RS256" || typeof header.kid !== "string") return { ok: false, reason: "malformed" };

  let key: CryptoKey | null;
  try {
    key = await findKey(cfg.teamDomain, header.kid, loader, now);
  } catch (e) {
    console.error(e);
    return { ok: false, reason: "keys_unavailable" };
  }
  if (!key) return { ok: false, reason: "unknown_key" };

  let sig: Uint8Array;
  try {
    sig = base64Decode(s);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(`${h}.${p}`));
  if (!valid) return { ok: false, reason: "bad_signature" };

  if (payload.iss !== `https://${cfg.teamDomain}`) return { ok: false, reason: "wrong_issuer" };
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(cfg.aud)) return { ok: false, reason: "wrong_audience" };
  if (typeof payload.exp !== "number" || payload.exp <= now) return { ok: false, reason: "expired" };
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return { ok: false, reason: "expired" };

  const email =
    typeof payload.email === "string" && payload.email
      ? payload.email
      : typeof payload.common_name === "string" && payload.common_name
        ? `service:${payload.common_name}` // サービストークンでのアクセス
        : "unknown";
  return { ok: true, email };
}
