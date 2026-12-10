# DSH Console 1.6.3 审计报告

对象：Gitee `kaguyaliu/dsh-console-download` v1.6.3 发行包
范围：`dsh-console.js`（2296 行）、`ui.html`（1352 行）、`install.sh`、`bootstrap.sh`、`uninstall.sh`、`install.ps1`、`bootstrap.ps1`、`uninstall.ps1`、`presets/plugins.json`、Go 安装器 CLI
方式：静态审读 + 在本机实际运行验证

整体结论：主程序的鉴权和路径处理做得比较扎实，**没有发现可直接远程利用的漏洞**；问题集中在更新链路、安装脚本的校验降级，以及一批会导致用户卡住的可用性缺陷。

第二轮已把 14 项全部处理完，补丁 `patches/installer-and-console-fixes.patch` 覆盖 7 个文件。

---

## 一、严重（已修）

### 1. 自动更新只校验哈希，等同于不校验

`performUpdate()` 从同一仓库拉 `SHA256SUMS` 比对下载包。包和哈希同源，一起替换必然通过。而更新替换的是 `dsh-console.js` 本身，等于拿到仓库写权限即可投毒。

更隐蔽的是 `if (line)`：清单里找不到对应包名就跳过校验，**删掉那行哈希即可绕过**，连伪造都不用。

已改为 Ed25519 清单签名 + 内置公钥，fail-closed。详见 `SECURITY.md`。

### 2. `bootstrap.sh` 下载 Node.js 完全无校验

Windows 版 `bootstrap.ps1` 会拉 `SHASUMS256.txt` 校验，**Linux 版没有这一步**，`curl -fL` 下载完直接解压执行。走镜像或代理时中间人可以直接投毒二进制。

已修：加 SHA256 校验，官方清单拉不到就中止。

### 3. `bootstrap.ps1` 校验失败时静默跳过

原逻辑：

```powershell
if ($Expected) { ...校验... } else {
    Write-Warning "[bootstrap] 未能获取官方 SHA256，跳过校验"
}
```

拿不到哈希时只警告一句继续装。攻击者只要让 `SHASUMS256.txt` 拉取失败，就自动降级成无校验安装。

已修：改为 `throw`，拒绝继续。

---

## 二、中等（已修）

### 4. `uninstall.sh` 有 `rm -rf` 无护栏

```sh
rm -rf "$PREFIX"
```

`PREFIX` 来自 `DSH_CONSOLE_PREFIX` 环境变量，没有任何校验。误设成 `/` 或 `$HOME` 就是灾难。

已修：加白名单护栏（拒绝 `/`、`$HOME`、`/usr`、`/bin`、`/etc` 等），并要求目录里有 `dsh-console.js` 才认定为安装目录。

### 5. `uninstall.sh` 卸载后残留

- 不清理 `bootstrap.sh` 创建的 `~/.local/share/applications/dsh-console.desktop`，菜单里留一个点不开的图标
- 不停止正在运行的 `serve` 进程，卸载后进程继续占着 3088 端口

已修：清理桌面项 + 停掉残留进程。

### 6. 停进程不能用 `pkill -f`

修第 5 条时我第一版用了 `pkill -f "$PREFIX/dsh-console.js"`，实测**把执行卸载的 shell 自己杀了**（退出码 143）。因为 `pkill -f` 对整条命令行做子串匹配，而调用方的命令行里恰好包含这段路径。

最终实现改为遍历 `/proc/*/cmdline`，按参数精确匹配（`grep -Fxq`），并跳过 `$$` 和 `$PPID`。这个坑值得记：任何用 `pkill -f` 按路径匹配的脚本都有同样的自伤风险。

### 7. systemd 单元路径未加引号

```js
`ExecStart=${process.execPath} ${__filename} serve`
```

路径含空格时（如 `/home/John Doe/...`）`ExecStart` 会被拆成多个参数，服务起不来，且报错信息很难懂。

已修：加双引号，`Environment=HOME=` 同样处理。

---

## 三、低危 / 可用性（已修）

### 8. README 和安装脚本里的 npm 命令是错的

三处 `npm install -g @deepseek-ai/dsh` 全部失败：

```
npm error code ETARGET
npm error notarget No matching version found for @deepseek-ai/dsh@*.
```

原因：该包只发布了预发布版（`0.2.2-rc.5` / `0.2.3-alpha.4`），semver 的 `*` 范围按规范不匹配预发布版本，npm 找不到满足条件的版本。

已修：改为 `@deepseek-ai/dsh@latest`（走 dist-tag，不受 `*` 规则影响），涉及 `README.md`、`install.sh`、`install.ps1`、`dsh-console.js` 的 `installDsh()`。

顺带说明：这也是「安装器卡住不报错」的真实原因链——npm 先长时间解析依赖，再因为版本不匹配失败，而失败信息被 UI 吞掉了。

---

## 四、低危（已修，第二轮）

### 9. 插件供应链未固定

`presets/plugins.json` 里 5 个插件指向 `raw/main` 分支：

```
https://gitee.com/kaguyaliu/dsh-plugins/raw/main/plugins/dsh-better-sidebar-0.33.0.tgz
```

分支是浮动的，内容可随时被改，且没有任何哈希校验。插件以当前用户权限运行，能读文件、执行命令。

**已修**：全部改为按 commit sha 固定（`/raw/7e756890878871b2bf0d088625d196b8cecae27d/`，写死即可永久不变），并写入 `sha256` 字段。安装前先下载到 `~/.dsh-console/plugin-cache/` 校验哈希，一致才装、不一致直接丢弃并记失败。缺 `sha256` 的项会打警告，不静默放行。

维护用 `tools/pin-presets.mjs`：自动查 HEAD、把 `main` 换成 commit sha、下载算哈希写回配置，`--check` 模式可放进 CI。

### 10. 部分安装状态下会误判「已就绪」

`detectDsh()` 判定就绪的依据是「入口文件存在 + 能读到版本」。实测 npm 安装到一半时，`package.json` 已落盘但 `lib/bin.js` 还没写入，此时 `/api/status` 已经报 `dshReady: true` 和版本号。

**已修**：`detectDsh()` 现在要求拿到合法版本号才算就绪。同时收紧了 `dshVersionOf()`——原来直接取输出最后一行，残缺安装抛的 `Error: Cannot find module` 会被当成版本号，于是照样报就绪。现在只认 `\d+.\d+.\d+` 形式，且要求退出码为 0。

实测：把 `dshPath` 指向一个会抛异常的 js，改前 `dshReady: true`，改后 `false` 并给出可操作提示。

### 11. 入口路径缓存 60 秒且不失效

`dshEntryCache` 缓存 60 秒，期间卸载或更新 dsh 不会让缓存失效。影响很小，但排查问题时容易误判。

**已修**：命中缓存前先确认入口文件仍存在，不存在即作废；版本探测失败时也主动清缓存。

### 12. `parseCookies` 遇畸形输入抛异常

`decodeURIComponent` 在 cookie 含非法百分号编码时抛 `URIError`。已被外层 `route().catch` 兜住返回 500，不至于崩溃，但会更像一个故障。

**已修**：随第 13 条一并移除——`parseCookies` 整个函数不再存在，问题自然消失。

### 13. Cookie 鉴权是死代码

`authorized()` 会读 cookie `dsh_console_token`，但全代码库**没有任何地方设置这个 cookie**。前端实际用 `sessionStorage` + 请求头，这条分支永远走不到。

影响：无安全风险（反而更安全，没有 cookie 就没有 CSRF 面），只是代码残留。

**已修**：删掉 cookie 分支，`authorized()` 只认 `x-dsh-console-token` 请求头。

实测：请求头带 token → 200；只带同名 cookie → 401（改前是 200）；畸形 cookie（`a=%zz`）→ 200 不再 500。

### 14. 更新解压未校验归档结构

`tar -xzf` 直接解压到 stage 目录。GNU tar 会跳过绝对路径和 `..` 成员，实际风险有限；但既然是更新链路，建议加一层「解压后仅允许预期文件名」的白名单。

**已修**：新增 `assertArchiveSafe()`，解压后遍历整棵树，拒绝符号链接、设备/管道等非常规文件、越出 stage 的相对路径。

实测：正常包通过；塞一个指向 `/etc/passwd` 的软链，被拦下并报出文件名。

---

## 五、验证过的、确认没问题的部分

| 检查项 | 结果 |
|---|---|
| 静态资源路径穿越 | 安全。`/assets/..%2f..%2fconfig.json` 等 4 种变体均返回 404 |
| 未授权访问 API | 安全。无 token 返回 401 |
| 鉴权比较 | 安全。`safeEqual` 定长比较，防时序攻击 |
| 配置文件权限 | 安全。`config.json` 写入即 `0600` |
| 监听地址 | 安全。默认只绑 `127.0.0.1`，`0.0.0.0` 被显式拒绝 |
| 请求体大小 | 安全。限制 1MB，超限即断开 |
| 命令注入 | 未发现。全部走 `spawn` 数组传参，无 `exec`/`eval` |
| 端口校验 | 安全。限定 1-65535 整数 |
| 异常处理 | 安全。路由层 `.catch` 兜底，不会因单请求崩溃 |

---

## 六、修复清单

补丁：`patches/installer-and-console-fixes.patch`（453 行，涉及 7 个文件）

```bash
cd <解压后的 dsh-console 目录>
patch -p1 < patches/installer-and-console-fixes.patch
```

已验证：补丁可在 1.6.3 原始发行包上干净应用，应用后 `sh -n`、`node --check`、`plugins.json` JSON 解析全部通过。

第二轮的实测记录：

| 场景 | 结果 |
|---|---|
| 请求头带 token | 200 |
| 只带同名 cookie | 401（改前放行） |
| 畸形 cookie `a=%zz` | 200（改前 500） |
| 残缺 dsh 入口的 `dshReady` | false（改前 true） |
| 未安装 dsh 的 `dshReady` | false，提示「未找到 dsh」 |
| 更新包含符号链接 | 拒绝并报文件名 |
| 插件哈希与配置比对 | 一致；错误哈希会被拒 |
| `/api/status` `/api/config` `/api/health` `/` 冒烟 | 全 200，日志无异常 |

| 文件 | 修改 |
|---|---|
| `dsh-console.js` | 更新验签、npm 包规格、systemd 引号 |
| `bootstrap.sh` | Node.js 下载加多源重试 + SHA256 校验 |
| `bootstrap.ps1` | 校验失败改为拒绝安装 |
| `uninstall.sh` | rm 护栏、精确停进程、清理桌面项 |
| `install.sh` / `install.ps1` | npm 命令改 `@latest` |
| `presets/plugins.json` | 插件地址钉到 commit sha，补 sha256 |
| `tools/pin-presets.mjs` | 新增：自动钉版本 + 算哈希（`--check` 可进 CI） |
| `dsh-console.js`（第二轮） | cookie 死分支移除、就绪判定加版本探测、入口缓存自校验、更新包解压加结构白名单、插件安装前校验哈希 |

---

## 七、优先级建议

1. **立刻**：应用补丁、跑 `release.mjs init` 生成密钥、发 1.6.4 并签名
2. **每次改插件**：跑 `node tools/pin-presets.mjs`，把哈希更新进配置

代码里已无待修项。剩下的只有发布流程上的顺序要求：新包必须用同一把私钥签名，否则老客户端会拒绝更新。

代码签名证书（Authenticode）优先级最低——清单签名已经覆盖了最危险的攻击面，exe 签名只影响首次安装的观感。