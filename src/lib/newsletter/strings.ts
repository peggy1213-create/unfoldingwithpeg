import type { Lang } from "../../utils/i18n";

/**
 * Every user-facing string in the newsletter flow, in both languages.
 *
 * A table rather than inline conditionals, for one practical reason: a
 * confirmation email in the wrong language simply does not get clicked, and an
 * unconfirmed subscriber is a lost one. Keeping the pairs adjacent makes a
 * missing translation visible at a glance, and `satisfies` makes an incomplete
 * language a type error.
 *
 * Note the deliberate asymmetry with the rest of the site: these strings live
 * in TypeScript, not in Markdown content, because they are chrome rather than
 * writing, and the email templates need them at build time.
 */
export const EMAIL_STRINGS = {
  "zh-TW": {
    // --- Signup form ---
    formHeading: "訂閱電子報",
    formBlurb:
      "從學習體驗設計、引導出發，提供學習與人才發展工作者關心的觀點。每週一封，隨時可取消訂閱。",
    formEmailLabel: "電子郵件",
    formEmailPlaceholder: "you@example.com",
    formSubmit: "訂閱",
    formSubmitting: "處理中…",
    formConsent:
      "送出後你會收到一封確認信，點擊信中連結才會完成訂閱。我只會用這個地址寄電子報，不會分享給任何第三方。",
    formPrivacyLink: "隱私說明",
    // Used by the homepage entry, which offers the archive as the low-commitment
    // alternative to handing over an address.
    formArchiveLink: "先看看過去的電子報 →",

    // --- Signup outcomes (deliberately identical for new / pending /
    //     already-subscribed, so the form cannot be used to test whether an
    //     address is on the list) ---
    signupOk: "請查看你的收件匣，點擊確認信中的連結即可完成訂閱。",
    signupInvalid: "這個電子郵件地址看起來不正確，請再檢查一次。",
    signupBotCheck: "驗證沒有通過，請重新整理頁面再試一次。",
    signupRateLimited: "請求太頻繁，請稍後再試。",
    signupError: "系統出了點問題，請稍後再試。",

    // --- Confirmation ---
    confirmSubject: "請確認訂閱 unfolding with Peg",
    confirmHeading: "再一步就完成了",
    confirmBody: "點擊下面的按鈕，確認你要訂閱這份電子報。",
    confirmCta: "確認訂閱",
    confirmIgnore: "如果這不是你本人的操作，直接忽略這封信即可，不會有任何後續。",
    confirmedHeading: "訂閱完成 🎉",
    confirmedBody: "謝謝你。下一期電子報會直接寄到你的收件匣。",
    confirmInvalidHeading: "這個連結已失效",
    confirmInvalidBody:
      "確認連結只能使用一次，也可能已經過期。請回到訂閱頁面重新送出一次。",

    // --- Checkup report email ---
    checkupReportSubject: "你的培訓成效快速檢測報告",
    checkupReportHeading: "報告已經準備好了",
    checkupReportBody:
      "這是你剛剛完成的培訓成效快速檢測結果，收藏這封信，之後隨時可以回來查看或下載 PDF。",
    checkupReportCta: "查看我的報告 →",

    // --- Unsubscribe ---
    unsubHeading: "取消訂閱",
    unsubConfirmBody: "確定要取消訂閱嗎？你將不再收到這份電子報。",
    unsubConfirmCta: "確定取消訂閱",
    // The way out of the unsubscribe page, shown next to the confirm
    // button: a link that arrives from an email should never be a dead end
    // with only one button on it.
    unsubKeepCta: "不用了，保留訂閱",
    // Optional exit feedback, shown above the confirm button. Both the reason
    // and the note are skippable — asking is fine, requiring an answer on the
    // way out is not.
    unsubFeedbackLabel: "方便說說原因嗎？（選填）",
    unsubFeedbackTooMany: "信太多了",
    unsubFeedbackNotRelevant: "內容對我已經不太相關",
    unsubFeedbackNeverSignedUp: "我不記得訂閱過",
    unsubFeedbackOther: "其他原因",
    unsubFeedbackNotePlaceholder: "想多說一點嗎？（選填）",
    unsubDoneHeading: "已取消訂閱",
    unsubDoneBody: "你不會再收到這份電子報。謝謝你的支持！",
    unsubInvalidHeading: "這個連結無效",
    unsubInvalidBody: "找不到對應的訂閱。你可能已經取消訂閱了。",

    // --- Preferences ---
    prefsHeading: "電子報設定",
    prefsLangLabel: "接收語言",
    prefsLangZh: "繁體中文",
    prefsLangEn: "English",
    prefsSave: "儲存",
    prefsSaved: "設定已更新。",
    prefsUnsubLink: "或者，取消訂閱",

    // --- Email chrome ---
    emailReadOnline: "在網站上閱讀",
    emailUnsubscribe: "取消訂閱",
    emailPreferences: "更改語言偏好",
    emailFooterFrom: "你收到這封信，是因為你訂閱了 unfolding with Peg。",
  },
  en: {
    // --- Signup form ---
    formHeading: "Subscribe to the newsletter",
    formBlurb:
      "Learning experience design and facilitation at the core, with perspectives for L&D and talent development professionals. One email a week. Unsubscribe any time.",
    formEmailLabel: "Email",
    formEmailPlaceholder: "you@example.com",
    formSubmit: "Subscribe",
    formSubmitting: "Working…",
    formConsent:
      "You'll get one confirmation email; your subscription starts only when you click the link in it. I'll use this address for the newsletter and nothing else, and never share it.",
    formPrivacyLink: "Privacy",
    formArchiveLink: "Read past issues first →",

    // --- Signup outcomes ---
    signupOk: "Check your inbox and click the link in the confirmation email.",
    signupInvalid: "That email address doesn't look right. Please check it.",
    signupBotCheck:
      "That check didn't pass. Please refresh the page and try again.",
    signupRateLimited: "Too many requests. Please try again shortly.",
    signupError: "Something went wrong on my side. Please try again shortly.",

    // --- Confirmation ---
    confirmSubject: "Confirm your subscription to unfolding with Peg",
    confirmHeading: "One more step",
    confirmBody: "Click the button below to confirm your subscription.",
    confirmCta: "Confirm subscription",
    confirmIgnore:
      "If this wasn't you, just ignore this email. Nothing will happen.",
    confirmedHeading: "You're subscribed 🎉",
    confirmedBody: "Thank you. The next issue will land in your inbox.",
    confirmInvalidHeading: "That link has expired",
    confirmInvalidBody:
      "Confirmation links work once and may time out. Please sign up again from the newsletter page.",

    // --- Checkup report email ---
    checkupReportSubject: "Your Learning Transfer Check report",
    checkupReportHeading: "Your report is ready",
    checkupReportBody:
      "Here's the result from the Learning Transfer Check you just completed. Keep this email so you can come back and view or download the PDF anytime.",
    checkupReportCta: "View my report →",

    // --- Unsubscribe ---
    unsubHeading: "Unsubscribe",
    unsubConfirmBody:
      "Are you sure you want to unsubscribe? You'll stop receiving the newsletter.",
    unsubConfirmCta: "Yes, unsubscribe",
    unsubKeepCta: "No, keep my subscription",
    unsubFeedbackLabel: "Mind sharing why? (optional)",
    unsubFeedbackTooMany: "Too many emails",
    unsubFeedbackNotRelevant: "Not relevant to me anymore",
    unsubFeedbackNeverSignedUp: "I don't remember signing up",
    unsubFeedbackOther: "Other reason",
    unsubFeedbackNotePlaceholder: "Anything you'd like to add? (optional)",
    unsubDoneHeading: "Unsubscribed",
    unsubDoneBody: "You won't receive the newsletter again. Thanks for reading.",
    unsubInvalidHeading: "That link isn't valid",
    unsubInvalidBody:
      "No matching subscription found. You may already have unsubscribed.",

    // --- Preferences ---
    prefsHeading: "Newsletter preferences",
    prefsLangLabel: "Language",
    prefsLangZh: "繁體中文 (Chinese)",
    prefsLangEn: "English",
    prefsSave: "Save",
    prefsSaved: "Preferences updated.",
    prefsUnsubLink: "Or unsubscribe",

    // --- Email chrome ---
    emailReadOnline: "Read online",
    emailUnsubscribe: "Unsubscribe",
    emailPreferences: "Change language",
    emailFooterFrom:
      "You're receiving this because you subscribed to unfolding with Peg.",
  },
} satisfies Record<Lang, Record<string, string>>;

/** Strings for one language, with the key set fixed by the zh-TW table. */
export type NewsletterStrings = (typeof EMAIL_STRINGS)["zh-TW"];

export function strings(lang: Lang): NewsletterStrings {
  return EMAIL_STRINGS[lang];
}

// ---------------------------------------------------------------------------
// Sender identity and canonical URLs
// ---------------------------------------------------------------------------

/** Canonical site origin. Matches `site` in astro.config.mjs. */
// PUBLIC_SITE_ORIGIN is set only when building the dev site, so that its
// emailed links point back at itself rather than at the live site.
export const ORIGIN: string =
  import.meta.env.PUBLIC_SITE_ORIGIN || "https://studiounfolding.cc";

/**
 * Envelope and header addresses.
 *
 * `FROM` is a verified SES identity on the domain; `REPLY_TO` is the mailbox
 * Cloudflare Email Routing forwards to Gmail, so replies reach a human.
 * `UNSUBSCRIBE_MAILTO` is the second half of the List-Unsubscribe header —
 * some providers honour only the mailto form.
 */
export const SENDER = {
  name: "Peggy｜unfolding with Peg",
  from: "hello@studiounfolding.cc",
  replyTo: "hello@studiounfolding.cc",
  unsubscribeMailto: "unsubscribe@studiounfolding.cc",
} as const;

export function confirmUrl(token: string): string {
  return `${ORIGIN}/newsletter/confirm/?token=${token}`;
}

/** Permalink to a saved Learning Transfer Check report. */
export function checkupReportUrl(token: string): string {
  return `${ORIGIN}/resources/training-effectiveness-check/report/?token=${token}`;
}

/**
 * The List-Unsubscribe target: an API route, because a mailbox provider's
 * one-click machinery POSTs here with no human present (RFC 8058).
 *
 * A human who clicks it instead gets a GET, which that route redirects to the
 * confirmation page rather than acting on — otherwise a mail client
 * prefetching links would unsubscribe people who never asked.
 */
export function unsubscribeUrl(token: string): string {
  return `${ORIGIN}/api/newsletter/unsubscribe?token=${token}`;
}

/** The human-facing unsubscribe page, used for the footer link in emails. */
export function unsubscribePageUrl(token: string): string {
  return `${ORIGIN}/newsletter/unsubscribe/?token=${token}`;
}

export function preferencesUrl(token: string): string {
  return `${ORIGIN}/newsletter/preferences/?token=${token}`;
}
