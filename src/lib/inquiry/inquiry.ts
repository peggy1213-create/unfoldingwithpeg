/**
 * Validation for the "work with me" inquiry form. Kept apart from the route so
 * the rules sit in one place and the route stays about I/O.
 */

import { isPlausibleEmail, normalizeEmail } from "../newsletter/email";

export const TOPICS = ["learning-design", "facilitation", "edtech", "platform-dev", "other"] as const;
export type Topic = (typeof TOPICS)[number];

/** Labels used in the notification email (Peggy reads these, in English or zh-TW). */
export const TOPIC_LABELS: Record<Topic, string> = {
  "learning-design": "學習體驗設計 / Learning experience design",
  facilitation: "培訓規劃與主持 / Training design & facilitation",
  edtech: "Edtech 產品策略 / Edtech product strategy",
  "platform-dev": "學習平台開發 / Learning platform development",
  other: "其他 / Something else",
};

export interface Inquiry {
  name: string;
  email: string;
  organization: string | null;
  topic: Topic;
  message: string;
}

export const LIMITS = { name: 100, organization: 150, message: 3000 } as const;

/** Returns the cleaned inquiry, or null if a required field is missing or bad. */
export function parseInquiry(fields: Record<string, string>): Inquiry | null {
  const name = (fields.name ?? "").trim();
  const email = normalizeEmail(fields.email ?? "");
  const organization = (fields.organization ?? "").trim();
  const message = (fields.message ?? "").trim();
  const topic = fields.topic as Topic;

  if (!name || name.length > LIMITS.name) return null;
  if (!isPlausibleEmail(email)) return null;
  if (!TOPICS.includes(topic)) return null;
  if (!message || message.length > LIMITS.message) return null;
  if (organization.length > LIMITS.organization) return null;

  return { name, email, organization: organization || null, topic, message };
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
