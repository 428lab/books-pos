/** 後から入れる売上(イベント × 月 × 品目 × 数量)。/admin 配下(入口の確認は admin.ts の adminGuard が済ませている) */
import { Hono } from "hono";
import salesClient from "../client/sales.client.js";
import { type AppEnv, nowSec } from "../env";
import { EVENT_ID_RE, EventError, listEvents, todayJst } from "../lib/events";
import { MONTH_RE, salesGrid, setSales, thisMonthJst } from "../lib/sales";
import { salesPage } from "../views/sales";

const app = new Hono<AppEnv>();
const JS_HEADERS = { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" };

/** 画面。?event= と ?month= で対象を選ぶ。無ければ開催中(または一番新しい)イベントと今月 */
app.get("/sales", async (c) => {
  const events = await listEvents(c.env.DB, todayJst());
  if (events.length === 0) return c.html(salesPage({ events, grid: null }));
  const wanted = c.req.query("event");
  const eventId = wanted && EVENT_ID_RE.test(wanted) && events.some((e) => e.id === wanted) ? wanted : (events.find((e) => e.is_current) ?? events[0]!).id;
  const m = c.req.query("month");
  const month = m && MONTH_RE.test(m) ? m : thisMonthJst();
  return c.html(salesPage({ events, grid: await salesGrid(c.env.DB, eventId, month) }));
});

app.get("/sales.js", (c) => c.body(salesClient, 200, JS_HEADERS));

app.get("/api/sales", async (c) => c.json({ grid: await salesGrid(c.env.DB, c.req.query("event"), c.req.query("month") ?? thisMonthJst()) }));

app.put("/api/sales", async (c) => {
  let b: Record<string, unknown>;
  try {
    b = ((await c.req.json()) ?? {}) as Record<string, unknown>;
  } catch {
    throw new EventError("JSON が読めません");
  }
  const grid = await setSales(c.env.DB, { event_id: b.event_id, month: b.month, entries: b.entries }, c.get("operator") ?? null, nowSec());
  return c.json({ grid });
});

app.onError((e, c) => {
  if (e instanceof EventError) return c.json({ error: e.message }, e.status);
  throw e;
});

export default app;
