/**
 * /admin の入口の確認。通らなければ管理画面も管理 API も開かない(既定で閉じる)。
 *
 * - 本番: Cloudflare Access の JWT を検証する(src/lib/access.ts)。ACCESS_TEAM_DOMAIN と ACCESS_AUD が
 *   未設定のあいだは誰も通さない。Access を設定し終える前にデプロイしても POS が公開されない。
 * - ローカル: .dev.vars の ADMIN_AUTH_DISABLED=1 で確認を外す。効くのは localhost と LAN の IP で開いたときだけなので、
 *   仮に本番にこの値が入っても workers.dev や独自ドメインでは開かない。
 */
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { html } from "hono/html";
import { type AppEnv, nowSec } from "../env";
import { layout } from "../views/layout";
import { type AccessFailure, accessConfig, verifyAccessJwt } from "./access";

/** localhost と、家庭や会場の LAN で使う範囲の IP だけを「手元」とみなす */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h === "::1") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

type DenyReason = AccessFailure | "not_configured";

const MESSAGES: Record<"not_configured" | "keys_unavailable" | "default", { title: string; detail: string }> = {
  not_configured: {
    title: "管理画面はまだ開いていません",
    detail: "ログインの設定(Cloudflare Access)が済むまで、管理画面は閉じています。",
  },
  keys_unavailable: {
    title: "ログインを確認できませんでした",
    detail: "ログインの確認に必要な情報を取得できませんでした。少し待ってから開き直してください。",
  },
  default: {
    title: "ログインが必要です",
    detail: "管理画面は許可されたメンバーだけが使えます。ログインが切れているときは、ページを開き直してください。",
  },
};

function deny(c: Context<AppEnv>, reason: DenyReason): Response | Promise<Response> {
  const status = reason === "keys_unavailable" ? 503 : 403;
  const m = reason === "not_configured" || reason === "keys_unavailable" ? MESSAGES[reason] : MESSAGES.default;
  c.header("Cache-Control", "no-store");
  const wantsJson = c.req.path.includes("/api/") || (c.req.header("accept") ?? "").includes("application/json");
  if (wantsJson) return c.json({ error: `${m.title}。${m.detail}`, reason }, status);
  const body = html`<div class="wrap stack">
  <p class="muted small">四谷ラボ(428lab)</p>
  <h1>${m.title}</h1>
  <p class="card">${m.detail}</p>
  <p><a href="/">トップページへ</a></p>
</div>`;
  return c.html(layout({ title: `${m.title} | 428lab books`, body }), status);
}

export const adminGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.env.ADMIN_AUTH_DISABLED === "1" && isLocalHost(new URL(c.req.url).hostname)) {
    c.set("operator", "local");
    return next();
  }
  const cfg = accessConfig(c.env);
  if (!cfg) return deny(c, "not_configured");
  // Access はヘッダとクッキーの両方に同じ JWT を付ける
  const token = c.req.header("cf-access-jwt-assertion") ?? getCookie(c, "CF_Authorization");
  const r = await verifyAccessJwt(token, cfg, nowSec());
  if (!r.ok) return deny(c, r.reason);
  c.set("operator", r.email);
  return next();
};
