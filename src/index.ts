import { Hono } from "hono";
import type { AppEnv } from "./env";
import admin from "./routes/admin";
import catalog from "./routes/catalog";
import download from "./routes/download";

const app = new Hono<AppEnv>();

app.route("/d", download);
app.route("/admin", admin);
app.route("/", catalog);

app.notFound((c) => c.text("Not Found", 404));
app.onError((err, c) => {
  console.error(err);
  return c.text("Internal Server Error", 500);
});

export default app;
