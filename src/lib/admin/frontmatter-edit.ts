/**
 * Edit a newsletter Markdown file without a YAML library.
 *
 * The admin editor changes four frontmatter fields and the body. Everything
 * else in the file — tags, dates, `newsletterSendAt`, comments, key order — is
 * carried through byte for byte, because re-serialising the whole frontmatter
 * would churn the diff and risk changing something the editor never showed.
 *
 * The four fields are handled as single-line top-level scalars only. A field
 * written as a block scalar (`>-`, `|`) or continued over several lines is
 * reported as not editable rather than guessed at: a wrong guess here is a
 * broken build, and the build is what publishes.
 *
 * Pure, so the edge cases (CRLF files, colons and quotes in values) are
 * testable without GitHub.
 */

export type Field = string;
/** Which frontmatter keys an editor may change, and their limits. */
export type FieldSpec = Record<string, { max: number; required: boolean }>;

/** A blog post or issue. Mirrors the content schema in src/content.config.ts. */
export const POST_SPEC: FieldSpec = {
  title: { max: 200, required: true },
  description: { max: 200, required: true },
  tldr: { max: 400, required: false },
  newsletterSubject: { max: 120, required: false },
};

/**
 * An email copy (src/content/emails): every field is optional, and a blank one
 * means "use the blog post's".
 */
export const EMAIL_SPEC: FieldSpec = {
  subject: { max: 120, required: false },
  title: { max: 200, required: false },
  description: { max: 200, required: false },
  tldr: { max: 400, required: false },
};

export const FIELDS = Object.keys(POST_SPEC);
export const LIMITS = POST_SPEC;

export interface FieldState {
  /** Current value, or "" when the key is absent. */
  value: string;
  /** False when the key exists in a form this editor will not rewrite. */
  editable: boolean;
  /** Whether the key is present in the file at all. */
  present: boolean;
}

export interface ParsedDoc {
  eol: "\n" | "\r\n";
  bom: boolean;
  fmLines: string[];
  /** Everything after the closing fence, as written. */
  rawBody: string;
  /** The body as the editor shows it: no leading blank lines, LF newlines. */
  body: string;
  fields: Record<string, FieldState>;
}

export class EditError extends Error {}

export function parseDoc(raw: string, spec: FieldSpec = POST_SPEC): ParsedDoc {
  const bom = raw.charCodeAt(0) === 0xfeff;
  const text = bom ? raw.slice(1) : raw;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) throw new EditError("This file has no frontmatter block.");

  const fmLines = m[1].split(/\r?\n/);
  const rawBody = text.slice(m[0].length);
  const body = rawBody.replace(/\r\n/g, "\n").replace(/^\n+/, "");

  const fields: Record<string, FieldState> = {};
  for (const f of Object.keys(spec)) fields[f] = readField(fmLines, f);
  return { eol, bom, fmLines, rawBody, body, fields };
}

function keyLine(lines: string[], key: string): number {
  const re = new RegExp(`^${key}:(?:[ \\t]|$)`);
  return lines.findIndex((l) => re.test(l));
}

/** Whether the line after `i` continues the value at `i`. */
function continues(lines: string[], i: number): boolean {
  const next = lines[i + 1];
  return next !== undefined && /^[ \t]+\S/.test(next) && !/^[ \t]*#/.test(next);
}

function readField(lines: string[], key: string): FieldState {
  const i = keyLine(lines, key);
  if (i === -1) return { value: "", editable: true, present: false };

  const rest = lines[i].slice(key.length + 1).trim();
  const locked: FieldState = { value: "", editable: false, present: true };
  if (rest === "" || /^[>|]/.test(rest) || continues(lines, i)) return locked;

  if (rest.startsWith('"')) {
    const close = closingQuote(rest);
    if (close === -1) return locked;
    const after = rest.slice(close + 1).trim();
    if (after !== "" && !after.startsWith("#")) return locked;
    try {
      return { value: JSON.parse(rest.slice(0, close + 1)), editable: true, present: true };
    } catch {
      return locked;
    }
  }
  if (rest.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(rest);
    if (!m) return locked;
    return { value: m[1].replace(/''/g, "'"), editable: true, present: true };
  }
  // Plain scalar. A trailing " #comment" is not part of the value.
  if (/^[\[{&*!%@`]/.test(rest)) return locked;
  return { value: rest.replace(/\s+#.*$/, ""), editable: true, present: true };
}

function closingQuote(s: string): number {
  for (let i = 1; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === '"') return i;
  }
  return -1;
}

function quote(value: string): string {
  return JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export interface Edits {
  [field: string]: string | undefined;
  body?: string;
}

export interface ApplyOptions {
  spec?: FieldSpec;
  /** Whether an empty body is an error. False for an email copy, where it means "use the blog's". */
  bodyRequired?: boolean;
}

/** Apply edits to the raw file text. Throws EditError on anything invalid. */
export function applyEdits(raw: string, edits: Edits, opts: ApplyOptions = {}): string {
  const spec = opts.spec ?? POST_SPEC;
  const doc = parseDoc(raw, spec);
  const lines = [...doc.fmLines];

  for (const f of Object.keys(spec)) {
    const wanted = edits[f];
    if (wanted === undefined) continue;
    const value = wanted.replace(/\r?\n/g, " ").trim();
    const state = doc.fields[f];
    if (value === state.value) continue; // unchanged: leave the line as written

    if (!state.editable) {
      throw new EditError(
        `"${f}" is written over several lines in the file, so it can't be edited here. Change it in the file itself.`,
      );
    }
    const { max, required } = spec[f];
    if (required && value === "") throw new EditError(`"${f}" can't be empty.`);
    if (value.length > max) {
      throw new EditError(`"${f}" is ${value.length} characters; the limit is ${max}.`);
    }

    const i = keyLine(lines, f);
    if (value === "") {
      if (i !== -1) lines.splice(i, 1);
    } else if (i === -1) {
      // Append after the last non-blank line so a trailing blank or comment
      // at the end of the block stays where it was.
      let at = lines.length;
      while (at > 0 && lines[at - 1].trim() === "") at--;
      lines.splice(at, 0, `${f}: ${quote(value)}`);
    } else {
      lines[i] = `${f}: ${quote(value)}`;
    }
  }

  let bodyText: string;
  if (edits.body === undefined) {
    bodyText = doc.rawBody;
  } else {
    const b = edits.body.replace(/\r\n/g, "\n").replace(/^\n+/, "").replace(/\s+$/, "");
    if (b === "") {
      if (opts.bodyRequired !== false) throw new EditError("The body can't be empty.");
      bodyText = "";
    } else {
      bodyText = doc.eol + b.replace(/\n/g, doc.eol) + doc.eol;
    }
  }

  return (
    (doc.bom ? "\ufeff" : "") +
    "---" + doc.eol +
    lines.join(doc.eol) + doc.eol +
    "---" + doc.eol +
    bodyText
  );
}
