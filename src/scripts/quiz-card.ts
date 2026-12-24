/**
 * Draws the /manifestationquiz result card on a 1080×1350
 * canvas (4:5, fills a phone screen and posts cleanly to Threads/IG).
 *
 * Always drawn in the light palette, whatever the site theme, so a saved card
 * looks the same everywhere. Colours are the design-system tokens' hex values
 * (src/styles/global.css); fonts are the site's own stacks, loaded before
 * drawing so the canvas does not fall back to a system face.
 */
import { WORKSHOP, currentLabel, displayAnswer, type Mode, type QuizAnswers } from "../lib/quiz/manifestation";

const W = 1080;
const H = 1350;
const PAD = 96;

const C = {
  paper: "#faf9f8",
  surface: "#ffffff",
  ink: "#262524",
  muted: "#6b6763",
  subtle: "#8a8580",
  line: "#d4d1ce",
  blue: "#6595bf",
  blueSoft: "#dce8f1",
  blueText: "#385771",
  rose: "#d991ab",
  roseSoft: "#f6e0e9",
  roseText: "#914760",
};

const DISPLAY = '"Noto Sans", "Swei Spring CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const BODY = '"Encode Sans Semi Expanded", "Swei Spring CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

let ready: Promise<void> | null = null;
function fontsReady(): Promise<void> {
  ready ??= Promise.all([
    document.fonts.load(`700 48px "Swei Spring CJK TC"`, "模式"),
    document.fonts.load(`400 48px "Swei Spring CJK TC"`, "模式"),
    document.fonts.load(`600 48px "Noto Sans"`, "A"),
  ])
    .then(() => document.fonts.ready)
    .then(() => undefined)
    .catch(() => undefined);
  return ready;
}

let markImg: Promise<HTMLImageElement | null> | null = null;
function loadMark(): Promise<HTMLImageElement | null> {
  markImg ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/assets/brand/mark.svg";
  });
  return markImg;
}

function setup(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  return [canvas, ctx];
}

/** Wrap by character (CJK has no spaces), keeping ASCII words whole. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const tokens = text.match(/[A-Za-z0-9'’]+|\s+|./gu) ?? [];
  const lines: string[] = [];
  let line = "";
  for (const t of tokens) {
    const next = line + t;
    if (ctx.measureText(next).width > maxWidth && line.trim().length > 0) {
      lines.push(line.trimEnd());
      line = t.trimStart();
    } else {
      line = next;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** Shorten to one line of `maxWidth`, ending in "…" if it had to cut. */
function fitLine(ctx: CanvasRenderingContext2D, s: string, maxWidth: number): string {
  if (ctx.measureText(s).width <= maxWidth) return s;
  const chars = [...s];
  while (chars.length > 1 && ctx.measureText(chars.join("") + "…").width > maxWidth) chars.pop();
  return chars.join("") + "…";
}

function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  opts: { font: string; color: string; maxWidth?: number; lineHeight?: number },
): number {
  ctx.font = opts.font;
  ctx.fillStyle = opts.color;
  const lines = opts.maxWidth ? wrap(ctx, s, opts.maxWidth) : [s];
  const lh = opts.lineHeight ?? 0;
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
  return y + (lines.length - 1) * lh;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function footer(ctx: CanvasRenderingContext2D) {
  const mark = await loadMark();
  const y = H - PAD;
  if (mark) ctx.drawImage(mark, PAD, y - 52, 60, 60);
  // Wordmark as in the site header: "Studio" in ink, "Unfolding" in rose.
  ctx.font = `600 34px ${DISPLAY}`;
  text(ctx, "Studio ", PAD + 80, y - 8, { font: `600 34px ${DISPLAY}`, color: C.ink });
  const studioW = ctx.measureText("Studio ").width;
  text(ctx, "Unfolding", PAD + 80 + studioW, y - 8, { font: `600 34px ${DISPLAY}`, color: C.roseText });
  ctx.textAlign = "right";
  text(ctx, `${WORKSHOP.dateLabel} 工作坊`, W - PAD, y - 8, { font: `400 30px ${BODY}`, color: C.subtle });
  ctx.textAlign = "left";
}

function eyebrow(ctx: CanvasRenderingContext2D, s: string, y: number) {
  text(ctx, s, PAD, y, { font: `700 30px ${BODY}`, color: C.roseText });
}

/** Content must end above the footer (mark + wordmark sit ~60px over H - PAD). */
const CONTENT_LIMIT = H - PAD - 96;

/**
 * Lays the front out at full spacing first; if a long answer pushes the hint
 * into the footer, redraws with tighter gaps and a smaller mode name.
 */
export async function drawFront(a: QuizAnswers, mode: Mode): Promise<HTMLCanvasElement> {
  await fontsReady();
  let last: HTMLCanvasElement | null = null;
  for (const g of [1, 0.85, 0.7, 0.55, 0.45]) {
    const { canvas, end } = layoutFront(a, mode, g);
    last = canvas;
    if (end <= CONTENT_LIMIT) break;
  }
  await footer(last!.getContext("2d")!);
  return last!;
}

function layoutFront(a: QuizAnswers, mode: Mode, g: number): { canvas: HTMLCanvasElement; end: number } {
  const [canvas, ctx] = setup();
  const G = (n: number) => Math.round(n * g);
  const inner = W - PAD * 2;

  // Rose dot, echoing the mark, as the card's one focal accent.
  ctx.fillStyle = C.rose;
  ctx.beginPath();
  ctx.arc(W - PAD - 18, PAD + 18, 18, 0, Math.PI * 2);
  ctx.fill();

  eyebrow(ctx, "我的「想做卻沒做」模式", PAD + 30);
  let y = PAD + 30;
  if (a.nickname) {
    y += G(64);
    text(ctx, a.nickname, PAD, y, { font: `400 40px ${BODY}`, color: C.muted, maxWidth: inner });
  }

  y += G(130);
  y = text(ctx, mode.name, PAD, y, { font: `700 ${g < 1 ? 80 : 92}px ${DISPLAY}`, color: C.ink, maxWidth: inner, lineHeight: g < 1 ? 96 : 112 });
  y += G(76);
  y = text(ctx, mode.line, PAD, y, { font: `400 42px ${BODY}`, color: C.muted, maxWidth: inner, lineHeight: 62 });

  const pill = (label: string, x: number, top: number) => {
    roundRect(ctx, x, top, 116, 52, 26);
    ctx.fillStyle = C.blueSoft;
    ctx.fill();
    ctx.textAlign = "center";
    text(ctx, label, x + 58, top + 38, { font: `700 28px ${BODY}`, color: C.blueText });
    ctx.textAlign = "left";
  };
  // One line per value in the box; typed 其他 place text is shortened with "…".
  const value = (s: string, x: number, baseline: number, maxWidth: number) => {
    ctx.font = `700 40px ${BODY}`;
    text(ctx, fitLine(ctx, s, maxWidth), x, baseline, { font: `700 40px ${BODY}`, color: C.ink });
  };

  // What they want to start (Q1), on its own line above the box.
  y += G(56);
  // Shown in full: wraps onto as many lines as it needs (typed text is capped
  // at OTHER_MAX = 40 characters, so at most two lines at this size).
  pill("想開始", PAD, y);
  const q1End = text(ctx, displayAnswer(a.q1, a.q1_other), PAD + 150, y + 42, {
    font: `700 40px ${BODY}`,
    color: C.ink,
    maxWidth: inner - 150,
    lineHeight: 56,
  });
  y = Math.max(y + 52, q1End + 14);

  // When / where / what they think: labelled as the moments it DIDN'T
  // happen, so nobody reads 時段/地點 as their plan.
  y += G(64);
  text(ctx, "最常「想做卻沒做」的時刻", PAD, y, { font: `700 32px ${BODY}`, color: C.muted });
  y += G(24);
  const rows: [string, string][] = [
    ["時段", a.q2],
    ["地點", displayAnswer(a.q3, a.q3_other)],
    ["念頭", `「${currentLabel(a.q4)}」`],
  ];
  const rowH = 104;
  const boxH = rows.length * rowH + 24;
  roundRect(ctx, PAD, y, inner, boxH, 28);
  ctx.fillStyle = C.surface;
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  rows.forEach(([label, v], i) => {
    const ry = y + 12 + i * rowH;
    if (i > 0) {
      ctx.strokeStyle = C.line;
      ctx.beginPath();
      ctx.moveTo(PAD + 40, ry);
      ctx.lineTo(PAD + inner - 40, ry);
      ctx.stroke();
    }
    pill(label, PAD + 40, ry + 26);
    value(v, PAD + 190, ry + 68, inner - 230);
  });
  y += boxH;

  // Hint, as a warm callout: rose edge + soft wash.
  y += G(56);
  ctx.font = `700 40px ${BODY}`;
  const hintLines = wrap(ctx, mode.hint, inner - 80);
  const hintH = 56 + hintLines.length * 58;
  roundRect(ctx, PAD, y, inner, hintH, 20);
  ctx.fillStyle = C.roseSoft;
  ctx.fill();
  ctx.fillStyle = C.rose;
  ctx.fillRect(PAD, y, 10, hintH);
  hintLines.forEach((l, i) => text(ctx, l, PAD + 48, y + 72 + i * 58, { font: `700 40px ${BODY}`, color: C.roseText }));

  return { canvas, end: y + hintH };
}
