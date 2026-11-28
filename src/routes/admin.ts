/**
 * 管理 API と POS 画面。/admin 配下は本番では Cloudflare Access(Google ログイン)の後ろに置く。
 * ログインの仕組みは書かず Access に任せるが、Access を通ってきたことだけは入口で確かめる(src/lib/admin-guard.ts)。
 */
import { Hono } from "hono";
import { renderSVG } from "uqr";
import posClient from "../client/pos.client.js";
import swClient from "../client/sw.client.js";
import { type AppEnv, nowSec } from "../env";
import { adminGuard } from "../lib/admin-guard";
import { publicBaseUrl } from "../lib/base-url";
import { formatCode } from "../lib/code";
import { defaultEventId, todayJst } from "../lib/events";
import { ID_RE } from "../lib/id";
import { activeTicketFor, createPurchase, PAYMENT_METHODS, type PaymentMethod, PurchaseError, voidPurchase } from "../lib/purchase";
import { coverUrl, dateJa } from "../views/layout";
import { purchasePage } from "../views/purchase";
import { posPage } from "../views/pos";
import events from "./events";
import report from "./report";
import sales from "./sales";

const app = new Hono<AppEnv>();

// /admin 配下はすべて、入口の確認を通ったリクエストだけが先へ進む
app.use("*", adminGuard);

function baseUrl(c: { env: { PUBLIC_BASE_URL?: string }; req: { url: string } }): string {
  return publicBaseUrl(c.env, c.req.url);
}

function qrSvg(url: string): string {
  return renderSVG(url, { ecc: "M", border: 2, pixelSize: 8 });
}

app.get("/", (c) => c.html(posPage()));
app.route("/", report); // /admin/report と /admin/report.csv
app.route("/", events); // /admin/events と /admin/api/events(イベントと、イベントごとの価格)
app.route("/", sales); // /admin/sales と /admin/api/sales(後から入れる売上)

// POS のクライアント(PWA)。Service Worker は scope の都合で /admin/ 配下に置く
const JS_HEADERS = { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" };
app.get("/pos.js", (c) => c.body(posClient, 200, JS_HEADERS));
app.get("/sw.js", (c) => c.body(swClient, 200, { ...JS_HEADERS, "Service-Worker-Allowed": "/admin/" }));
app.get("/manifest.webmanifest", (c) =>
  c.body(
    JSON.stringify({
      name: "428lab POS",
      short_name: "428lab POS",
      start_url: "/admin",
      scope: "/admin/",
      display: "standalone",
      background_color: "#f4f5f7",
      theme_color: "#ffffff",
      lang: "ja",
      icons: [{ src: "/admin/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
    }),
    200,
    { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
  ),
);
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#2b6cb0"/><text x="64" y="80" font-family="-apple-system,Helvetica,Arial,sans-serif" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">428</text></svg>`;
app.get("/icon.svg", (c) => c.body(ICON_SVG, 200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" }));

type EventRow = { id: string; name: string; starts_on: string | null; ends_on: string | null; ticket_until: string | null };
type BookRow = { id: string; title: string; subtitle: string | null; event_label: string | null; cover_key: string | null; sort: number; published_on: string | null };
type VariantRow = { id: string; book_id: string; kind: "paper" | "ebook" | "set"; price_jpy: number | null };
type EventPriceRow = { event_id: string; variant_id: string; price_jpy: number };

app.get("/api/catalog", async (c) => {
  const db = c.env.DB;
  const [events, books, variants, overrides] = await Promise.all([
    // ticket_until は POS が「券は○日まで」「期限を過ぎている」を出すのに使う
    db.prepare("SELECT id, name, starts_on, ends_on, ticket_until FROM events ORDER BY starts_on DESC, id").all<EventRow>(),
    db.prepare("SELECT id, title, subtitle, event_label, cover_key, sort, published_on FROM books WHERE is_active = 1 ORDER BY sort DESC, id").all<BookRow>(),
    db.prepare(
      "SELECT id, book_id, kind, price_jpy FROM variants WHERE is_active = 1 ORDER BY CASE kind WHEN 'set' THEN 0 WHEN 'ebook' THEN 1 ELSE 2 END",
    ).all<VariantRow>(),
    db.prepare("SELECT event_id, variant_id, price_jpy FROM event_prices").all<EventPriceRow>(),
  ]);
  // イベントごとの価格は品目に {イベント ID: 価格} で持たせ、POS 側が選択中のイベントで引く(オフラインでも切り替えられる)
  const eventPrices = new Map<string, Record<string, number>>();
  for (const o of overrides.results) {
    const m = eventPrices.get(o.variant_id) ?? {};
    m[o.event_id] = o.price_jpy;
    eventPrices.set(o.variant_id, m);
  }
  const byBook = new Map<string, VariantRow[]>();
  for (const v of variants.results) {
    const list = byBook.get(v.book_id) ?? [];
    list.push(v);
    byBook.set(v.book_id, list);
  }
  return c.json({
    events: events.results,
    default_event_id: defaultEventId(events.results, todayJst()),
    books: books.results.map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      event_label: b.event_label,
      // 発行日。POS は選択中のイベントの最終日より後に出た本を並べない(過去のイベントに後の回の本を出さない)
      published_on: b.published_on,
      cover_url: coverUrl(b.cover_key),
      variants: (byBook.get(b.id) ?? []).map((v) => ({ id: v.id, kind: v.kind, price_jpy: v.price_jpy, event_prices: eventPrices.get(v.id) ?? {} })),
    })),
  });
});

app.post("/api/purchases", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "JSON が読めません" }, 400);
  }
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.event_id !== "string") return c.json({ error: "event_id がありません" }, 400);
  if (typeof b.payment_method !== "string" || !PAYMENT_METHODS.includes(b.payment_method as PaymentMethod)) {
    return c.json({ error: "payment_method が不正です" }, 400);
  }
  if (!Array.isArray(b.items)) return c.json({ error: "items がありません" }, 400);
  const items = (b.items as unknown[]).map((it) => {
    const o = (it ?? {}) as Record<string, unknown>;
    return { variant_id: String(o.variant_id ?? ""), quantity: Number(o.quantity) };
  });
  const clientId = typeof b.client_id === "string" && b.client_id.length <= 64 ? b.client_id : null;
  const note = typeof b.note === "string" ? b.note.slice(0, 500) : null;

  try {
    const result = await createPurchase(
      c.env,
      { event_id: b.event_id, payment_method: b.payment_method as PaymentMethod, items, client_id: clientId, note, created_by: c.get("operator") },
      baseUrl(c),
      nowSec(),
    );
    return c.json(
      {
        purchase_id: result.purchase_id,
        total_jpy: result.total_jpy,
        payment_method: b.payment_method,
        created_at: result.created_at,
        duplicate: result.duplicate,
        ticket: result.ticket
          ? {
              token: result.ticket.token,
              code: formatCode(result.ticket.token),
              exp: result.ticket.exp,
              exp_label: dateJa(result.ticket.exp),
              url: result.ticket.url,
              qr_svg: qrSvg(result.ticket.url),
            }
          : null,
      },
      result.duplicate ? 200 : 201,
    );
  } catch (e) {
    if (e instanceof PurchaseError) return c.json({ error: e.message }, e.status);
    throw e;
  }
});

app.post("/api/purchases/:id/void", async (c) => {
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return c.json({ error: "購入 ID が不正です" }, 400);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : null;
  const ok = await voidPurchase(c.env, id, nowSec(), reason);
  if (!ok) return c.json({ error: "購入が見つかりません" }, 404);
  return c.json({ ok: true });
});

/** 購入の再表示(QR をもう一度出す・取り消す) */
app.get("/purchases/:id", async (c) => {
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return c.notFound();
  const p = await c.env.DB.prepare(
    `SELECT p.id, p.payment_method, p.total_jpy, p.created_at, p.voided_at, p.note, e.name AS event_name
       FROM purchases p JOIN events e ON e.id = p.event_id WHERE p.id = ?1`,
  )
    .bind(id)
    .first<{ id: string; payment_method: string; total_jpy: number; created_at: number; voided_at: number | null; note: string | null; event_name: string }>();
  if (!p) return c.notFound();
  const { results: items } = await c.env.DB.prepare(
    `SELECT b.title, v.kind, pi.quantity, pi.unit_price_jpy
       FROM purchase_items pi JOIN variants v ON v.id = pi.variant_id JOIN books b ON b.id = v.book_id
      WHERE pi.purchase_id = ?1`,
  )
    .bind(id)
    .all<{ title: string; kind: string; quantity: number; unit_price_jpy: number }>();
  const ticket = p.voided_at ? null : await activeTicketFor(c.env, id, baseUrl(c));
  return c.html(purchasePage({ p, items, ticket, qrSvg: ticket ? qrSvg(ticket.url) : null }));
});

app.post("/purchases/:id/void", async (c) => {
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return c.notFound();
  await voidPurchase(c.env, id, nowSec(), "管理画面から取り消し");
  return c.redirect(`/admin/purchases/${id}`, 303);
});

export default app;
