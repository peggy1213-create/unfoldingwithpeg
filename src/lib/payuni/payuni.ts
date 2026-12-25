/**
 * PAYUNi (統一金流) UPP "Ver 2.0" helpers: encryption, request building and
 * notification parsing. Pure functions, no I/O, so they can be tested alone.
 *
 * Spec: https://docs.payuni.com.tw/web/#/7/34 (request) and #/7/312 (Node.js
 * encryption example, whose output `scripts/check-payuni-crypto.mjs` reproduces).
 */

import { createCipheriv, createDecipheriv, createHash } from "node:crypto";

/** The one product on sale: a 30-minute consultation. */
export const CONSULTATION = { amount: 500, descZh: "30 分鐘諮詢", descEn: "30-minute consultation" } as const;

export interface PayuniConfig {
  merId: string;
  hashKey: string;
  hashIv: string;
  /** "live" only when PAYUNI_ENV is exactly "live"; anything else is the sandbox. */
  live: boolean;
}

/** Read the config from Worker secrets. Null when any credential is missing. */
export function payuniConfigFrom(env: Record<string, unknown>): PayuniConfig | null {
  const merId = env.PAYUNI_MER_ID;
  const hashKey = env.PAYUNI_HASH_KEY;
  const hashIv = env.PAYUNI_HASH_IV;
  if (typeof merId !== "string" || typeof hashKey !== "string" || typeof hashIv !== "string") return null;
  if (!merId || hashKey.length !== 32 || hashIv.length !== 16) return null;
  return { merId, hashKey, hashIv, live: env.PAYUNI_ENV === "live" };
}

export function uppUrl(cfg: PayuniConfig): string {
  return cfg.live ? "https://api.payuni.com.tw/api/upp" : "https://sandbox-api.payuni.com.tw/api/upp";
}

/** AES-256-GCM. Output is hex of "<base64 cipher>:::<base64 tag>", as PAYUNi expects. */
export function encrypt(plaintext: string, key: string, iv: string): string {
  const cipher = createCipheriv("aes-256-gcm", key, Buffer.from(iv));
  let text = cipher.update(plaintext, "utf8", "base64");
  text += cipher.final("base64");
  const tag = cipher.getAuthTag().toString("base64");
  return Buffer.from(`${text}:::${tag}`).toString("hex").trim();
}

export function decrypt(encrypted: string, key: string, iv: string): string {
  const [data, tag] = Buffer.from(encrypted, "hex").toString().split(":::");
  if (!data || !tag) throw new Error("malformed EncryptInfo");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  let text = decipher.update(data, "base64", "utf8");
  text += decipher.final("utf8");
  return text;
}

/** Uppercase hex SHA256 of key + EncryptInfo + iv. */
export function sha256(encrypted: string, key: string, iv: string): string {
  return createHash("sha256").update(`${key}${encrypted}${iv}`).digest("hex").toUpperCase();
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Query-string encode, matching Node's querystring.stringify for plain values. */
function qs(data: Record<string, string | number>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

export interface OrderRequest {
  /** Merchant order number: [A-Za-z0-9_-], max 25 chars, unique within 10 minutes. */
  tradeNo: string;
  amount: number;
  description: string;
  email: string;
  lang: "zh-TW" | "en";
  returnUrl: string;
  notifyUrl: string;
  backUrl: string;
}

/** The four form fields to POST to the UPP endpoint. */
export function buildUppForm(cfg: PayuniConfig, order: OrderRequest, now = Date.now()) {
  const info = qs({
    MerID: cfg.merId,
    MerTradeNo: order.tradeNo,
    TradeAmt: order.amount,
    Timestamp: Math.floor(now / 1000),
    ProdDesc: order.description,
    UsrMail: order.email,
    ReturnURL: order.returnUrl,
    NotifyURL: order.notifyUrl,
    BackURL: order.backUrl,
    ExpireDate: new Date(now + 86_400_000).toISOString().slice(0, 10),
    Lang: order.lang === "en" ? "en" : "zh-tw",
  });
  const EncryptInfo = encrypt(info, cfg.hashKey, cfg.hashIv);
  return {
    MerID: cfg.merId,
    Version: "2.0",
    EncryptInfo,
    HashInfo: sha256(EncryptInfo, cfg.hashKey, cfg.hashIv),
  };
}

export interface PayuniResult {
  status: string;
  message: string;
  merTradeNo: string;
  tradeNo: string;
  tradeAmt: number;
  /** 0 = number issued, 1 = paid, 2 = failed, 3 = cancelled, 8 = awaiting review. */
  tradeStatus: string;
  paymentType: string;
  raw: Record<string, string>;
}

/**
 * Verify and decode a notification (NotifyURL) or return (ReturnURL) post.
 * Returns null when the hash does not match or the payload is malformed, so a
 * forged request can never mark an order paid.
 */
export function parseResult(
  cfg: PayuniConfig,
  fields: { EncryptInfo?: string; HashInfo?: string },
): PayuniResult | null {
  const { EncryptInfo, HashInfo } = fields;
  if (!EncryptInfo || !HashInfo) return null;
  if (!safeEqual(sha256(EncryptInfo, cfg.hashKey, cfg.hashIv), HashInfo.toUpperCase())) return null;
  try {
    const raw = Object.fromEntries(new URLSearchParams(decrypt(EncryptInfo, cfg.hashKey, cfg.hashIv)));
    return {
      status: raw.Status ?? "",
      message: raw.Message ?? "",
      merTradeNo: raw.MerTradeNo ?? "",
      tradeNo: raw.TradeNo ?? "",
      tradeAmt: Number(raw.TradeAmt ?? 0),
      tradeStatus: raw.TradeStatus ?? "",
      paymentType: raw.PaymentType ?? "",
      raw,
    };
  } catch {
    return null;
  }
}

/** A merchant order number PAYUNi accepts: 25 chars of [A-Za-z0-9]. */
export function newTradeNo(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const rand = Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("");
  return `C${Date.now().toString(36)}${rand}`.slice(0, 25);
}
