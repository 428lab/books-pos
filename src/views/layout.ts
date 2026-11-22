import { html, raw } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";

export type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

const BASE_CSS = `
:root{--bg:#f6f5f2;--fg:#1d1d1b;--muted:#6b6b66;--card:#fff;--line:#e3e1dc;--accent:#2b6cb0;--accent-fg:#fff;--danger:#c0392b;--ok:#2f855a;--warn:#b7791f}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#f2f2ef;--muted:#a3a39c;--card:#1f1f1e;--line:#353533;--accent:#63a4ff;--accent-fg:#0b1a2b}}
*{box-sizing:border-box}
[hidden]{display:none !important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
.wrap{max-width:560px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:16px;margin:0}
p{margin:0}
.muted{color:var(--muted)}
a{color:var(--accent)}
.small{font-size:13px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px}
button,.btn{font:inherit;font-size:16px;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:0 14px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.btn-primary{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.btn-danger{color:var(--danger);border-color:var(--danger)}
button:disabled{opacity:.45;cursor:default}
img.cover{width:72px;height:auto;aspect-ratio:1/1.414;object-fit:cover;border-radius:6px;background:var(--line);flex:none}
.nocover{width:72px;aspect-ratio:1/1.414;border-radius:6px;background:var(--line);flex:none}
.row{display:flex;gap:12px;align-items:flex-start}
.stack{display:grid;gap:12px}
.notice{border-left:4px solid var(--warn);padding:8px 12px;background:var(--card);border-radius:8px}
.notice-ok{border-left-color:var(--ok)}
input[type=email],input[type=text]{font:inherit;font-size:16px;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:0 12px;flex:1;min-width:0}
code{font-size:13px;word-break:break-all}
.qr{background:#fff;border-radius:12px;padding:12px;max-width:360px;width:100%;margin:0 auto}
.qr svg{display:block;width:100%;height:auto}
`;

export function layout(opts: { title: string; body: Html; head?: Html; bodyClass?: string; robots?: "index" | "noindex" }): Html {
  return html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="${opts.robots ?? "noindex"}">
<title>${opts.title}</title>
<style>${raw(BASE_CSS)}</style>
${opts.head ?? ""}
</head>
<body class="${opts.bodyClass ?? ""}">${opts.body}</body>
</html>`;
}

export function yen(n: number): string {
  return `¥${n.toLocaleString("ja-JP")}`;
}

/** unix 秒を日本時間の日付にする(例: 2027年11月22日) */
export function dateJa(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });
}

export function dateTimeJa(sec: number): string {
  return new Date(sec * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function coverUrl(coverKey: string | null): string | null {
  if (!coverKey) return null;
  return `/${coverKey.replace(/^\/+/, "")}`;
}
