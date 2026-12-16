---
name: design-system
description: >-
  Apply the unfoldingwithpeg design system — color, type, spacing and the
  .uwp-* component library — when building or styling anything visual for
  Peggy's brand: a web page or section, a Claude artifact (dashboard, doc,
  landing page, deck), or a UI mockup. Use when she says "use my design
  system", "品牌風格", "on brand", "match the site", or asks you to style
  something without a one-off palette. Not for drafting blog posts (use
  `post` / `write-post`) or Threads post images (use
  `unfoldingwithpeg-post-image`) — those have their own, more specific rules.
---

# unfoldingwithpeg design system

One design system, reused everywhere: the live site, Claude artifacts, decks,
one-off mockups. Never invent a new palette or type scale for a "quick"
piece — pull from here.

The source of truth is `src/styles/global.css` in
`peggy1213-create/unfoldingwithpeg`. This skill mirrors it; if the two ever
disagree, the CSS file wins — update the embedded copy below to match (see
**Keeping this in sync**).

## Step 0 — Pick a mode

- **In this repo (CLI, file access to `src/styles/global.css`)** — use the
  classes and `var(--uwp-*)` tokens directly. Don't recreate them.
- **In a Claude artifact or anywhere without that stylesheet** — you can't
  `@import` the site's CSS, so inline the **Token snapshot** below as CSS
  custom properties in a `<style>` block, then build with the same class
  names and token names. Keeping the names identical means the artifact
  reads like the site even though the file isn't shared.

## Brand identity

- Name: **unfoldingwithpeg** (wordmark sets it as "Unfoldingwith**peg**",
  the last three letters in rose). Person: Peggy Pei-Chun Hsieh 謝佩君.
  Domain: `studiounfolding.cc`.
- Subject: learning experience design, and products for the people who make
  learning happen 學習體驗設計. Bilingual zh-TW / English.
- Voice in UI copy: warm, plain, unhyped — short sentences, no jargon, no
  filler adjectives. Headings are calm, not punchy marketing lines.
- Visual tone: quiet paper background, one ink neutral scale, two accent
  hues used sparingly (blue = primary/structure, rose = accent/focal point).
  Generous whitespace over dense panels. Nothing neon, nothing glossy.

## Color tokens

Full scales — swap into the 50–900 slot, never a one-off hex:

| Scale | 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 |
|---|---|---|---|---|---|---|---|---|---|---|
| blue | `#f0f5f9` | `#dce8f1` | `#bcd3e4` | `#94b8d2` | `#6595bf` | `#4f7fa8` | `#416a8c` | `#385771` | `#33495d` | `#2e3e50` |
| rose | `#fbf1f5` | `#f6e0e9` | `#eec3d5` | `#e3a5bf` | `#d991ab` | `#c66e8f` | `#b05576` | `#914760` | `#793d52` | `#653747` |
| neutral | `#faf9f8` | `#f2f2f2` | `#e6e4e2` | `#d4d1ce` | `#b0aba6` | `#8a8580` | `#6b6763` | `#514e4b` | `#3a3836` | `#262524` |

(`neutral-0` = `#ffffff`, `neutral-950` = `#1a1918`.)

Semantic (light mode): `success-500 #4f8a6b`, `warning-500 #b5843c`,
`danger-500 #b5544c`, each with a `-100` soft wash.

**Usage rule**: blue is primary (buttons, links, structure); rose is the
accent — one focal element per view, not a second primary. Never pair two
saturated accents as equals. Background is `neutral-50` (paper), surfaces are
`neutral-0`, text is `neutral-900` with `neutral-600`/`500` for muted/subtle.
Dark mode flips the scale (bg → `neutral-950`, surface → `neutral-900`, text
→ `neutral-100`) and lightens blue/rose to their 300/200 steps so they still
read on a dark ground — see **Token snapshot** for the exact remap.

## Typography

- **Headings, the wordmark, nav**: `"Noto Sans", "Swei Spring CJK TC", system-ui, sans-serif`
  (`--uwp-font-display` / `--uwp-font-brand`), weight 600 for headings,
  900 only in the display context (post images, the wordmark's "peg").
- **Body / UI text**: `"Encode Sans Semi Expanded", "Swei Spring CJK TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif`
  (`--uwp-font-sans`). This is the one substitution the live site makes
  against the original design-system spec (which names Comic Neue for body
  Latin) — Encode Sans ships real 400/600/700 cuts, so prefer it for any new
  on-brand page; use Comic Neue only where another skill (post images)
  explicitly calls for it.
- zh-TW falls through the same tokens to self-hosted **Swei Spring CJK TC**
  (400 + 700, `/fonts/SweiSpringCJKtc-*.woff2`) — load it in a Claude
  artifact with the Google Fonts equivalent `Noto Sans TC` if the woff2
  can't be fetched.
- Scale: `xs .75rem · sm .875rem · base 1rem · lg 1.125rem · xl 1.25rem ·
  2xl 1.5rem · 3xl 1.875rem · 4xl 2.5rem · 5xl 3.5rem`.
- Line-height: `tight 1.15` (headings) `· snug 1.3 · normal 1.55` (body)
  `· relaxed 1.75`. Letter-spacing: `tight -0.02em` (headings) `· normal 0 ·
  wide 0.04em` (eyebrows/uppercase labels).
- Weight: use `400` normal, `700` for medium/semibold/bold alike (the site
  collapses medium→bold since Encode Sans's 500/600 cuts aren't distinct),
  `600` for headings.

## Spacing, radius, shadow, motion

- Space scale (rem): `0, .25, .5, .75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6`
  (tokens `space-0…space-24`). Pick from this scale, not arbitrary px.
- Radius: `sm .25rem · md .5rem · lg .875rem · xl 1.25rem · pill 999px ·
  full 9999px`. Buttons/inputs → `md`; cards → `lg`; tags/avatars → `pill`/`full`.
- Shadow: `sm` barely-there, `md` for hover/raised cards, `lg` for
  interactive-card hover and popovers. Focus ring is a 3px box-shadow of
  the primary color at 35% opacity (`--uwp-shadow-focus`), not an outline.
- Motion: `fast 120ms`, base `160ms`, `slow 240ms`, all
  `cubic-bezier(.4,0,.2,1)`. Respect `prefers-reduced-motion`.
- Measure (prose max-width): `68ch`.

## Components (`.uwp-*`)

Use these classes verbatim in this repo; reproduce the same markup shape and
token usage (not necessarily the same class names) in an artifact.

- **Button** `.uwp-button` (`--secondary`, `--accent`, `--lg`) — solid primary
  by default, pill-free rounded-`md`, `min-height 2.5rem`/`3rem`.
- **Link** `.uwp-link` (`--subtle`, `--standalone` with a trailing arrow that
  nudges right on hover).
- **Card** `.uwp-card` (`--outlined`, `--interactive` lifts + shadows on
  hover) with `__body`, `__footer`, `__eyebrow` (uppercase, wide tracking,
  rose-emphasis), `__title` (display font), `__text` (muted).
- **Tag** `.uwp-tag` (`--blue`, `--rose`, `--outline`) — pill, small, for
  categories/metadata, not for primary actions.
- **Field** `.uwp-field` with `__label`, `__optional`, `__control`
  (input/select/textarea), `__textarea`, `__hint`.
- **Callout** `.uwp-callout` (`--warm` rose edge, `--note` neutral edge,
  `--quote` for pull-quotes in the display font) with `__content`, `__title`,
  `__body`, `__cite`. Left border-accent + soft wash, never a filled block.
- **Divider** `.uwp-divider--horizontal` (`--soft` for a quieter rule).
- **Avatar** `.uwp-avatar` — circular, rose-soft background, initials sized
  to 40% of the circle.

Full CSS for all of the above lives in `src/styles/global.css` §3
("Design-system components"). Read it directly when in this repo rather than
retyping it from memory.

Page-level scaffolding (`.site-*`, `.hero`, `.strip`, `.stack`, `.cluster`,
header/footer/nav, the newsletter/signup/about-timeline sections) is
**this site's own layout**, not part of the portable design system — don't
copy those classes into a new brand surface; rebuild the layout idea with
`.uwp-*` components and the tokens instead.

## Logo & brand marks

Assets live at `public/assets/brand/` in the repo — **pull the real SVG,
never redraw the mark**:

| File | Use |
|---|---|
| `mark.svg` | U-shape stroke (blue `#6595bf`) + rose dot, 40×40. Default mark for most contexts. |
| `mark-ink.svg` | Same shape, ink stroke (`#262524`) — for on-light contexts needing more contrast/neutrality than the blue reads. |
| `wordmark.svg` | "Unfoldingwith**peg**" text only, ink + rose "peg". |
| `lockup.svg` | mark + wordmark combined, 304×40. |
| `favicon.svg` | Rounded-square favicon tile, paper bg, blue stroke, rose dot. |

Rules: keep clear space around the mark roughly equal to the dot's radius;
never recolor outside the existing stroke/dot pair; default to the mark
alone in a corner (not the full lockup) unless the surface needs the name
spelled out (headers, title slides, signatures). `aria-label="Unfoldingwithpeg"`
stays on every inlined copy.

## Dark mode

Dark mode isn't a separate theme to design — it's the same tokens remapped:
bg/surface go to the darkest neutrals, text inverts, and blue/rose step down
to their 300/200/100 shades so saturation doesn't spike against a dark
ground. If you build a dark variant of an artifact, remap the **tokens**,
don't restyle each component by hand — see the `:root[data-theme="dark"]`
block in `global.css` for the exact values, reproduced in the snapshot below.

## Token snapshot (for artifacts without the stylesheet)

```css
:root {
  --blue-400:#6595bf; --blue-600:#416a8c; --blue-700:#385771;
  --rose-400:#d991ab; --rose-500:#c66e8f; --rose-600:#b05576; --rose-700:#914760;
  --neutral-0:#ffffff; --neutral-50:#faf9f8; --neutral-100:#f2f2f2; --neutral-200:#e6e4e2;
  --neutral-300:#d4d1ce; --neutral-400:#b0aba6; --neutral-500:#8a8580; --neutral-600:#6b6763;
  --neutral-700:#514e4b; --neutral-900:#262524; --neutral-950:#1a1918;
  --bg:var(--neutral-50); --surface:var(--neutral-0); --text:var(--neutral-900);
  --text-muted:var(--neutral-600); --border:var(--neutral-300);
  --primary:var(--blue-400); --primary-solid:var(--blue-600); --primary-emphasis:var(--blue-700);
  --accent:var(--rose-400); --accent-solid:var(--rose-600); --accent-emphasis:var(--rose-700);
  --font-display:"Noto Sans","Swei Spring CJK TC",system-ui,sans-serif;
  --font-sans:"Encode Sans Semi Expanded","Swei Spring CJK TC",system-ui,sans-serif;
  --radius-md:.5rem; --radius-lg:.875rem; --radius-pill:999px;
  --space-2:.5rem; --space-4:1rem; --space-6:1.5rem;
  --shadow-md:0 4px 12px -2px rgba(38,37,36,.1),0 2px 6px -2px rgba(38,37,36,.06);
}
[data-theme="dark"] {
  --bg:var(--neutral-950); --surface:var(--neutral-900); --text:var(--neutral-100);
  --text-muted:#b0aba6; --border:#514e4b;
  --primary:#94b8d2; --primary-solid:#94b8d2; --primary-emphasis:#bcd3e4;
  --accent:#e3a5bf; --accent-solid:#e3a5bf; --accent-emphasis:#eec3d5;
}
```

This snapshot is deliberately smaller than the full token set — enough to
build a convincing on-brand surface without the whole file. Pull more tokens
from the tables above as a piece needs them.

## Working with other brand skills

- Drafting a blog post → `post` / `write-post` (content + frontmatter, not
  visual design).
- A Threads/social post image → `unfoldingwithpeg-post-image` (its own
  layout formula, Comic Neue for Latin, 1080×1350 canvas — a deliberate,
  documented departure from this system for that one surface).
- Everything else visual — a dashboard, a one-pager, a UI mockup, a deck
  background, a settings page — use this skill.

## Keeping this in sync

If `src/styles/global.css` changes (new tokens, a recolored scale, a new
component), update this file's tables and the token snapshot to match in the
same change — this skill is a mirror, not an independent spec.
