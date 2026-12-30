/**
 * Problem finder on /resources/theories/ and /en/resources/theories/.
 *
 * Every problem and `why` speaks to the person designing the learning, never to
 * the learner. Each problem is phrased the way that person would say it, and
 * points to the theories that help, most useful first. `why` is one sentence
 * on what that theory contributes to this particular problem; the full
 * explanation stays in theories.ts.
 *
 * Theories that are hidden (or dev-only on production) drop out here too, and
 * a problem with no visible theory left is not shown.
 */

import { theories, type Theory } from "./theories";

interface Text {
  "zh-TW": string;
  en: string;
}

interface Match {
  /** A theory `id` from theories.ts. */
  id: string;
  why: Text;
}

interface Problem {
  /** Used in the shareable link: ?problem=not-applied */
  id: string;
  label: Text;
  matches: Match[];
}

const allProblems: Problem[] = [
  {
    id: "is-a-course-right",
    label: {
      "zh-TW": "被要求開課，但不確定上課能不能解決問題",
      en: "I was asked to run a course, but I'm not sure a course is the answer",
    },
    matches: [
      {
        id: "com-b",
        why: {
          "zh-TW": "先分辨是不會、沒條件做，還是不想做，只有「不會」需要上課",
          en: "Sort out whether people cannot, have no room to, or will not. Only \"cannot\" calls for a course.",
        },
      },
      {
        id: "kirkpatrick",
        why: {
          "zh-TW": "從想看到的結果倒推，和主管談清楚要改變的是哪個行為",
          en: "Work back from the result you want, so you and the manager agree on which behavior has to change.",
        },
      },
    ],
  },
  {
    id: "not-applied",
    label: {
      "zh-TW": "課上完了，大家回到工作卻無法應用",
      en: "People finish my course but don't use it at work",
    },
    matches: [
      {
        id: "transfer-of-learning",
        why: {
          "zh-TW": "檢查課堂以外的條件：主管支持，以及實際使用的機會",
          en: "Check what sits outside the course: manager support and real chances to apply it.",
        },
      },
      {
        id: "com-b",
        why: {
          "zh-TW": "找出阻礙來自能力、機會還是動機，再決定怎麼介入",
          en: "Find out whether capability, opportunity or motivation is the block before choosing what to do.",
        },
      },
      {
        id: "implementation-intentions",
        why: {
          "zh-TW": "課程結束前，讓每個人寫下在哪個情境做哪個動作",
          en: "Before the session ends, have each person write down which situation will trigger which action.",
        },
      },
    ],
  },
  {
    id: "forgetting",
    label: {
      "zh-TW": "教過的內容，大家很快就忘了",
      en: "People soon forget what I taught",
    },
    matches: [
      {
        id: "spacing",
        why: {
          "zh-TW": "把練習分散到課後幾天和幾週，比一次上完更記得住",
          en: "Spread practice over the days and weeks after the course instead of doing it all at once.",
        },
      },
    ],
  },
  {
    id: "overload",
    label: {
      "zh-TW": "要教的內容太多，怕大家吸收不了",
      en: "I have too much content for people to take in",
    },
    matches: [
      {
        id: "cognitive-load",
        why: {
          "zh-TW": "刪掉不幫助理解的資訊，把心力留給真正要學的東西",
          en: "Cut what does not help understanding, so effort goes to what matters.",
        },
      },
      {
        id: "spacing",
        why: {
          "zh-TW": "把一整天的課拆成多次接觸，不必全部塞進一場",
          en: "Break a full day into several touchpoints instead of packing it into one session.",
        },
      },
    ],
  },
  {
    id: "low-engagement",
    label: {
      "zh-TW": "大家提不起勁，不太想參與",
      en: "People are not motivated to take part",
    },
    matches: [
      {
        id: "self-determination",
        why: {
          "zh-TW": "看看課程有沒有提供選擇、成就感，以及和他人的連結",
          en: "Check whether the course gives people choice, a sense of competence and connection with others.",
        },
      },
      {
        id: "com-b",
        why: {
          "zh-TW": "看起來像沒動機，有時其實是沒時間或沒條件，先診斷再處理",
          en: "What looks like low motivation is sometimes a lack of time or opportunity. Diagnose first.",
        },
      },
      {
        id: "self-efficacy",
        why: {
          "zh-TW": "不想參與，也可能是覺得自己做不到，先安排一次小成功",
          en: "People may hold back because they doubt they can do it. Start with a small win.",
        },
      },
    ],
  },
  {
    id: "low-confidence",
    label: {
      "zh-TW": "大家覺得自己做不到，不敢嘗試",
      en: "People don't believe they can do it",
    },
    matches: [
      {
        id: "self-efficacy",
        why: {
          "zh-TW": "用低風險的練習和同儕示範，累積真實的成功經驗",
          en: "Use low-risk practice and peer demonstrations to build real experiences of success.",
        },
      },
      {
        id: "cognitive-load",
        why: {
          "zh-TW": "先給範例，再要求獨立完成，減少新手一開始遇到的阻礙",
          en: "Show worked examples before independent tasks, so novices do not get stuck at the start.",
        },
      },
    ],
  },
  {
    id: "not-starting",
    label: {
      "zh-TW": "大家有心想改變，卻一直沒有行動",
      en: "People want to change but never get started",
    },
    matches: [
      {
        id: "implementation-intentions",
        why: {
          "zh-TW": "請大家把目標改寫成「如果遇到某個情境，我就做某件事」",
          en: "Have people turn their goal into an if-then plan tied to a specific situation.",
        },
      },
      {
        id: "woop",
        why: {
          "zh-TW": "帶大家找出自己心裡最可能擋路的障礙，再準備對策",
          en: "Help people name the inner obstacle most likely to get in their way, then plan for it.",
        },
      },
    ],
  },
  {
    id: "prove-impact",
    label: {
      "zh-TW": "除了滿意度，說不清楚學習有沒有成效",
      en: "Beyond satisfaction scores, I can't show whether people learned",
    },
    matches: [
      {
        id: "kirkpatrick",
        why: {
          "zh-TW": "先定義想看到的結果和關鍵行為，再決定要量什麼",
          en: "Define the result and the critical behaviors first, then decide what to measure.",
        },
      },
      {
        id: "ltem",
        why: {
          "zh-TW": "看清手上的數據能證明到哪一層，下一步該補什麼證據",
          en: "See what your current data can prove, and which evidence to collect next.",
        },
      },
    ],
  },
];

const visible = new Map(theories.map((t) => [t.id, t]));

export interface ProblemView {
  id: string;
  label: Text;
  matches: { theory: Theory; why: Text }[];
}

export const problems: ProblemView[] = allProblems
  .map((p) => ({
    ...p,
    matches: p.matches.flatMap(({ id, why }) => {
      const theory = visible.get(id);
      return theory ? [{ theory, why }] : [];
    }),
  }))
  .filter((p) => p.matches.length > 0);
