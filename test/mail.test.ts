import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { MAIL_PER_DAY, normalizeEmail, renderTicketMail, sendTicketMail } from "../src/lib/mail";
import { NOW, seedCatalog, seedTicket } from "./helpers";

beforeEach(async () => {
  await seedCatalog();
});

const MAIL = { to: "someone@example.com", url: "https://books.428lab.net/d/abcdefghjk?exp=1&k=1&sig=x", expLabel: "2027年11月22日", titles: ["未来を掴め", "More <b>"] };

describe("normalizeEmail", () => {
  it("前後の空白を落として小文字にし、崩れた形は null", () => {
    expect(normalizeEmail("  Foo@Example.COM ")).toBe("foo@example.com");
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("foo")).toBeNull();
    expect(normalizeEmail("foo@bar")).toBeNull();
    expect(normalizeEmail("a b@example.com")).toBeNull();
    expect(normalizeEmail(`${"a".repeat(250)}@example.com`)).toBeNull();
  });
});

describe("renderTicketMail", () => {
  it("URL・本の題名・期限が本文に入り、HTML はエスケープされる", () => {
    const m = renderTicketMail(MAIL);
    expect(m.subject).toContain("四谷ラボ");
    expect(m.text).toContain(MAIL.url);
    expect(m.text).toContain("・未来を掴め");
    expect(m.text).toContain("2027年11月22日");
    expect(m.html).toContain(`href="${MAIL.url.replace(/&/g, "&amp;")}"`);
    expect(m.html).toContain("More &lt;b&gt;");
    expect(m.html).not.toContain("More <b>");
  });
});

describe("sendTicketMail", () => {
  it("Resend の API に from/to/subject を渡し、id を返す", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: "mail_123" }), { status: 200 }));
    const r = await sendTicketMail({ RESEND_API_KEY: "re_test", MAIL_FROM: "四谷ラボ <books@428lab.net>" }, MAIL, fetcher as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, id: "mail_123", dryRun: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer re_test");
    const body = JSON.parse(init.body as string);
    expect(body.from).toBe("四谷ラボ <books@428lab.net>");
    expect(body.to).toEqual(["someone@example.com"]);
    expect(body.subject).toContain("ダウンロード URL");
    expect(body.text).toContain(MAIL.url);
  });
  it("Resend がエラーなら ok:false", async () => {
    const fetcher = vi.fn(async () => new Response("nope", { status: 422 }));
    const r = await sendTicketMail({ RESEND_API_KEY: "re_test", MAIL_FROM: "x <x@example.com>" }, MAIL, fetcher as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(502);
  });
  it("API キーがなければ送らずに 503", async () => {
    const fetcher = vi.fn();
    const r = await sendTicketMail({ MAIL_FROM: "x <x@example.com>" }, MAIL, fetcher as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, status: 503, detail: expect.stringContaining("RESEND_API_KEY") });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("MAIL_DRY_RUN=1 なら送らずに成功扱い", async () => {
    const fetcher = vi.fn();
    const r = await sendTicketMail({ MAIL_DRY_RUN: "1" }, MAIL, fetcher as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, id: null, dryRun: true });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("POST /d/:token/mail", () => {
  async function send(path: string, email: string) {
    const [p, q] = path.split("?");
    return app.request(`${p}/mail?${q}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email }).toString(),
    }, env);
  }
  async function logCount(token: string) {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM mail_log WHERE token_id = ?1").bind(token).first<{ n: number }>();
    return row?.n ?? 0;
  }

  it("正しい券なら送って mail_log にハッシュだけ残し、ページに戻す", async () => {
    const t = await seedTicket();
    const res = await send(t.path, "Buyer@Example.com");
    expect(res.status).toBe(303);
    const loc = res.headers.get("location")!;
    expect(loc).toContain(`/d/${t.token}?exp=${t.exp}&k=1&sig=`);
    expect(loc).toContain("&mail=sent");
    expect(await logCount(t.token)).toBe(1);
    const row = await env.DB.prepare("SELECT to_hash FROM mail_log").first<{ to_hash: string }>();
    expect(row!.to_hash).toMatch(/^[0-9a-f]{24}$/);
    expect(row!.to_hash).not.toContain("example");

    const page = await (await app.request(loc, { method: "GET" }, env)).text();
    expect(page).toContain("送りました");
  });

  it("1 日 3 通を超えると limit", async () => {
    const t = await seedTicket();
    for (let i = 0; i < MAIL_PER_DAY; i++) {
      expect((await send(t.path, "buyer@example.com")).headers.get("location")).toContain("mail=sent");
    }
    const res = await send(t.path, "buyer@example.com");
    expect(res.headers.get("location")).toContain("mail=limit");
    expect(await logCount(t.token)).toBe(MAIL_PER_DAY);
  });

  it("昨日の分は数えない", async () => {
    const t = await seedTicket();
    await env.DB.batch(
      Array.from({ length: 3 }, () => env.DB.prepare("INSERT INTO mail_log (token_id, to_hash, at) VALUES (?1, 'x', ?2)").bind(t.token, NOW - 86400 - 60)),
    );
    expect((await send(t.path, "buyer@example.com")).headers.get("location")).toContain("mail=sent");
  });

  it("形の崩れたアドレスは invalid で記録しない", async () => {
    const t = await seedTicket();
    expect((await send(t.path, "not-an-address")).headers.get("location")).toContain("mail=invalid");
    expect(await logCount(t.token)).toBe(0);
  });

  it("期限切れ・署名不一致・失効の券では送らない", async () => {
    const expired = await seedTicket({ exp: NOW - 1 });
    expect((await send(expired.path, "buyer@example.com")).status).toBe(410);
    const revoked = await seedTicket({ token: "bbbbbbbbbb", purchaseId: "qqqqqqqqqq", revokedAt: NOW });
    expect((await send(revoked.path, "buyer@example.com")).status).toBe(410);
    const ok = await seedTicket({ token: "cccccccccc", purchaseId: "rrrrrrrrrr" });
    expect((await send(ok.path.replace(/sig=(.)/, (_, c: string) => `sig=${c === "A" ? "B" : "A"}`), "buyer@example.com")).status).toBe(403);
    expect(await logCount(expired.token)).toBe(0);
    expect(await logCount(revoked.token)).toBe(0);
    expect(await logCount(ok.token)).toBe(0);
  });
});

describe("メール送信が使えない設定のとき", () => {
  it("購入者ページに送信フォームを出さない(Resend のキーも dry-run も無い)", async () => {
    await seedCatalog();
    const t = await seedTicket();
    const withMail = await app.request(t.path, { method: "GET" }, env);
    expect(await withMail.text()).toContain('name="email"');
    const noMail = await app.request(t.path, { method: "GET" }, { ...env, MAIL_DRY_RUN: undefined, RESEND_API_KEY: undefined } as unknown as typeof env);
    expect(noMail.status).toBe(200);
    const body = await noMail.text();
    expect(body).not.toContain('name="email"');
    expect(body).toContain("PDF をダウンロード");
  });
});
