/**
 * The tools listed on /resources/ and /en/resources/.
 *
 * `access` decides who can open one:
 *   "open"    anyone
 *   "members" signed-in newsletter subscribers
 *
 * The label comes from here, but the lock is in the page itself: a members
 * page wraps its content in MembersOnly.astro. Set both.
 */
import type { Lang } from "../utils/i18n";

interface Resource {
  path: string;
  access: "open" | "members";
  text: Record<Lang, { title: string; text: string; tag: string; audience: string }>;
}

/** The sample members page: local and dev site only, never production. */
const SHOW_SAMPLE =
  import.meta.env.DEV || import.meta.env.PUBLIC_RESOURCES === "1";

const all: Resource[] = [
  {
    path: "/resources/training-effectiveness-check/",
    access: "open",
    text: {
      "zh-TW": {
        title: "培訓成效快速檢測",
        text: "回答 4 個問題，讓你知道你內訓課程是否需要進一步調整。",
        tag: "學習成效評估",
        audience: "適用於企業／組織培訓",
      },
      en: {
        title: "Learning Transfer Check",
        text: "Answer 4 questions to find out whether your in-house course needs adjusting.",
        tag: "Learning evaluation",
        audience: "For organizational training",
      },
    },
  },
];

const sample: Resource = {
  path: "/resources/members-sample/",
  access: "members",
  text: {
    "zh-TW": {
      title: "訂閱者專屬範例",
      text: "用來測試登入流程的範例頁面，不會出現在正式網站。",
      tag: "測試",
      audience: "僅供測試",
    },
    en: {
      title: "Subscribers-only sample",
      text: "A sample page for testing sign-in. It never appears on the live site.",
      tag: "Test",
      audience: "For testing only",
    },
  },
};

export function resourcesFor(lang: Lang) {
  return (SHOW_SAMPLE ? [...all, sample] : all).map((r) => ({
    href: lang === "en" ? `/en${r.path}` : r.path,
    access: r.access,
    ...r.text[lang],
  }));
}
