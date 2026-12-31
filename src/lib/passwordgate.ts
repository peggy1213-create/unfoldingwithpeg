/**
 * Login page and cookie session for a password gate, shared by the dev site
 * (src/lib/devgate.ts) and /admin (src/lib/admingate.ts).
 *
 * The gate used to be HTTP Basic auth only, which depends on the browser's own
 * prompt and its saved-password store. This replaces the prompt with a normal
 * form. A correct password sets a signed cookie; Basic auth is still accepted
 * so curl and scripts can pass `-u`.
 *
 * The cookie holds HMAC-SHA256(key = the password, message = a fixed label).
 * It carries no secret and nothing is stored server-side. Changing the
 * password invalidates every existing cookie at once.
 */

export interface GateConfig {
  /** Path of the login form, e.g. "/__login". Must itself be reachable ungated. */
  loginPath: string;
  cookieName: string;
  /** Cookie Path attribute: the cookie is only sent under this prefix. */
  cookiePath: string;
  /** Fixed HMAC message; also keeps one gate's cookie from opening another. */
  cookieLabel: string;
  /** Where to land after login when no valid `next` was given. */
  defaultNext: string;
  pageTitle: string;
  heading: string;
  subtitle: string;
  /** Shown when the password secret is not configured. */
  notConfiguredMessage: string;
}

const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const encoder = new TextEncoder();

async function tokenFor(password: string, label: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(label));
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time string compare. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function passwordMatches(
  candidate: string,
  password: string,
  label: string,
): Promise<boolean> {
  // Compare fixed-length digests so neither length nor content leaks.
  return safeEqual(
    await tokenFor(candidate, label),
    await tokenFor(password, label),
  );
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name)
      return part.slice(eq + 1).trim();
  }
  return null;
}

/** Only same-site absolute paths; anything else goes to the default page. */
function safeNext(value: unknown, cfg: GateConfig): string {
  if (typeof value !== "string") return cfg.defaultNext;
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\")
  )
    return cfg.defaultNext;
  if (value.startsWith(cfg.loginPath)) return cfg.defaultNext;
  return value;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function loginPage(
  cfg: GateConfig,
  next: string,
  error: boolean,
  status = 200,
): Response {
  const html = `<!doctype html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(cfg.pageTitle)}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 1.5rem;
    font-family: system-ui, -apple-system, "Segoe UI", "Noto Sans TC", sans-serif;
    background: #f6f3ee; color: #1f1b16; }
  main { width: 100%; max-width: 22rem; background: #fff; border: 1px solid #e3ddd3;
    border-radius: 12px; padding: 2rem 1.75rem; box-shadow: 0 1px 12px rgba(0,0,0,.05); }
  h1 { font-size: 1.25rem; margin: 0 0 .25rem; }
  p.sub { margin: 0 0 1.5rem; font-size: .875rem; color: #6b6358; }
  label { display: block; font-size: .875rem; font-weight: 600; margin-bottom: .375rem; }
  input[type=password], input[type=text] { width: 100%; padding: .65rem .75rem; font-size: 1rem;
    border: 1px solid #c9c1b5; border-radius: 8px; background: #fff; color: inherit; }
  input:focus-visible, button:focus-visible { outline: 2px solid #8a5a2b; outline-offset: 2px; }
  .row { display: flex; align-items: center; gap: .5rem; margin: .75rem 0 1.25rem; font-size: .875rem; }
  button.go { width: 100%; padding: .7rem; font-size: 1rem; font-weight: 600; border: 0;
    border-radius: 8px; background: #3b2f22; color: #fff; cursor: pointer; }
  button.go:hover { background: #2a2118; }
  .err { margin: 0 0 1rem; padding: .6rem .75rem; border-radius: 8px; background: #fdecea;
    color: #8a1c14; font-size: .875rem; }
  @media (prefers-color-scheme: dark) {
    body { background: #1a1713; color: #f1ece4; }
    main { background: #252019; border-color: #3a332a; }
    p.sub { color: #a89e90; }
    input[type=password], input[type=text] { background: #1a1713; border-color: #4a4236; }
    button.go { background: #e9dfd0; color: #1f1b16; }
    button.go:hover { background: #fff; }
    .err { background: #3a1d1a; color: #ffb4ab; }
  }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(cfg.heading)}</h1>
  <p class="sub">${escapeHtml(cfg.subtitle)}</p>
  ${error ? '<p class="err" role="alert">密碼不正確。Wrong password, please try again.</p>' : ""}
  <form method="post" action="${cfg.loginPath}">
    <input type="hidden" name="next" value="${escapeHtml(next)}">
    <label for="pw">密碼 Password</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
    <div class="row">
      <input id="show" type="checkbox" onchange="document.getElementById('pw').type = this.checked ? 'text' : 'password'">
      <label for="show" style="margin:0;font-weight:400">顯示密碼 Show password</label>
    </div>
    <button class="go" type="submit">登入 Sign in</button>
  </form>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

async function basicAuthMatches(
  request: Request,
  password: string,
  label: string,
): Promise<boolean> {
  const match = /^Basic\s+(.+)$/i.exec(
    request.headers.get("Authorization") ?? "",
  );
  if (!match) return false;
  try {
    // atob() yields one char per byte; browsers and curl send UTF-8.
    const bytes = Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    return passwordMatches(
      decoded.slice(decoded.indexOf(":") + 1),
      password,
      label,
    );
  } catch {
    return false;
  }
}

/**
 * Builds a gate. The returned function gives a Response to send instead of the
 * page, or null to let the request through. It fails closed (503) until the
 * password secret is set.
 */
export function createPasswordGate(cfg: GateConfig) {
  return async function gate(
    request: Request,
    password: unknown,
  ): Promise<Response | null> {
    if (typeof password !== "string" || password.length === 0) {
      return new Response(cfg.notConfiguredMessage, { status: 503 });
    }

    const url = new URL(request.url);

    if (url.pathname === cfg.loginPath) {
      if (request.method === "POST") {
        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return loginPage(cfg, cfg.defaultNext, true, 400);
        }
        const next = safeNext(form.get("next"), cfg);
        const submitted = form.get("password");
        if (
          typeof submitted === "string" &&
          (await passwordMatches(submitted, password, cfg.cookieLabel))
        ) {
          return new Response(null, {
            status: 303,
            headers: {
              Location: next,
              "Cache-Control": "no-store",
              "Set-Cookie": `${cfg.cookieName}=${await tokenFor(password, cfg.cookieLabel)}; Path=${cfg.cookiePath}; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
            },
          });
        }
        return loginPage(cfg, next, true, 401);
      }
      return loginPage(cfg, safeNext(url.searchParams.get("next"), cfg), false);
    }

    const cookie = readCookie(request, cfg.cookieName);
    if (cookie && safeEqual(cookie, await tokenFor(password, cfg.cookieLabel)))
      return null;
    if (await basicAuthMatches(request, password, cfg.cookieLabel)) return null;

    // Browsers navigating to a page get the form; everything else a plain 401.
    // No WWW-Authenticate header, so a failed fetch never opens the browser prompt.
    const wantsHtml =
      (request.method === "GET" || request.method === "HEAD") &&
      (request.headers.get("Accept") ?? "").includes("text/html");
    if (wantsHtml) {
      return new Response(null, {
        status: 303,
        headers: {
          Location: `${cfg.loginPath}?next=${encodeURIComponent(url.pathname + url.search)}`,
          "Cache-Control": "no-store",
        },
      });
    }
    return new Response("Authentication required.", { status: 401 });
  };
}
