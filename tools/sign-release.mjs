#!/usr/bin/env node
/**
 * 给发布产物签 Ed25519 签名清单。
 *
 * 用法：
 *   node sign-release.mjs <发布目录> [私钥路径]
 *
 * 产出：
 *   <发布目录>/SHA256SUMS       每行 "<sha256>  <文件名>"
 *   <发布目录>/SHA256SUMS.sig   base64(Ed25519(整个 SHA256SUMS 文件内容))
 *
 * 私钥默认读 release.key（PKCS#8 PEM），可用环境变量 RELEASE_KEY 覆盖。
 * 私钥必须离线保管，绝不进仓库。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error("用法: node sign-release.mjs <发布目录> [私钥路径]");
  process.exit(1);
}
const keyPath = process.argv[3] || process.env.RELEASE_KEY || "release.key";
if (!fs.existsSync(keyPath)) {
  console.error(`找不到私钥: ${keyPath}`);
  process.exit(1);
}

const SKIP = /^(SHA256SUMS|SHA256SUMS\.sig)$/;
const files = fs
  .readdirSync(dir)
  .filter((name) => !SKIP.test(name))
  .filter((name) => fs.statSync(path.join(dir, name)).isFile())
  .sort();

if (!files.length) {
  console.error("目录里没有可签名的文件");
  process.exit(1);
}

const lines = files.map((name) => {
  const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex");
  return `${hash}  ${name}`;
});
const sums = lines.join("\n") + "\n";
fs.writeFileSync(path.join(dir, "SHA256SUMS"), sums, "utf8");

const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath, "utf8"));
const signature = crypto.sign(null, Buffer.from(sums, "utf8"), privateKey).toString("base64");
fs.writeFileSync(path.join(dir, "SHA256SUMS.sig"), signature + "\n", "utf8");

console.log(`已签名 ${files.length} 个文件`);
console.log(`  ${path.join(dir, "SHA256SUMS")}`);
console.log(`  ${path.join(dir, "SHA256SUMS.sig")}`);
console.log(`  签名长度: ${signature.length} 字符`);
