#!/usr/bin/env node
/**
 * 把公钥写进 dsh-console.js 的 UPDATE_PUBKEY，避免手工复制粘贴出错。
 *
 * 用法：
 *   node tools/inject-pubkey.mjs [dsh-console.js 路径]
 *
 * 默认改仓库里的 dsh-console.js；装了控制台再传安装目录那份。
 * 改完会打印 diff 摘要。幂等：重复执行不会叠加。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const target = path.resolve(process.argv[2] || "dsh-console.js");
const pubFile = path.join(process.env.DSH_RELEASE_KEYDIR || path.join(os.homedir(), ".dsh-release"), "release.pub");

if (!fs.existsSync(target)) {
  console.error(`找不到 ${target}`);
  process.exit(1);
}
if (!fs.existsSync(pubFile)) {
  console.error(`找不到公钥 ${pubFile}，先跑 node tools/release.mjs init`);
  process.exit(1);
}
const pub = fs.readFileSync(pubFile, "utf8").trim();
if (!/^[A-Za-z0-9+/=]{43,44}$/.test(pub)) {
  console.error("公钥格式不对（应为 32 字节的 base64，44 字符左右）");
  process.exit(1);
}

const source = fs.readFileSync(target, "utf8");
const pattern = /(const UPDATE_PUBKEY =\s*\n?\s*process\.env\.DSH_CONSOLE_UPDATE_PUBKEY \|\| )"[^"]*"/;
if (!pattern.test(source)) {
  console.error("在源码里没找到 UPDATE_PUBKEY 定义，确认补丁已应用");
  process.exit(1);
}
const before = source.match(pattern)[0];
const after = before.replace(/"[^"]*"$/, `"${pub}"`);
if (before === after) {
  console.log("公钥已经是目标值，无需修改");
  process.exit(0);
}
fs.writeFileSync(target, source.replace(pattern, after), "utf8");
console.log(`✓ 已写入公钥到 ${target}`);
console.log(`  ${after.trim()}`);