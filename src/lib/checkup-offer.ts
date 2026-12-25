import type { Lang } from "../utils/i18n";

/**
 * The free-session offer shown with the Learning Transfer Check result and in
 * its report email. One place, so the page, the PDF, the copied summary and
 * the email always say the same thing.
 */
const EMAIL = "hello@studiounfolding.cc";
const BOOK_URL: Record<Lang, string> = {
  "zh-TW": "https://studiounfolding.cc/book/",
  en: "https://studiounfolding.cc/en/book/",
};

export function checkupOfferText(lang: Lang): string {
  return lang === "en"
    ? `I'm offering free 45-minute sessions to improve your training course. Email me at ${EMAIL} or schedule a call: ${BOOK_URL.en}`
    : `我提供 45 分鐘的免費諮詢，和你一起改善培訓課程。歡迎來信 ${EMAIL}，或直接預約時段：${BOOK_URL["zh-TW"]}`;
}

/** The same text with both contacts linked. `linkAttrs` styles the links. */
export function checkupOfferHtml(lang: Lang, linkAttrs: string): string {
  const url = BOOK_URL[lang];
  return checkupOfferText(lang)
    .replace(EMAIL, `<a href="mailto:${EMAIL}" ${linkAttrs}>${EMAIL}</a>`)
    .replace(url, `<a href="${url}" ${linkAttrs}>${url}</a>`);
}
