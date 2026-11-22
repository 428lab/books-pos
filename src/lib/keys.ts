import type { Bindings } from "../env";
import { loadKeyRing, type KeyRing } from "./sign";

// isolate ごとに一度だけ鍵を import する。secret の文字列が変わったら読み直す
let cached: { source: string; ring: Promise<KeyRing> } | undefined;

export function getKeyRing(env: Bindings): Promise<KeyRing> {
  const source = env.SIGNING_KEYS;
  if (!source) return Promise.reject(new Error("SIGNING_KEYS が設定されていません(.dev.vars か wrangler secret)"));
  if (!cached || cached.source !== source) {
    const ring = loadKeyRing(source);
    cached = { source, ring };
    ring.catch(() => {
      cached = undefined;
    });
  }
  return cached.ring;
}

export function currentKeyId(env: Bindings): string {
  const id = env.SIGNING_KEY_CURRENT;
  if (!id) throw new Error("SIGNING_KEY_CURRENT が設定されていません");
  return id;
}

export async function sha256Short(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  const u8 = new Uint8Array(digest);
  let hex = "";
  for (const b of u8.subarray(0, 12)) hex += b.toString(16).padStart(2, "0");
  return hex;
}
