/**
 * Draws the /manifestationquiz result card, front and back, on a 1080×1350
 * canvas (4:5, fills a phone screen and posts cleanly to Threads/IG).
 *
 * Always drawn in the light palette, whatever the site theme, so a saved card
 * looks the same everywhere. Colours are the design-system tokens' hex values
 * (src/styles/global.css); fonts are the site's own stacks, loaded before
 * drawing so the canvas does not fall back to a system face.
 */
import { WORKSHOP, type Mode, type QuizAnswers } from "../lib/quiz/manifestation";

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
  text(ctx, "studiounfolding.cc", PAD + 80, y - 8, { font: `600 30px ${DISPLAY}`, color: C.muted });
  ctx.textAlign = "right";
  text(ctx, `${WORKSHOP.dateLabel} 工作坊`, W - PAD, y - 8, { font: `400 30px ${BODY}`, color: C.subtle });
  ctx.textAlign = "left";
}

function eyebrow(ctx: CanvasRenderingContext2D, s: string, y: number) {
  text(ctx, s, PAD, y, { font: `700 30px ${BODY}`, color: C.roseText });
}

export async function drawFront(a: QuizAnswers, mode: Mode): Promise<HTMLCanvasElement> {
  await fontsReady();
  const [canvas, ctx] = setup();
  const inner = W - PAD * 2;

  // Rose dot, echoing the mark, as the card's one focal accent.
  ctx.fillStyle = C.rose;
  ctx.beginPath();
  ctx.arc(W - PAD - 18, PAD + 18, 18, 0, Math.PI * 2);
  ctx.fill();

  eyebrow(ctx, "我的「想做卻沒做」模式", PAD + 30);
  let y = PAD + 30;
  if (a.nickname) {
    y += 64;
    text(ctx, a.nickname, PAD, y, { font: `400 40px ${BODY}`, color: C.muted, maxWidth: inner });
  }

  y += 150;
  y = text(ctx, mode.name, PAD, y, { font: `700 92px ${DISPLAY}`, color: C.ink, maxWidth: inner, lineHeight: 112 });
  y += 76;
  y = text(ctx, mode.line, PAD, y, { font: `400 42px ${BODY}`, color: C.muted, maxWidth: inner, lineHeight: 62 });

  // Their own answers: when, where, what they think.
  y += 96;
  const rows: [string, string][] = [
    ["時段", a.q2],
    ["地點", a.q3],
    ["念頭", `「${a.q4}」`],
  ];
  const rowH = 112;
  const boxH = rows.length * rowH + 24;
  roundRect(ctx, PAD, y, inner, boxH, 28);
  ctx.fillStyle = C.surface;
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  rows.forEach(([label, value], i) => {
    const ry = y + 12 + i * rowH;
    if (i > 0) {
      ctx.strokeStyle = C.line;
      ctx.beginPath();
      ctx.moveTo(PAD + 40, ry);
      ctx.lineTo(PAD + inner - 40, ry);
      ctx.stroke();
    }
    // Label pill
    roundRect(ctx, PAD + 40, ry + 30, 116, 52, 26);
    ctx.fillStyle = C.blueSoft;
    ctx.fill();
    ctx.textAlign = "center";
    text(ctx, label, PAD + 98, ry + 68, { font: `700 28px ${BODY}`, color: C.blueText });
    ctx.textAlign = "left";
    text(ctx, value, PAD + 190, ry + 72, { font: `700 40px ${BODY}`, color: C.ink, maxWidth: inner - 230 });
  });
  y += boxH;

  // Hint, as a warm callout: rose edge + soft wash.
  y += 72;
  ctx.font = `700 40px ${BODY}`;
  const hintLines = wrap(ctx, mode.hint, inner - 80);
  const hintH = 56 + hintLines.length * 58;
  roundRect(ctx, PAD, y, inner, hintH, 20);
  ctx.fillStyle = C.roseSoft;
  ctx.fill();
  ctx.fillStyle = C.rose;
  ctx.fillRect(PAD, y, 10, hintH);
  hintLines.forEach((l, i) => text(ctx, l, PAD + 48, y + 72 + i * 58, { font: `700 40px ${BODY}`, color: C.roseText }));

  await footer(ctx);
  return canvas;
}

export async function drawBack(a: QuizAnswers): Promise<HTMLCanvasElement> {
  await fontsReady();
  const [canvas, ctx] = setup();
  const inner = W - PAD * 2;

  eyebrow(ctx, `我的 ${WORKSHOP.weeks} 週小實驗`, PAD + 30);
  text(ctx, "工作坊當天，在這裡寫下你的計畫。", PAD, PAD + 110, { font: `400 38px ${BODY}`, color: C.muted, maxWidth: inner });

  const blank = (label: string, y: number, lines: number, cue?: string) => {
    text(ctx, label, PAD, y, { font: `700 64px ${DISPLAY}`, color: C.ink });
    if (cue) text(ctx, cue, PAD + 150, y - 4, { font: `400 30px ${BODY}`, color: C.subtle, maxWidth: inner - 150 });
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 14]);
    ctx.lineCap = "round";
    for (let i = 0; i < lines; i++) {
      const ly = y + 100 + i * 96;
      ctx.beginPath();
      ctx.moveTo(PAD, ly);
      ctx.lineTo(W - PAD, ly);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    return y + 100 + (lines - 1) * 96;
  };

  // The cue line uses their own Q2/Q3 as a starting suggestion.
  let y = blank("如果", PAD + 260, 2, `提示：${a.q2}、在${a.q3.replace("其他", "那個地方")}…`);
  y = blank("那麼我", y + 130, 2);
  blank("最小版本", y + 130, 1);

  await footer(ctx);
  return canvas;
}
