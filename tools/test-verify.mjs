#!/usr/bin/env node
/**
 * 对 dsh-console.js 里的 verifySumsSignature 做隔离测试。
 * 从源码中抽出该函数，注入假的 UPDATE_PUBKEY / UPDATE_SIGNATURE_REQUIRED，
 * 验证正常、篡改、伪造清单三种场景。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const target = process.argv[2] || path.join(process.env.HOME, ".local/share/dsh-console/dsh-console.js");
if (!fs.existsSync(target)) {
  console.error(`找不到 ${target}`);
  console.error("用法: node tools/test-verify.mjs <dsh-console.js 的路径>");
  console.error("  例如: node tools/test-verify.mjs /path/to/dsh-console-1.7.0/dsh-console.js");
  process.exit(2);
}
const source = fs.readFileSync(target, "utf8");
const start = source.indexOf("function verifySumsSignature(");
if (start < 0) {
  console.error("源码中找不到 verifySumsSignature");
  process.exit(2);
}
let depth = 0;
let end = -1;
for (let i = source.indexOf("{", start); i < source.length; i += 1) {
  if (source[i] === "{") depth += 1;
  else if (source[i] === "}") {
    depth -= 1;
    if (depth === 0) {
      end = i + 1;
      break;
    }
  }
}
const fnSource = source.slice(start, end);

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const pub = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64");

const sandbox = {
  UPDATE_PUBKEY: pub,
  UPDATE_SIGNATURE_REQUIRED: true,
  crypto,
  Buffer,
};
const factory = new Function(
  "sandbox",
  `with (sandbox) { ${fnSource} ; return verifySumsSignature; }`
);
const verify = factory(sandbox);

const sums = "abc123  dsh-console-1.6.4.tar.gz\n";
const goodSig = crypto.sign(null, Buffer.from(sums, "utf8"), privateKey).toString("base64");

const cases = [
  ["正常签名", sums, goodSig, true],
  ["缺少签名", sums, "", false],
  ["签名被截断", sums, goodSig.slice(0, 20), false],
  ["清单被篡改", sums.replace("abc123", "deadbe"), goodSig, false],
  ["用别的私钥签", sums, crypto.sign(null, Buffer.from(sums, "utf8"), crypto.generateKeyPairSync("ed25519").privateKey).toString("base64"), false],
];

let failed = 0;
for (const [name, s, sig, expect] of cases) {
  const result = verify(s, sig);
  const pass = result.ok === expect;
  if (!pass) failed += 1;
  console.log(`${pass ? "✓" : "✗"} ${name} → ${result.ok ? "通过" : "拒绝(" + result.error + ")"}`);
}
console.log(failed ? `\n${failed} 项不符合预期` : "\n全部符合预期");
process.exit(failed ? 1 : 0);
