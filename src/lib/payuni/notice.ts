/**
 * The email Peggy gets when PAYUNi reports money received. Pure (no Astro or
 * Workers imports), so scripts/payuni-selftest.ts can check it.
 */
import { escapeHtml } from "../inquiry/inquiry";
import { itemFromTradeNo, isPaid, langFromTradeNo, type VerifiedCallback } from "./order";

export function renderPaidNotice(cb: VerifiedCallback, opts: { sandbox: boolean }) {
  const item = itemFromTradeNo(cb.merTradeNo);
  const ok = isPaid(cb);
  const amount = `NT$${cb.tradeAmt.toLocaleString("en-US")}`;
  const title = item?.title["zh-TW"] ?? "未知項目";

  const subject =
    (opts.sandbox ? "[TEST] " : "") +
    (ok ? `[Payment] ${title}: ${amount}` : `[Payment: please check] ${amount}, ${cb.merTradeNo}`);

  const intro = [
    ...(opts.sandbox ? ["PAYUNi sandbox: this is a test, no real money moved."] : []),
    ok
      ? "A payment was completed."
      : "PAYUNi reports this order as paid, but the amount or item does not match the current price list. Check it in the PAYUNi dashboard.",
  ];
  const rows: [string, string][] = [
    ["Item", item ? `${title} (${item.slug})` : title],
    ["Amount", amount],
    ["Order number", cb.merTradeNo],
    ["PAYUNi number", cb.tradeNo || "-"],
    ["Page language", langFromTradeNo(cb.merTradeNo)],
  ];
  const outro = "The buyer's details are on this order in the PAYUNi dashboard.";

  const text = [...intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", outro].join("\n");
  const html =
    intro.map((p) => `<p>${escapeHtml(p)}</p>`).join("") +
    `<p>${rows.map(([k, v]) => `${k}: ${escapeHtml(v)}`).join("<br>")}</p>` +
    `<p>${escapeHtml(outro)}</p>`;

  return { subject, text, html };
}
