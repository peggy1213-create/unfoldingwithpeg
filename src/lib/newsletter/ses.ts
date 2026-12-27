/**
 * Amazon SES v2 sending, over the REST API.
 *
 * Why not the AWS SDK: `@aws-sdk/client-sesv2` pulls in a large dependency
 * tree built around Node streams and credential providers that do not exist on
 * Workers. SES v2's send endpoint is one signed POST with a JSON body, so this
 * module signs it directly with `aws4fetch` (~3 KB, WebCrypto-based) and keeps
 * the project's dependency list short — the same reasoning as the hand-rolled
 * sitemap and RSS routes.
 *
 * Why an interface: the sender is written and testable before an AWS account
 * exists. `NoopMailer` logs what it would send, which is what runs locally and
 * in any environment with no credentials configured. Swapping in `SesMailer`
 * is a config change, not a code change.
 */

import { SENDER } from "./strings";

export interface OutboundEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /**
   * Goes in both List-Unsubscribe and the body footer. Omit it for a message
   * that is not a subscriber-list send — a one-off admin email, say — where
   * carrying this header is itself the signal that gets a message filed as
   * bulk mail: Gmail's Promotions tab and similar classifiers treat its mere
   * presence as evidence of a mailing list, whatever the content says.
   */
  unsubscribeUrl?: string;
  /**
   * Display name in the From header. Defaults to SENDER.name (the newsletter's
   * "Peggy｜unfolding with Peg"); one-off mail such as inquiry replies overrides it.
   */
  fromName?: string;
  /** A JPEG shown inside the message, as `<img src="cid:ID">`. */
  inlineImage?: { id: string; fileName: string; base64: string };
}

export interface SendResult {
  ok: boolean;
  /** SES's message id, needed to correlate the SNS feedback notification. */
  messageId?: string;
  error?: string;
  /**
   * Whether retrying this exact send could succeed. Throttling and 5xx are
   * retryable; a rejected address or a malformed request is not, and retrying
   * it just burns the daily quota.
   */
  retryable?: boolean;
}

export interface Mailer {
  send(email: OutboundEmail): Promise<SendResult>;
}

/**
 * Headers that make one-click unsubscribe work (RFC 8058).
 *
 * Both are required: `List-Unsubscribe` alone gets you the old "show an
 * unsubscribe link" behaviour, while `List-Unsubscribe-Post` is what lets
 * Gmail and Yahoo offer the one-click control and POST to the URL with no
 * human present. Gmail's bulk-sender rules require this.
 *
 * The mailto form is included alongside the URL because some providers honour
 * only that one. SES's own subscription management is deliberately NOT used —
 * it would override these headers, and it only applies to single-recipient
 * sends.
 */
function unsubscribeHeaders(unsubscribeUrl: string) {
  return [
    {
      Name: "List-Unsubscribe",
      Value: `<${unsubscribeUrl}>, <mailto:${SENDER.unsubscribeMailto}>`,
    },
    { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
  ];
}

/** Credentials and routing for a real SES send. */
export interface SesConfig {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** SES configuration set, which routes bounce/complaint events to SNS. */
  configurationSet?: string;
}

export class SesMailer implements Mailer {
  #config: SesConfig;
  /**
   * Lazily constructed and then reused. `aws4fetch` caches the derived signing
   * key per (secret, date, region, service) internally, so reusing one client
   * across a batch means one key derivation per invocation rather than one per
   * email — which matters inside a 10 ms CPU budget.
   */
  #client: unknown;

  constructor(config: SesConfig) {
    this.#config = config;
  }

  async #aws() {
    if (!this.#client) {
      const { AwsClient } = await import("aws4fetch");
      this.#client = new AwsClient({
        accessKeyId: this.#config.accessKeyId,
        secretAccessKey: this.#config.secretAccessKey,
        region: this.#config.region,
        service: "ses",
      });
    }
    return this.#client as { fetch: typeof fetch };
  }

  async send(email: OutboundEmail): Promise<SendResult> {
    const endpoint = `https://email.${this.#config.region}.amazonaws.com/v2/email/outbound-emails`;

    const body = {
      FromEmailAddress: `${email.fromName ?? SENDER.name} <${SENDER.from}>`,
      ReplyToAddresses: [SENDER.replyTo],
      Destination: { ToAddresses: [email.to] },
      ...(this.#config.configurationSet
        ? { ConfigurationSetName: this.#config.configurationSet }
        : {}),
      Content: {
        Simple: {
          Subject: { Data: email.subject, Charset: "UTF-8" },
          Body: {
            Html: { Data: email.html, Charset: "UTF-8" },
            Text: { Data: email.text, Charset: "UTF-8" },
          },
          // Omitted (not an empty array) when there is no unsubscribeUrl:
          // JSON.stringify drops an `undefined` property entirely, so the
          // field is simply absent from the request rather than sent empty.
          Headers: email.unsubscribeUrl
            ? unsubscribeHeaders(email.unsubscribeUrl)
            : undefined,
          Attachments: email.inlineImage
            ? [
                {
                  FileName: email.inlineImage.fileName,
                  ContentType: "image/jpeg",
                  ContentDisposition: "INLINE",
                  ContentId: email.inlineImage.id,
                  ContentTransferEncoding: "BASE64",
                  RawContent: email.inlineImage.base64,
                },
              ]
            : undefined,
        },
      },
    };

    try {
      const aws = await this.#aws();
      const res = await aws.fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const json = (await res.json()) as { MessageId?: string };
        return { ok: true, messageId: json.MessageId };
      }

      const detail = await res.text();
      return {
        ok: false,
        error: `SES ${res.status}: ${detail.slice(0, 300)}`,
        // 429 is throttling, 5xx is SES itself; both are worth another tick.
        // 4xx otherwise means this message will never be accepted.
        retryable: res.status === 429 || res.status >= 500,
      };
    } catch (err) {
      // Network-level failure: the request may or may not have been accepted.
      // Treated as retryable, which is why `deliveries` is keyed on
      // (campaign, subscriber) — a retry cannot double-send a second email
      // that SES already accepted, because the row is already marked sent.
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        retryable: true,
      };
    }
  }
}

/**
 * Stand-in used when no SES credentials are configured.
 *
 * Reports success without sending, so the whole scheduling and ledger
 * mechanism can be exercised locally against `wrangler dev`. It fabricates a
 * message id prefixed "noop-" so a stray row is obvious in the database.
 */
export class NoopMailer implements Mailer {
  async send(email: OutboundEmail): Promise<SendResult> {
    console.log(
      `[newsletter:noop] would send to ${email.to} — "${email.subject}"`,
    );
    return { ok: true, messageId: `noop-${crypto.randomUUID()}` };
  }
}

/**
 * Pick a mailer from the environment.
 *
 * Secrets come from `wrangler secret put`, never from wrangler.jsonc — this
 * repository is public. With any of them missing, sending degrades to the noop
 * mailer rather than throwing, so a misconfigured environment cannot silently
 * mark deliveries failed and lose them.
 */
export function mailerFromEnv(env: Record<string, unknown>): Mailer {
  // Trimmed, because these arrive from `wrangler secret put`, where a value
  // is whatever was typed or pasted at the prompt. A trailing space in
  // SES_REGION made `new URL()` reject the endpoint with "Invalid URL
  // string" — a failure with nothing in it to point at the real cause.
  // Stray whitespace in the credentials breaks the SigV4 signature just as
  // opaquely.
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);

  const accessKeyId = str(env.AWS_ACCESS_KEY_ID);
  const secretAccessKey = str(env.AWS_SECRET_ACCESS_KEY);
  // Required, with no default. An SES identity is verified per region, so a
  // guessed region is worse than none: the credentials would be valid, the
  // endpoint would exist, and every send would be rejected for an
  // unverified identity. Missing region therefore degrades to the noop
  // mailer, exactly as missing credentials do.
  const region = str(env.SES_REGION);

  if (accessKeyId && secretAccessKey && region) {
    // An AWS region is lowercase letters, digits and hyphens. Checked so a
    // wrong value is reported as itself rather than surfacing later as an
    // unparseable URL or an unverified-identity rejection.
    if (!/^[a-z0-9-]+$/.test(region)) {
      console.error(
        `[newsletter] SES_REGION is not a valid region name — sending is disabled. Expected something like "ap-southeast-2".`,
      );
      return new NoopMailer();
    }
    return new SesMailer({
      accessKeyId,
      secretAccessKey,
      region,
      configurationSet: str(env.SES_CONFIGURATION_SET) || undefined,
    });
  }

  return new NoopMailer();
}
