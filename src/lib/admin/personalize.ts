/**
 * `{{Variable}}` substitution for a one-off admin email's subject/body,
 * filled in per recipient from a Google Sheet row (see google-sheets.ts).
 *
 * Deliberately not the Markdown-lite renderer's job (send-email.ts) —
 * substitution happens on the raw template, before bold/italic/link markup
 * is parsed, so a variable's value is treated as plain text and can't
 * itself inject formatting or break a link.
 */

const PLACEHOLDER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Every distinct `{{Name}}`-style key used in a template, in first-seen
 * order, trimmed and de-duplicated. */
export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(PLACEHOLDER_RE)) found.add(m[1]);
  return [...found];
}

/** Replaces every `{{Key}}` whose key is present in `vars`. A placeholder
 * with no matching key is left as-is (literally, braces included) rather
 * than blanked — a silent gap reads as a template that sent correctly but
 * didn't; a visible `{{Typo}}` in the sent email is a bug nobody misses. */
export function applyPlaceholders(text: string, vars: Record<string, string>): string {
  return text.replace(PLACEHOLDER_RE, (full, key: string) => (key in vars ? vars[key] : full));
}

/** Ensures `{{Email}}` always resolves to the recipient's own address, even
 * when a sheet's email column isn't literally named "Email" (fetchSheetRows
 * already aliases it — this only matters for a plain broadcast, where
 * `vars` is empty). */
export function withEmailFallback(vars: Record<string, string>, to: string): Record<string, string> {
  return "Email" in vars ? vars : { ...vars, Email: to };
}
