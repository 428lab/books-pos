/** 購入者ページ /d/:token と配信 POST /d/:token/files/:bookId */
import { Hono } from "hono";
import { type AppEnv, mailEnabled, nowSec } from "../env";
import { publicBaseUrl } from "../lib/base-url";
import { formatCode } from "../lib/code";
import { sha256Short } from "../lib/keys";
import { MAIL_PER_DAY, countRecentMails, normalizeEmail, sendTicketMail } from "../lib/mail";
import { buildTicketPath } from "../lib/sign";
import { describeFailure, listDownloadableBooks, resolveTicket } from "../lib/ticket";
import { buyerPage, type MailStatus, ticketErrorPage } from "../views/buyer";
import { dateJa } from "../views/layout";

const app = new Hono<AppEnv>();

function ticketQuery(c: { req: { param: (k: "token") => string; query: (k: string) => string | undefined } }) {
  return { token: c.req.param("token"), exp: c.req.query("exp"), k: c.req.query("k"), sig: c.req.query("sig") };
}

app.get("/:token", async (c) => {
  const now = nowSec();
  const q = ticketQuery(c);
  const r = await resolveTicket(c.env, q, now);
  if (!r.ok) {
    const f = describeFailure(r.reason);
    return c.html(ticketErrorPage(f), f.status);
  }
  const books = await listDownloadableBooks(c.env.DB, r.ticket.id, r.ticket.purchase_id);
  const ticketPath = buildTicketPath(r.ticket.id, r.ticket.exp, r.keyId, q.sig!);
  const mail = c.req.query("mail");
  const mailStatus: MailStatus | undefined = mail === "sent" || mail === "invalid" || mail === "limit" || mail === "error" ? mail : undefined;
  c.header("Cache-Control", "private, no-store");
  return c.html(buyerPage({ ticket: r.ticket, books, ticketPath, mailStatus, code: formatCode(r.ticket.id), mailEnabled: mailEnabled(c.env) }));
});

/** 「この URL を自分に送る」。紐づけはせず送るだけ。券ごとに 1 日 3 通まで */
app.post("/:token/mail", async (c) => {
  const now = nowSec();
  const q = ticketQuery(c);
  const r = await resolveTicket(c.env, q, now);
  if (!r.ok) {
    const f = describeFailure(r.reason);
    return c.text(f.title, f.status);
  }
  const ticketPath = buildTicketPath(r.ticket.id, r.ticket.exp, r.keyId, q.sig!);
  const back = (status: MailStatus) => c.redirect(`${ticketPath}&mail=${status}`, 303);

  const form = await c.req.parseBody();
  const email = typeof form.email === "string" ? normalizeEmail(form.email) : null;
  if (!email) return back("invalid");

  if ((await countRecentMails(c.env.DB, r.ticket.id, now - 86400)) >= MAIL_PER_DAY) return back("limit");

  const books = await listDownloadableBooks(c.env.DB, r.ticket.id, r.ticket.purchase_id);
  const fullPath = buildTicketPath(r.ticket.id, r.ticket.exp, r.keyId, q.sig!, books.map((b) => b.id));
  const url = new URL(fullPath, publicBaseUrl(c.env, c.req.url)).toString();
  const result = await sendTicketMail(c.env, { to: email, url, expLabel: dateJa(r.ticket.exp), titles: books.map((b) => b.title) });
  if (!result.ok) {
    console.error(`mail failed: ${result.status} ${result.detail}`);
    return back("error");
  }
  await c.env.DB.prepare("INSERT INTO mail_log (token_id, to_hash, at) VALUES (?1, ?2, ?3)").bind(r.ticket.id, await sha256Short(email), now).run();
  return back("sent");
});

app.post("/:token/files/:bookId", async (c) => {
  const now = nowSec();
  const r = await resolveTicket(c.env, ticketQuery(c), now);
  if (!r.ok) {
    const f = describeFailure(r.reason);
    return c.text(f.title, f.status);
  }
  const bookId = c.req.param("bookId");
  const books = await listDownloadableBooks(c.env.DB, r.ticket.id, r.ticket.purchase_id);
  const book = books.find((b) => b.id === bookId);
  if (!book) return c.text("この券では受け取れない本です", 404);
  // max_downloads_per_book が 0 の券は回数無制限(コマンド発行の見本誌など)
  if (r.ticket.max_downloads_per_book > 0 && book.downloaded >= r.ticket.max_downloads_per_book) {
    return c.text(`ダウンロード回数の上限(${r.ticket.max_downloads_per_book} 回)に達しました`, 429);
  }
  if (!book.pdf_key) return c.text("ファイルがまだ用意されていません", 404);

  const obj = await c.env.FILES.get(book.pdf_key);
  if (!obj) return c.text("ファイルがまだ用意されていません", 404);

  const ip = c.req.header("cf-connecting-ip") ?? "";
  const ua = (c.req.header("user-agent") ?? "").slice(0, 200);
  await c.env.DB.prepare("INSERT INTO downloads (token_id, book_id, at, ip_hash, ua) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(r.ticket.id, bookId, now, ip ? await sha256Short(ip) : null, ua)
    .run();

  // バッファせずに R2 の body をそのまま流す(PDF は 24〜89 MB)
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Length", String(obj.size));
  headers.set("ETag", obj.httpEtag);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Robots-Tag", "noindex");
  headers.set("Content-Disposition", contentDisposition(`${book.slug}.pdf`));
  return new Response(obj.body, { headers });
});

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export default app;
