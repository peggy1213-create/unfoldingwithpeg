/**
 * Cal.com booking settings. One place, so the header button, the /book/ page
 * and the embed always point at the same event.
 */

/** Public booking page. Used by the header button and the fallback link. */
export const BOOKING_URL = "https://cal.com/peggy-hsieh-jumy1p/30min";

/**
 * Same page with `embed=true`, which strips Cal.com's own chrome so it sits
 * cleanly inside an iframe. `theme=auto` follows the visitor's colour scheme.
 */
export const BOOKING_EMBED_URL = `${BOOKING_URL}?embed=true&layout=month_view&theme=auto`;
