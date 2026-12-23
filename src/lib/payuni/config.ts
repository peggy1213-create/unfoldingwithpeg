/**
 * PAYUNi configuration, read from Worker secrets/vars.
 *
 * Secrets (never in wrangler.jsonc — this repo is public):
 *   wrangler secret put PAYUNI_MER_ID
 *   wrangler secret put PAYUNI_HASH_KEY   # 32 characters, from the PAYUNi dashboard
 *   wrangler secret put PAYUNI_HASH_IV    # 16 characters
 * Var:
 *   PAYUNI_ENV = "production" to charge real cards. ANYTHING else, including
 *   unset, means the sandbox: a missing variable must never start taking money.
 */
import { IV_LENGTH, KEY_LENGTH } from "./crypto";

export interface PayuniConfig {
  merId: string;
  key: string;
  iv: string;
  uppUrl: string;
  sandbox: boolean;
}

const SANDBOX_UPP = "https://sandbox-api.payuni.com.tw/api/upp";
const PRODUCTION_UPP = "https://api.payuni.com.tw/api/upp";

/** The config, or null when PAYUNi is not (correctly) set up. */
export function payuniConfig(env: Record<string, unknown>): PayuniConfig | null {
  const merId = env.PAYUNI_MER_ID;
  const key = env.PAYUNI_HASH_KEY;
  const iv = env.PAYUNI_HASH_IV;
  if (typeof merId !== "string" || !merId) return null;
  if (typeof key !== "string" || key.length !== KEY_LENGTH) return null;
  if (typeof iv !== "string" || iv.length !== IV_LENGTH) return null;
  const sandbox = env.PAYUNI_ENV !== "production";
  return { merId, key, iv, sandbox, uppUrl: sandbox ? SANDBOX_UPP : PRODUCTION_UPP };
}
