/**
 * Amazon SNS message handling for SES feedback notifications.
 *
 * SNS posts bounce, complaint and delivery notifications to a public endpoint,
 * so the endpoint must prove each message really came from SNS before acting
 * on it. Anyone who can POST to the URL could otherwise suppress a subscriber,
 * or worse, replay a complaint for every address they wanted removed.
 *
 * Verification is the documented scheme: rebuild the canonical string from the
 * named fields, then check the base64 signature against the certificate the
 * message points at, which must live on an amazonaws.com host.
 */

/** Path of the SES/SNS feedback webhook route. */
export const SES_EVENTS_PATH = "/api/newsletter/ses-events";

/**
 * Whether a request to the webhook needs its Content-Type relabelled as JSON
 * before Astro sees it. Applied in src/worker.ts; the long explanation lives
 * there.
 *
 * In short: Astro's `security.checkOrigin` refuses a POST carrying a
 * Content-Type an HTML form could have produced unless an `Origin` header
 * matches the site, and SNS posts `text/plain; charset=UTF-8` with no
 * `Origin`. Left alone, every notification is refused before the route runs,
 * which is silent — the subscription simply never confirms.
 *
 * Narrow on purpose: this one path, POST only, and only when the
 * Content-Type is not already JSON.
 */
export function needsJsonRelabel(
  method: string,
  pathname: string,
  contentType: string | null,
): boolean {
  if (method.toUpperCase() !== "POST") return false;
  if (pathname !== SES_EVENTS_PATH && pathname !== `${SES_EVENTS_PATH}/`) {
    return false;
  }
  return !(contentType ?? "").includes("application/json");
}

export type SnsMessageType =
  | "SubscriptionConfirmation"
  | "Notification"
  | "UnsubscribeConfirmation";

export interface SnsEnvelope {
  Type: SnsMessageType;
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  Token?: string;
  SubscribeURL?: string;
}

/**
 * Fields that go into the canonical string, in the order SNS specifies. The
 * order is part of the signature, so it must not be sorted or reordered.
 */
const SIGNING_FIELDS: Record<string, string[]> = {
  Notification: ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"],
  SubscriptionConfirmation: [
    "Message",
    "MessageId",
    "SubscribeURL",
    "Timestamp",
    "Token",
    "TopicArn",
    "Type",
  ],
  UnsubscribeConfirmation: [
    "Message",
    "MessageId",
    "SubscribeURL",
    "Timestamp",
    "Token",
    "TopicArn",
    "Type",
  ],
};

/** Only a real AWS host may supply the signing certificate. */
function isTrustedCertUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (!url.pathname.endsWith(".pem")) return false;
  // e.g. sns.us-east-1.amazonaws.com — and nothing that merely ends in a
  // lookalike domain such as "notamazonaws.com".
  return /(^|\.)amazonaws\.com$/.test(url.hostname);
}

function canonicalString(msg: Record<string, unknown>, type: SnsMessageType): string {
  const fields = SIGNING_FIELDS[type];
  let out = "";
  for (const field of fields) {
    const value = msg[field];
    // Optional fields (Subject) are omitted entirely when absent, rather than
    // included as an empty value.
    if (typeof value !== "string") continue;
    out += `${field}\n${value}\n`;
  }
  return out;
}

/** PEM -> DER, for crypto.subtle.importKey. */
function pemToDer(pem: string): Uint8Array {
  const base64 = pem
    .replace(/-----BEGIN CERTIFICATE-----/, "")
    .replace(/-----END CERTIFICATE-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Extract the SubjectPublicKeyInfo from an X.509 certificate's DER.
 *
 * WebCrypto imports a public key ("spki"), not a certificate, and Workers has
 * no X.509 parser. Rather than pull in a certificate library for one field,
 * this walks the DER far enough to find the SPKI structure: inside the
 * TBSCertificate, the SPKI is the first SEQUENCE whose own first element is a
 * SEQUENCE of OIDs followed by a BIT STRING. In practice it is located by
 * scanning for the RSA algorithm identifier, which every SNS certificate uses.
 */
function extractSpki(der: Uint8Array): Uint8Array | null {
  // OID 1.2.840.113549.1.1.1 (rsaEncryption), DER-encoded.
  const needle = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01,
    0x01, 0x05, 0x00,
  ];

  for (let i = 0; i + needle.length < der.length; i++) {
    let hit = true;
    for (let j = 0; j < needle.length; j++) {
      if (der[i + j] !== needle[j]) {
        hit = false;
        break;
      }
    }
    if (!hit) continue;

    // The AlgorithmIdentifier sits inside the SPKI SEQUENCE, which starts a
    // few bytes earlier. Walk back to the enclosing 0x30 and read its length.
    for (let start = i - 1; start >= 0 && start > i - 8; start--) {
      if (der[start] !== 0x30) continue;
      const lengthByte = der[start + 1];
      let headerLen: number;
      let contentLen: number;
      if (lengthByte < 0x80) {
        headerLen = 2;
        contentLen = lengthByte;
      } else {
        const lenBytes = lengthByte & 0x7f;
        if (lenBytes < 1 || lenBytes > 4) continue;
        headerLen = 2 + lenBytes;
        contentLen = 0;
        for (let k = 0; k < lenBytes; k++) {
          contentLen = (contentLen << 8) | der[start + 2 + k];
        }
      }
      const end = start + headerLen + contentLen;
      // The SPKI must contain the OID we found and end within the cert.
      if (end <= der.length && start + headerLen <= i && end > i) {
        return der.slice(start, end);
      }
    }
  }
  return null;
}

/**
 * Imported signing keys, cached per (certificate URL, hash).
 *
 * The hash is part of the key because SignatureVersion 1 and 2 import the same
 * certificate under different algorithms, and a key imported for SHA-1 cannot
 * verify a SHA-256 signature. SNS rotates certificates rarely, so this saves a
 * fetch and an import on almost every notification.
 */
const keyCache = new Map<string, CryptoKey>();

async function loadPublicKey(
  certUrl: string,
  hash: "SHA-1" | "SHA-256",
): Promise<CryptoKey | null> {
  const cacheKey = `${certUrl}|${hash}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;

  let pem: string;
  try {
    const res = await fetch(certUrl);
    if (!res.ok) return null;
    pem = await res.text();
  } catch {
    return null;
  }

  const spki = extractSpki(pemToDer(pem));
  if (!spki) return null;

  try {
    const key = await crypto.subtle.importKey(
      "spki",
      spki,
      { name: "RSASSA-PKCS1-v1_5", hash },
      false,
      ["verify"],
    );
    keyCache.set(cacheKey, key);
    return key;
  } catch {
    return null;
  }
}

/**
 * Verify an SNS message's signature.
 *
 * SignatureVersion 1 is SHA-1 with RSA, which is what SNS has always used for
 * these notifications; version 2 is SHA-256. Both are accepted, and anything
 * else is rejected rather than guessed at.
 */
export async function verifySnsSignature(msg: SnsEnvelope): Promise<boolean> {
  if (!isTrustedCertUrl(msg.SigningCertURL)) return false;
  if (!SIGNING_FIELDS[msg.Type]) return false;

  const hash =
    msg.SignatureVersion === "1"
      ? "SHA-1"
      : msg.SignatureVersion === "2"
        ? "SHA-256"
        : null;
  if (!hash) return false;

  const key = await loadPublicKey(msg.SigningCertURL, hash);
  if (!key) return false;

  let signature: Uint8Array;
  try {
    const binary = atob(msg.Signature);
    signature = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) signature[i] = binary.charCodeAt(i);
  } catch {
    return false;
  }

  const data = new TextEncoder().encode(
    canonicalString(msg as unknown as Record<string, unknown>, msg.Type),
  );

  try {
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, data);
  } catch {
    return false;
  }
}

export { isTrustedCertUrl, canonicalString };

// ---------------------------------------------------------------------------
// SES notification payloads
// ---------------------------------------------------------------------------

export interface SesNotification {
  notificationType?: string;
  eventType?: string;
  mail?: {
    messageId?: string;
    destination?: string[];
  };
  bounce?: {
    bounceType?: "Undetermined" | "Permanent" | "Transient";
    bounceSubType?: string;
    bouncedRecipients?: { emailAddress?: string }[];
  };
  complaint?: {
    complainedRecipients?: { emailAddress?: string }[];
    complaintFeedbackType?: string;
  };
  delivery?: { recipients?: string[] };
}

/** Normalised view of what one SES notification means for our tables. */
export interface FeedbackAction {
  type:
    | "bounce"
    | "complaint"
    | "delivery"
    | "send"
    | "reject"
    | "rendering_failure"
    | "delivery_delay"
    | "open"
    | "click"
    | "other";
  sesMessageId: string | null;
  /** Addresses to suppress. Empty for anything that is not a hard failure. */
  suppress: { email: string; status: "bounced" | "complained" }[];
}

/**
 * Decide what a notification means.
 *
 * Only a **Permanent** bounce suppresses. A Transient bounce is a full mailbox
 * or a temporary server problem — suppressing on those would shed real
 * subscribers over a blip. Every complaint suppresses, unconditionally and
 * immediately: complaint rate is the metric that gets a domain blocked, and
 * someone who hit "spam" must never be sent to again regardless of what the
 * unsubscribe records say.
 */
export function interpretSesNotification(raw: unknown): FeedbackAction {
  const n = raw as SesNotification;
  const kind = (n.notificationType ?? n.eventType ?? "").toLowerCase();
  const sesMessageId = n.mail?.messageId ?? null;

  if (kind === "bounce") {
    const permanent = n.bounce?.bounceType === "Permanent";
    const recipients = n.bounce?.bouncedRecipients ?? [];
    return {
      type: "bounce",
      sesMessageId,
      suppress: permanent
        ? recipients
            .map((r) => r.emailAddress)
            .filter((e): e is string => typeof e === "string")
            .map((email) => ({ email: email.toLowerCase(), status: "bounced" as const }))
        : [],
    };
  }

  if (kind === "complaint") {
    const recipients = n.complaint?.complainedRecipients ?? [];
    return {
      type: "complaint",
      sesMessageId,
      suppress: recipients
        .map((r) => r.emailAddress)
        .filter((e): e is string => typeof e === "string")
        .map((email) => ({ email: email.toLowerCase(), status: "complained" as const })),
    };
  }

  const known = [
    "delivery",
    "send",
    "reject",
    "rendering_failure",
    "delivery_delay",
    "open",
    "click",
  ] as const;
  const match = known.find((k) => kind === k || kind === k.replace("_", ""));

  return { type: match ?? "other", sesMessageId, suppress: [] };
}
