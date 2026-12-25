/** The "payment received, now pick your time" email sent once an order is paid. */

import { escapeHtml as e } from "../inquiry/inquiry";
import { ORIGIN, SENDER } from "../newsletter/strings";

interface PaidEmailInput {
  lang: "zh-TW" | "en";
  name: string;
  orderId: string;
}

export function renderPaidEmail({ lang, name, orderId }: PaidEmailInput) {
  const en = lang === "en";
  const url = `${ORIGIN}${en ? "/en" : ""}/book/paid/?order=${encodeURIComponent(orderId)}`;

  const subject = en
    ? "Payment received: pick a time | Studio Unfolding"
    : "已收到付款，請選擇時段｜Studio Unfolding";
  const hello = en ? `Hi ${name},` : `${name} 你好，`;
  const body = en
    ? "Thank you. I've received your NT$500 payment for a 30-minute consultation. Use the link below to pick a time that suits you."
    : "謝謝你，我已收到你為 30 分鐘諮詢支付的 NT$500。請用下方連結選一個你方便的時段。";
  const keep = en
    ? "Keep this email: the link is how you come back to book or change your time."
    : "請保留這封信：之後要預約或更改時段，都可以用這個連結回來。";
  const order = en ? `Order number: ${orderId}` : `訂單編號：${orderId}`;
  const reach = en ? "Questions? Just reply to this email." : "有任何問題，直接回覆這封信即可。";

  const text = `${hello}\n\n${body}\n${url}\n\n${keep}\n${order}\n\n${reach}\n\nPeggy\n\n—\nStudio Unfolding · ${SENDER.from}`;
  const html =
    `<p>${e(hello)}</p><p>${e(body)}</p>` +
    `<p><a href="${e(url)}">${e(url)}</a></p>` +
    `<p>${e(keep)}<br><span style="color:#888">${e(order)}</span></p>` +
    `<p>${e(reach)}</p><p>Peggy</p>` +
    `<hr style="border:none;border-top:1px solid #e5e5e5;margin:24px 0 16px">` +
    `<p style="margin:0;font-size:13px;color:#888">Studio Unfolding · ${e(SENDER.from)}</p>`;
  return { subject, text, html };
}
