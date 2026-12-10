#!/usr/bin/env node
/**
 * 验证发布产物的签名清单。
 *
 * 用法：
 *   node verify-release.mjs <发布目录> [公钥base64或.pub路径]
 *
 * 返回码 0 = 通过，非 0 = 失败。
 * 这是 fail-closed 的：缺 .sig、签名不匹配、哈希不符，一律失败。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error("用法: node verify-release.mjs <发布目录> [公钥]");
  process.exit(2);
}
const pubArg = process.argv[3] || process.env.RELEASE_PUB || "release.pub";

let pubKey;
try {
  const raw = fs.existsSync(pubArg) ? fs.readFileSync(pubArg, "utf8") : pubArg;
  const b64 = raw.trim().split(/\s+/).pop();
  const der = Buffer.concat([
    // Ed25519 SPKI 前缀
    Buffer.from("302a300506032b6570032100", "hex"),
    Buffer.from(b64, "base64"),
  ]);
  pubKey = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
} catch (error) {
  console.error("公钥无效:", error.message);
  process.exit(2);
}

const sumsFile = path.join(dir, "SHA256SUMS");
const sigFile = path.join(dir, "SHA256SUMS.sig");
if (!fs.existsSync(sumsFile)) {
  console.error("缺少 SHA256SUMS");
  process.exit(1);
}
if (!fs.existsSync(sigFile)) {
  console.error("缺少 SHA256SUMS.sig — 拒绝更新（fail-closed）");
  process.exit(1);
}

const sums = fs.readFileSync(sumsFile, "utf8");
const signature = Buffer.from(fs.readFileSync(sigFile, "utf8").trim(), "base64");
if (!crypto.verify(null, Buffer.from(sums, "utf8"), pubKey, signature)) {
  console.error("清单签名校验失败 — 拒绝更新");
  process.exit(1);
}
console.log("清单签名通过");

let bad = 0;
for (const line of sums.split(/\r?\n/)) {
  const row = line.trim();
  if (!row) continue;
  const [expect, name] = row.split(/\s+/);
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    console.error(`  ✗ 缺失 ${name}`);
    bad += 1;
    continue;
  }
  const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== expect) {
    console.error(`  ✗ 哈希不符 ${name}`);
    bad += 1;
  } else {
    console.log(`  ✓ ${name}`);
  }
}

if (bad) {
  console.error(`有 ${bad} 项校验失败 — 拒绝更新`);
  process.exit(1);
}
console.log("全部校验通过");
