/** 紛らわしい文字(i l o 0 1)を除いた小文字英数 31 文字 */
export const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const ID_LENGTH = 10;
export const ID_RE = /^[abcdefghjkmnpqrstuvwxyz23456789]{10}$/;

/**
 * 購入 ID と券 ID に使う 10 文字の乱数。
 * 31^10 ≈ 8×10^14 通り。推測を防ぐのは署名の役目なので、ここは衝突しなければよい。
 */
export function newId(length = ID_LENGTH): string {
  const out: string[] = [];
  const buf = new Uint8Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const b of buf) {
      // 248 = 31 × 8。それ以上は捨てて、31 で割った余りの偏りをなくす
      if (b >= 248) continue;
      out.push(ID_ALPHABET[b % ID_ALPHABET.length]!);
      if (out.length === length) break;
    }
  }
  return out.join("");
}
