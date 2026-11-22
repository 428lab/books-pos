import { Hono } from "hono";
import type { AppEnv } from "./env";
import admin from "./routes/admin";
import assets from "./routes/assets";
import catalog from "./routes/catalog";
import download from "./routes/download";

// strict: false で /book/005 と /book/005/ を同じ扱いにする(旧サイトの URL は末尾にスラッシュが付くことがある)
const app = new Hono<AppEnv>({ strict: false });

app.route("/d", download);
app.route("/admin", admin);
app.route("/assets", assets);
app.route("/", catalog);

app.notFound((c) => c.text("Not Found", 404));
app.onError((err, c) => {
  console.error(err);
  return c.text("Internal Server Error", 500);
});

export default app;
