/** イベントと、イベントごとの価格の管理。/admin 配下(入口の確認は admin.ts の adminGuard が済ませている) */
import { Hono } from "hono";
import eventsClient from "../client/events.client.js";
import { type AppEnv, ticketTtlSeconds } from "../env";
import {
  copyEventPrices,
  createEvent,
  deleteEvent,
  EVENT_ID_RE,
  EventError,
  headlinePrices,
  listEvents,
  priceTable,
  setEventPrices,
  todayJst,
  updateEvent,
} from "../lib/events";
import { eventPricesPage, eventsPage } from "../views/events";

const app = new Hono<AppEnv>();

const JS_HEADERS = { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" };

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  } catch {
    throw new EventError("JSON が読めません");
  }
}

// ---------- 画面 ----------
app.get("/events", async (c) => {
  const today = todayJst();
  const [events, headline] = await Promise.all([listEvents(c.env.DB, today), headlinePrices(c.env.DB)]);
  return c.html(eventsPage({ events, today, headline, ttlDays: ticketTtlSeconds(c.env) / 86400 }));
});

app.get("/events/:id", async (c) => {
  const id = c.req.param("id");
  if (!EVENT_ID_RE.test(id)) return c.notFound();
  try {
    return c.html(eventPricesPage(await priceTable(c.env.DB, id), ticketTtlSeconds(c.env) / 86400));
  } catch (e) {
    if (e instanceof EventError && e.status === 404) return c.notFound();
    throw e;
  }
});

app.get("/events.js", (c) => c.body(eventsClient, 200, JS_HEADERS));

// ---------- API ----------
app.get("/api/events", async (c) => {
  const today = todayJst();
  return c.json({ events: await listEvents(c.env.DB, today), today });
});

app.post("/api/events", async (c) => {
  const b = await readJson(c);
  const event = await createEvent(c.env.DB, {
    id: typeof b.id === "string" ? b.id.trim() : null,
    name: b.name as string,
    starts_on: b.starts_on as string | null | undefined,
    ends_on: b.ends_on as string | null | undefined,
    ticket_until: b.ticket_until as string | null | undefined,
    copy_from: typeof b.copy_from === "string" && b.copy_from ? b.copy_from : null,
  });
  return c.json({ event }, 201);
});

app.patch("/api/events/:id", async (c) => {
  const b = await readJson(c);
  const event = await updateEvent(c.env.DB, c.req.param("id"), { name: b.name, starts_on: b.starts_on, ends_on: b.ends_on, ticket_until: b.ticket_until });
  return c.json({ event });
});

app.delete("/api/events/:id", async (c) => {
  await deleteEvent(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

app.get("/api/events/:id/prices", async (c) => c.json({ table: await priceTable(c.env.DB, c.req.param("id")) }));

app.put("/api/events/:id/prices", async (c) => {
  const b = await readJson(c);
  return c.json({ table: await setEventPrices(c.env.DB, c.req.param("id"), b.prices) });
});

app.post("/api/events/:id/prices/copy", async (c) => {
  const b = await readJson(c);
  return c.json({ table: await copyEventPrices(c.env.DB, c.req.param("id"), b.from) });
});

app.onError((e, c) => {
  if (e instanceof EventError) return c.json({ error: e.message }, e.status);
  throw e;
});

export default app;
