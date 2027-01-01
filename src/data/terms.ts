/**
 * The facts behind /terms/ and /en/terms/ that only Peggy can decide.
 *
 * `null` means undecided. The pages show a visible "to be confirmed" marker in
 * its place. While anything is null, TERMS_READY is false, and the pages stay
 * `noindex`, show a draft notice, and are left out of the footer and the
 * sitemap. Filling in the last value publishes them.
 *
 * Keep the service and price the same as what the payment page charges.
 *
 * This repo is public: anything typed here, an address included, is too.
 */
type Text = { "zh-TW": string; en: string };

export interface Terms {
  /** What the buyer gets: name, length, format. */
  service: Text | null;
  /** Whole NT dollars, tax included. */
  price: number | null;
  /** How and when the service is arranged and delivered after payment. */
  delivery: Text | null;
  /** Until when a buyer can cancel, and how much comes back. */
  refundRule: Text | null;
  /** Moving a booked session, and what happens after a no-show. */
  reschedule: Text | null;
  /** Business address, plus phone and registration number if there are any. */
  businessDetails: Text | null;
  /** What proof of purchase the buyer gets (invoice, receipt). */
  receipt: Text | null;
}

export const TERMS: Terms = {
  service: null,
  price: null,
  delivery: null,
  refundRule: null,
  reschedule: null,
  businessDetails: null,
  receipt: null,
};

export const TERMS_READY: boolean = Object.values(TERMS).every((v) => v !== null);
