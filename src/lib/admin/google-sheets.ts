/**
 * Minimal, read-only Google Sheets v4 access via a service account.
 *
 * No `googleapis`/`google-auth-library` — like `lib/newsletter/ses.ts`, those
 * are built around Node (streams, `fs`-based credential files) and don't run
 * on Workers. A service account's OAuth2 flow is one signed JWT and one POST,
 * so this hand-rolls both with WebCrypto, the same approach `ses.ts` takes
 * for SigV4.
 *
 * Why a service account over an API key: an API key can only read a sheet
 * that is shared "Anyone with the link", which is a real exposure for a
 * recipient list. A service account reads only sheets its own email address
 * has been individually given access to — Peggy shares each sheet with it
 * the same way she'd share it with a person.
 */

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleServiceAccountConfig {
  email: string;
  privateKeyPem: string;
}

/**
 * Reads the service account credentials from the Worker's secrets.
 * Missing either half is treated as "not configured", same as
 * `mailerFromEnv` degrading to the noop mailer in ses.ts — the caller
 * decides what that means.
 */
export function googleServiceAccountFromEnv(
  env: Record<string, unknown>,
): GoogleServiceAccountConfig | null {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
  const email = str(env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  const privateKeyPem = str(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);
  if (!email || !privateKeyPem) return null;
  return { email, privateKeyPem };
}

function base64url(bytes: Uint8Array): string {
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlJson(obj: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(obj)));
}

/**
 * `wrangler secret put` preserves literal newlines fine when the PEM is
 * piped in from a file, but a value pasted into a one-line prompt (or an
 * env var set some other way) often arrives with "\n" as two characters
 * instead of a real line break — this accepts either.
 */
function importPrivateKey(pem: string): Promise<CryptoKey> {
  const normalized = pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem;
  const b64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return crypto.subtle.importKey(
    "pkcs8",
    bytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/** Exchanges the service account's key for a short-lived access token. */
async function getAccessToken(config: GoogleServiceAccountConfig): Promise<string> {
  let key: CryptoKey;
  try {
    key = await importPrivateKey(config.privateKeyPem);
  } catch {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY doesn't look like a valid PEM private key.",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64urlJson({ alg: "RS256", typ: "JWT" })}.${base64urlJson({
    iss: config.email,
    scope: SHEETS_SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const jwt = `${unsigned}.${base64url(new Uint8Array(signature))}`;

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Google auth failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Google auth response had no access token.");
  return json.access_token;
}

export interface ParsedSheetUrl {
  spreadsheetId: string;
  gid: string | null;
}

/** Pulls the spreadsheet id and, if present, the tab's gid out of a normal
 * Google Sheets URL (.../spreadsheets/d/<id>/edit#gid=<gid>). */
export function parseSheetUrl(url: string): ParsedSheetUrl | null {
  const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!idMatch) return null;
  const gidMatch = url.match(/[#&?]gid=(\d+)/);
  return { spreadsheetId: idMatch[1], gid: gidMatch ? gidMatch[1] : null };
}

function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function resolveSheetTitle(
  spreadsheetId: string,
  gid: string | null,
  sheetTab: string | undefined,
  accessToken: string,
): Promise<string> {
  if (sheetTab) return sheetTab;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    const detail = await res.text();
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        `Could not open that spreadsheet (${res.status}). Share it with the service account's email and try again.`,
      );
    }
    throw new Error(`Google Sheets error (${res.status}): ${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  };
  const sheets = json.sheets ?? [];
  if (sheets.length === 0) throw new Error("That spreadsheet has no sheets/tabs.");

  if (gid !== null) {
    const match = sheets.find((s) => String(s.properties?.sheetId) === gid);
    if (match?.properties?.title) return match.properties.title;
  }
  const title = sheets[0]?.properties?.title;
  if (!title) throw new Error("Could not determine which tab to read.");
  return title;
}

export interface SheetRow {
  to: string;
  /** Every column header → that row's (trimmed) value, plus an "Email" key
   * aliasing the email column so `{{Email}}` always works even when the
   * sheet's own header is named something else ("Work email", "E-mail"...). */
  vars: Record<string, string>;
}

export interface SheetFetchResult {
  rows: SheetRow[];
  headers: string[];
  sheetTitle: string;
}

export interface FetchSheetOptions {
  sheetUrl: string;
  /** Explicit tab name, overriding the URL's gid. */
  sheetTab?: string;
  /** Explicit email-column header, overriding auto-detection. */
  emailColumn?: string;
  config: GoogleServiceAccountConfig;
}

function findEmailHeader(headers: string[]): string | null {
  const exact = headers.find((h) => h.toLowerCase() === "email");
  if (exact) return exact;
  const loose = headers.find((h) => h.toLowerCase().includes("email"));
  return loose ?? null;
}

/** Fetches a sheet's rows as header-keyed records, resolving the email
 * column (explicit, or by name) and skipping fully-blank rows. Throws a
 * message meant to be shown to the admin directly — see callers. */
export async function fetchSheetRows(opts: FetchSheetOptions): Promise<SheetFetchResult> {
  const parsed = parseSheetUrl(opts.sheetUrl);
  if (!parsed) throw new Error("That doesn't look like a Google Sheets URL.");

  const accessToken = await getAccessToken(opts.config);
  const title = await resolveSheetTitle(parsed.spreadsheetId, parsed.gid, opts.sheetTab, accessToken);

  const range = `${quoteSheetTitle(title)}!A1:ZZ`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${parsed.spreadsheetId}/values/${encodeURIComponent(range)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    const detail = await res.text();
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        `Could not read that sheet (${res.status}). Share it with ${opts.config.email} and try again.`,
      );
    }
    throw new Error(`Google Sheets error (${res.status}): ${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as { values?: string[][] };
  const values = json.values ?? [];
  if (values.length === 0) throw new Error(`"${title}" is empty.`);

  const headers = values[0].map((h) => h.trim());
  if (headers.every((h) => !h)) throw new Error("The first row has no column headers.");

  const emailColumnName = opts.emailColumn?.trim() || findEmailHeader(headers);
  if (!emailColumnName) {
    throw new Error('Couldn\'t find an email column — add a header named "Email".');
  }
  const emailIdx = headers.findIndex((h) => h.toLowerCase() === emailColumnName.toLowerCase());
  if (emailIdx === -1) {
    throw new Error(`Column "${emailColumnName}" was not found in the header row.`);
  }

  const rows: SheetRow[] = [];
  for (let r = 1; r < values.length; r++) {
    const line = values[r] ?? [];
    if (line.every((cell) => !cell || !cell.trim())) continue;

    const vars: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (!h) return;
      vars[h] = (line[i] ?? "").trim();
    });
    const to = (line[emailIdx] ?? "").trim();
    if (!("Email" in vars)) vars.Email = to;
    rows.push({ to, vars });
  }

  return { rows, headers, sheetTitle: title };
}
