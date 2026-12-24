/**
 * Copy and scoring for the free learning check at /learning-check/.
 *
 * The idea behind it (finishing a course is not proof, and knowing, deciding
 * and doing are different things) follows Will Thalheimer's LTEM. The wording
 * here is original and does not reproduce or adapt the model itself, which is
 * CC BY-ND. Keep it that way when editing.
 */

export type Audience = "learner" | "trainer";
export const AUDIENCES: Audience[] = ["learner", "trainer"];

/** 0 = missing, 1 = partly right, 2 = holds up. */
export type Score = 0 | 1 | 2;

/** `level` is what the evidence can show, from 0 (took part) to 4 (used it). */
export const EVIDENCE: { id: string; level: number; text: string }[] = [
  { id: "finished", level: 0, text: "我上完課、讀完書或看完影片" },
  { id: "liked", level: 0, text: "我覺得很有收穫，也寫了筆記" },
  { id: "recall", level: 1, text: "我不看筆記，也說得出重點" },
  { id: "decide", level: 2, text: "我遇過一個案例，在沒有提示下自己判斷該怎麼做" },
  { id: "do", level: 3, text: "我在練習時完整做過一次，沒有照著步驟抄" },
  { id: "use", level: 4, text: "我在真實的工作或生活裡用過" },
];

export const WHEN = [
  { id: "soon", text: "學完 2 天內" },
  { id: "later", text: "3 天以後" },
  { id: "unsure", text: "不確定" },
] as const;
export type When = (typeof WHEN)[number]["id"];

export const LEVELS = [
  { title: "你參加過", shows: "你花了時間在這件事上。", missing: "你記得多少，遇到狀況時會不會用。" },
  { title: "你記得重點", shows: "你說得出學過的內容。", missing: "遇到真實情況時，你能不能判斷該怎麼用。" },
  { title: "你會判斷", shows: "看到狀況，你知道該怎麼選。", missing: "真的動手時，你做不做得出來。" },
  { title: "你做得出來", shows: "練習時，你能從頭做到尾。", missing: "離開練習環境後，你會不會真的拿出來用。" },
  { title: "你已經用上了", shows: "你在真實情況裡用過。", missing: "效果好不好，以及換個情況還行不行。" },
];

/** Added after the level when the evidence is a memory, decision or practice. */
export const WHEN_NOTES: Record<When, string> = {
  soon: "不過那是剛學完的時候，現在還剩多少，要再試一次才知道。",
  later: "而且是隔了幾天之後，比當天就會更可信。",
  unsure: "如果不確定隔了多久，就再試一次看看。",
};

export const STEPS = [
  {
    label: "看見狀況",
    question: "你會先注意到什麼？",
    tip: "找三個真實的例子，先不要想解法，只寫下你注意到什麼。再回頭看筆記，有沒有漏掉重要的線索。",
  },
  {
    label: "判斷意思",
    question: "你覺得這代表什麼？",
    tip: "挑一個例子，寫出兩種可能的解讀。再想想要多問什麼、多看什麼，才能分辨是哪一種。",
  },
  {
    label: "做決定",
    question: "你會決定怎麼做？",
    tip: "給自己兩個都說得通的做法，選一個，然後寫一句「因為…，所以我選…」。",
  },
  {
    label: "動手做",
    question: "你說的第一句話，或做的第一件事是什麼？",
    tip: "把第一句話真的說出來，或把第一步真的做一次。做完再看筆記，不要邊看邊做。",
  },
];

export const RATINGS: { score: Score; text: string }[] = [
  { score: 2, text: "說得通" },
  { score: 1, text: "有漏掉或搞錯" },
  { score: 0, text: "寫不出來" },
];

const HARDER_TIP =
  "把情況改難一點，例如時間變少，或少了一樣你習慣用的東西，再回答一次這四個問題。";

export interface Result {
  level: number;
  title: string;
  text: string;
  /** The first step to practise, or null when all four held up. */
  focus: number | null;
  tip: string;
}

/**
 * Two independent readings: what past evidence shows, and how the attempt
 * just now went. The practice step is the earliest missing one, otherwise the
 * earliest partial one, because each step depends on the one before it.
 */
export function evaluate(evidence: string[], scores: Score[]): Result {
  const level = Math.max(
    0,
    ...EVIDENCE.filter((e) => evidence.includes(e.id)).map((e) => e.level),
  );
  const firstMissing = scores.indexOf(0);
  const gap = firstMissing >= 0 ? firstMissing : scores.indexOf(1);
  const focus = gap >= 0 ? gap : null;
  const hasEvidence = level >= 2;

  if (focus === null) {
    return {
      level,
      focus,
      tip: HARDER_TIP,
      ...(hasEvidence
        ? {
            title: "你有證據，也寫得出來",
            text: "接下來可以換一個更難的情況，或隔一週再試，看看它還在不在。",
          }
        : {
            title: "你會的，可能比你手上的證據多",
            text: "剛剛這一題是一個好線索。下一步是真的做一次，讓自己看到。",
          }),
    };
  }

  const label = STEPS[focus].label;
  return {
    level,
    focus,
    tip: STEPS[focus].tip,
    ...(hasEvidence
      ? {
          title: `你有過經驗，但這次在「${label}」還有缺口`,
          text: "會用在一個情況，不一定就會用在另一個。先把這一步練起來。",
        }
      : {
          title: "你學過了，但還沒有證據說你用得出來",
          text: `這不代表你學得不好，只是「${label}」這一步還需要練習。`,
        }),
  };
}

/** The question they answered, to try again in a week. */
export function retryText(topic: string, situation: string): string {
  return [
    `再試一次：${topic}`,
    "",
    "先不要看筆記。",
    `情況：${situation}`,
    "這次換一個跟上次不一樣的細節。",
    "",
    ...STEPS.map((s, i) => `${i + 1}. ${s.question}`),
    "",
    "寫完再打開筆記對照。",
  ].join("\n");
}

/** A message a trainer can send to their own learners. */
export function trainerText(topic: string): string {
  return [
    `還記得我們一起學的「${topic}」嗎？花 3 分鐘試一題，先不要看筆記。`,
    "",
    "情況：【放一個學員在工作上會遇到的真實情況】",
    "",
    ...STEPS.map((s, i) => `${i + 1}. ${s.question}`),
  ].join("\n");
}

export const WAITLIST_COPY: Record<Audience, { title: string; text: string }> = {
  learner: {
    title: "想有人陪你把它用出來嗎？",
    text: "我正在規劃一個付費的小組試行，讓大家帶著自己想用出來的事一起練習。",
  },
  trainer: {
    title: "想把這種檢核放進你的課程嗎？",
    text: "我正在規劃一個給講師和 L&D 的付費小組試行，一起把這種檢核放進自己的課程。",
  },
};

export const NOTE_MAX = 500;
