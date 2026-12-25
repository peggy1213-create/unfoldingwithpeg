/**
 * Offline self-test for src/lib/payuni (no network, no PAYUNi account needed).
 *   npx esbuild scripts/payuni-selftest.ts --bundle --platform=node --format=esm --log-level=error | node --input-type=module
 * Covers: PAYUNi's own Node.js sample algorithm, round trip, tamper detection,
 * and the order/amount rules. Exits non-zero on the first failure.
 */
import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import querystring from "node:querystring";
import { decryptInfo, encryptInfo, hashInfo, hashMatches } from "../src/lib/payuni/crypto";
import { renderPaidNotice } from "../src/lib/payuni/notice";
import { isPaid, langFromTradeNo, newTradeNo, resultKind, verifyCallback } from "../src/lib/payuni/order";
import { needsPayuniRelabel } from "../src/lib/payuni/relabel";

const KEY = "12345678901234567890123456789012";
const IV = "1234567890123456";

// 1. Output matches PAYUNi's published sample, verbatim (docs.payuni.com.tw #/7/312).
function sampleEncrypt(plaintext: string, key: string, iv: Buffer) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  let c = cipher.update(plaintext, "utf8", "base64");
  c += cipher.final("base64");
  return Buffer.from(`${c}:::${cipher.getAuthTag().toString("base64")}`).toString("hex").trim();
}
const merData = { MerID: "AAA", MerTradeNO: "BBB", Prod: "商品說明" };
assert.equal(
  encryptInfo(merData, KEY, IV),
  sampleEncrypt(querystring.stringify(merData), KEY, Buffer.from(IV)),
);
const enc = encryptInfo(merData, KEY, IV);
assert.equal(hashInfo(enc, KEY, IV), createHash("sha256").update(`${KEY}${enc}${IV}`).digest("hex").toUpperCase());
assert.match(hashInfo(enc, KEY, IV), /^[0-9A-F]{64}$/);

// 2. Round trip, including non-ASCII.
assert.deepEqual(decryptInfo(enc, KEY, IV), { MerID: "AAA", MerTradeNO: "BBB", Prod: "商品說明" });

// 3. Tampering is caught — by the hash, and (hash bypassed) by the GCM tag.
const h = hashInfo(enc, KEY, IV);
assert.ok(hashMatches(h, enc, KEY, IV));
assert.ok(hashMatches(h.toLowerCase(), enc, KEY, IV));
assert.ok(!hashMatches(h, enc.slice(0, -2) + "00", KEY, IV));
assert.ok(!hashMatches("short", enc, KEY, IV));
const [cipherPart, tagPart] = Buffer.from(enc, "hex").toString().split(":::");
const hexOf = (c: string, t: string) => Buffer.from(`${c}:::${t}`).toString("hex");
const badTag = Buffer.from(tagPart, "base64");
badTag[0] ^= 1;
assert.throws(() => decryptInfo(hexOf(cipherPart, badTag.toString("base64")), KEY, IV)); // forged tag
const badData = Buffer.from(cipherPart, "base64");
badData[0] ^= 1;
assert.throws(() => decryptInfo(hexOf(badData.toString("base64"), tagPart), KEY, IV)); // altered ciphertext
assert.throws(() => decryptInfo(enc, KEY.replace("1", "9"), IV));

// 4. Order numbers: PAYUNi limit 25 chars [A-Za-z0-9_-], item code recoverable.
const no = newTradeNo("C30", "zh-TW");
assert.match(no, /^C30_zh_[0-9a-z]+$/);
assert.equal(langFromTradeNo(no), "zh-TW");
assert.equal(langFromTradeNo(newTradeNo("C30", "en")), "en");
assert.ok(no.length <= 25);
assert.notEqual(no, newTradeNo("C30", "zh-TW"));

// 5. A signed callback is accepted only when genuine, paid, and the right amount.
const cfg = { merId: "AAA", key: KEY, iv: IV };
function callback(over: Record<string, string>, merId = "AAA") {
  const e = encryptInfo(
    { Status: "SUCCESS", MerID: merId, MerTradeNo: no, TradeNo: "U1", TradeAmt: 1500, TradeStatus: "1", PaymentType: "1", ...over },
    KEY, IV,
  );
  return { MerID: merId, Version: "2.0", EncryptInfo: e, HashInfo: hashInfo(e, KEY, IV) };
}
const paid = verifyCallback(callback({}), cfg);
assert.ok(paid && isPaid(paid) && resultKind(paid) === "paid");
const wrongAmount = verifyCallback(callback({ TradeAmt: "1" }), cfg)!;
assert.ok(!isPaid(wrongAmount));
assert.equal(resultKind(wrongAmount), "unknown"); // money taken, so never "failed"
assert.equal(resultKind(verifyCallback(callback({ TradeStatus: "2", Status: "FAIL" }), cfg)), "failed");
assert.equal(resultKind(verifyCallback(callback({ TradeStatus: "0" }), cfg)), "pending");
assert.equal(verifyCallback(callback({}, "OTHER"), cfg), null); // another merchant
assert.equal(verifyCallback({ ...callback({}), HashInfo: "0".repeat(64) }, cfg), null);
assert.equal(verifyCallback({}, cfg), null);
assert.equal(resultKind(null), "unknown");

// 6. Only the two callback paths are relabelled.
assert.ok(needsPayuniRelabel("POST", "/api/payuni/notify"));
assert.ok(needsPayuniRelabel("post", "/api/payuni/return/"));
assert.ok(!needsPayuniRelabel("GET", "/api/payuni/notify"));
assert.ok(!needsPayuniRelabel("POST", "/api/payuni/checkout"));

// 7. Peggy's email: marked as a test in sandbox, flagged when the amount is off.
const notice = renderPaidNotice(paid, { sandbox: false });
assert.match(notice.subject, /^\[Payment\] .*NT\$1,500$/);
assert.ok(notice.text.includes(no) && notice.html.includes(no));
assert.match(renderPaidNotice(paid, { sandbox: true }).subject, /^\[TEST\] /);
assert.match(renderPaidNotice(wrongAmount, { sandbox: false }).subject, /please check/);

console.log("payuni self-test: all checks passed");
