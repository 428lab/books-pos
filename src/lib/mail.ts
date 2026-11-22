/**
 * 「この URL を自分に送る」のメール送信(Resend)。
 * 第 1 段階では紐づけはせず送るだけ。券ごとに 1 日 3 通まで。mail_log にはアドレスのハッシュだけ残す。
 */
export const MAIL_PER_DAY = 3;

export type MailEnv = { RESEND_API_KEY?: string; MAIL_FROM?: string; MAIL_DRY_RUN?: string };

export type TicketMail = { to: string; url: string; expLabel: string; titles: string[] };

export type MailResult = { ok: true; id: string | null; dryRun: boolean } | { ok: false; status: 502 | 503; detail: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 前後の空白を落として小文字にする。形が崩れていれば null */
export function normalizeEmail(input: string): string | null {
  const s = input.trim().toLowerCase();
  if (s.length === 0 || s.length > 254 || !EMAIL_RE.test(s)) return null;
  return s;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function renderTicketMail(m: TicketMail): { subject: string; text: string; html: string } {
  const subject = "【四谷ラボ】電子版のダウンロード URL";
  const titleLines = m.titles.map((t) => `・${t}`).join("\n");
  const text = [
    "四谷ラボ(428lab)の本をお買い上げいただきありがとうございます。",
    "電子版は次の URL からダウンロードできます。",
    "",
    m.url,
    "",
    "対象の本:",
    titleLines,
    "",
    `期限: ${m.expLabel} まで。本ごとのダウンロード回数には上限があります。`,
    "この URL は購入者ご本人のものです。他の人に送らないでください。",
    "心当たりがない場合は、このメールを破棄してください。",
    "",
    "四谷ラボ https://428lab.net/",
  ].join("\n");
  const html = `<p>四谷ラボ(428lab)の本をお買い上げいただきありがとうございます。<br>電子版は次の URL からダウンロードできます。</p>
<p><a href="${escapeHtml(m.url)}">${escapeHtml(m.url)}</a></p>
<p>対象の本:</p>
<ul>${m.titles.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
<p>期限: ${escapeHtml(m.expLabel)} まで。本ごとのダウンロード回数には上限があります。<br>この URL は購入者ご本人のものです。他の人に送らないでください。<br>心当たりがない場合は、このメールを破棄してください。</p>
<p>四谷ラボ <a href="https://428lab.net/">https://428lab.net/</a></p>`;
  return { subject, text, html };
}

/**
 * Resend の REST API で送る。MAIL_DRY_RUN=1 のときは送らずにログに出す(ローカル用)。
 * fetcher はテストで差し替える。
 */
export async function sendTicketMail(env: MailEnv, m: TicketMail, fetcher: typeof fetch = fetch): Promise<MailResult> {
  const body = renderTicketMail(m);
  if (env.MAIL_DRY_RUN === "1") {
    console.log(`[mail dry-run] to=${m.to} subject=${body.subject}\n${body.text}`);
    return { ok: true, id: null, dryRun: true };
  }
  if (!env.RESEND_API_KEY) return { ok: false, status: 503, detail: "RESEND_API_KEY が設定されていません" };
  if (!env.MAIL_FROM) return { ok: false, status: 503, detail: "MAIL_FROM が設定されていません" };

  const res = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [m.to], subject: body.subject, text: body.text, html: body.html }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    return { ok: false, status: res.status === 429 ? 503 : 502, detail: `Resend ${res.status}: ${detail}` };
  }
  const json = (await res.json().catch(() => ({}))) as { id?: string };
  return { ok: true, id: json.id ?? null, dryRun: false };
}

export async function countRecentMails(db: D1Database, tokenId: string, since: number): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM mail_log WHERE token_id = ?1 AND at > ?2").bind(tokenId, since).first<{ n: number }>();
  return row?.n ?? 0;
}
