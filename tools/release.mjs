#!/usr/bin/env node
/**
 * 一步完成「生成密钥 → 写入公钥 → 签名发布 → 自检」。
 *
 * 用法：
 *   node tools/release.mjs init                 # 生成新密钥对（只做一次）
 *   node tools/release.mjs sign <目录>           # 签名发布目录
 *   node tools/release.mjs verify <目录>         # 校验
 *   node tools/release.mjs fingerprint           # 打印公钥指纹，用于公开留档
 *
 * 密钥默认放在 ~/.dsh-release/（不在仓库里）：
 *   ~/.dsh-release/release.key   私钥，PKCS#8 PEM
 *   ~/.dsh-release/release.pub   公钥，base64 raw 32 字节
 *
 * 私钥权限自动设为 600。绝不把私钥写入仓库或日志。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const KEY_DIR = process.env.DSH_RELEASE_KEYDIR || path.join(os.homedir(), ".dsh-release");
const KEY_FILE = path.join(KEY_DIR, "release.key");
const PUB_FILE = path.join(KEY_DIR, "release.pub");
const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function fail(message) {
  console.error("✗ " + message);
  process.exit(1);
}

function cmdInit() {
  if (fs.existsSync(KEY_FILE)) {
    fail(`私钥已存在：${KEY_FILE}\n  重新生成会让所有已发布的更新验签失败。确需更换请先备份并删除。`);
  }
  fs.mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  fs.writeFileSync(KEY_FILE, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64");
  fs.writeFileSync(PUB_FILE, raw + "\n", { mode: 0o644 });

  const fingerprint = crypto
    .createHash("sha256")
    .update(Buffer.from(raw, "base64"))
    .digest("hex")
    .match(/.{2}/g)
    .join(":")
    .toUpperCase();

  console.log("✓ 密钥已生成");
  console.log(`  私钥  ${KEY_FILE}  (权限 600，离线保管，勿入仓库)`);
  console.log(`  公钥  ${PUB_FILE}`);
  console.log("");
  console.log("公钥（base64）：");
  console.log("  " + raw);
  console.log("");
  console.log("公钥指纹（SHA256，建议公开贴出）：");
  console.log("  " + fingerprint);
  console.log("");
  console.log("下一步：把上面的 base64 填进 dsh-console.js 的 UPDATE_PUBKEY，然后");
  console.log("  node tools/release.mjs sign releases/");
}

function cmdFingerprint() {
  if (!fs.existsSync(PUB_FILE)) fail("还没有密钥，先跑 init");
  const raw = fs.readFileSync(PUB_FILE, "utf8").trim();
  const fingerprint = crypto
    .createHash("sha256")
    .update(Buffer.from(raw, "base64"))
    .digest("hex")
    .match(/.{2}/g)
    .join(":")
    .toUpperCase();
  console.log("公钥 base64:");
  console.log("  " + raw);
  console.log("指纹 (SHA256):");
  console.log("  " + fingerprint);
}

function loadKey() {
  if (!fs.existsSync(KEY_FILE)) fail(`找不到私钥 ${KEY_FILE}，先跑 init`);
  return crypto.createPrivateKey(fs.readFileSync(KEY_FILE, "utf8"));
}

function loadPub() {
  if (!fs.existsSync(PUB_FILE)) fail(`找不到公钥 ${PUB_FILE}，先跑 init`);
  return fs.readFileSync(PUB_FILE, "utf8").trim();
}

function cmdSign(dirArg) {
  const dir = path.resolve(dirArg || "releases");
  if (!fs.existsSync(dir)) fail(`目录不存在：${dir}`);
  const privateKey = loadKey();

  const SKIP = /^(SHA256SUMS|SHA256SUMS\.sig)$/;
  const files = fs
    .readdirSync(dir)
    .filter((name) => !SKIP.test(name))
    .filter((name) => fs.statSync(path.join(dir, name)).isFile())
    .sort();
  if (!files.length) fail("目录里没有可签名的文件");

  const sums = files
    .map((name) => {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex");
      return `${hash}  ${name}`;
    })
    .join("\n") + "\n";

  fs.writeFileSync(path.join(dir, "SHA256SUMS"), sums, "utf8");
  const signature = crypto.sign(null, Buffer.from(sums, "utf8"), privateKey).toString("base64");
  fs.writeFileSync(path.join(dir, "SHA256SUMS.sig"), signature + "\n", "utf8");

  console.log(`✓ 已签名 ${files.length} 个文件`);
  files.forEach((name) => console.log("  · " + name));
  console.log("");
  console.log("上传 Release 时需要包含：");
  console.log("  " + files.join(", "));
  console.log("  SHA256SUMS");
  console.log("  SHA256SUMS.sig   ← 不要漏");
}

function cmdVerify(dirArg) {
  const dir = path.resolve(dirArg || "releases");
  if (!fs.existsSync(dir)) fail(`目录不存在：${dir}`);

  const raw = loadPub();
  const der = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    Buffer.from(raw, "base64"),
  ]);
  const publicKey = crypto.createPublicKey({ key: der, format: "der", type: "spki" });

  const sumsFile = path.join(dir, "SHA256SUMS");
  const sigFile = path.join(dir, "SHA256SUMS.sig");
  if (!fs.existsSync(sumsFile)) fail("缺少 SHA256SUMS");
  if (!fs.existsSync(sigFile)) fail("缺少 SHA256SUMS.sig — 拒绝");

  const sums = fs.readFileSync(sumsFile, "utf8");
  const signature = Buffer.from(fs.readFileSync(sigFile, "utf8").trim(), "base64");
  if (!crypto.verify(null, Buffer.from(sums, "utf8"), publicKey, signature)) {
    fail("清单签名校验失败 — 拒绝");
  }
  console.log("✓ 清单签名通过");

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
  if (bad) fail(`${bad} 项校验失败 — 拒绝`);
  console.log("✓ 全部校验通过");
}

const [cmd, arg] = process.argv.slice(2);
switch (cmd) {
  case "init":
    cmdInit();
    break;
  case "sign":
    cmdSign(arg);
    break;
  case "verify":
    cmdVerify(arg);
    break;
  case "fingerprint":
    cmdFingerprint();
    break;
  default:
    console.log("用法:");
    console.log("  node tools/release.mjs init                 生成密钥对（只做一次）");
    console.log("  node tools/release.mjs sign <目录>          签名发布目录");
    console.log("  node tools/release.mjs verify <目录>        校验");
    console.log("  node tools/release.mjs fingerprint          打印公钥指纹");
    process.exit(cmd ? 1 : 0);
}