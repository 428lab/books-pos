import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { CODE_MAX_FAILURES, formatCode, normalizeCode } from "../src/lib/code";
import { NOW, seedCatalog, seedTicket } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function postCode(code: string, ip = "203.0.113.9") {
  return app.request(
    "/code",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip },
      body: new URLSearchParams({ code }).toString(),
      redirect: "manual",
    },
    env,
  );
}

describe("ダウンロードコードの正規化", () => {
  it("大文字・ハイフン・空白・全角を吸収して 10 文字のトークンにする", () => {
    expect(normalizeCode("abcdefghjk")).toBe("abcdefghjk");
    expect(normalizeCode("ABCDE-FGHJK")).toBe("abcdefghjk");
    expect(normalizeCode("  abcde fghjk ")).toBe("abcdefghjk");
    expect(normalizeCode("ａｂｃｄｅ－ｆｇｈｊｋ")).toBe("abcdefghjk");
  });
  it("長さや文字種が違えば null", () => {
    expect(normalizeCode("abcdefghj")).toBeNull(); // 9 文字
    expect(normalizeCode("abcdefghjkk")).toBeNull(); // 11 文字
    expect(normalizeCode("abcdefghj1")).toBeNull(); // 1 は使わない文字
    expect(normalizeCode("")).toBeNull();
  });
  it("表示は 5-5 に区切る", () => {
    expect(formatCode("abcdefghjk")).toBe("abcde-fghjk");
  });
});

describe("POST /code", () => {
  it("実在するコードなら署名付き URL(b 付き)へ 303", async () => {
    const t = await seedTicket();
    const res = await postCode(formatCode(t.token).toUpperCase());
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${t.path}&b=tbf21`);
    // 送られた先は購入者ページとして開ける
    const page = await app.request(res.headers.get("location")!, { method: "GET" }, env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("未来を掴め");
  });

  it("存在しないコードは 404 で、入力欄に打った値を戻す", async () => {
    const res = await postCode("zzzzz-zzzzz");
    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).toContain("見つかりませんでした");
    expect(body).toContain('value="zzzzz-zzzzz"');
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("形式が違うコードは 400", async () => {
    const res = await postCode("hello");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("形式が違います");
  });

  it("失効した券のコードも /d/ に送り、そこで 410 になる(コード側では判定しない)", async () => {
    const t = await seedTicket({ revokedAt: NOW - 5 });
    const res = await postCode(t.token);
    expect(res.status).toBe(303);
    const page = await app.request(res.headers.get("location")!, { method: "GET" }, env);
    expect(page.status).toBe(410);
  });

  it("同じ IP から失敗が続くと、正しいコードでも 429。別の IP は影響しない", async () => {
    const t = await seedTicket();
    for (let i = 0; i < CODE_MAX_FAILURES; i++) {
      expect((await postCode("zzzzz-zzzzz", "198.51.100.1")).status).toBe(404);
    }
    const blocked = await postCode(t.token, "198.51.100.1");
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toContain("試行回数");
    expect((await postCode(t.token, "198.51.100.2")).status).toBe(303);
  });

  it("GET /?code= で入力欄を埋めておける(キャッシュしない)", async () => {
    const res = await app.request("/?code=abcde-fghjk", { method: "GET" }, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('value="abcde-fghjk"');
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
