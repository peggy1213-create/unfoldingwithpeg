/** The two PAYUNi callback paths that need Astro's cross-site form check relaxed. */
const PATHS = ["/api/pay/notify", "/api/pay/return"];

export function isPayuniCallback(method: string, pathname: string): boolean {
  if (method.toUpperCase() !== "POST") return false;
  return PATHS.includes(pathname.replace(/\/$/, ""));
}
