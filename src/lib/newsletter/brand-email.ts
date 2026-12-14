/**
 * The site's design tokens, resolved to literal values for email.
 *
 * Email cannot use CSS custom properties: Outlook and several others drop
 * `var()` entirely, leaving an element with no colour at all. So these mirror
 * `src/styles/global.css` by hand, and the comment on each names the token it
 * came from. **Change a token in global.css and change it here too** — there
 * is no build-time link between the two, deliberately, because the email
 * palette also has to survive clients that strip half of what it is given.
 *
 * Only the tokens the email actually uses are listed.
 */

/** Raw palette — the `--uwp-*-NNN` scales. */
export const PALETTE = {
  blue100: "#dce8f1",
  blue400: "#6595bf",
  blue700: "#385771",
  blue200: "#bcd3e4",
  rose100: "#f6e0e9",
  rose200: "#eec3d5",
  rose400: "#d991ab",
  rose700: "#914760",
  neutral0: "#ffffff",
  neutral50: "#faf9f8",
  neutral100: "#f2f2f2",
  neutral200: "#e6e4e2",
  neutral300: "#d4d1ce",
  neutral400: "#b0aba6",
  neutral500: "#8a8580",
  neutral600: "#6b6763",
  neutral700: "#514e4b",
  neutral800: "#3a3836",
  neutral900: "#262524",
  neutral950: "#1a1918",
  success500: "#4f8a6b",
  warning500: "#b5843c",
  danger500: "#b5544c",
} as const;

/** Semantic tokens — the `--uwp-color-*` layer, light theme. */
export const LIGHT = {
  /** --uwp-color-bg: the warm off-white the whole site sits on. */
  bg: PALETTE.neutral50,
  /** --uwp-color-surface: the white card the content sits on. */
  surface: PALETTE.neutral0,
  /** --uwp-color-surface-sunken */
  sunken: PALETTE.neutral100,
  /** --uwp-color-text */
  text: PALETTE.neutral900,
  /** --uwp-color-text-muted */
  muted: PALETTE.neutral600,
  /** --uwp-color-text-subtle */
  subtle: PALETTE.neutral500,
  /** --uwp-color-border-subtle */
  borderSubtle: PALETTE.neutral200,
  /** --uwp-color-border */
  border: PALETTE.neutral300,
  /** --uwp-color-primary-emphasis — the site's link colour (.uwp-link). */
  link: PALETTE.blue700,
  /** --uwp-color-primary-solid, for the one button in the flow. */
  buttonBg: "#416a8c",
  buttonText: PALETTE.neutral0,
} as const;

/** The `[data-theme="dark"]` layer, for clients that honour dark mode. */
export const DARK = {
  bg: PALETTE.neutral950,
  surface: PALETTE.neutral900,
  sunken: "#211f1e",
  text: PALETTE.neutral100,
  muted: PALETTE.neutral400,
  subtle: PALETTE.neutral500,
  borderSubtle: PALETTE.neutral800,
  border: PALETTE.neutral700,
  link: PALETTE.blue200,
  buttonBg: PALETTE.blue400,
  buttonText: PALETTE.neutral950,
} as const;

/**
 * Font stacks, copied from --uwp-font-sans / --uwp-font-display.
 *
 * Email clients do not load web fonts — Gmail strips `@font-face` outright —
 * so Encode Sans and Noto Sans will only appear for a recipient who happens to
 * have them installed. The stacks are kept identical to the site's anyway, so
 * that where they DO resolve the email matches exactly, and the CJK fallbacks
 * (PingFang TC, Microsoft JhengHei) are the ones that actually matter for the
 * zh-TW list.
 */
/**
 * Single-quoted, deliberately: every stack here gets interpolated into a
 * double-quoted `style="..."` HTML attribute (see templates.ts,
 * inline-styles.ts, issue-body.ts). A double-quoted font name there would
 * terminate the attribute early and silently drop every style after it —
 * which is exactly what happened before these were switched to single quotes.
 */
export const FONTS = {
  sans: `'Encode Sans Semi Expanded', 'Swei Spring CJK TC', 'PingFang TC', 'Microsoft JhengHei', system-ui, -apple-system, 'Segoe UI', sans-serif`,
  display: `'Noto Sans', 'Swei Spring CJK TC', system-ui, -apple-system, 'Segoe UI', 'PingFang TC', 'Microsoft JhengHei', sans-serif`,
  mono: `'JetBrains Mono', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace`,
} as const;

/** Spacing, from the --uwp-space-* scale (1rem = 16px). */
export const SPACE = {
  1: "4px",
  2: "8px",
  3: "12px",
  4: "16px",
  5: "20px",
  6: "24px",
  8: "32px",
  10: "40px",
  12: "48px",
  16: "64px",
} as const;

/** Radii, from --uwp-radius-*. */
export const RADIUS = {
  sm: "4px",
  md: "8px",
  lg: "14px",
  pill: "999px",
} as const;

/**
 * One accent colour per category, mirroring src/utils/categoryColor.ts so a
 * topic reads as the same colour in the inbox as it does on the site. The
 * accent drives the hairline under the masthead, the numbered h2 markers and
 * the blockquote rule.
 */
const CATEGORY_ACCENTS: Record<string, string> = {
  AI: PALETTE.blue400,
  "L&D": PALETTE.rose400,
  Builder: PALETTE.success500,
  Tech: PALETTE.blue700,
  Investment: PALETTE.warning500,
  Politics: PALETTE.danger500,
  Career: PALETTE.neutral500,
};

/**
 * Accent for an entry.
 *
 * Entries from the `issues` collection have no category — they are not part of
 * the knowledge map — so they take the brand's rose accent
 * (--uwp-color-accent). That makes a newsletter-native note visually distinct
 * from an article in the inbox, which is a useful signal rather than a
 * limitation. Change this one constant to change it everywhere.
 */
export const ISSUE_ACCENT = PALETTE.rose400;

export function emailAccent(category?: string): string {
  if (!category) return ISSUE_ACCENT;
  return CATEGORY_ACCENTS[category] ?? PALETTE.neutral500;
}

/** Content column width. 600px is what every email client is built around. */
export const CONTENT_WIDTH = 600;
