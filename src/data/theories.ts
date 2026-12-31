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
        "把學習成效的證據分成八個層級，越往上越能證明學習真的遷移到工作上。出席、參與活動、學員滿意度被明確標為不足以證明學習；知識、決策能力、任務能力被拆開，最上面才是工作中的實際應用與其影響。",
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
    devOnly: true,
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
      "zh-TW": "Peter Gollwitzer，1999 年",
      en: "Peter Gollwitzer, 1999",
    },
    area: { "zh-TW": "行為改變", en: "Behavior change" },
    idea: {
      "zh-TW":
        "把模糊的目標改寫成「如果（情境），我就（行動）」的具體計畫。情境線索會自動提醒你去做，不必每次都靠意志力決定。整合性研究顯示它對目標達成有中等到偏高的效果。",
      en: "Turn a vague goal into an if-then plan: if (situation), then I will (action). The situation itself becomes the cue, so you do not need willpower to decide each time. Meta-analytic work finds a medium-to-large effect on goal attainment.",
    },
    inPractice: {
      "zh-TW":
        "工作坊結尾不要只問「你打算做什麼」，而是請學員寫下「下週哪個會議、哪個時刻，我會做哪一個動作」。",
      en: "Do not end a workshop with \"what will you do?\" Ask each person to write down which meeting next week, at which moment, they will do which specific action.",
    },
    caveat: {
      "zh-TW": "對本來就想做、只是容易忘的事最有效；對根本不想做的事幫助有限。",
      en: "It works best for things people already want to do but tend to forget. It does little for things they do not want to do at all.",
    },
  },
  {
    id: "woop",
    devOnly: true,
    name: { "zh-TW": "心理對照與 WOOP", en: "Mental Contrasting and WOOP" },
    source: {
      "zh-TW": "Gabriele Oettingen，1990 年代末起；WOOP 是其實務版本",
      en: "Gabriele Oettingen, from the late 1990s; WOOP is the practical version",
    },
    area: { "zh-TW": "行為改變", en: "Behavior change" },
    idea: {
      "zh-TW":
        "只沉浸在願望實現的畫面裡，反而會讓身體提早放鬆、降低行動的力氣。心理對照是先想像理想的結果，再誠實面對自己內在最可能擋路的障礙。WOOP 把它整理成四步：願望（Wish）、結果（Outcome）、障礙（Obstacle）、計畫（Plan）。",
      en: "Dwelling only on the dream coming true can let the body relax early and drain the energy to act. Mental contrasting pairs the desired outcome with an honest look at what inside you is most likely to get in the way. WOOP turns it into four steps: Wish, Outcome, Obstacle, Plan.",
    },
    inPractice: {
      "zh-TW":
        "工作坊裡帶學員走完四步：把願望縮小到能行動，想一分鐘結果，具體說出自己的障礙，最後寫下一句「如果障礙出現，我就……」。最後一步就是執行意圖。",
      en: "Walk participants through the four steps: shrink the wish until it is actionable, picture the outcome for a minute, name their own obstacle specifically, then write one \"if the obstacle shows up, then I will...\" sentence. That last step is an implementation intention.",
    },
    caveat: {
      "zh-TW": "障礙要是自己內在的習慣、恐懼或藉口，而不是別人或環境；對目標本身沒有把握的人，先釐清目標值不值得追，再做對照。",
      en: "The obstacle should be something inside you, such as a habit, fear or excuse, not other people or circumstances. If someone is unsure the goal is worth pursuing, settle that before contrasting.",
    },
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
        "任何行為都需要三個條件同時成立：能力（Capability）、機會（Opportunity）、動機（Motivation）。缺哪一個，介入的方向就不同。",
      en: "Any behavior needs three things at once: Capability, Opportunity and Motivation. Which one is missing decides what kind of intervention will help.",
    },
    inPractice: {
      "zh-TW":
        "遇到「員工沒有照做」時先診斷：是不會（能力）、沒條件做（機會，例如流程或工具造成阻礙），還是不想做（動機）？只有第一種需要上課。",
      en: "When people are not doing the thing, diagnose first. Is it \"cannot\" (capability), \"no room to\" (opportunity, such as a process or tool in the way) or \"will not\" (motivation)? Only the first one calls for training.",
    },
    caveat: {
      "zh-TW": "三個條件會互相影響，診斷結果是起點，不是定論。",
      en: "The three conditions influence one another, so a diagnosis is a starting hypothesis, not a verdict.",
    },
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
        "沒有複習的內容會隨時間快速流失。把同樣的練習拉開時間間隔，比一次集中做完，更能長期記住。",
      en: "Material that is not reviewed fades quickly. Spreading the same practice over time produces better long-term retention than doing it all at once.",
    },
    inPractice: {
      "zh-TW":
        "把一整天的課拆成多次接觸：課後幾天、幾週的小練習、提問或情境回顧，而不是把所有內容塞進一場。",
      en: "Break a one-day course into several touchpoints: short practice, questions or scenario reviews days and weeks afterwards, instead of packing everything into one session.",
    },
    caveat: {
      "zh-TW": "曲線的確切形狀因內容與個人而異，別把任何一組數字當成通則。",
      en: "The exact shape of the curve varies by material and person. Do not treat any single set of numbers as a rule.",
    },
  },
  {
    id: "cognitive-load",
    devOnly: true,
    name: { "zh-TW": "認知負荷理論", en: "Cognitive Load Theory" },
    source: { "zh-TW": "John Sweller，1988 年", en: "John Sweller, 1988" },
    area: { "zh-TW": "學習設計", en: "Learning design" },
    idea: {
      "zh-TW":
        "工作記憶容量有限。負荷分成內在負荷（內容本身的難度）、外在負荷（呈現方式造成的多餘負擔）與有助於學習的負荷。好的設計降低外在負荷，把心力留給真正要學的東西。",
      en: "Working memory is limited. Load comes as intrinsic (the difficulty of the content itself), extraneous (extra effort caused by how it is presented) and germane (effort that goes into learning). Good design cuts extraneous load so effort goes to what matters.",
    },
    inPractice: {
      "zh-TW":
        "一張投影片只講一件事、先給範例再要求獨立完成、新手與熟手用不同的鷹架。刪掉不幫助理解的裝飾與資訊。",
      en: "One idea per slide, worked examples before independent tasks, and different scaffolding for novices and experienced learners. Cut decoration and information that does not help understanding.",
    },
    caveat: {
      "zh-TW": "對新手有效的鷹架，對熟手可能反而造成干擾（專業知識反轉效應）。",
      en: "Scaffolding that helps novices can get in the way of experienced learners (the expertise reversal effect).",
    },
  },
  {
    id: "self-efficacy",
    devOnly: true,
    name: { "zh-TW": "自我效能", en: "Self-Efficacy" },
    source: { "zh-TW": "Albert Bandura，1977 年", en: "Albert Bandura, 1977" },
    area: { "zh-TW": "動機", en: "Motivation" },
    idea: {
      "zh-TW":
        "一個人相信「我做得到這件事」的程度，會影響他是否嘗試、堅持多久。信心主要來自四種來源：親身成功的經驗、看到相似的人成功、他人可信的鼓勵，以及身心狀態。",
      en: "How strongly someone believes they can do a task affects whether they try and how long they persist. Confidence comes mainly from four sources: personal success, watching similar people succeed, credible encouragement, and physical and emotional state.",
    },
    inPractice: {
      "zh-TW":
        "讓學員先在低風險的情境完成一次真實的小成功，再逐步加難度。同儕示範比講師示範更有說服力。",
      en: "Let learners earn a real small win in a low-risk setting, then raise the difficulty step by step. A peer demonstrating is often more convincing than the facilitator demonstrating.",
    },
    caveat: {
      "zh-TW": "空泛的打氣效果有限，信心要建立在真實的成功經驗上。",
      en: "Generic cheerleading does little. Confidence has to rest on real experiences of success.",
    },
  },
  {
    id: "growth-mindset",
    devOnly: true,
    name: { "zh-TW": "成長心態", en: "Growth Mindset" },
    source: {
      "zh-TW": "Carol Dweck；理論架構見 Dweck 與 Leggett，1988 年",
      en: "Carol Dweck; core theory set out in Dweck and Leggett, 1988",
    },
    area: { "zh-TW": "動機", en: "Motivation" },
    idea: {
      "zh-TW":
        "相信能力可以培養的人，比較願意接受挑戰，也比較會把失敗當成調整的線索；相信能力固定的人，容易把失敗看成自己不行的證明。這份信念也受環境影響：當同儕同樣重視挑戰時，效果更明顯。",
      en: "People who believe ability can be developed are more willing to take on challenges and to treat failure as information. People who see ability as fixed tend to read failure as proof that they are not good enough. The setting matters too: the effect is clearer when peers also value challenge.",
    },
    inPractice: {
      "zh-TW":
        "與其只告訴大家「要有成長心態」，不如調整團體的常態：帶領者先分享自己還在學的事，讓嘗試與修改被看見，回饋時談策略和下一步，而不是談天分。",
      en: "Instead of telling people to have a growth mindset, change what is normal in the group. Share something you are still learning, make attempts and revisions visible, and give feedback on strategy and next steps rather than talent.",
    },
    caveat: {
      "zh-TW":
        "介入的效果常被誇大。2023 年一篇涵蓋 63 項研究的統合分析發現，它對學業成績的整體效果很小，校正發表偏誤後不顯著；Dweck 等人則認為效果取決於對象與情境。別用它把環境的問題歸咎於個人心態。",
      en: "The effect of interventions is often oversold. A 2023 meta-analysis of 63 studies found a very small overall effect on academic achievement, not significant after correcting for publication bias. Dweck and colleagues argue that it depends on the people and the context. Do not use it to blame individuals for problems in their environment.",
    },
  },
  {
    id: "self-affirmation",
    devOnly: true,
    name: { "zh-TW": "自我肯定理論", en: "Self-Affirmation Theory" },
    source: { "zh-TW": "Claude Steele，1988 年", en: "Claude Steele, 1988" },
    area: { "zh-TW": "動機", en: "Motivation" },
    idea: {
      "zh-TW":
        "人需要覺得自己整體上是有價值、有能力的。當某一方面受到威脅，例如收到批評時，先回到自己重視的其他價值，可以穩住自我價值感，也就比較不需要防衛。",
      en: "People need to see themselves as worthy and capable overall. When one part of that is threatened, for example by criticism, reconnecting with other values they care about can steady their sense of worth, so they have less need to get defensive.",
    },
    inPractice: {
      "zh-TW":
        "在給予困難的回饋或高壓的練習之前，留幾分鐘讓大家寫下一個自己重視的價值，以及它為什麼重要。順序很關鍵：在威脅出現之前做，比事後補救更有效。",
      en: "Before difficult feedback or a high-pressure exercise, give people a few minutes to write about a value that matters to them and why. Order matters: it works better before the threat than as a repair afterwards.",
    },
    caveat: {
      "zh-TW":
        "它不是對著鏡子喊「我很棒」，重點是寫下真正重視的價值。效果也不穩定，在學校進行的大規模重複研究曾經沒有發現效果，別把它當成保證有效的技巧。",
      en: "This is not telling yourself \"I am great\" in the mirror; the point is to write about values you truly hold. Results are also uneven: a large replication in schools found no effect, so do not treat it as a guaranteed technique.",
    },
  },
  {
    id: "cognitive-offloading",
    devOnly: true,
    name: { "zh-TW": "認知卸載", en: "Cognitive Offloading" },
    source: {
      "zh-TW": "Evan Risko 與 Sam Gilbert 的回顧，2016 年",
      en: "Review by Evan Risko and Sam Gilbert, 2016",
    },
    area: { "zh-TW": "學習設計", en: "Learning design" },
    idea: {
      "zh-TW":
        "把一部分思考交給外部工具，例如寫筆記、設提醒或使用 AI，可以減輕腦中的負擔。代價是當下做得更快，事後卻可能記得更少。Yuxia Cao 在 2026 年提出的「認知委派邊界」進一步區分：把步驟交給 AI 可以是健康的，但把「證據夠不夠」和「什麼時候停止思考」的判斷也交出去，就會傷害學習。",
      en: "Handing part of your thinking to something outside your head, such as notes, reminders or AI, lightens the mental load. The trade-off is that you may work faster now but remember less later. Yuxia Cao's Epistemic Delegation Boundary (2026) adds a distinction: letting AI hold the steps can be healthy, but also handing over whether the evidence is enough and when to stop thinking gets in the way of learning.",
    },
    inPractice: {
      "zh-TW":
        "先決定哪些能力必須留在人身上，其餘的才交給工具。使用 AI 之前，先請大家用三行寫下要做的決定、限制條件，以及什麼算是糟糕的答案；用完之後，再請每個人說明自己做的一個判斷和理由。",
      en: "Decide which skills people need to keep, and offload the rest. Before they open an AI tool, ask for three lines on the decision to be made, the constraints and what a bad answer would look like. Afterwards, have each person explain one judgment they made and why.",
    },
    caveat: {
      "zh-TW":
        "卸載本身不是壞事，如果目標是把事情做完，而不是學會，它往往很合理。認知委派邊界則是單一論文提出的新概念，還需要更多研究檢驗。",
      en: "Offloading is not bad in itself. When the goal is to get something done rather than to learn it, it often makes sense. The Epistemic Delegation Boundary is a new idea from a single paper and still needs testing.",
    },
  },
];

/** What the pages render: dev-only entries are dropped on the production site. */
export const theories: Theory[] = allTheories.filter(
  (t) => !t.hidden && (!t.devOnly || RESOURCES_PUBLIC),
);
