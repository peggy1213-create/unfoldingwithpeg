/**
 * Order numbers and callback handling.
 *
 * MerTradeNo format: `<code>_<zh|en>_<time base36><random>` — at most 25
 * characters of [A-Za-z0-9_-], and PAYUNi rejects a repeat within 10 minutes.
 * The item code is recoverable from the number, so the notify handler can check
 * that the amount PAYUNi reports is the amount we price that item at. So is the
 * language, which lets the return handler pick the right result page.
 */
import { decryptInfo, hashMatches } from "./crypto";
import { itemByCode } from "./items";
import type { Lang } from "../../utils/i18n";

export function newTradeNo(code: string, lang: Lang): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) =>
    b.toString(36).padStart(2, "0").slice(-2),
  ).join("");
  return `${code}_${lang === "en" ? "en" : "zh"}_${Date.now().toString(36)}${rand}`.slice(0, 25);
}

export function itemFromTradeNo(tradeNo: string) {
  const code = tradeNo.split("_")[0] ?? "";
  return itemByCode(code);
}

export function langFromTradeNo(tradeNo: string): Lang {
  return tradeNo.split("_")[1] === "en" ? "en" : "zh-TW";
}

/**
 * PAYUNi's ReturnURL (browser) and NotifyURL (server) both deliver
 * MerID / Version / EncryptInfo / HashInfo as a form post. Read the raw text so
 * it works whatever Content-Type arrived (see the relabel in src/worker.ts).
 */
export async function readCallbackFields(request: Request): Promise<Record<string, string>> {
  const text = await request.text();
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}

export interface VerifiedCallback {
  status: string;
  merTradeNo: string;
  tradeNo: string;
  tradeAmt: number;
  /** 0 number issued · 1 paid · 2 failed · 3 cancelled · 8 awaiting review */
  tradeStatus: string;
  paymentType: string;
  data: Record<string, string>;
}

/**
 * Check HashInfo, then decrypt (the AES-GCM tag is a second integrity check).
 * Returns null for anything forged, mangled, or for another merchant.
 */
export function verifyCallback(
  fields: Record<string, string>,
  cfg: { merId: string; key: string; iv: string },
): VerifiedCallback | null {
  const { EncryptInfo, HashInfo } = fields;
  if (!EncryptInfo || !HashInfo) return null;
  if (!hashMatches(HashInfo, EncryptInfo, cfg.key, cfg.iv)) return null;
  let data: Record<string, string>;
  try {
    data = decryptInfo(EncryptInfo, cfg.key, cfg.iv);
  } catch {
    return null;
  }
  if (data.MerID && data.MerID !== cfg.merId) return null;
  return {
    status: data.Status ?? fields.Status ?? "",
    merTradeNo: data.MerTradeNo ?? "",
    tradeNo: data.TradeNo ?? "",
    tradeAmt: Number(data.TradeAmt ?? NaN),
    tradeStatus: data.TradeStatus ?? "",
    paymentType: data.PaymentType ?? "",
    data,
  };
}

/** PAYUNi says money was received, whether or not it matches our price list. */
export function isMoneyReceived(cb: VerifiedCallback): boolean {
  return cb.status === "SUCCESS" && cb.tradeStatus === "1";
}

/** True only for a genuinely paid order whose amount matches our price list. */
export function isPaid(cb: VerifiedCallback): boolean {
  if (!isMoneyReceived(cb)) return false;
  const item = itemFromTradeNo(cb.merTradeNo);
  return !!item && item.amount === cb.tradeAmt;
}

export type ResultKind = "paid" | "pending" | "failed" | "unknown";

export function resultKind(cb: VerifiedCallback | null): ResultKind {
  if (!cb) return "unknown";
  if (isPaid(cb)) return "paid";
  // Paid, but not at today's price (e.g. repriced while an ATM transfer was
  // pending). Never tell this buyer that nothing was charged.
  if (isMoneyReceived(cb)) return "unknown";
  if (cb.tradeStatus === "0" || cb.tradeStatus === "8" || cb.status === "UNKNOWN") return "pending";
  return "failed";
}
