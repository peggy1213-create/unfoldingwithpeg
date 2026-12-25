/**
 * The 「找出你的『想做卻沒做』模式」 pre-workshop quiz, served at
 * /manifestationquiz. One definition shared by the page (questions + card),
 * the API (validation) and /admin/quiz (charts + CSV), so the three can never
 * disagree about which answers exist.
 *
 * Answers are stored as their option LABELS, not indexes, so a row in D1 still
 * reads correctly if an option is reworded or reordered later.
 *
 * The mode comes from Q4 (the thought that shows up in the moment). Mode names
 * describe a moment, not a personality, and every hint frames the pattern as
 * something to design around, never a flaw.
 */

/** Stored in quiz_responses.quiz, so later quizzes can share the table. */
export const QUIZ_ID = "manifestation-2026-12";

export const WORKSHOP = {
  dateLabel: "12/29（二）20:00",
  weeks: 3,
};

export interface Question {
  key: "q1" | "q2" | "q3" | "q4" | "q5";
  title: string;
  options: string[];
}

export const QUESTIONS: Question[] = [
  {
    key: "q1",
    title: "有一件你一直想開始、卻還沒真正開始的小事，希望 2027 年做到。它屬於哪一類？",
    options: ["運動健康", "學習技能", "創作寫作", "作息睡眠", "人際關係", "其他"],
  },
  {
    key: "q2",
    title: "回想你想做這件事、最後卻沒做的時候，最常是哪個時段？",
    options: ["早上出門前", "午休", "下班或放學後", "睡前", "週末"],
  },
  {
    key: "q3",
    title: "那時你通常在哪裡？",
    options: ["床上或沙發", "書桌前", "通勤路上", "公司或學校", "其他"],
  },
  {
    key: "q4",
    title: "當下最常冒出的念頭是？",
    options: [
      "好累，明天再說",
      "怕做不好",
      "時間不夠，做了也沒用",
      "不知道從哪開始",
      "先滑一下就好",
    ],
  },
  {
    key: "q5",
    title: "那時你通常改做什麼？",
    options: ["滑手機", "看影片", "吃東西", "發呆", "做別的事"],
  },
];

/** Q6 is a 0–10 scale and optional. */
export const Q6_TITLE = "你有多想改變這件事？";

export interface Mode {
  /** Short id, stored in quiz_responses.mode. */
  id: string;
  name: string;
  line: string;
  hint: string;
}

/** Keyed by the Q4 option label. */
export const MODES: Record<string, Mode> = {
  "好累，明天再說": {
    id: "tired",
    name: "「明天再說」模式",
    line: "不是不想，是能量剛好用完了。",
    hint: "你的關鍵：把行動縮到「累的時候也做得到」。",
  },
  "怕做不好": {
    id: "perfect",
    name: "「怕做不好」模式",
    line: "你在乎品質，所以門檻被自己墊高了。",
    hint: "你的關鍵：先允許一個粗糙的開始。",
  },
  "時間不夠，做了也沒用": {
    id: "time",
    name: "「時間不夠」模式",
    line: "你很務實，想確定花下去的時間值得。",
    hint: "你的關鍵：讓小行動的累積被看見。",
  },
  "不知道從哪開始": {
    id: "start",
    name: "「起點模糊」模式",
    line: "不是動力問題，是第一步還不夠清楚。",
    hint: "你的關鍵：把第一步寫到「兩分鐘內能開始」。",
  },
  "先滑一下就好": {
    id: "scroll",
    name: "「先滑一下」模式",
    line: "環境在幫倒忙，而環境是可以改的。",
    hint: "你的關鍵：改一個小設定，讓手機離你遠一點。",
  },
};

export const MODE_IDS = Object.values(MODES).map((m) => m.id);

export const NICKNAME_MAX = 30;

/** The option that opens a free-text box, and how long that text may be. */
export const OTHER = "其他";
export const OTHER_MAX = 40;
/** Questions whose options include 其他; their typed text is stored in `<key>_other`. */
export const OTHER_KEYS = QUESTIONS.filter((q) => q.options.includes(OTHER)).map((q) => q.key) as ("q1" | "q3")[];

export interface QuizAnswers {
  nickname: string | null;
  q1: string;
  q2: string;
  q3: string;
  q4: string;
  q5: string;
  q6: number | null;
  /** Free text typed after choosing 其他, or null. */
  q1_other: string | null;
  q3_other: string | null;
}

/**
 * Validate an untrusted submission. Returns the cleaned answers, or null if
 * any required answer is missing or is not one of the listed options.
 */
export function parseAnswers(input: Record<string, unknown>): QuizAnswers | null {
  const out: Partial<QuizAnswers> = {};
  for (const q of QUESTIONS) {
    const v = input[q.key];
    if (typeof v !== "string" || !q.options.includes(v)) return null;
    out[q.key] = v;
  }

  let q6: number | null = null;
  const rawQ6 = input.q6;
  if (rawQ6 !== undefined && rawQ6 !== null && rawQ6 !== "") {
    const n = Number(rawQ6);
    if (!Number.isInteger(n) || n < 0 || n > 10) return null;
    q6 = n;
  }

  let nickname: string | null = null;
  if (typeof input.nickname === "string") {
    const t = input.nickname.replace(/\s+/g, " ").trim().slice(0, NICKNAME_MAX);
    nickname = t.length > 0 ? t : null;
  }

  const others = { q1_other: null as string | null, q3_other: null as string | null };
  for (const key of OTHER_KEYS) {
    const raw = input[`${key}_other`];
    if (out[key] === OTHER && typeof raw === "string") {
      const t = raw.replace(/\s+/g, " ").trim().slice(0, OTHER_MAX);
      others[`${key}_other`] = t.length > 0 ? t : null;
    }
  }

  return { ...(out as Omit<QuizAnswers, "q6" | "nickname" | "q1_other" | "q3_other">), q6, nickname, ...others };
}

/** An answer as people should read it: 「其他」 becomes what they typed, if anything. */
export function displayAnswer(value: string, other: string | null | undefined): string {
  return value === OTHER && other ? other : value;
}

/**
 * Earlier wordings of options, mapped to the current label, so answers saved
 * before a rewording still count in the right bucket (admin charts) and still
 * get the right mode (cards reopened from localStorage).
 */
export const LEGACY_LABELS: Record<string, string> = {
  "時間不夠，做了也沒差": "時間不夠，做了也沒用",
};

export function currentLabel(value: string): string {
  return LEGACY_LABELS[value] ?? value;
}

export function modeFor(q4: string): Mode {
  return MODES[currentLabel(q4)] ?? MODES["好累，明天再說"];
}
