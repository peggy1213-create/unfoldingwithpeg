/** The two PAYUNi callback paths that must bypass Astro's form-origin check. */
const CALLBACK_PATHS = new Set(["/api/payuni/notify", "/api/payuni/return"]);

export function needsPayuniRelabel(method: string, pathname: string): boolean {
  return (
    method.toUpperCase() === "POST" && CALLBACK_PATHS.has(pathname.replace(/\/$/, ""))
  );
}
