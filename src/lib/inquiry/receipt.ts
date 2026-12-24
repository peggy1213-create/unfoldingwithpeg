/**
 * The automatic "we got your inquiry" email sent to the person who filled in
 * the form. One short, plain message: no promotion, no tracking.
 *
 * When they also ticked the newsletter box, the double opt-in confirmation link
 * rides in this same email, so they get one message instead of two.
 */

import { escapeHtml as e } from "./inquiry";
import type { Inquiry } from "./inquiry";

/** The promise made to visitors, in one place so the page, API and email agree. */
export const REPLY_WINDOW = { zh: "5 個工作天內", en: "5 working days" } as const;

interface ReceiptInput {
  lang: "zh-TW" | "en";
  inquiry: Inquiry;
  /** Present only when the visitor ticked the newsletter box and needs to confirm. */
  confirmUrl?: string;
}

export function renderReceiptEmail({ lang, inquiry, confirmUrl }: ReceiptInput) {
  const en = lang === "en";
  const name = inquiry.name;

  const subject = en
    ? "Got your inquiry | unfolding with Peg"
    : "收到你的詢問了｜unfolding with Peg";

  const hello = en ? `Hi ${name},` : `${name} 你好，`;
  const body = en
    ? `Thank you for your message. I've received it and will reply within ${REPLY_WINDOW.en}.`
    : `感謝你的詢問，我會在 ${REPLY_WINDOW.zh}回覆你。`;
  const yours = en ? "What you sent:" : "你寄來的內容：";
  const news = en
    ? "You also asked for the newsletter. To finish subscribing, confirm here (you are not subscribed until you do, and you can ignore this if it wasn't you):"
    : "你也勾選了電子報。請點擊下方連結完成訂閱（在你點擊之前不會訂閱；如果不是你本人，忽略即可）：";
  const reach = en
    ? "If you need to add something, just reply to this email."
    : "如果想補充什麼，直接回覆這封信即可。";
  const sign = en ? "Peggy" : "Peggy";

  const text =
    `${hello}\n\n${body}\n\n${yours}\n${inquiry.message}\n\n` +
    (confirmUrl ? `${news}\n${confirmUrl}\n\n` : "") +
    `${reach}\n\n${sign}`;

  const html =
    `<p>${e(hello)}</p><p>${e(body)}</p>` +
    `<p style="color:#666;margin-bottom:4px">${e(yours)}</p>` +
    `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #ddd;white-space:pre-wrap">${e(inquiry.message)}</blockquote>` +
    (confirmUrl
      ? `<p>${e(news)}<br><a href="${e(confirmUrl)}">${e(confirmUrl)}</a></p>`
      : "") +
    `<p>${e(reach)}</p><p>${e(sign)}</p>`;

  return { subject, text, html };
}
