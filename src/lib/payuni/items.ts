/**
 * What can be sold through a /pay/<slug> link.
 *
 * Prices live HERE, on the server, and nowhere in the browser: the checkout
 * endpoint looks the amount up by slug, so a visitor cannot change what they
 * are charged by editing the form.
 *
 * `code` goes into the PAYUNi order number, so it must be short and use only
 * letters and digits (no "_" or "-").
 *
 * TODO(Peggy): replace this placeholder with your real service and price.
 */
export interface PayItem {
  slug: string;
  code: string;
  /** Whole NT dollars. PAYUNi card orders accept 1–199,999. */
  amount: number;
  title: { "zh-TW": string; en: string };
  description: { "zh-TW": string; en: string };
}

export const PAY_ITEMS: PayItem[] = [
  {
    slug: "consult-30",
    code: "C30",
    amount: 1500,
    title: { "zh-TW": "30 分鐘諮詢", en: "30-minute consultation" },
    description: {
      "zh-TW": "一對一 30 分鐘線上諮詢（學習體驗設計、工作坊或學習產品）。",
      en: "A one-to-one 30-minute online session on learning experience design, workshops or learning products.",
    },
  },
];

export function itemBySlug(slug: string): PayItem | undefined {
  return PAY_ITEMS.find((i) => i.slug === slug);
}

export function itemByCode(code: string): PayItem | undefined {
  return PAY_ITEMS.find((i) => i.code === code);
}
