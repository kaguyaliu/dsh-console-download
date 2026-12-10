#!/usr/bin/env node
/**
 * 把 presets/plugins.json 里的远端 tarball 固定下来。
 *
 * 做两件事：
 *   1. 把 /raw/main/（浮动分支）换成 /raw/<commit sha>/（不可变）
 *   2. 下载每个包，算出 sha256 写进配置
 *
 * 用法：
 *   node tools/pin-presets.mjs              # 重写 presets/plugins.json
 *   node tools/pin-presets.mjs --check      # 只检查是否有漏配哈希
 *   node tools/pin-presets.mjs --file other.json
 *
 * 为什么必须固定：插件以当前用户权限执行，能读文件、起进程。
 * 指向 main 分支的地址随时可能被替换成别的代码，且安装时无从发现。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const fileArg = args.indexOf("--file");
const presetFile = path.resolve(
  fileArg >= 0 ? args[fileArg + 1] : path.join(process.cwd(), "presets", "plugins.json"),
);

const data = JSON.parse(fs.readFileSync(presetFile, "utf8"));
const plugins = Array.isArray(data.plugins) ? data.plugins : [];

function sha256Of(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function download(url, dest) {
  execFileSync("curl", [
    "-fL", "--retry", "2", "--retry-all-errors",
    "--connect-timeout", "15", "--max-time", "180",
    "-o", dest, url,
  ], { stdio: ["ignore", "ignore", "pipe"] });
}

// 用 Gitee API 把 owner/repo 的当前 HEAD commit 取出来，用于把 raw/main 钉死
const headCache = new Map();
function headSha(owner, repo) {
  const key = `${owner}/${repo}`;
  if (headCache.has(key)) return headCache.get(key);
  let sha = "";
  try {
    const out = execFileSync("curl", [
      "-fsSL", "--max-time", "20",
      `https://gitee.com/api/v5/repos/${owner}/${repo}/commits?per_page=1`,
    ], { encoding: "utf8" });
    sha = JSON.parse(out)?.[0]?.sha || "";
  } catch {
    sha = "";
  }
  headCache.set(key, sha);
  return sha;
}

const tmpDir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "pin-presets-"));
let changed = 0;
let missing = 0;
let failed = 0;

for (const plugin of plugins) {
  const spec = plugin.spec || "";
  if (!/^https?:\/\//i.test(spec)) continue; // npm 包由 registry 保证不可变，跳过

  // 1) 钉死分支
  const floating = spec.match(/^(https?:\/\/[^/]+\/([^/]+)\/([^/]+))\/raw\/([^/]+)\/(.+)$/i);
  let url = spec;
  if (floating) {
    const [, base, owner, repo, ref, rest] = floating;
    // 已经是 40 位 commit sha 说明钉过了，跳过
    if (!/^[0-9a-f]{40}$/i.test(ref)) {
      const sha = headSha(owner, repo);
      if (!sha) {
        console.log(`  跳过（取不到 HEAD）: ${plugin.label || repo}`);
        failed += 1;
        continue;
      }
      url = `${base}/raw/${sha}/${rest}`;
      if (!checkOnly) {
        plugin.spec = url;
        changed += 1;
      }
      console.log(`  钉死: ${plugin.label || repo} -> ${sha.slice(0, 8)}`);
    }
  }

  // 2) 算并写入哈希
  const dest = path.join(tmpDir, String(Math.random()).slice(2) + ".tgz");
  try {
    download(url, dest);
    const hash = sha256Of(dest);
    fs.rmSync(dest, { force: true });
    if (plugin.sha256 !== hash) {
      if (!checkOnly) {
        plugin.sha256 = hash;
        changed += 1;
      } else {
        missing += 1;
        console.log(`  缺哈希: ${plugin.label || spec}`);
      }
      console.log(`  ${hash.slice(0, 16)}…  ${plugin.label || spec}`);
    } else {
      console.log(`  已一致: ${plugin.label || spec}`);
    }
  } catch (error) {
    failed += 1;
    console.log(`  失败: ${plugin.label || spec} — ${String(error.message).split("\n")[0]}`);
  }
}

fs.rmSync(tmpDir, { recursive: true, force: true });

if (checkOnly) {
  console.log(`\n检查完成：缺哈希 ${missing} 项，失败 ${failed} 项`);
  process.exit(missing || failed ? 1 : 0);
}

fs.writeFileSync(presetFile, JSON.stringify(data, null, 2) + "\n", "utf8");
console.log(`\n已写入 ${presetFile}：改动 ${changed} 处，失败 ${failed} 项`);