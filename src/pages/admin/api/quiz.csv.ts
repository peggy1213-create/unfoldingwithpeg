import type { APIRoute } from "astro";
import { QUIZ_ID, MODES } from "../../../lib/quiz/manifestation";
import { listResponses } from "../../../lib/quiz/responses";

/**
 * CSV export of /manifestationquiz responses, for Sheets/Excel. Behind the
 * /admin password gate in src/middleware.ts like every /admin route.
 */
export const prerender = false;

const modeNames = Object.fromEntries(Object.values(MODES).map((m) => [m.id, m.name]));

export const GET: APIRoute = async () => {
  const rows = await listResponses(QUIZ_ID);
  const header = ["submitted_at", "nickname", "Q1 想開始的事", "Q1 其他", "Q2 時段", "Q3 地點", "Q3 其他", "Q4 念頭", "Q5 改做什麼", "Q6 想改變程度", "模式"];
  const lines = [header, ...rows.map((r) => [r.created_at, r.nickname ?? "", r.q1, r.q1_other ?? "", r.q2, r.q3, r.q3_other ?? "", r.q4, r.q5, r.q6 ?? "", modeNames[r.mode] ?? r.mode])]
    .map((cols) => cols.map(csvCell).join(","));
  // BOM so Excel opens the Chinese text as UTF-8.
  return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="manifestation-quiz-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
};

function csvCell(v: unknown): string {
  let s = String(v ?? "");
  // Neutralise spreadsheet formulas in the free-text nickname.
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
