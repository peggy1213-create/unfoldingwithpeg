/**
 * The automatic "we got your inquiry" email sent to the person who filled in
 * the form. One short, plain message: no promotion, no tracking.
 *
 * When they also ticked the newsletter box, the double opt-in confirmation link
 * rides in this same email, so they get one message instead of two.
 */

import { escapeHtml as e } from "./inquiry";
import type { Inquiry } from "./inquiry";
import { ORIGIN, SENDER } from "../newsletter/strings";
import { LIGHT } from "../newsletter/brand-email";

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
    ? "Got your inquiry | Studio Unfolding"
    : "收到你的詢問了｜Studio Unfolding";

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

  const why = en
    ? "You are receiving this because you sent an inquiry through the form on studiounfolding.cc."
    : "你收到這封信，是因為你在 studiounfolding.cc 的表單送出了詢問。";
  const privacyLabel = en ? "Privacy" : "隱私說明";
  const privacyUrl = `${ORIGIN}${en ? "/en/privacy/" : "/privacy/"}`;

  const footerText = `—\nStudio Unfolding · ${ORIGIN.replace("https://", "")}\n${SENDER.from}\n${why}\n${privacyLabel}: ${privacyUrl}`;
  const footerHtml =
    `<hr style="border:none;border-top:1px solid #e5e5e5;margin:24px 0 16px">` +
    `<p style="margin:0 0 8px"><a href="${e(ORIGIN)}/" style="text-decoration:none"><img src="${e(ORIGIN)}/assets/brand/logo-email.png" width="130" height="24" alt="Studio Unfolding" style="display:block;border:0;font-size:14px;color:${LIGHT.subtle}"></a></p>` +
    `<p style="margin:0 0 4px;font-size:13px;line-height:1.6;color:${LIGHT.subtle}">` +
    `<a href="${e(ORIGIN)}/" style="color:${LIGHT.subtle};text-decoration:underline">${e(ORIGIN.replace("https://", ""))}</a></p>` +
    `<p style="margin:0 0 4px;font-size:13px;line-height:1.6;color:${LIGHT.subtle}">${e(SENDER.from)}</p>` +
    `<p style="margin:0;font-size:13px;line-height:1.6;color:${LIGHT.subtle}">${e(why)} ` +
    `<a href="${e(privacyUrl)}" style="color:${LIGHT.subtle};text-decoration:underline">${e(privacyLabel)}</a></p>`;

  const text =
    `${hello}\n\n${body}\n\n${yours}\n${inquiry.message}\n\n` +
    (confirmUrl ? `${news}\n${confirmUrl}\n\n` : "") +
    `${reach}\n\n${sign}\n\n${footerText}`;

  // The brand lockup (U mark + "Studio Unfolding") as a PNG: Gmail and Outlook do
  // not render SVG. The alt text carries the name when images are blocked.
  const logoHtml =
    `<p style="margin:0 0 20px"><img src="${e(ORIGIN)}/assets/brand/logo-email.png" width="174" height="32" alt="Studio Unfolding" style="display:block;border:0;font-family:'Noto Sans','Segoe UI',Helvetica,Arial,sans-serif;font-size:20px;color:${LIGHT.text}"></p>`;

  const html =
    logoHtml +
    `<p>${e(hello)}</p><p>${e(body)}</p>` +
    `<p style="color:#666;margin-bottom:4px">${e(yours)}</p>` +
    `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #ddd;white-space:pre-wrap">${e(inquiry.message)}</blockquote>` +
    (confirmUrl
      ? `<p>${e(news)}<br><a href="${e(confirmUrl)}">${e(confirmUrl)}</a></p>`
      : "") +
    `<p>${e(reach)}</p><p>${e(sign)}</p>` +
    footerHtml;

  return { subject, text, html };
}
