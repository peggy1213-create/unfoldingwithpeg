/**
 * Theories shown at /resources/theories/ and /en/resources/theories/.
 *
 * One object per theory, both languages side by side so the two pages cannot
 * drift apart. `id` is the anchor (#kirkpatrick). Keep each field to a few
 * sentences; this is a quick reference, not an essay.
 */

import { RESOURCES_PUBLIC } from "../utils/flags";

export type Lang = "zh-TW" | "en";

interface Text {
  "zh-TW": string;
  en: string;
}

export interface Theory {
  id: string;
  /** Hidden from production; shown in `astro dev` and the dev-site build. */
  devOnly?: boolean;
  name: Text;
  /** Who proposed it, and when. */
  source: Text;
  /**
   * Which part of the work it speaks to. Keep to this small set so tags group
   * entries: Evaluation, Learning design, Motivation, Behavior change.
   */
  area: Text;
  /** The idea in two or three sentences. */
  idea: Text;
  /** What to do differently when designing a program. */
  inPractice: Text;
  /** Where it is oversold or easy to misuse. */
  caveat: Text;
  /**
   * Slugs of related posts, best match first (the filename without folder or
   * language: "growth-is-a-group-property"). Drafts and posts scheduled for
   * later are skipped until they are live.
   */
  relatedPosts?: string[];
  /** Kept in this file but left off the site. */
  hidden?: boolean;
}

const allTheories: Theory[] = [
  {
    id: "kirkpatrick",
    name: { "zh-TW": "柯氏四層次評估模型", en: "Kirkpatrick Model" },
    source: {
      "zh-TW": "Donald Kirkpatrick，1959 年提出；2016 年修訂為 New World Kirkpatrick Model",
      en: "Donald Kirkpatrick, 1959; revised as the New World Kirkpatrick Model in 2016",
    },
    area: { "zh-TW": "成效評估", en: "Evaluation" },
    idea: {
      "zh-TW":
        "把培訓成效分成四層：反應（學員喜不喜歡）、學習（學會了什麼）、行為（回到工作是否真的用出來）、結果（對組織指標有沒有影響）。層次越往上，越接近組織真正在意的事。",
      en: "Training outcomes sit on four levels: reaction (did they like it), learning (what did they learn), behavior (do they use it back at work) and results (did an organizational metric move). The higher the level, the closer it is to what the organization actually cares about.",
    },
    inPractice: {
      "zh-TW":
        "從第四層倒推設計：先問「希望看到什麼結果」，再決定要觀察哪些關鍵行為，最後才設計課程內容。滿意度問卷只是起點。",
      en: "Design backwards from level four. Ask what result you want to see, decide which critical behaviors would produce it, and only then design the content. A satisfaction survey is just the starting point.",
    },
    caveat: {
      "zh-TW": "多數組織只量到第一、二層，因為那最容易收集；這不代表第三、四層不重要。",
      en: "Most organizations only measure levels one and two because they are the easiest to collect. That does not make levels three and four optional.",
    },
  },
  {
    id: "ltem",
    name: {
      "zh-TW": "學習遷移評估模型 LTEM",
      en: "LTEM (Learning-Transfer Evaluation Model)",
    },
    source: {
      "zh-TW": "Will Thalheimer，2018 年提出；2024 年更新至第 13 版",
      en: "Will Thalheimer, 2018; updated to Version 13 in 2024",
    },
    area: { "zh-TW": "成效評估", en: "Evaluation" },
    idea: {
      "zh-TW":
        "把培訓證據分成八個層級，越往上越能證明學習真的遷移到工作上。出席、參與活動、學員滿意度被明確標為不足以證明學習；知識、決策能力、任務能力被拆開，最上面才是工作中的實際應用與其影響。",
      en: "Eight tiers of evidence, stacked so the strongest proof of transfer sits at the top. Attendance, activity and learner satisfaction are labeled as inadequate on their own. Knowledge, decision-making and task competence are separated, and the top tiers cover real use on the job and its effects.",
    },
    inPractice: {
      "zh-TW":
        "在設計階段就決定要測第幾層。例如承諾在課後一週用情境決策題（第五層）或實作任務（第六層）檢視學員，課程就必須包含真實的練習與回饋，而不只是投影片。",
      en: "Decide up front which tier you will measure. If you commit to a scenario decision test (Tier 5) or a task check (Tier 6) a week after the course, the course has to include realistic practice and feedback, not just slides.",
    },
    caveat: {
      "zh-TW": "不需要每個課程都量完八層。它的價值在於看清手上的數據算哪一層的證據，而不是追求全部蒐集。",
      en: "You rarely need to measure all eight tiers for one program. Its value is in seeing what tier of evidence your data really is, not in collecting everything.",
    },
  },
  {
    id: "transfer-of-learning",
    hidden: true,
    name: { "zh-TW": "學習遷移模型", en: "Transfer of Learning Model" },
    source: {
      "zh-TW": "Baldwin 與 Ford，1988 年",
      en: "Baldwin and Ford, 1988",
    },
    area: { "zh-TW": "學習設計", en: "Learning design" },
    idea: {
      "zh-TW":
        "學到的東西能不能用在工作上，取決於三組因素：學員特質（動機、能力）、培訓設計（內容、練習、回饋），以及工作環境（主管支持、使用機會）。課程只佔其中一塊。",
      en: "Whether learning shows up in the job depends on three sets of factors: trainee characteristics (motivation, ability), training design (content, practice, feedback) and the work environment (manager support, chances to apply). The course is only one of the three.",
    },
    inPractice: {
      "zh-TW":
        "把課前與課後也納入設計：課前和主管對齊期待，課後安排應用任務與追蹤。課堂外的環節往往比課堂內更影響結果。",
      en: "Design the time before and after the session too: align expectations with managers beforehand, and plan application tasks and follow-up afterwards. What happens outside the room often matters more than what happens inside it.",
    },
    caveat: {
      "zh-TW": "它是整理影響因素的框架，不會告訴你哪個因素在你的組織裡最關鍵，還是需要實際診斷。",
      en: "It is a framework for listing influences, not a ranking. You still need to diagnose which factor is the real constraint in your organization.",
    },
  },
  {
    id: "self-determination",
    hidden: true,
    name: { "zh-TW": "自我決定論", en: "Self-Determination Theory" },
    source: {
      "zh-TW": "Edward Deci 與 Richard Ryan，1985 年起",
      en: "Edward Deci and Richard Ryan, from 1985",
    },
    area: { "zh-TW": "動機", en: "Motivation" },
    idea: {
      "zh-TW":
        "人在三種基本心理需求被滿足時，動機最持久：自主（我選擇這麼做）、勝任（我做得到）、連結（我和他人有關係）。被外在壓力推著走的行為，通常撐不久。",
      en: "Motivation lasts longest when three basic needs are met: autonomy (I chose this), competence (I can do this) and relatedness (I belong with others in this). Behavior driven only by outside pressure tends not to hold.",
    },
    inPractice: {
      "zh-TW":
        "在課程裡留出選擇（讓學員挑自己的練習情境）、設計能成功的階梯式任務，並安排同儕互相分享，而不是只由講師單向輸出。",
      en: "Build in choice (let learners pick their own practice scenario), use stepped tasks they can succeed at, and make room for peer exchange instead of one-way delivery from the facilitator.",
    },
    caveat: {
      "zh-TW": "「給選擇」不等於「什麼都隨便」。選項需要有結構，否則會變成負擔。",
      en: "Offering choice does not mean offering everything. Options need structure, or choice becomes a burden.",
    },
  },
  {
    id: "implementation-intentions",
    devOnly: true,
    name: { "zh-TW": "執行意圖", en: "Implementation Intentions" },
    source: {
      "zh-TW":
        "Peter Gollwitzer，1990 年代提出；代表性回顧論文發表於 1999 年",
      en: "Peter Gollwitzer, developed in the 1990s; key review paper 1999",
    },
    area: { "zh-TW": "行為改變", en: "Behavior change" },
    idea: {
      "zh-TW":
        "把模糊的目標改寫成「如果（情境），我就（行動）」的具體計畫。情境本身成為提醒，不必每次都臨場決定。2006 年一項涵蓋 94 個研究的統合分析發現，它對目標達成有中等到偏高的效果（d = 0.65）；後來涵蓋 642 項檢驗的分析，效果量則落在 0.27 到 0.66 之間。",
      en: "Turn a vague goal into an if-then plan: if (situation), then I will (action). The situation itself becomes the cue, so there is less to decide in the moment. A 2006 meta-analysis of 94 studies found a medium-to-large effect on goal attainment (d = 0.65); a later one covering 642 tests found effects from 0.27 to 0.66.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：結尾不要只問「你打算做什麼」，留十分鐘請每個人寫下一句「如果下週在哪個會議、哪個時刻，我就做哪一個動作」，再唸給夥伴聽，演練一次。教練對話：把這次談定的行動收斂成一句如果……就……，下次開場先問：那個情境出現了嗎？你做了什麼？",
      en: "Workshop: do not end with \"what will you do?\" Keep ten minutes for each person to write one sentence naming which meeting next week, at which moment, they will do which specific action, then say it to a partner as a rehearsal. Coaching: turn the agreed action into one if-then sentence, and open the next session by asking whether the situation came up and what they did.",
    },
    caveat: {
      "zh-TW":
        "當事人真心在乎這個目標、動機夠強時，效果比較好。如果他其實不想做，計畫寫得再具體也幫助有限，先談目標，再寫計畫。",
      en: "It works better when the person cares about the goal and is motivated to reach it. If they do not really want to do it, a precise plan will not help much. Talk about the goal first, then write the plan.",
    },
    relatedPosts: [
      "manifestation-needs-an-obstacle",
      "neuroscience-of-intentions",
      "workshop-and-coaching-follow-through",
    ],
  },
  {
    id: "woop",
    devOnly: true,
    name: { "zh-TW": "心理對照與 WOOP", en: "Mental Contrasting and WOOP" },
    source: {
      "zh-TW":
        "Gabriele Oettingen，2000 年前後，延續她 1990 年代初對正向幻想的研究；WOOP 是其實務版本",
      en: "Gabriele Oettingen, around 2000, building on her early-1990s research on positive fantasies; WOOP is the practical version",
    },
    area: { "zh-TW": "行為改變", en: "Behavior change" },
    idea: {
      "zh-TW":
        "只沉浸在願望實現的畫面裡，可能反而降低行動的力氣；Kappes 與 Oettingen 2011 年的實驗就觀察到這個現象。心理對照是先想像理想的結果，再誠實面對現實中擋路的障礙。WOOP 把它整理成四步：願望（Wish）、結果（Outcome）、障礙（Obstacle）、計畫（Plan）。",
      en: "Dwelling only on the dream coming true can drain the energy to act, as Kappes and Oettingen found in a set of 2011 experiments. Mental contrasting pairs the desired outcome with an honest look at the obstacle standing in the way. WOOP turns it into four steps: Wish, Outcome, Obstacle, Plan.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：帶學員安靜地各自走完四步，把願望縮小到自己做得到，想一分鐘結果，具體說出自己的障礙，最後寫下一句「如果障礙出現，我就……」。最後一步就是執行意圖。教練對話：先分辨卡關是不是真的來自環境；如果是，就處理環境。如果不是，問一句「你自己心裡，是什麼擋住了你？」，再一起寫下那句計畫。",
      en: "Workshop: have participants work through the four steps quietly and on their own. Shrink the wish to something they can do themselves, picture the outcome for a minute, name their own obstacle specifically, then write one \"if the obstacle shows up, then I will...\" sentence. That last step is an implementation intention. Coaching: first check whether the block really comes from circumstances, and if so work on those. If not, ask \"what is it in you that stands in the way?\" and write the plan together.",
    },
    caveat: {
      "zh-TW":
        "WOOP 練習要找的是自己內在的障礙，例如習慣、恐懼或藉口。如果當事人覺得成功機會很低，心理對照往往會讓他放下這個目標；這可能是好事，但別拿它來替沒把握的目標打氣。2021 年的統合分析發現效果屬於小到中等，由人當面帶領的效果比只給書面材料大。",
      en: "WOOP looks for an obstacle inside you, such as a habit, fear or excuse. When someone thinks success is unlikely, contrasting tends to make them let the goal go. That can be useful, but it means WOOP is not a pep talk for a goal people doubt. A 2021 meta-analysis found a small-to-medium effect, larger when a person guided the exercise than when people worked from a document.",
    },
    relatedPosts: [
      "manifestation-needs-an-obstacle",
      "neuroscience-of-intentions",
    ],
  },
  {
    id: "com-b",
    devOnly: true,
    name: { "zh-TW": "COM-B 與行為改變之輪", en: "COM-B and the Behaviour Change Wheel" },
    source: {
      "zh-TW": "Susan Michie、Maartje van Stralen 與 Robert West，2011 年",
      en: "Susan Michie, Maartje van Stralen and Robert West, 2011",
    },
    area: { "zh-TW": "行為改變", en: "Behavior change" },
    idea: {
      "zh-TW":
        "行為來自三個條件的互動：能力（Capability，身心上做得到）、機會（Opportunity，環境與他人是否允許或促成）、動機（Motivation，包含習慣與情緒，不只是理性決定）。行為改變之輪以此為核心，把診斷結果對應到九類介入方式與七類政策。",
      en: "Behavior comes from three interacting conditions: Capability (being physically and mentally able), Opportunity (what the environment and other people make possible) and Motivation (including habit and emotion, not only conscious decisions). The Behaviour Change Wheel puts these at its center and links the diagnosis to nine types of intervention and seven types of policy.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：接案時先診斷「員工沒有照做」是不會（能力）、沒條件做（機會，例如流程或工具卡住），還是不想做（動機）。訓練主要補的是能力；說明與教育也能影響動機；機會不足就要改流程、工具或團隊常規，再多課也補不起來。教練對話：把同樣三個問題拿來問當事人，再決定下一步要練習、調整環境，還是談意願。",
      en: "Workshop: when a client says people are not doing the thing, diagnose before you design. Is it \"cannot\" (capability), \"no room to\" (opportunity, such as a process or tool in the way) or \"will not\" (motivation)? Training mainly builds capability, and education can also shift motivation. A lack of opportunity calls for changing the process, tools or team norms, which no course can replace. Coaching: ask the person the same three questions, then decide whether the next step is practice, a change in their environment or a conversation about what they want.",
    },
    caveat: {
      "zh-TW":
        "三個條件會互相影響，行為本身也會反過來改變它們，所以診斷是起點，不是定論。原作者也說明，這套分類帶有判斷成分，不保證是最理想的分法。",
      en: "The three conditions influence one another, and behavior changes them in turn, so a diagnosis is a starting hypothesis, not a verdict. The authors also say their categories involved judgment and may not be the optimal set.",
    },
    relatedPosts: [
      "workshop-and-coaching-follow-through",
      "growth-is-a-group-property",
    ],
  },
  {
    id: "spacing",
    devOnly: true,
    name: { "zh-TW": "遺忘曲線與間隔效應", en: "Forgetting Curve and the Spacing Effect" },
    source: {
      "zh-TW": "Hermann Ebbinghaus，1885 年；Cepeda 等人的回顧研究，2006 年",
      en: "Hermann Ebbinghaus, 1885; review by Cepeda and colleagues, 2006",
    },
    area: { "zh-TW": "學習設計", en: "Learning design" },
    idea: {
      "zh-TW":
        "沒有複習的內容會流失，而且一開始掉得最快。把同樣的練習拉開時間間隔，比一次集中做完，更能長期記住。Cepeda 等人整理了 317 個實驗，發現想記得越久，最適合的間隔也越長。",
      en: "Material that is not reviewed fades, fastest at the start. Spreading the same practice over time produces better long-term retention than doing it all at once. Reviewing 317 experiments, Cepeda and colleagues found that the longer you want to remember something, the longer the best gap between practice sessions.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：把一整天的課拆成多次接觸，課後幾天、幾週各安排一次小練習、提問或情境回顧，並請學員先憑記憶回想，再看資料。教練對話：每次開場先請對方不看筆記，說出上次最重要的一個收穫；要長期維持的技能，練習的間隔可以拉長到以週計，不必天天練。",
      en: "Workshop: break a one-day course into several touchpoints, with a short practice, question or scenario review some days and again some weeks afterwards. Ask people to recall first and check the material second. Coaching: open each session by asking the person to name, without notes, the most important thing from last time. For a skill they need to keep long term, space practice weeks apart, not days.",
    },
    caveat: {
      "zh-TW":
        "Ebbinghaus 只測了自己，用的是無意義音節；Cepeda 等人的回顧以語文記憶作業為主。把結論用到職場技能是合理的推論，但曲線的形狀和最佳間隔會因內容與個人而異，別把任何一組數字當成通則。",
      en: "Ebbinghaus tested only himself, on nonsense syllables, and the Cepeda review covers verbal recall tasks. Applying this to workplace skills is a reasonable inference, but the shape of the curve and the best gap vary by material and person. Do not treat any single set of numbers as a rule.",
    },
    relatedPosts: [
      "from-smiles-to-transfer",
      "workshop-and-coaching-follow-through",
    ],
  },
  {
    id: "cognitive-load",
    devOnly: true,
    name: { "zh-TW": "認知負荷理論", en: "Cognitive Load Theory" },
    source: {
      "zh-TW":
        "John Sweller，1988 年；三種負荷的分類由 Sweller、van Merriënboer 與 Paas 於 1998 年提出",
      en: "John Sweller, 1988; the three types of load come from Sweller, van Merriënboer and Paas, 1998",
    },
    area: { "zh-TW": "學習設計", en: "Learning design" },
    idea: {
      "zh-TW":
        "工作記憶容量有限。負荷分成內在負荷（內容本身的難度）與外在負荷（呈現方式造成的多餘負擔）。1998 年的版本還有第三種「增生負荷」，近年 Sweller 等人改把它看成投入在內容本身的心力，不再算獨立的一種。好的設計降低外在負荷，把心力留給真正要學的東西。",
      en: "Working memory is limited. Load can be intrinsic (the difficulty of the content itself) or extraneous (extra effort caused by how it is presented). The 1998 version added a third type, germane load; Sweller and colleagues now treat it as the effort that goes into the content itself, not a separate load. Good design cuts extraneous load so effort goes to what matters.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：一張投影片只講一件事，活動說明寫在看得到的地方，先給完整範例再要求獨立完成，並為新手與熟手準備不同的鷹架。教練對話：一次只處理一個主題，把選項和決定寫下來讓雙方都看得到，對方就不用一邊記一邊想。",
      en: "Workshop: keep one idea per slide, leave activity instructions where people can see them, show a worked example before asking for independent work, and prepare different scaffolding for novices and experienced learners. Coaching: work on one topic at a time and write options and decisions where you can both see them, so the person is not holding everything in their head while thinking.",
    },
    caveat: {
      "zh-TW": "對新手有效的鷹架，對熟手可能反而造成干擾（專業知識反轉效應）。",
      en: "Scaffolding that helps novices can get in the way of experienced learners (the expertise reversal effect).",
    },
    relatedPosts: ["workshop-and-coaching-follow-through"],
  },
  {
    id: "self-efficacy",
    devOnly: true,
    name: { "zh-TW": "自我效能", en: "Self-Efficacy" },
    source: { "zh-TW": "Albert Bandura，1977 年", en: "Albert Bandura, 1977" },
    area: { "zh-TW": "動機", en: "Motivation" },
    idea: {
      "zh-TW":
        "一個人相信「我做得到這件事」的程度，會影響他是否嘗試、堅持多久。信心主要來自四種來源：親身成功的經驗、看到相似的人成功、他人可信的鼓勵，以及身心狀態。Bandura 認為其中親身成功的影響特別大。",
      en: "How strongly someone believes they can do a task affects whether they try and how long they persist. Confidence comes mainly from four sources: personal success, watching similar people succeed, credible encouragement, and physical and emotional state. Bandura saw personal success as especially influential.",
    },
    inPractice: {
      "zh-TW":
        "工作坊：讓學員先在低風險的情境完成一次真實的小成功，再逐步加難度；示範時找和學員背景相近的同儕，不要只由講師示範。教練對話：請對方回想一次做成類似事情的經驗，拆解當時做對了什麼，再一起訂一個下週就能完成的小步驟。",
      en: "Workshop: let learners earn a real small win in a low-risk setting, then raise the difficulty step by step. For demonstrations, use peers with a similar background, not only the facilitator. Coaching: ask the person to recall a time they managed something similar, unpack what they did well, then agree on one small step they can finish next week.",
    },
    caveat: {
      "zh-TW":
        "Bandura 指出，光靠口頭說服建立的信心比較弱，信心要建立在真實的成功經驗上。同儕示範優於老師示範的經典實驗，對象是學數學的兒童，用在成人培訓時算是推論。",
      en: "Bandura noted that confidence built only on being told you can do it tends to be weaker, so it has to rest on real experiences of success. The classic experiment in which peer models beat a teacher model was done with children learning math, so applying it to adult training is an inference.",
    },
    relatedPosts: [
      "ambition-with-ai-is-a-learning-problem",
      "ai-coaching-graded-on-the-wrong-test",
      "manifestation-needs-an-obstacle",
    ],
  },
];

/** What the pages render: dev-only entries are dropped on the production site. */
export const theories: Theory[] = allTheories.filter(
  (t) => !t.hidden && (!t.devOnly || RESOURCES_PUBLIC),
);
