import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { accessConfig, clearAccessKeyCache, type KeyLoader, normalizeTeamDomain, verifyAccessJwt } from "../src/lib/access";
import { isLocalHost } from "../src/lib/admin-guard";
import { base64url } from "../src/lib/sign";
import { NOW, seedCatalog } from "./helpers";

const TEAM = "team428.cloudflareaccess.com";
const AUD = "aud-tag-0123456789abcdef";
const CFG = { teamDomain: TEAM, aud: AUD };

type KeyPair = { privateKey: CryptoKey; jwk: JsonWebKey & { kid: string } };
let good: KeyPair;
let other: KeyPair; // 同じ kid を名乗る別の鍵(署名の偽造の検証用)

async function makeKey(kid: string): Promise<KeyPair> {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

const enc = (o: unknown) => base64url(new TextEncoder().encode(JSON.stringify(o)));

async function makeJwt(claims: Record<string, unknown>, opts: { key?: KeyPair; kid?: string; alg?: string } = {}): Promise<string> {
  const key = opts.key ?? good;
  const head = enc({ alg: opts.alg ?? "RS256", kid: opts.kid ?? key.jwk.kid, typ: "JWT" });
  const body = enc(claims);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${base64url(new Uint8Array(sig))}`;
}

const validClaims = (over: Record<string, unknown> = {}) => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  email: "member@example.com",
  exp: NOW + 3600,
  iat: NOW - 10,
  nbf: NOW - 10,
  ...over,
});

const loader: KeyLoader = async () => [good.jwk];

beforeAll(async () => {
  good = await makeKey("kid-good");
  other = await makeKey("kid-good");
});

beforeEach(() => {
  clearAccessKeyCache();
});

describe("Access の設定の読み取り", () => {
  it("チーム名だけでも、URL の形でも同じドメインになる", () => {
    expect(normalizeTeamDomain("team428")).toBe(TEAM);
    expect(normalizeTeamDomain("team428.cloudflareaccess.com")).toBe(TEAM);
    expect(normalizeTeamDomain("https://Team428.cloudflareaccess.com/")).toBe(TEAM);
  });
  it("cloudflareaccess.com 以外や空は受けない", () => {
    expect(normalizeTeamDomain("evil.example.com")).toBeNull();
    expect(normalizeTeamDomain("team428.cloudflareaccess.com.evil.example")).toBeNull();
    expect(normalizeTeamDomain("")).toBeNull();
    expect(normalizeTeamDomain(undefined)).toBeNull();
  });
  it("2 つそろわなければ未設定", () => {
    expect(accessConfig({})).toBeNull();
    expect(accessConfig({ ACCESS_TEAM_DOMAIN: "team428" })).toBeNull();
    expect(accessConfig({ ACCESS_AUD: AUD })).toBeNull();
    expect(accessConfig({ ACCESS_TEAM_DOMAIN: "team428", ACCESS_AUD: AUD })).toEqual(CFG);
  });
});

describe("verifyAccessJwt", () => {
  it("正しい JWT は通り、メールアドレスが取れる", async () => {
    expect(await verifyAccessJwt(await makeJwt(validClaims()), CFG, NOW, loader)).toEqual({ ok: true, email: "member@example.com" });
  });
  it("aud が文字列でも通る", async () => {
    expect((await verifyAccessJwt(await makeJwt(validClaims({ aud: AUD })), CFG, NOW, loader)).ok).toBe(true);
  });
  it("無い・形が崩れている", async () => {
    expect(await verifyAccessJwt(undefined, CFG, NOW, loader)).toEqual({ ok: false, reason: "missing" });
    expect(await verifyAccessJwt("", CFG, NOW, loader)).toEqual({ ok: false, reason: "missing" });
    expect(await verifyAccessJwt("abc.def", CFG, NOW, loader)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyAccessJwt("a.b.c", CFG, NOW, loader)).toEqual({ ok: false, reason: "malformed" });
  });
  it("alg を none や HS256 にすり替えたものは受けない", async () => {
    const none = `${enc({ alg: "none", kid: "kid-good" })}.${enc(validClaims())}.AAAA`;
    expect(await verifyAccessJwt(none, CFG, NOW, loader)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyAccessJwt(await makeJwt(validClaims(), { alg: "HS256" }), CFG, NOW, loader)).toEqual({ ok: false, reason: "malformed" });
  });
  it("別の鍵で署名したものは bad_signature(同じ kid を名乗っても)", async () => {
    expect(await verifyAccessJwt(await makeJwt(validClaims(), { key: other }), CFG, NOW, loader)).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("中身を書き換えたものは bad_signature", async () => {
    const [h, , s] = (await makeJwt(validClaims())).split(".");
    const forged = `${h}.${enc(validClaims({ email: "attacker@example.com" }))}.${s}`;
    expect(await verifyAccessJwt(forged, CFG, NOW, loader)).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("知らない kid は unknown_key", async () => {
    expect(await verifyAccessJwt(await makeJwt(validClaims(), { kid: "kid-unknown" }), CFG, NOW, loader)).toEqual({ ok: false, reason: "unknown_key" });
  });
  it("別のチーム・別のアプリ向けの JWT は受けない", async () => {
    expect(await verifyAccessJwt(await makeJwt(validClaims({ iss: "https://other.cloudflareaccess.com" })), CFG, NOW, loader)).toEqual({
      ok: false,
      reason: "wrong_issuer",
    });
    expect(await verifyAccessJwt(await makeJwt(validClaims({ aud: ["another-app"] })), CFG, NOW, loader)).toEqual({ ok: false, reason: "wrong_audience" });
  });
  it("期限切れ・exp が無いものは expired", async () => {
    expect(await verifyAccessJwt(await makeJwt(validClaims({ exp: NOW - 1 })), CFG, NOW, loader)).toEqual({ ok: false, reason: "expired" });
    expect(await verifyAccessJwt(await makeJwt(validClaims({ exp: undefined })), CFG, NOW, loader)).toEqual({ ok: false, reason: "expired" });
  });
  it("公開鍵を取れないときは keys_unavailable(通さない)", async () => {
    const failing: KeyLoader = async () => {
      throw new Error("network");
    };
    expect(await verifyAccessJwt(await makeJwt(validClaims()), CFG, NOW, failing)).toEqual({ ok: false, reason: "keys_unavailable" });
  });
  it("公開鍵は使い回し、知らない kid の連打では取り直さない", async () => {
    let calls = 0;
    const counting: KeyLoader = async () => {
      calls++;
      return [good.jwk];
    };
    const jwt = await makeJwt(validClaims());
    await verifyAccessJwt(jwt, CFG, NOW, counting);
    await verifyAccessJwt(jwt, CFG, NOW + 5, counting);
    await verifyAccessJwt(await makeJwt(validClaims(), { kid: "kid-unknown" }), CFG, NOW + 10, counting);
    expect(calls).toBe(1);
    // 間隔が空けば、知らない kid で取り直す(鍵の入れ替えに追従)
    await verifyAccessJwt(await makeJwt(validClaims(), { kid: "kid-unknown" }), CFG, NOW + 120, counting);
    expect(calls).toBe(2);
  });
});

describe("isLocalHost", () => {
  it("localhost と LAN の IP だけ true", () => {
    for (const h of ["localhost", "127.0.0.1", "10.1.111.20", "172.20.10.7", "192.168.1.5", "app.localhost", "[::1]"]) expect(isLocalHost(h)).toBe(true);
    for (const h of ["books.example.workers.dev", "books.428lab.net", "172.32.0.1", "8.8.8.8", "localhost.evil.example"]) expect(isLocalHost(h)).toBe(false);
  });
});

describe("/admin の入口", () => {
  // 本番と同じ条件: 確認は外さず、Access の値は各テストが明示的に渡す(wrangler.jsonc の本番の値を拾わない)
  const prod = (over: Record<string, unknown> = {}) =>
    ({ ...env, ADMIN_AUTH_DISABLED: undefined, ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined, ...over }) as unknown as typeof env;
  const purchaseBody = JSON.stringify({ event_id: "ev1", payment_method: "cash", items: [{ variant_id: "tbf21-ebook", quantity: 1 }] });
  const postPurchase = (e: typeof env, headers: Record<string, string> = {}, url = "/admin/api/purchases") =>
    app.request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: purchaseBody }, e);
  const purchaseCount = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases").first<{ n: number }>())!.n;

  beforeEach(async () => {
    await seedCatalog();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Access が未設定なら、画面も API も 403 で、購入は作られない", async () => {
    const page = await app.request("/admin", { method: "GET" }, prod());
    expect(page.status).toBe(403);
    expect(await page.text()).toContain("管理画面はまだ開いていません");
    expect(page.headers.get("cache-control")).toBe("no-store");

    for (const path of ["/admin/", "/admin/pos.js", "/admin/report", "/admin/report.csv", "/admin/purchases/abcdefghjk"]) {
      expect((await app.request(path, { method: "GET" }, prod())).status).toBe(403);
    }
    const api = await app.request("/admin/api/catalog", { method: "GET" }, prod());
    expect(api.status).toBe(403);
    expect(((await api.json()) as { reason: string }).reason).toBe("not_configured");

    expect((await postPurchase(prod())).status).toBe(403);
    expect(await purchaseCount()).toBe(0);
  });

  it("公開面と購入者ページの入口は、設定に関係なく開いている", async () => {
    expect((await app.request("/", { method: "GET" }, prod())).status).toBe(200);
    expect((await app.request("/book/tbf21", { method: "GET" }, prod())).status).toBe(200);
    expect((await app.request("/d/abcdefghjk", { method: "GET" }, prod())).status).toBe(404); // 券が無いだけで、403 ではない
  });

  it("Access を設定しても、JWT が無い・偽物なら 403。クライアントが名乗るメールのヘッダは信じない", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ keys: [good.jwk] }));
    const e = prod({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD });
    expect((await postPurchase(e)).status).toBe(403);
    expect((await postPurchase(e, { "cf-access-authenticated-user-email": "member@example.com" })).status).toBe(403);
    expect((await postPurchase(e, { "cf-access-jwt-assertion": await makeJwt(validClaims(), { key: other }) })).status).toBe(403);
    expect((await postPurchase(e, { "cf-access-jwt-assertion": await makeJwt(validClaims({ aud: ["another-app"] })) })).status).toBe(403);
    expect(await purchaseCount()).toBe(0);
  });

  it("正しい JWT なら通り、購入の記録者は JWT のメールアドレスになる", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ keys: [good.jwk] }));
    const e = prod({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD });
    const jwt = await makeJwt(validClaims());

    const res = await postPurchase(e, { "cf-access-jwt-assertion": jwt, "cf-access-authenticated-user-email": "spoofed@example.com" });
    expect(res.status).toBe(201);
    const row = await env.DB.prepare("SELECT created_by FROM purchases").first<{ created_by: string }>();
    expect(row!.created_by).toBe("member@example.com");
    expect(String(fetchSpy.mock.calls[0]![0])).toBe(`https://${TEAM}/cdn-cgi/access/certs`);

    // クッキー(CF_Authorization)でも通る
    const page = await app.request("/admin", { method: "GET", headers: { cookie: `CF_Authorization=${jwt}` } }, e);
    expect(page.status).toBe(200);
  });

  it("公開鍵を取れないときは 503 で、通さない", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("down", { status: 500 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = prod({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD });
    const res = await postPurchase(e, { "cf-access-jwt-assertion": await makeJwt(validClaims()) });
    expect(res.status).toBe(503);
    expect(await purchaseCount()).toBe(0);
  });

  it("確認を外す設定は、localhost と LAN の IP で開いたときだけ効く", async () => {
    const off = { ...env, ADMIN_AUTH_DISABLED: "1" } as typeof env;
    expect((await app.request("http://localhost/admin", { method: "GET" }, off)).status).toBe(200);
    expect((await app.request("http://172.20.10.7:8787/admin", { method: "GET" }, off)).status).toBe(200);
    expect((await app.request("https://books.example.workers.dev/admin", { method: "GET" }, off)).status).toBe(403);
    expect((await postPurchase(off, {}, "https://books.428lab.net/admin/api/purchases")).status).toBe(403);
    expect(await purchaseCount()).toBe(0);
  });
});
