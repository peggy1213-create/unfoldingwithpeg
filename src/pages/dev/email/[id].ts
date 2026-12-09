import type { APIRoute } from "astro";
import { renderPreview } from "./_previews";

/**
 * One email, rendered exactly as it would be sent.
 *
 * /dev/email/<id>/      the HTML part
 * /dev/email/<id>.txt   the text/plain alternative
 *
 * The HTML is returned as the whole document, with no site chrome around it:
 * the point is to see what an email client sees, and a wrapper would bring its
 * own stylesheet, its own dark-mode handling and its own font loading — the
 * three things most likely to make a broken email look fine.
 *
 * Dev only. See the guard below.
 */
export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  // The whole preview is a development tool: it renders a confirmation email
  // carrying a token-shaped string, and in production that is a page worth
  // not having. `import.meta.env.DEV` is false in the built Worker, so the
  // route exists there only to 404.
  if (!import.meta.env.DEV) {
    return new Response("Not found", { status: 404 });
  }

  const raw = params.id ?? "";
  const wantsText = raw.endsWith(".txt");
  const id = wantsText ? raw.slice(0, -".txt".length) : raw;

  const preview = await renderPreview(id);
  if (!preview) {
    return new Response(`No email preview named "${id}".`, {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  return new Response(wantsText ? preview.text : preview.html, {
    headers: {
      "Content-Type": wantsText
        ? "text/plain; charset=utf-8"
        : "text/html; charset=utf-8",
      // A preview is only ever as good as its freshness.
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
