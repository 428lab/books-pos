import { describe, expect, it } from "vitest";
import { ID_RE, newId } from "../src/lib/id";
import { base64Decode, base64url, buildTicketUrl, checkSignature, loadKeyRing, sign, timingSafeEqualString } from "../src/lib/sign";
import { NOW, TEST_KEY_RAW, testKey } from "./helpers";

const ringPromise = loadKeyRing(JSON.stringify({ "1": btoa(TEST_KEY_RAW["1"]!), "2": btoa(TEST_KEY_RAW["2"]!) }));

describe("ID", () => {
  it("10 文字で、紛らわしい文字を含まない", () => {
    for (let i = 0; i < 200; i++) {
      const id = newId();
      expect(id).toMatch(ID_RE);
      expect(id).not.toMatch(/[ilo01]/);
    }
  });
  it("重複しない(1000 回)", () => {
    const set = new Set(Array.from({ length: 1000 }, () => newId()));
    expect(set.size).toBe(1000);
  });
});

describe("base64url", () => {
  it("往復できる", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const s = base64url(bytes);
    expect(s).not.toMatch(/[+/=]/);
    expect(Array.from(base64Decode(s))).toEqual(Array.from(bytes));
  });
});

describe("署名", () => {
  it("同じ入力なら同じ 22 文字の base64url になる", async () => {
    const key = await testKey();
    const a = await sign(key, "abcdefghjk", 1800000000);
    const b = await sign(key, "abcdefghjk", 1800000000);
    expect(a).toBe(b);
    expect(a).toHaveLength(22);
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
  it("token か exp が 1 文字でも違えば変わる", async () => {
    const key = await testKey();
    const base = await sign(key, "abcdefghjk", 1800000000);
    expect(await sign(key, "abcdefghjm", 1800000000)).not.toBe(base);
    expect(await sign(key, "abcdefghjk", 1800000001)).not.toBe(base);
  });
  it("鍵が違えば変わる", async () => {
    expect(await sign(await testKey("1"), "abcdefghjk", 1800000000)).not.toBe(await sign(await testKey("2"), "abcdefghjk", 1800000000));
  });
  it("URL の形が仕様どおり", async () => {
    const url = buildTicketUrl("https://books.428lab.net", "abcdefghjk", 1800000000, "1", "x".repeat(22));
    expect(url).toBe("https://books.428lab.net/d/abcdefghjk?exp=1800000000&k=1&sig=" + "x".repeat(22));
  });
  it("買った本の id を渡すと末尾に b= が付く。id の形でないものは落とす", async () => {
    const sig = "x".repeat(22);
    expect(buildTicketUrl("https://books.428lab.net", "abcdefghjk", 1800000000, "1", sig, ["tbf21", "tbf20"])).toBe(
      `https://books.428lab.net/d/abcdefghjk?exp=1800000000&k=1&sig=${sig}&b=tbf21,tbf20`,
    );
    expect(buildTicketUrl("https://books.428lab.net", "abcdefghjk", 1800000000, "1", sig, ["tbf21", "../x", "A B"])).toBe(
      `https://books.428lab.net/d/abcdefghjk?exp=1800000000&k=1&sig=${sig}&b=tbf21`,
    );
  });
});

describe("checkSignature", () => {
  const token = "abcdefghjk";
  const exp = NOW + 3600;
  async function valid(keyId = "1") {
    return { token, exp: String(exp), k: keyId, sig: await sign(await testKey(keyId), token, exp) };
  }

  it("正しい券は通る", async () => {
    const r = await checkSignature(await ringPromise, await valid(), NOW);
    expect(r).toEqual({ ok: true, token, exp, keyId: "1" });
  });
  it("別世代の鍵で署名した券も、その世代番号なら通る(鍵の入れ替え)", async () => {
    const r = await checkSignature(await ringPromise, await valid("2"), NOW);
    expect(r.ok).toBe(true);
  });
  it("形式: token・exp・k・sig のどれが崩れても format", async () => {
    const ring = await ringPromise;
    const v = await valid();
    expect(await checkSignature(ring, { ...v, token: "ABCDEFGHJK" }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, token: "abcdefghj" }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, exp: undefined }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, exp: "12ab" }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, k: "" }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, sig: v.sig.slice(0, 21) }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, sig: v.sig + "A" }, NOW)).toEqual({ ok: false, reason: "format" });
    expect(await checkSignature(ring, { ...v, sig: null }, NOW)).toEqual({ ok: false, reason: "format" });
  });
  it("期限切れ: exp が now 以下なら expired(署名が正しくても)", async () => {
    const ring = await ringPromise;
    const past = NOW - 1;
    const sig = await sign(await testKey(), token, past);
    expect(await checkSignature(ring, { token, exp: String(past), k: "1", sig }, NOW)).toEqual({ ok: false, reason: "expired" });
    const sigNow = await sign(await testKey(), token, NOW);
    expect(await checkSignature(ring, { token, exp: String(NOW), k: "1", sig: sigNow }, NOW)).toEqual({ ok: false, reason: "expired" });
  });
  it("署名不一致: sig を 1 文字変える・exp を延ばす・別の鍵番号を名乗る", async () => {
    const ring = await ringPromise;
    const v = await valid();
    const flipped = (v.sig[0] === "A" ? "B" : "A") + v.sig.slice(1);
    expect(await checkSignature(ring, { ...v, sig: flipped }, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(await checkSignature(ring, { ...v, exp: String(exp + 86400) }, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(await checkSignature(ring, { ...v, k: "2" }, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(await checkSignature(ring, { ...v, token: "abcdefghjm" }, NOW)).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("知らない鍵世代は unknown_key", async () => {
    const v = await valid();
    expect(await checkSignature(await ringPromise, { ...v, k: "9" }, NOW)).toEqual({ ok: false, reason: "unknown_key" });
  });
});

describe("timingSafeEqualString", () => {
  it("同じ文字列だけ true", () => {
    expect(timingSafeEqualString("abc", "abc")).toBe(true);
    expect(timingSafeEqualString("abc", "abd")).toBe(false);
    expect(timingSafeEqualString("abc", "ab")).toBe(false);
    expect(timingSafeEqualString("", "")).toBe(true);
  });
});

describe("loadKeyRing", () => {
  it("形が崩れた SIGNING_KEYS は読まない", async () => {
    await expect(loadKeyRing("not json")).rejects.toThrow();
    await expect(loadKeyRing("[]")).rejects.toThrow();
    await expect(loadKeyRing("{}")).rejects.toThrow();
    await expect(loadKeyRing(JSON.stringify({ a: btoa(TEST_KEY_RAW["1"]!) }))).rejects.toThrow(/世代番号/);
    await expect(loadKeyRing(JSON.stringify({ "1": btoa("short") }))).rejects.toThrow(/短すぎ/);
  });
});
