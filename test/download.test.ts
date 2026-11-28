import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { NOW, PDF_BYTES, downloadCount, seedCatalog, seedTicket, signedPath } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

async function get(path: string) {
  return app.request(path, { method: "GET" }, env);
}
async function download(path: string, bookId = "tbf21") {
  const [p, q] = path.split("?");
  return app.request(`${p}/files/${bookId}?${q}`, { method: "POST", headers: { "cf-connecting-ip": "203.0.113.5", "user-agent": "test" } }, env);
}

describe("購入者ページ /d/:token", () => {
  it("正しい券なら本の一覧と残り回数が出る", async () => {
    const t = await seedTicket();
    const res = await get(t.path);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("未来を掴め");
    expect(body).toContain(`/d/${t.token}/files/tbf21?exp=${t.exp}&amp;k=1&amp;sig=`);
    expect(body).toMatch(/残り <span class="remaining">5<\/span> 回/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("期限切れの券は 410", async () => {
    const t = await seedTicket({ exp: NOW - 10 });
    const res = await get(t.path);
    expect(res.status).toBe(410);
    expect(await res.text()).toContain("期限切れ");
  });

  it("署名が合わない(書き換えた)URL は 403 で「この URL は無効です」", async () => {
    const t = await seedTicket();
    const tampered = t.path.replace(/sig=(.)/, (_, c: string) => `sig=${c === "A" ? "B" : "A"}`);
    const res = await get(tampered);
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain("この URL は無効です");
    expect(html).toContain("Invalid URL");
    expect(html).toContain("ダウンロードコード"); // 直し方の案内
    // exp だけ延ばす
    expect((await get(t.path.replace(`exp=${t.exp}`, `exp=${t.exp + 86400}`))).status).toBe(403);
    // 別の鍵番号を名乗る(ある世代でも、無い世代でも)
    expect((await get(t.path.replace("k=1", "k=2"))).status).toBe(403);
    expect((await get(t.path.replace("k=1", "k=9"))).status).toBe(403);
    // token を 1 文字変える
    expect((await get(t.path.replace(`/d/${t.token}`, `/d/${t.token.slice(0, 9)}${t.token[9] === "a" ? "b" : "a"}`))).status).toBe(403);
  });

  it("形が崩れた(切れた)URL は 404 で「URL が正しくありません」", async () => {
    const t = await seedTicket();
    // 署名なし
    const res = await get(`/d/${t.token}`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("URL が正しくありません");
    // 署名が途中で切れている
    expect((await get(t.path.slice(0, -3))).status).toBe(404);
    // exp が数字でない
    expect((await get(t.path.replace(`exp=${t.exp}`, "exp=abc"))).status).toBe(404);
  });

  it("署名は正しいが DB にない券は 404 で「券が見つかりません」", async () => {
    const path = await signedPath("zzzzzzzzzz", NOW + 3600);
    const res = await get(path);
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("券が見つかりません");
    expect(html).not.toContain("Invalid URL");
  });

  it("失効した券は 410", async () => {
    const t = await seedTicket({ revokedAt: NOW - 5 });
    const res = await get(t.path);
    expect(res.status).toBe(410);
    expect(await res.text()).toContain("無効");
  });

  it("取り消された購入の券は 410", async () => {
    const t = await seedTicket({ voidedAt: NOW - 5 });
    expect((await get(t.path)).status).toBe(410);
  });

  it("URL の exp が DB の記録と違う券は、署名が通っても無効(403)", async () => {
    const t = await seedTicket();
    const other = await signedPath(t.token, t.exp + 1);
    const res = await get(other);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("この URL は無効です");
  });

  it("URL の b= は手がかりにすぎず、書き換えても落とせる本は増えない", async () => {
    const t = await seedTicket(); // 買ったのは tbf21 の電子版だけ
    const forged = `${t.path}&b=tbf21,tbf20`;
    const page = await get(forged);
    expect(page.status).toBe(200);
    expect(await page.text()).not.toContain("More 分散型SNS");
    expect((await download(forged, "tbf20")).status).toBe(404);
    expect(await downloadCount(t.token, "tbf20")).toBe(0);
  });

  it("紙だけの購入の券には落とせる本がない", async () => {
    const t = await seedTicket({ paperOnly: true });
    const res = await get(t.path);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("落とせる電子版はありません");
  });
});

describe("配信 POST /d/:token/files/:bookId", () => {
  it("正しい券なら PDF を attachment で返し、回数を記録する", async () => {
    const t = await seedTicket();
    const res = await download(t.path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain('attachment; filename="tbf21.pdf"');
    expect(res.headers.get("content-length")).toBe(String(PDF_BYTES.length));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF_BYTES);
    expect(await downloadCount(t.token)).toBe(1);
    const row = await env.DB.prepare("SELECT ip_hash, ua FROM downloads").first<{ ip_hash: string; ua: string }>();
    expect(row?.ip_hash).toMatch(/^[0-9a-f]{24}$/);
    expect(row?.ip_hash).not.toContain("203.0.113.5");
    const page = await (await get(t.path)).text();
    expect(page).toMatch(/残り <span class="remaining">4<\/span> 回/);
  });

  it("期限切れなら 410 で何も記録しない", async () => {
    const t = await seedTicket({ exp: NOW - 1 });
    const res = await download(t.path);
    expect(res.status).toBe(410);
    expect(await downloadCount(t.token)).toBe(0);
  });

  it("署名不一致なら 403 で何も記録しない", async () => {
    const t = await seedTicket();
    const tampered = t.path.replace(/sig=(.)/, (_, c: string) => `sig=${c === "A" ? "B" : "A"}`);
    const res = await download(tampered);
    expect(res.status).toBe(403);
    expect(await downloadCount(t.token)).toBe(0);
    // 署名なしは 404
    expect((await download(`/d/${t.token}?`)).status).toBe(404);
  });

  it("失効した券なら 410 で何も記録しない", async () => {
    const t = await seedTicket({ revokedAt: NOW });
    const res = await download(t.path);
    expect(res.status).toBe(410);
    expect(await downloadCount(t.token)).toBe(0);
  });

  it("回数超過なら 429 で本体を返さず、それ以上記録しない", async () => {
    const t = await seedTicket({ max: 2 });
    expect((await download(t.path)).status).toBe(200);
    expect((await download(t.path)).status).toBe(200);
    const res = await download(t.path);
    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).not.toBe("application/pdf");
    expect(await downloadCount(t.token)).toBe(2);
    const page = await (await get(t.path)).text();
    expect(page).toMatch(/残り <span class="remaining">0<\/span> 回/);
    expect(page).toMatch(/<button class="btn-primary" type="submit" disabled>/);
  });

  it("券に含まれない本は 404", async () => {
    const t = await seedTicket();
    expect((await download(t.path, "tbf20")).status).toBe(404);
    expect((await download(t.path, "nope")).status).toBe(404);
    expect(await downloadCount(t.token, "tbf20")).toBe(0);
  });

  it("R2 にファイルがなければ 404 で記録しない", async () => {
    await env.FILES.delete("pdf/tbf21.pdf");
    const t = await seedTicket();
    expect((await download(t.path)).status).toBe(404);
    expect(await downloadCount(t.token)).toBe(0);
  });
});

describe("回数無制限の券(max_downloads_per_book = 0。コマンド発行の見本誌など)", () => {
  it("上限を超えても落とせて、購入者ページに残り回数を出さない", async () => {
    const t = await seedTicket({ max: 0 });
    for (let i = 0; i < 7; i++) expect((await download(t.path)).status).toBe(200);
    expect(await downloadCount(t.token)).toBe(7);
    const body = await (await get(t.path)).text();
    expect(body).toContain("回数の制限はありません");
    expect(body).not.toContain('class="remaining"');
    expect(body).not.toMatch(/type="submit" disabled/);
  });
});
