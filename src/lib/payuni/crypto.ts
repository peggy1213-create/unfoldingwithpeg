/**
 * PAYUNi (統一金流) request signing.
 *
 * Every PAYUNi API call carries the business data twice over:
 *   EncryptInfo = hex( base64(AES-256-GCM ciphertext) + ":::" + base64(auth tag) )
 *   HashInfo    = UPPERCASE hex SHA-256 of ( HashKey + EncryptInfo + HashIV )
 * The plaintext is a URL-encoded query string (`a=1&b=2`).
 *
 * This is a line-for-line port of PAYUNi's published Node.js example
 * (docs.payuni.com.tw, "Node.js範例"), using `node:crypto` and `node:querystring`
 * under the `nodejs_compat` flag already set in wrangler.jsonc. Kept free of
 * Astro / Workers imports so scripts/payuni-selftest.ts can run it in plain Node.
 *
 * Key = 32 characters (used as the raw AES-256 key), IV = 16 characters.
 */
import { createCipheriv, createDecipheriv, createHash, timingSafeEqual } from "node:crypto";
import querystring from "node:querystring";

export const KEY_LENGTH = 32;
export const IV_LENGTH = 16;

export type PayuniParams = Record<string, string | number>;

export function encryptInfo(params: PayuniParams, key: string, iv: string): string {
  const plaintext = querystring.stringify(
    Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  );
  const cipher = createCipheriv("aes-256-gcm", key, Buffer.from(iv));
  let cipherText = cipher.update(plaintext, "utf8", "base64");
  cipherText += cipher.final("base64");
  const tag = cipher.getAuthTag().toString("base64");
  return Buffer.from(`${cipherText}:::${tag}`).toString("hex").trim();
}

export function decryptInfo(encrypted: string, key: string, iv: string): Record<string, string> {
  const [data, tag] = Buffer.from(encrypted, "hex").toString().split(":::");
  if (!data || !tag) throw new Error("payuni: malformed EncryptInfo");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  let plain = decipher.update(data, "base64", "utf8");
  plain += decipher.final("utf8"); // throws if the auth tag does not match
  const parsed = querystring.parse(plain);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) out[k] = Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
  return out;
}

export function hashInfo(encrypted: string, key: string, iv: string): string {
  return createHash("sha256").update(`${key}${encrypted}${iv}`).digest("hex").toUpperCase();
}

/** Constant-time comparison of a received HashInfo against the expected one. */
export function hashMatches(received: string, encrypted: string, key: string, iv: string): boolean {
  const expected = Buffer.from(hashInfo(encrypted, key, iv));
  const got = Buffer.from(received.toUpperCase());
  return expected.length === got.length && timingSafeEqual(expected, got);
}
