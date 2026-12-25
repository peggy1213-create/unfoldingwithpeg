// Checks src/lib/payuni encryption against the worked example in PAYUNi's
// Node.js doc (https://docs.payuni.com.tw/web/#/7/312). Run: node scripts/check-payuni-crypto.mjs
import { createCipheriv, createDecipheriv, createHash } from "node:crypto";

// Same functions as src/lib/payuni/payuni.ts (kept in sync by hand: this file
// must run under plain node without a TypeScript build).
const encrypt = (p, key, iv) => {
  const c = createCipheriv("aes-256-gcm", key, Buffer.from(iv));
  let t = c.update(p, "utf8", "base64");
  t += c.final("base64");
  return Buffer.from(`${t}:::${c.getAuthTag().toString("base64")}`).toString("hex").trim();
};
const decrypt = (s, key, iv) => {
  const [d, tag] = Buffer.from(s, "hex").toString().split(":::");
  const x = createDecipheriv("aes-256-gcm", key, Buffer.from(iv));
  x.setAuthTag(Buffer.from(tag, "base64"));
  return x.update(d, "base64", "utf8") + x.final("utf8");
};
const sha256 = (s, key, iv) => createHash("sha256").update(`${key}${s}${iv}`).digest("hex").toUpperCase();

const key = "12345678901234567890123456789012";
const iv = "1234567890123456";
const plain = new URLSearchParams({ MerID: "AAA", MerTradeNO: "BBB", Prod: "商品說明" }).toString();

const expectEnc =
  "47396636346f66735853533167396942344f587a3775696b34732b596e70452b675270564f73536b7753446c6a4d77526d4e374256514173672b6c78616d4533504d475152642b362f4530626f446e4f6356533969756c743a3a3a4b5961342f4635456965743069385a784b6277704a413d3d";
const expectSha = "E97180D78C8378D64A188D292938B9D2717034F292B626019B01DF160AEFC0B7";

const enc = encrypt(plain, key, iv);
const checks = [
  ["encrypt matches doc", enc === expectEnc],
  ["decrypt round-trips", decrypt(enc, key, iv) === plain],
  ["decrypt of doc ciphertext", decrypt(expectEnc, key, iv) === plain],
  ["sha256 matches doc", sha256(enc, key, iv) === expectSha],
];
for (const [name, ok] of checks) console.log(ok ? "PASS" : "FAIL", name);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
