import { FONTS, LIGHT } from "../newsletter/brand-email";
import { ORIGIN } from "../newsletter/strings";
import { escapeHtml, shell, type RenderedEmail } from "../newsletter/templates";

/**
 * Renders a one-off admin email: plain text in, the site's branded shell out.
 *
 * Unlike an issue or the confirmation email, there is no fixed copy to
 * localize — the admin page lets Peggy type whatever she needs sent, so the
 * only structure imposed is turning blank-line-separated paragraphs into
 * `<p>` tags and escaping the rest.
 */
export function renderAdminEmail(subject: string, bodyText: string): RenderedEmail {
  const paragraphs = bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`,
    )
    .join("\n");

  const bodyHtml = `<div class="uwp-text" style="font-family:${FONTS.sans};font-size:17px;line-height:1.75;color:${LIGHT.text};">
${paragraphs}
</div>`;

  const footerHtml = `<p style="margin:0;">unfolding with Peg · <a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>`;

  return {
    subject,
    html: shell({ lang: "en", preheader: subject, bodyHtml, footerHtml }),
    text: bodyText,
  };
}
