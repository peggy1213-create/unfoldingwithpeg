import type { Lang } from "../../utils/i18n";
import type { Answer } from "./queries";

/** Everything people read in the map emails and on the page their links open. */
const STRINGS = {
  "zh-TW": {
    mapSubject: "你的學習展開圖",
    mapHeading: "這是你的學習展開圖",
    mapIntro: "你剛剛請我把它寄給你，之後想回來看，打開這封信就可以。",
    topicLabel: "你想著的這件事",
    stepLabel: "你這週的小行動",
    imageAlt: "你的學習展開圖",
    reminderNote: "5 天後，我會再寄一封信，看看這個小行動進行得怎麼樣。",
    reminderCancel: "取消提醒",
    newsletterNote: "你也勾選了電子報。點下面的連結就完成訂閱，沒點就不會訂閱。",
    newsletterConfirm: "確認訂閱電子報",
    reply: "想聊聊的話，直接回覆這封信就好。",

    reminderSubject: "那個小行動，進行得怎麼樣？",
    reminderHeading: "那個小行動，進行得怎麼樣？",
    reminderIntro: "5 天前，你寫下了這個小行動：",
    reminderAsk: "選一個最接近的，哪個答案都可以：",
    reminderLast: "提醒只有這一封，之後不會再寄。",

    why: "你收到這封信，是因為有人在 app.studiounfolding.cc 填了這個 email。",
    stop: "不是你，或不想再收到？",
    privacy: "隱私說明",

    manageHeading: "展開圖信件",
    cancelBody: "提醒信還沒寄出。不想收到的話，在這裡取消。",
    cancelButton: "取消 5 天後的提醒",
    canceled: "提醒已經取消，不會再寄給你。",
    blockBody: "也可以讓這個 email 以後都不再收到展開圖的信。已經訂閱的電子報不受影響。",
    blockButton: "不要再寄到這個 email",
    blocked: "好的，以後不會再寄展開圖的信到這個 email。",
    invalidHeading: "這個連結已經失效",
    invalidBody: "連結在 30 天後會失效。需要幫忙的話，寫信到 hello@studiounfolding.cc。",
    answerHeading: "進行得怎麼樣？",
    answerError: "沒有存到你的回答，請再選一次。",
    backToApp: "回到學習展開圖",
  },
  en: {
    mapSubject: "Your Learning Journey Map",
    mapHeading: "Here's your Learning Journey Map",
    mapIntro: "You asked me to send it to you. Open this email whenever you want to come back to it.",
    topicLabel: "What you had in mind",
    stepLabel: "Your tiny step this week",
    imageAlt: "Your Learning Journey Map",
    reminderNote: "In 5 days, I'll send one more email to see how this tiny step is going.",
    reminderCancel: "Cancel the reminder",
    newsletterNote: "You also ticked the newsletter. Click the link below to finish subscribing. If you don't, you won't be subscribed.",
    newsletterConfirm: "Confirm my newsletter subscription",
    reply: "If you'd like to talk about it, just reply to this email.",

    reminderSubject: "How is that tiny step going?",
    reminderHeading: "How is that tiny step going?",
    reminderIntro: "5 days ago, you wrote down this tiny step:",
    reminderAsk: "Pick the closest one. Any answer is fine:",
    reminderLast: "This is the only reminder. I won't send another.",

    why: "You're getting this because someone entered this email address at app.studiounfolding.cc.",
    stop: "Not you, or don't want these?",
    privacy: "Privacy",

    manageHeading: "Journey map emails",
    cancelBody: "Your reminder hasn't gone out yet. If you don't want it, cancel it here.",
    cancelButton: "Cancel the 5-day reminder",
    canceled: "The reminder is cancelled. You won't get it.",
    blockBody: "You can also stop all journey map emails to this address. A newsletter subscription isn't affected.",
    blockButton: "Don't email this address again",
    blocked: "Done. No more journey map emails will go to this address.",
    invalidHeading: "This link has expired",
    invalidBody: "Links stop working after 30 days. If you need help, write to hello@studiounfolding.cc.",
    answerHeading: "How is it going?",
    answerError: "Your answer wasn't saved. Please choose again.",
    backToApp: "Back to the Learning Journey Map",
  },
} satisfies Record<Lang, Record<string, string>>;

export const mapStrings = (lang: Lang) => STRINGS[lang];

/** The three answers to the reminder, and what the page says after each. */
export const ANSWER_TEXT: Record<Lang, Record<Answer, { label: string; reply: string }>> = {
  "zh-TW": {
    tried: { label: "試了", reply: "太好了！想繼續的話，可以再寫下一個小行動。" },
    partly: { label: "試了一點", reply: "試了一點也算數。想想看，剛剛哪個部分比較順？下次可以從那裡開始。" },
    not_yet: { label: "還沒", reply: "沒關係，這很常見。也許這一步還有點大，試著把它縮小到 2 分鐘就能做完。" },
  },
  en: {
    tried: { label: "I tried it", reply: "Great! If you'd like to keep going, write down another tiny step." },
    partly: { label: "I tried a bit", reply: "A bit counts too. Which part felt easier? You could start there next time." },
    not_yet: { label: "Not yet", reply: "That's fine, and very common. The step may still be a little big. Try shrinking it to something you can finish in 2 minutes." },
  },
};
