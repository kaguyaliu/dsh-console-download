# DSH Console 1.6.3 审计报告

> 这份报告是滚动记录：从 1.6.3 起每轮复查追加一节，所以后面的章节对应更高的版本。章节编号按写作顺序排，早期有两节（九、十：修复清单与优先级建议）是在十一、十二之后补的，序号因此不连续，内容没有缺漏。要快速定位，直接搜版本号（如"产出 1.7.0"）。

对象：Gitee `kaguyaliu/dsh-console-download` v1.6.3 发行包
范围：`dsh-console.js`（2296 行）、`ui.html`（1352 行）、`install.sh`、`bootstrap.sh`、`uninstall.sh`、`install.ps1`、`bootstrap.ps1`、`uninstall.ps1`、`presets/plugins.json`、Go 安装器 CLI
方式：静态审读 + 在本机实际运行验证

整体结论：主程序的鉴权和路径处理做得比较扎实，**没有发现可直接远程利用的漏洞**；问题集中在更新链路、安装脚本的校验降级，以及一批会导致用户卡住的可用性缺陷。

三轮累计处理 22 项。第四轮补了 56 个用例的测试套件，并靠测试又抓出 1 项遗留缺陷。补丁现覆盖 11 个文件。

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

## 五、第三轮：逐行复查（新增修复）

第一、二轮是带着已知线索去查的，这一轮是通读 2355 行主程序和 1352 行前端，找的是「没报错但行为不对」的问题。以下 8 项已修。

### 15. token 每次重启都变（高）

`loadConfig()` 里：

```js
if (!config.token) config.token = crypto.randomBytes(24).toString("base64url");
if (!fs.existsSync(CONFIG_FILE)) writeJson(CONFIG_FILE, config);
```

配置文件存在但里面没有 `token` 字段时（老版本配置、手改过、写盘失败过），每次启动都会新生成一个 token，而且**不写回文件**。表现是：重启后浏览器里存的 token 全部失效，而启动日志打印的又是一个马上会变的临时值。

已修：生成后立即落盘。实测两次启动 token 保持一致。

### 16. 一键配置里的安装命令仍是裸包名（高）

第二轮把 `installDsh()`、`install.sh`、`install.ps1` 都改成了 `@latest`，但 `setupEnvironment()` 里还有一处：

```js
spawnSync(npm, ["install", "-g", "@deepseek-ai/dsh", ...])
```

也就是说点「一键配置」依然会 ETARGET 失败。同一个 bug 修了三处漏了第四处，这处是一键配置的主路径，比前面几处更常被触发。

已修：统一走 `DSH_CONSOLE_DSH_SPEC || "@deepseek-ai/dsh@latest"`。同时把面上所有提示文案里的 `npm install -g @deepseek-ai/dsh` 一并补上 `@latest`。

### 17. 配置保存失败时部分设置已生效（中）

`applyConfig()` 是边校验边赋值的。`{"host":"127.0.0.2","proxy":{"port":99999}}` 这种请求，host 校验通过先写进去了，proxy.port 校验失败才抛错——返回「保存失败」，但内存里的 host 已经改成 127.0.0.2，且没落盘。下次重启又变回去，中间这段时间状态是乱的。

已修：在副本上算完整结果，全部校验通过再一次性 `Object.assign` 写回。实测同一请求后 `host` 仍是 `127.0.0.1`、`proxy.enabled` 仍是 `false`。

### 18. macOS 上永远无法停止 dsh（中）

`pidMatchesDsh()` 只读 `/proc/<pid>/cmdline`。macOS 没有 procfs，读不到内容直接返回 false，于是 `stopDsh()` 一直判定「PID 文件指向的进程已不是当前 dsh」并拒绝执行——在 macOS 上只能手动 kill。

已修：Linux 走 `/proc`，其他系统退回 `ps -p <pid> -o command=`。

### 19. `assertArchiveSafe` 误拒合法文件（低）

`rel.startsWith("..")` 会把名为 `..foo` 的普通文件当成路径穿越。已改为精确判断 `..` 与 `../` 前缀。实测含 `..foo` 的合法包通过、软链仍被拦。

### 20. `--port abc` 直接崩（低）

```js
if (options.port) config.consolePort = Number(options.port);
```

`Number("abc")` 是 NaN，`server.listen(NaN)` 抛 `ERR_SOCKET_BAD_PORT`，而错误信息里看不出是参数问题。`70000` 同样。

已修：走 `isValidPort()`，报 `--port 无效: abc（应为 1-65535 的整数）`。

### 21. dsh 未就绪时给出了误导性的 Node 要求（低）

`nodeCompatibility("")` 返回 `required: "22.0.0"`——dsh 都没装，却告诉你「要求 Node >= 22，满足」。已改为版本未知时返回 `unknown: true`，`doctor` 显示「Node 要求: 未知（dsh 未就绪）」。

### 22. token 留在地址栏（低）

前端把 token 存进 sessionStorage 后没有清理 URL，`?token=...` 会进浏览历史，点外链时还可能随 Referer 发出去。已加 `history.replaceState`，读取后立刻抹掉。

---

## 六、第三轮实测记录

| 场景 | 结果 |
|---|---|
| 连续两次启动，token | 一致（改前每次不同） |
| 提交「host 合法 + proxy.port 非法」 | 返回错误，host 与 proxy.enabled 均未改动 |
| `serve --port abc` / `--port 70000` | 明确报参数错误，不再抛 ERR_SOCKET_BAD_PORT |
| `doctor`（dsh 未安装） | 「Node 要求: 未知（dsh 未就绪）」 |
| 含 `..foo` 的更新包 | 通过（改前误拒） |
| 含软链的更新包 | 仍被拦截 |
| 10 个 GET 接口 + 首页 | 全 200 |
| 未授权 / 静态穿越 / 畸形 JSON / 未知接口 | 401 / 404 / 400 语义 / 404 |
| 服务端日志 | 无 error、无 unhandled |

---

## 七、第四轮：测试套件

写了 `test/console.test.js`（609 行，56 个用例，14 组），只依赖 Node 标准库，不联网、不需要装 dsh。

```bash
node --test test/console.test.js
# 或者（发行包内）
npm test
```

覆盖范围：

| 组 | 用例数 | 内容 |
|---|---|---|
| 版本比较 | 2 | 版本补齐、预发布版比较、空值 |
| 口令与 Basic Auth | 4 | scrypt 加盐、错误口令、含冒号的口令、畸形头 |
| 配置保存 | 6 | 原子性、落盘、权限 600、token 持久化 |
| 参数校验 | 2 | 端口范围、拒绝通配地址 |
| dsh 就绪判定 | 4 | 未安装、入口损坏、文件缺失、版本未知 |
| 启动参数 | 3 | 基础参数、反代注入、老版本降级 |
| 日志与地址 | 2 | tail、token 提取 |
| 归档校验 | 4 | 正常、`..foo`、软链、FIFO |
| 更新验签 | 3 | 缺签名、签名无效、内容被改 |
| 预设清单 | 3 | 钉 sha、64 位哈希 |
| HTTP 接口 | 14 | 鉴权、cookie 拒绝、穿越、畸形 JSON、原子保存 |
| CLI | 4 | version/config、非法端口、doctor |
| 卸载护栏 | 4 | `/`、HOME、非安装目录、不误杀调用方 |
| 安装脚本 | 4 | 语法、SHA256 强制、无跳过分支、`@latest` |

**测试确实抓到了新 bug。** 写「token 落盘后重复读取保持一致」这条时才发现，第二轮的修法并不完整：`defaultConfig()` 里预先 `crypto.randomBytes()` 生成了 token，于是 `loadConfig()` 里 `if (!config.token)` 永远为假——配置文件缺 `token` 字段时，token 依旧只在内存里，重启就变。正确做法是 `defaultConfig()` 不再生成，由 `loadConfig()` 生成并落盘。

对照数据：同一套测试跑原始 1.6.3，**31 通过 / 21 失败 / 4 跳过**；跑修复后的树，**56 全通过**。失败的 21 条正好覆盖三轮修过的行为。

### 测试自身的安全设计

第一版把「拒绝卸载 HOME」用例写成 `runUninstall(os.homedir())`，对着**未修复**的构建跑时，`uninstall.sh` 真的执行了 `rm -rf $HOME`——沙箱里的家目录被删掉一部分（`~/.dsh-console`、`~/.config`、便携 Node 全没了）。测试代码把被测代码的破坏性当成假设，是要出事的。

现在做了两层防护：

1. 所有卸载用例强制传 `HOME=<临时目录>`，被测脚本再坏也只炸临时目录；
2. 执行前检查脚本里是否含护栏字符串，没有就 `t.skip`，绝不真的跑 `rm -rf /`。

跑基线版本时现在是 `31 通过 / 21 失败 / 4 跳过`，跳过的那 4 条就是卸载用例。

### 端到端

用发布包里的 `dsh-console-1.6.3-linux-x64-installer -dir <临时目录> -no-start -yes` 实装一遍，再启动控制台并打接口：

```
SHA256 校验通过 → 释放 Node.js → 已安装启动器
/ 200、/api/health 200、/api/status 200、/api/doctor 200
```

安装器本身可用，控制台可启动。

---

## 十一、第五轮：发布与端到端验证

打 1.6.4 时把整条更新链路真跑了一遍（本地模拟 Gitee Release API，用真密钥签名），又发现两个只有真跑才会暴露的问题。

### 23. 更新重启后端口回退（中）

用 `dsh-console serve --port 3090` 启动时，`--port` 只改内存里的 `config.consolePort`，不写回配置文件。更新包应用完、进程重启时读配置，于是掉回默认的 3088——用户原来那个地址直接失联。测试时更明显：3088 被别的进程占着，新进程 `EADDRINUSE` 起不来，控制台就此消失。

已修：`restartArgs()` 把 `serve` 后面的参数透传给 `APPLY_SCRIPT`，重启时原样带上。

### 24. 回滚会被自动更新立刻覆盖（中）

回滚成功后进程重启，5 秒后启动检查发现远端版本更高，按 `updateMode: force` 又升级回去。用户看到的「已回滚到 1.6.4」在十几秒内被推翻，等于回滚功能不存在。

已修：回滚时写入 `holdVersion` / `holdUntil`（24 小时），期间自动更新跳过该版本；手动检查仍可更新，`/api/update` 会把 hold 信息返回出来。

### 端到端验证结果

| 场景 | 结果 |
|---|---|
| 1.6.4 → 1.6.5 自动更新 | 文件与版本号更新，重启后仍在原端口 3087，接口 200 |
| 签名正常 | 通过 |
| 更新包被篡改（追加 1 字节） | 拒绝：`更新包哈希校验失败`，版本保持不变 |
| 清单被改 / 删行 / 换签名 / 缺签名 | 全部拒绝（单元级） |
| 回滚 | 回到 1.6.4，端口不变，24 小时内不被自动升回 |
| 发布包签名自检 | `release.mjs verify` 全绿 |

1.6.4 发行包已生成并签名：

- `releases/dsh-console-1.6.4.tar.gz` / `.zip`
- `releases/SHA256SUMS` + `SHA256SUMS.sig`
- 公钥指纹：`CA:0E:9C:15:BB:D4:AF:51:D0:88:35:FB:8A:B8:87:F5:F6:4D:61:72:58:81:63:54:2F:A7:A5:BF:BE:28:69:7A`

---

## 十二、验证过的、确认没问题的部分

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

## 九、修复清单

补丁：`patches/installer-and-console-fixes.patch`（1330 行，涉及 11 个文件，含测试套件）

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
| `dsh-console.js`（第三轮） | token 落盘、一键配置包名、配置原子保存、macOS 进程识别、路径前缀误判、CLI 参数校验、Node 要求提示 |
| `ui.html` | token 用完从地址栏清除 |
| `README.md` | 安装命令补 `@latest` |
| `test/console.test.js` | 新增：56 个用例，`npm test` 可跑 |
| `package.json` | 测试脚本指向套件，`files` 带上 `test` |

---

## 十、优先级建议

1. **立刻**：应用补丁、跑 `release.mjs init` 生成密钥、发 1.6.4 并签名
2. **每次改插件**：跑 `node tools/pin-presets.mjs`，把哈希更新进配置

代码里已无待修项。剩下的只有发布流程上的顺序要求：新包必须用同一把私钥签名，否则老客户端会拒绝更新。

代码签名证书（Authenticode）优先级最低——清单签名已经覆盖了最危险的攻击面，exe 签名只影响首次安装的观感。
## 十三、第四轮复查（1.6.5）

这一轮换了打法：不再只读代码判断逻辑，而是真去跑脚本、真去发坏请求，看它怎么坏。

### 13.1 安装脚本的升级路径

前几轮只验证了"全新安装能装上"，没验证"再装一次"。实测两个平台的第二次安装都有问题：

| 场景 | 现象 | 结论 |
| --- | --- | --- |
| macOS 首次安装 | 下载到 linux-x64 的 Node 包，解压正常但执行报 `cannot execute binary file`，最终提示"Node.js 版本过低 v0" | 包名写死 `-linux-`，改为跟随 `uname -s` |
| Windows 二次安装 | `Copy-Item -Recurse` 拷进已存在的目录，生成 `presets\presets\`，插件页为空 | 改为先 `Remove-Item` 再拷 |
| Linux 二次安装 | `cp -r presets` 是合并语义，上游删掉的预设文件永久残留 | 改为先 `rm -rf` 再拷 |
| 在安装目录内跑 `install.sh` | `cp: are the same file` + `set -e` → 安装中断 | 检测同目录后跳过复制 |

实测方式：把 `install.sh` 跑两遍到同一个临时前缀，并在中间手动塞一个 `presets/old-preset.json`，确认第二遍后该文件消失且没有多出 `presets/presets`。

### 13.2 HTTP 请求的失败分支

正常路径都测过了，异常路径几乎全是空的。逐条补：

- `readBody` 超限时 `reject` 后立刻 `req.destroy()`——客户端只看到连接重置，拿不到任何状态码。改为 413，并在响应后关连接。
- `readBody` 只监听 `end`。客户端发一半断开时 `end` 永不触发，Promise 永远 pending，handler 闭包跟着泄漏。补 `close`/`error` 收尾。
- `httpGetText`（拉更新元数据）没有体积上限，发布源返回超大响应直接吃满内存。加 2MB。
- `httpDownload`（拉更新包）没有失败清理：响应中断时写流不关闭、半截文件留在磁盘上、Promise 永不 settle。改为 `unpipe` + 销毁 + `unlink`，并加 200MB 上限。
- 畸形 JSON 从 500 改为 400（语义正确性）。

### 13.3 反代的启停一致性

UI 上点"停止反代"会先 `POST /api/config` 保存 `enabled: true`（因为表单里那个勾还勾着），再 `POST /api/proxy {action:"stop"}`。进程是停了，但配置里 `enabled` 仍为 `true`，而控制台启动时有一段 `if (config.proxy.enabled) startProxyAction()`——下次重启反代自己就回来了。用户视角是"我明明关了"。

修法两处：服务端在 stop 分支把 `enabled` 落盘为 `false`；前端停止时同步取消勾选，避免表单把旧值又写回去。

### 13.4 测试

用例 58 → 63，新增 5 条：

- 超大请求体返回 413 而不是掐断连接
- 客户端发一半断开后，控制台仍能正常响应下一个请求
- 停止反代后 `/api/config` 里 `proxy.enabled === false`
- `bootstrap.sh` 不再写死 linux 包名（静态断言）
- `install.ps1` 复制目录前先删除（静态断言）

```bash
node --test test/console.test.js   # 63 passed
```

### 13.5 本轮没改的东西

- `portOwner()` 每次状态查询都会 `spawn` 一次 `ss`，前端 5 秒轮询一次。属于开销而非缺陷，加缓存会引入"进程已换、PID 还是旧的"这类误判，暂不动。
- 反代只校验首个请求的 Basic 认证，后续 keep-alive 请求不再校验。设计如此（否则 WebSocket 无法透传），连接本身已认证过，可接受。
- `uninstall.sh` 的目录白名单依赖 `dsh-console.js` 存在性判断，理论上用户可以在任意目录放一个同名文件骗过它——但那需要用户自己主动构造，且删除范围就是用户指定的 `PREFIX`。

## 十四、第五轮复查（1.6.6）

这一轮盯的是"很难在当场发现"的问题：要积累一段时间才出现的计数、失败之后怎么善后、平台判断走错分支。

### 14.1 子进程起不来 = 整个控制台退出

`child_process.spawn()` 在二进制不存在（ENOENT）、权限不足（EACCES）时会异步抛 `error` 事件。**没有监听器时，Node 直接把它抛到顶层**，进程退出。实测：

```bash
$ node -e 'require("child_process").spawn("dsh-no-such-xyz",[])'
node:events:497  Error: spawn dsh-no-such-xyz ENOENT   ← 退出码 1
```

控制台里有五处 `spawn`，全部没接 `error`：安装 dsh、一键配置、插件更新、更新应用脚本、回滚。也就是说 `npm` 的路径只要因为任何原因失效，用户点一下"安装"就是网页失联 + 后台进程消失。

修复：统一 `guardSpawn(child, label, onError)`，写日志 + 把状态位改成失败。

### 14.2 macOS 的开机自启是空操作

`installService()` 不区分平台，非 Windows 一律往 `~/.config/systemd/user` 写 unit，然后跑 `systemctl --user`。macOS 上这两个都不存在：文件写下去了，`spawnSync` 返回 null，最后提示用户"请手动执行 systemctl daemon-reload"。用户照着做只会看到 command not found。

修复：新增 `IS_MAC`，darwin 分支生成 `~/Library/LaunchAgents/io.dsh.console.plist`，`launchctl unload` 后 `launchctl load -w`；卸载走对应的 `launchctl unload -w` + 删文件。

### 14.3 崩溃自动重启：三个独立的失效点

1. **配额不衰减**。`restartAttempts` 只在手动启动时清零，dsh 正常运行时不清。零散崩 5 次（可能横跨一个月）之后第 6 次直接放弃，界面仍显示"监控中"。
2. **放弃后不可恢复**。放弃时 `clearInterval(watchdogTimer)`，手动启动虽然清了 `watchdogGaveUp`，但定时器已经没了，之后再崩还是不会重启，只能重启控制台。
3. **改设置不生效**。`startWatchdog` 只在 `serve` 里调用一次，而且 `if (!config.restartOnCrash) return` 读的是启动时的值。用户在设置页开关"崩溃自动重启"，实际要重启控制台才生效，界面上没有任何提示。

修复：定时器改单例常驻、每轮现读 `config.restartOnCrash`、运行超过 3 分钟清零计数、保存配置后立即重新挂载。

### 14.4 更新失败后没法收拾

`apply.js` 的拷贝循环没有 try/catch。中途失败（磁盘满、权限、路径冲突）时：旧控制台已经被 `process.exit` 结束，文件处于半新半旧，脚本自己写一行日志就退出了。用户手上是一个既起不来、又说不清是什么版本的目录。

修复：失败时从刚生成的 `backup/` 整目录还原，并把 "已从备份还原到更新前版本" 写进 `apply.log`。

测试方式：构造一个 stage 目录，让 `ui.html` 在包里是目录、在安装目录里是文件，`cpSync` 必然失败；断言失败后 `dsh-console.js` 仍是旧内容、日志里有还原记录。

### 14.5 --port 在省略 serve 时仍然丢

上一版的 `restartArgs()` 是 `argv[0] === "serve" ? argv.slice(1) : []`。但 `serve` 是默认命令、可以省略：`dsh-console --port 3087` 时 `argv[0]` 是 `--port`，整个数组返回空，更新重启又回到 3088。上一版的端到端测试恰好用的是带 `serve` 的写法，所以没暴露。

修复：按参数名挑 `--port` / `--host`，同时支持 `--port 3087` 与 `--port=3087`。用 `vm` 直接调这个函数覆盖四种写法。

### 14.6 反代停止后的上游连接泄漏

`stopProxy()` 遍历 `proxyState.sockets` 销毁客户端连接，再 `server.closeAllConnections()`。但 `client.pipe(upstream)` 不会把 `destroy` 传给对端，发往 dsh 的连接要等 dsh 自己关。频繁启停反代时这些连接会攒着。

修复：上游 socket 建立后登记进同一个集合，`close` 时移除。

### 14.7 测试与冒烟

用例 63 → 70。另外把 1.6.6 的 tar 包解到干净目录实跑：`version` 输出正确，`serve --port 3099` 起得来，带 token 的 `/api/status` 返回 `ok: true`、版本 1.6.6，首页 200。

### 14.8 已知未修

- `apply.js` 用 `cpSync(force)` 覆盖，不会删除新版本里已移除的文件（与 `install.sh` 同类问题，但更新包结构稳定，暂不动）。
- 反代仍固定连 `127.0.0.1`，dsh 只监听 `::1` 时不通。
- 预设插件从本地缓存 tarball 安装，profile 里记的是 `file:` 路径；清空 `~/.dsh-console/plugin-cache` 后重新安装会失败，需要重新走一键配置。属于已知限制，记在文档里而不是悄悄改行为。

## 十五、第六轮复查（1.6.7）

这一轮有两类问题：界面上给了开关但代码里没接线，以及"平时不出事、出事就丢一大片"的持久化。

### 15.1 "Node 路径"是死配置

`resolveNodePath()` 在源码里存在，`grep` 全文件只有它自己的定义、参数校验和写入配置三处，**没有任何调用点**。意味着：

- dsh 永远用控制台自己的 `process.execPath` 启动，设置里填的路径毫无作用；
- `nodeCompatibility()` 固定拿 `process.version` 判断，用户把路径指到 Node 24.9 之后，界面照样报"需要 24.9+"，而且启动还会被 `startDsh()` 里的版本检查拦下。

实测（改动前）：控制台跑在 v22.23.4，`nodePath` 设为 v24.9 的二进制，`/api/status` 仍返回 `nodeVersion: v22.23.4`。

修复后同一操作返回 `v24.9.0` 且 `nodePath` 指向配置值。接线点包括：`dshCommand()`（启动和 `--version` 探测）、`runDshSync()`（`--dump-config` 与插件安装）、`dshEnv()` 的 `PATH`、以及所有兼容性判断。新增 `activeNode()` 统一取"真正要用的 node 可执行文件 + 版本"。

### 15.2 config.json 写一半就全没了

`writeJson()` 是 `fs.writeFileSync(file, text)` 直接覆盖。这个文件里装着 token、端口、反代密码哈希、各项开关。写到一半被杀（更新重启、OOM、断电），文件就是半截 JSON：

- `loadConfig()` 解析失败 → 静默回退默认值；
- token 重新生成 → 用户浏览器里存的所有链接失效；
- 反代、端口、包路径配置一起消失。

修复：`openSync(tmp) → write → fsync → close → rename`，rename 是原子操作，读到的永远是完整文件；随后同步一份 `config.json.bak`，主文件解析失败时自动恢复。

测试：子进程里写入配置 → 把主文件改成 `{"token": "trunc` → 重新 `loadConfig()`，断言 token 和端口都还在。

### 15.3 更新检查没有超时 → 永久锁死

`httpRequest()` 只有重定向处理，没有 socket 超时。发布源（Gitee API 或自建）只要接受连接却不回包：

1. `httpGetText()` 的 Promise 永不 settle；
2. `checkForUpdate()` 的 `finally` 永远不执行，`updateBusy` 一直是 `true`；
3. 之后所有 `checkForUpdate` 调用在函数第一行就 `return updateState()`，包括用户手动点的"检查更新"——表现为按钮点了没反应、"上次检查"时间再也不变。

修复：请求带 20 秒 socket 超时（`DSH_CONSOLE_HTTP_TIMEOUT` 可调），外层再加 30 秒 `withTimeout` 兜底，重定向时保证 handler 只被调用一次。

实测：`net.createServer(() => {})` 建一个永不回包的服务器，`checkForUpdate` 20 秒后返回 "请求超时（20 秒）"，第二次调用 1.5 秒内（用 1.5s 超时参数）正常进入而不是被锁挡住。

> 顺带一提：写这条测试时踩了个坑——测试套件全局设了 `DSH_CONSOLE_DISABLE_UPDATE=1`，子进程继承了它，导致 `checkForUpdate` 第一行就返回，测试假通过（47ms 就"完成"了）。已改为在子进程环境里删掉该变量。

### 15.4 端口占用报原始错误

`startConsole()` 直接把 `server.listen` 的错误往外抛，用户看到的是 `listen EADDRINUSE: address already in use 127.0.0.1:3088`。改成中文提示并给出换端口的命令；`EACCES` 单独提示权限问题。

### 15.5 测试与冒烟

用例 70 → 75。冒烟：1.6.7 的 tar 包解到干净目录，`serve --port 3111` 起来，`/api/status` 返回 `ok: true`、版本 1.6.7，配置目录里正常出现 `config.json` 与 `config.json.bak`。

### 15.6 仍已知未修

- 反代固定连 `127.0.0.1`，dsh 监听 `::1` 时不通（需要在设置里加"上游地址"）。
- `apply.js` 覆盖时不删除新版本已移除的文件。
- 插件从本地缓存 tarball 安装，profile 里记的是 `file:` 路径，清缓存后需重新一键配置。

## 十六、发行版一致性核对（2026-12-11）

用户要求确认 releases 里的包就是当前最新的构建。逐项核对结果：

| 检查项 | 方法 | 结果 |
| --- | --- | --- |
| 工作树/远端同步 | `git rev-parse HEAD` vs `git ls-remote origin main` | 均为 `8bb5eac`，工作树干净 |
| tar 与 zip 内容一致 | 分别解包后 `diff -r` | 一致 |
| 清单哈希 | `sha256sum -c SHA256SUMS` | 10 个文件全 OK |
| 清单签名 | `release.mjs verify` | 通过 |
| 包内是否含最新修复 | grep `activeNode` / `fsyncSync` / `HTTP_TIMEOUT` / `guardSpawn` / `launchctl` / `EADDRINUSE` / `uname -s` 等标记 | 全部命中，且 `bootstrap.sh` 有 `uname -s` 平台判断 |
| 包内自带测试 | 在解包目录直接 `node --test` | 75 用例全过 |
| 从仓库补丁重建 | 1.6.3 基线 + `patches/installer-and-console-fixes.patch` + 改版本号 | `dsh-console.js`、`ui.html`、4 个安装脚本、`presets/plugins.json` 与实际发行包 **逐字节一致** |

### 16.1 顺带修掉的一个隐患

比对时发现：**源码树里 `UPDATE_PUBKEY` 的默认值是另一把公钥**（`vrd3aVV0…`），而实际发布用的签名公钥是 `6BP9nv…`。发行包里是对的（每次都跑 `inject-pubkey.mjs`），但任何人（包括以后的我）如果直接从"打了补丁的源码"构建而不跑注入，就会内嵌一把错的公钥——所有已安装客户端会拒绝更新，且只能靠改代码重新内置公钥来救。

已把源码树的默认值改成发布公钥并重新生成补丁，现在"打补丁 → 构建"不需要额外步骤也能得到正确的公钥。重新验证：重建产物与实际发行包逐字节一致。

发行包本身未变，因此没有重新签名、没有升版本号。

## 十七、功能实测（2026-12-11，针对 1.6.7 发行包）

不看代码，把 1.6.7 的 tar 包解到干净目录真跑一遍，逐个功能对表。

### 17.1 通过的项

| 类别 | 项 | 结果 |
| --- | --- | --- |
| CLI | `version` / `config` / `help` / `doctor` / `status --json` | 输出正常，`doctor` 在 dsh 未装时准确报"未就绪"而非误报可用 |
| CLI | `serve --port abc` | 退出码 1，"端口必须 1-65535" |
| 鉴权 | 无 token / 错 token | 401 + 中文提示；轮换后旧 token 立即 401、新 token 200，且已落盘 |
| 只读接口 | status / doctor / logs / config / plugins / update / diagnostics / setup / logs/download | 全部 `ok: true` |
| 写接口 | `/api/service` 非法 action | "action 必须为 start / stop / restart" |
| 写接口 | `/api/config` 非法端口、非法反代端口 | 被拒且不落盘（前后对比 `host`、`proxy.enabled` 未变） |
| 写接口 | `/api/logs/clear` | "日志已清空" |
| 写接口 | `/api/update/check` | 打到真实 Gitee API，返回 `latest: 1.6.3`，`available: false`（当前 1.6.7 更高，不会降级） |
| 反代 | 起假上游做端到端 | 无凭据 401、错密码 401、正确凭据 200 且原样转发路径与 `Authorization` |
| 静态资源 | `/assets/donate/*.jpg|png` | 200，类型正确；`/assets/../config.json`、`/assets/%2e%2e/...`、目录列表均 404 |
| 边界 | `/api/logs?lines=0 / -5 / abc / 99999` | 分别夹到 200 / 200 / 200 / 300（上限 1000），不报错 |
| 边界 | `/api/nope` | 404 + `ok: false` |
| 一键配置 | 用不存在的版本号触发快速失败 | 立即返回"已开始"；并发第二次被拒；12 秒后 `running: false`、`done: false`，`error` 字段带完整 npm 报错，日志落盘 |
| 前端 | `$("id")` 引用 vs `id="…"` | 全部存在，无空引用 |
| 前端 | `<use href="#i-…">` | 图标全部有定义 |
| 前端 | 导航项 / 页面区块 / `pageMeta` | 六项一一对应（service、logs、plugins、settings、proxy、donate） |

### 17.2 发现并修掉的问题

**① 点"启动反向代理"先把 dsh 重启一遍，再报"域名没填"**

实测：`POST /api/proxy {action:"start"}` 在反代配置全空时返回的是 **"未找到 dsh…"**，而不是"请先启用反向代理"——说明它先去动 dsh 了。

读 `startProxyAction()` 确认顺序：

```
getStatus → 未运行则 startDsh / 已托管则参数不一致就 stopDsh+startDsh → 最后 startProxy()（才开始校验配置）
```

后果比"报错顺序难看"严重：dsh 已在跑且反代参数（`--public-url`、`--trusted-host`）与期望不一致时，用户点一下"启动反代"，dsh 被停掉重启、所有会话中断，然后才被告知"请设置 Basic Auth 用户名和密码"。

修复：抽出 `validateProxyConfig()`，在 `startProxyAction()` 第一行就调用；`startProxy()` 内保留同一份校验（防止其它调用方绕过）。

**② dsh 没装时"更新插件"先回成功再失败**

`/api/plugins/update` 不检查前置条件直接 `spawn` 子进程，接口先回"已开始更新插件"，2 秒后状态里才出现"未找到 dsh"。改为路由里先 `detectDsh()`，立刻返回原因。

### 17.3 需要注意的非代码问题

`/api/update/check` 打真实 Gitee API 返回 `latest: 1.6.3`——说明 **Gitee Release 上只发布了 1.6.3**，1.6.4–1.6.8 都还没上传。仓库 `releases/` 目录里文件齐全、签名正确，但客户端读的是 Release API，因此：

- 现在装的 1.6.3 用户不会收到任何更新提示；
- 1.6.4 起引入的"必须验签"策略还没经过真实用户验证（本地端到端测过，但没走过 Gitee CDN）。

这块要等发布动作，不是代码问题。

### 17.4 测试与产物

用例 75 → 76。1.6.8 已打包签名，回归确认：`/api/proxy` 现在返回"请先启用反向代理"，`/api/plugins/update` 立刻返回"未找到 dsh"。

## 十八、第七轮：卸载与配置路径复查（2026-12-11，产出 1.6.9）

这一轮只看前六轮没细读的部分：`readAccessUrl` / `onlineUrl` / `dshArgs` / `proxyCertInfo` / `statusCommand` / `applyConfig` / `ui.html` 前 700 行 / `uninstall.sh` / `bootstrap.ps1`。结论是前面的安装与更新链路已经比较稳，**问题集中在"卸载"和"改配置"这两条没人走过的路上**。

### 18.1 卸载之后进程还活着（最严重）

`uninstall.sh` 里停进程那段的判断写反了：

```sh
[ "$pid" = "$$" ] || continue     # 只有 pid 等于自己才往下走，其余全跳过
```

本意是"跳过自己和父进程"，实际变成"除了自己都不管"。这段从加进来就没生效过——程序目录删掉了，`dsh-console.js serve` 还在跑、端口还占着，用户只能重启系统或者手动 kill。

实测复现：卸载后 `ss -lptn 'sport = :3161'` 仍显示监听，`ps` 里进程在。修为：

```sh
if [ "$pid" = "$$" ] || [ "$pid" = "$PPID" ]; then continue; fi
```

再实测：输出"已停止进程 1424"，端口释放、进程消失。

### 18.2 反代监听地址完全不校验

`proxy.host` 直接写进配置。填 `abc` 也能保存成功，直到下次 `server.listen` 才抛 `ENOTFOUND`，而那时错误信息里看不出是哪个字段的问题。新增 `isValidProxyHost()`：允许 `0.0.0.0`、`::`（本来就是给对外用的）和任意合法 IPv4/IPv6，域名与乱串一律拒绝、不落盘，顺带 trim 掉首尾空格。接在 `applyConfig` 里。

### 18.3 改控制台端口没有任何反馈

控制台监听地址是启动参数，保存不会热生效。原来默默存下，用户重启发现旧地址打不开、又不知道新地址是哪个。现在 `applyConfig` 返回 `needsConsoleRestart`，路由透出该字段，界面提示"控制台监听地址已修改，重启控制台后生效"。

### 18.4 按钮被无条件点亮

`withBusy()` 的 `finally` 里一律把按钮恢复成可点，把"运行中/更新中"这类本该禁用的按钮又放开——插件正在更新时按钮能再点，点了只收到"插件更新正在进行"。新增 `applyButtonStates()`：先解开本按钮，再按 `state.status` / `state.proxy` / `state.pluginRunning` 重算；`loadPlugins` 里记录 `state.pluginRunning`。

### 18.5 连续弹两个确认框，第二个看不见

关闭有 160ms 收起动画，期间新弹窗被 `hidden = true` 打中，用户看到"点了没反应"（Promise 其实还挂着）。加 `modalHideTimer`，打开时先 `clearTimeout`。

### 18.6 Windows 引导的 TLS

`bootstrap.ps1` 在 PowerShell 5.1 下默认协议可能还是 TLS 1.0，而 nodejs.org 只接受 1.2+，表现为"基础连接已经关闭"。已显式 `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'`。

### 18.7 测试与产物

用例 76 → 80，新增：反代监听地址非法被拒、`0.0.0.0` 与 `::` 放行、改控制台端口返回 `needsConsoleRestart`、卸载脚本"跳过自身而非只处理自身"的静态断言（断言需过滤注释行——注释里提到旧写法，首版因此误报）。

发布实测（走真实 Gitee CDN，不是本地模拟）：抓一份 1.6.3 客户端，`DSH_CONSOLE_HOME` 指向空目录，`serve --port 3171` 启动，14 秒后日志出现"检测到新版本 1.6.9，开始自动更新"→"应用更新包，控制台即将重启"，重启后 `version` 报 1.6.9、`/api/status` 正常、备份记录 `{"version":"1.6.3"}` 写入。线上 `SHA256SUMS.sig` 用包内置公钥验签通过，两个包下载回来的哈希与本地一致。

### 18.8 这轮暴露的一个升级路径事实

上面那次 1.6.3 → 1.6.9 的实测里，控制台重启后落在 **3088**（配置端口），不是原来的 3171。查明原因：重启动作是**旧版本**发起的，1.6.3 的 `performUpdate` 根本没有把 `--port` 传给新进程，`spawn` 时只给了 `apply.js appDir root spawn` 四个参数。参数保留（`restartArgs()`）是 1.6.6 才加的，所以：

- 从 1.6.3 直接跳到 1.6.9 的用户，如果命令行带过 `--port`，这一次会落到配置端口，需要手动再起一次；
- 从 1.6.9 往后升级不会再丢，实测 `restartArgs()` 对 `serve --port 3171`、`--port=3087`、`serve --host 0.0.0.0` 均正确保留。

这条没法在旧客户端里修（代码已经在用户机器上），只能写进更新说明。已加到 CHANGELOG 1.6.9 的"升级提示"。

## 十九、卸载向导复查（2026-12-11，产出 1.7.0）

用户的要求很直接："检查一下卸载向导，要求可以正确卸载 DSH 和控制台"。按这条从头走了一遍，结论是**卸载功能此前基本不存在**。

### 19.1 卸载脚本根本没被安装

`install.sh` 只拷 `dsh-console.js / ui.html / package.json / README.md / LICENSE` 和 `presets`、`assets` 两个目录；`install.ps1` 同理。`uninstall.sh`、`uninstall.ps1` 只躺在压缩包根目录里。也就是说，用户从 Release 下载、装完、删掉压缩包之后，机器上没有任何卸载入口——只有 README 里一句都没写的"卸载"。

实测：按正常流程装完，`ls ~/.local/share/dsh-console` 里没有 `uninstall.sh`。修复：两个安装脚本都把卸载脚本一起拷进去。

### 19.2 只删控制台，不删 DSH

`uninstall.sh` 从头到尾没有碰过 `@deepseek-ai/dsh`：`npm install -g` 装的全局包、`dsh` 命令、`~/.dsh` 里的会话数据全部留着。用户卸载完再装一遍，还得重下几百兆，而且 `dsh` 命令仍然可用，看起来像没卸干净。

修复后默认卸载控制台 + DSH，`--keep-dsh` 保留 DSH。

### 19.3 npm 说"removed 1 package"，其实一个文件没动

这是排查中最花时间的一处。`npm uninstall -g @deepseek-ai/dsh` 返回 0、输出 `removed 1 package`，但全局 `node_modules/@deepseek-ai/dsh` 还在。原因有两个：

- npm 的全局 prefix 与"实际在用的那份安装"可能不是同一个（`~/.npmrc` 里写着 `prefix=${HOME}/.npm-global`，而进程里 `npm_config_prefix` 指向别处时，二者会打架）；
- 用 `file:` / `link` 方式装的包是软链，`fs.existsSync` 会跟着目标走，目标不可达时判定为"不存在"，软链就永远留在那里；`fs.rmSync(recursive)` 删软链在部分 Node 版本上还会抛 `ERR_FS_EISDIR`。

现在的做法不再信任 npm 的回报：从"实际能跑起来的那个 dsh"反推真实包目录（先解 `PATH` 上 `dsh` 的软链，再逐级向上找 `@deepseek-ai/dsh`），同时铺 `npm root -g`、`~/.npm-global`、PATH 各级目录几条线索，逐个用 `lstat` 判断后 `unlink` 软链或递归删目录，最后清空 `@deepseek-ai`、删 `bin/dsh`，再用 `detectDsh()` 复核一遍。是否成功以复核结果为准，不以 npm 的退出码为准。

### 19.4 Windows 卸载脚本缺一半功能

旧版只做三件事：调 `uninstall-service`、从用户 PATH 移除条目、删目录。发现的问题：不杀正在运行的控制台进程（目录删了进程还活着）、不处理 DSH、不删启动文件夹里的 `dsh-console.cmd`、不处理 `%APPDATA%\npm` 下的 `dsh.cmd`。

重写后：按命令行精确匹配 `node.exe`（只杀跑本目录 `dsh-console.js` 的那个，不按进程名乱杀）、停 `dsh` 进程、`npm uninstall -g` + 目录兜底、清启动项、清 PATH、删目录、可选 `-Purge`。

### 19.5 向导化

- `dsh-console uninstall [--yes] [--keep-dsh] [--purge]`：命令行、`uninstall.sh`、`uninstall.ps1` 共用同一套判断（脚本在没有 Node 时自己兜底删文件），避免三份逻辑各自漂移。
- 交互：先列出"要删什么、保留什么"，再问一次 `[y/N]`，默认 N。`--yes` 跳过询问。
- 默认保留 `~/.dsh-console`（配置/日志）与 `~/.dsh`（会话数据）；`--purge` 才一起删，并带上 bootstrap 下的便携 Node 与 pnpm。
- 卸载前先停服务、再按命令行精确比对停进程（不用 `pkill -f`，避免杀掉调用方）。

### 19.6 测试与实际验证

用例 80 → 84：安装脚本确实把卸载脚本拷进程序目录、卸载计划包含 DSH 包与 DSH 进程、`--keep-dsh` 不碰 DSH、`--purge` 才删数据、purge 目标不含家目录/根目录。卸载脚本那组用例改成在没有 Node 的 PATH 下跑，否则会被委派给 JS、测不到 shell 兜底。

真机（Linux）验证四种情形，每种都用绝对路径逐个核对残留：

| 场景 | 结果 |
| --- | --- |
| `uninstall.sh` 交互答 `n` | 一个字节没动，目录还在 |
| 交互答 `y` | 控制台目录、命令行入口、systemd 单元、桌面项、npm 全局包、`bin/dsh`、控制台与 dsh 进程全部清掉；`~/.dsh-console`、`~/.dsh` 保留 |
| `--keep-dsh` | 控制台清掉，`dsh` 命令与包原样保留 |
| `--purge` | 上面全部 + `~/.dsh-console`、`~/.dsh`、`~/.local/share/dsh-node` 删除 |
| PATH 里没有 Node（走脚本兜底） | 同样删干净，且不误删 `$HOME/.local/bin` 之外的任何东西 |

另外用发行包解包后的 `install.sh` 装一遍、再从装好的目录跑 `uninstall.sh`，确认"下载 → 安装 → 卸载"整条链在发行包上成立。

### 19.7 仍待处理

- macOS 上只用 `ps` 兜底路径做了代码层适配，没有真机验证（本机是 Linux 容器）。
- Windows 脚本按 PowerShell 5.1 语法写，但本轮没有 Windows 环境可跑；已避免使用 `-Depth`、`Join-Path` 三参等 7.x 才有的写法。

## 二十、补发 1.6.4–1.6.8 的 Release（2026-12-11）

这五个版本当时只提交了代码，安装包留在本地 `releases/` 没有上传，Release 列表里从 1.6.3 直接跳到 1.6.9。现在按各自的提交补建标签与 Release。

| 版本 | 提交 | Release id |
| --- | --- | --- |
| 1.6.4 | `97ba3b8` | 1436424 |
| 1.6.5 | `0e970dd` | 1436425 |
| 1.6.6 | `b498619` | 1436426 |
| 1.6.7 | `8bb5eac` | 1436427 |
| 1.6.8 | `adde140` | 1436428 |

每个 Release 挂 4 个附件：`dsh-console-<ver>.tar.gz`、`.zip`、`SHA256SUMS`、`SHA256SUMS.sig`，全部下载回来核对过哈希。挂在旧版本下的清单是**当前全量清单**（含 1.6.3–1.7.0），不是各自发布当时的快照——当时没有留存，只能这样；校验仍然有效，只是清单里会看到比该版本更新的条目。

### 20.1 踩到的坑：latest 指针被补发挤走

Gitee 的 `/releases/latest` 按**创建时间**取最新，不按版本号。补发完 v1.6.8 之后，latest 从 v1.7.0 变成了 v1.6.8。这不只是"显示不对"：1.6.3 的客户端会检测到 1.6.8 并升级过去，下一次检查 latest 仍然是 1.6.8，比较版本后判定"已是最新"，**永远升不到 1.7.0**。

处理办法：删掉 v1.7.0 那个 Release 重新创建（`id` 从 1436421 变 1436431），让它成为"最新创建"的那个，latest 恢复 v1.7.0。标签 `v1.7.0` 仍指向 `a9474b0`，四个附件重传后哈希一致。

以后再补发旧版本，必须最后重建一次最新的 Release，否则升级链会被截断。反过来，如果哪天 Gitee 改成按版本号排序，这条就不需要了——但别赌。

### 20.2 验证

- 8 个 Release 的标签全部指向对应提交（v1.6.4→`97ba3b8` … v1.7.0→`a9474b0`）。
- 补发的 10 个包全部下载回来，哈希与 `SHA256SUMS` 一致。
- 真机升级：1.6.3 客户端直接检测到 **1.7.0**（不是 1.6.8）并升级成功；1.6.8 客户端同样直接升到 1.7.0。
- 匿名 `GET /releases/latest` 返回 v1.7.0，附 4 个预期附件。

## 二十一、项目整体自查与文档同步（2026-12-11，产出 1.7.1）

这一轮的问题不在代码里，在"说明和实际产品对不上"。用户看的是文档，文档错了等于功能不存在。

### 21.1 核对通过的部分

- git 工作区干净，本地与 `origin/main` 同步；全历史搜不到 Gitee 令牌，也无密钥文件被跟踪。
- `releases/` 16 个包与 `SHA256SUMS` 一一对应，`sha256sum -c` 全过；`release.mjs verify` 通过；1.7.0 的 tar 与 zip 解包后 `diff -r` 一致。
- 1.6.3 发行包 + 补丁重建的源码树与 1.7.0 发行包逐文件一致（文本部分）。
- 包内测试 84/84 通过；三个 `.sh` 有可执行位，三个 `.ps1` 带 UTF-8 BOM。
- 线上 8 个 Release 的附件可下载，线上清单用内置公钥验签通过；`/releases/latest` 指向 v1.7.0。
- 敏感文件权限：`~/.dsh-console` 为 `0700`，`config.json` 与 `.bak` 均为 `0600`。

### 21.2 查出并修掉的问题

1. **仓库 README 指向不存在的文件**：下载表列 `dsh-console-1.7.0-setup.exe` 一类已停产安装器（1.6.4 起只发压缩包），点击必 404；Windows/Linux 安装章节、卸载章节（开始菜单卸载项、`--uninstall` 参数）全部基于旧安装器。整篇重写。
2. **`SCREENSHOTS.md` 被 README 引用但文件不存在** → 新建。
3. **`patches/README.md` 数字过期**（"四轮、11 文件、1330 行、56 用例"）→ 改为 8 轮、13 文件、4011 行、84 用例。
4. **`SECURITY.md` 读起来像"待修"文档**，且缺密钥保管与轮换规则 → 补当前状态、公钥指纹、轮换三步法、泄露应对。
5. **`AUDIT.md` 章节号不连续没有解释** → 顶部加阅读说明。
6. **`tools/test-verify.mjs` 无参时抛原始堆栈** → 加存在性检查与用法提示。
7. **包内 README（会被安装进程序目录，用户 `cat` 到的就是它）四处失真**：链接到包里不存在的 `SCREENSHOTS.md`；教人跑包里没有的 `build.sh`；两节版本历史（1.6.0 / 1.5.0）夹在正文中间；命令行示例漏了 6 个已存在的子命令，开机自启漏了 macOS。已重写，历史记录移入 `CHANGELOG.md` 末尾"更早的版本"。
8. **1.7.0 包里的 `docs/screenshots/donate.png` 没进补丁覆盖范围**（补丁不含二进制），按补丁重建会少一张图。1.7.1 起在打包时单独补回。

### 21.3 发布 1.7.1

只改文档，程序一行没动，但包内 README 属于发行内容，必须重打包：

- 改 `VERSION` 与 `package.json` 为 1.7.1，重打 tar/zip（1214461 / 1220729 字节）。
- `SHA256SUMS` 扩到 18 行（1.6.3–1.7.1），`release.mjs sign` 重签，`verify` 全绿。
- Release id `1436538`，标签 `v1.7.1` → `16c8eee`，4 个附件齐；`/releases/latest` 回到 v1.7.1。
- 真机升级：解出 1.7.0 当客户端，`serve` 后自动检测到 1.7.1、验签通过、替换文件、重启，升级后 `VERSION` 与包内 README / 截图均为新版。

### 21.4 下架 1.6.3 的两个旧安装器

`dsh-console-1.6.3-setup.exe`（附件 4086254）与 `dsh-console-1.6.3-linux-x64-installer`（4086274）已删除，HTTP 204。它们装出来的是 1.6.3——一个不验签的版本。保留只会让人下错。

### 21.5 遗留

- 发布私钥仍在发布机上（`600` / 目录 `700`），已做加密离线备份并交付；轮换规则写在 `SECURITY.md`。
- macOS 与 Windows 只有代码层验证，没有真机。

## 二十二、安装入口与引导脚本实测（2026-12-11，产出 1.7.2）

起因是一句"安装向导呢？"——1.6.4 停掉 `setup.exe` 之后，安装只剩"解压 + 敲命令"，对不熟终端的人等于没有入口。这次把双击入口补回来，同时把引导脚本最后一步的问题修掉。

### 22.1 实测发现的问题

在临时目录里把 `bootstrap.sh` 的 install/setup 两步替换成空操作，只留引导逻辑，用自制 wrapper 跑真实控制台：

1. **地址里的端口是写死的**。脚本把 `http://127.0.0.1:3088/?token=` 写死，`config.json` 里实际 `consolePort` 是 3192 时，装完打印的地址点开 404。改成从 `config.json` 读 `consolePort` 与 `token`，最多等 20 秒（首次启动约 120 ms 写出配置，留足余量），读不到再从 `serve.log` 里抓 URL。
2. **控制台起不来也照样打印地址**。端口被占、Node 版本不对时脚本仍输出"控制台地址: http://127.0.0.1:3088/"，点开是白页。现在轮询时检测子进程是否已退出，退出则打印日志最后 8 行并 `exit 1`。实测：自造一个立即报"端口已被占用"并退出 1 的 wrapper，脚本正确输出该报错、退出码 1。
3. **`xdg-open` 会把安装卡住不结束**。无图形界面或无默认浏览器时它不返回，脚本停在 `完成。` 之前——实测进程长时间挂起，`ps` 里能看到 `xdg-open` 挂着。改成放后台执行。
4. **`serve.log` 写死在 `~/.dsh-console`**。设了 `DSH_CONSOLE_HOME` 时该目录可能不存在，重定向直接失败导致后续读日志全空。改成跟随数据目录并 `mkdir -p`。
5. **Windows 版失败提示不可操作**。原来只说"配置尚未生成"。补上日志路径与手动排查命令。

### 22.2 新增双击入口

- `setup.cmd`（Windows，CRLF、无 BOM）：`chcp 65001` → 说明装到哪、要联网 → `pause` 等确认 → 调同目录 `bootstrap.ps1`（`cd /d "%~dp0"`，因为双击时工作目录不确定）→ 按 `%ERRORLEVEL%` 打印成功或失败原因 → 再 `pause`，窗口不会一闪而过。全部提示用英文：Windows 控制台默认 GBK，中文提示在部分机器上是乱码。
- `install.command`（macOS，LF、755）：双击由「终端」执行，先等回车再跑 `bootstrap.sh`，结束后同样停住。Gatekeeper 首次拦截属正常，README 给了右键「打开」与 `chmod +x` 两条路。
- zip 打包保留 unix 权限位（实测 `install.command` 为 `-rwxr-xr-x`），macOS 自带解压能直接双击。

### 22.3 验证与发布

- 测试 84 → 87：`setup.cmd` 必须调用同目录 `bootstrap.ps1` 且含 `cd /d "%~dp0"`/`pause`；`install.command` 必须 LF + shebang；`bootstrap.sh` 不许再出现写死的 `127.0.0.1:3088`。
- 引导脚本双场景实测：自定义端口 3192 + 真实 token → 打印 `http://127.0.0.1:3192/?token=PRESETTOKEN123`；启动失败 → 打印日志并退出 1。
- 补丁更新到 1.6.3 → 1.7.2（15 文件、4201 行），回放重建与发行包逐文件一致（补回 png 后含图片也一致）。
- 发布 v1.7.2：tar 1216247 B / zip 1223917 B，`SHA256SUMS` 20 行，签名与 `verify` 通过。

### 22.4 说明：为什么不再做图形向导

做一个带界面的安装器需要：Windows 上的 GUI 框架或自解压 stub、代码签名（否则 SmartScreen 红屏）、以及在每个平台上分别维护。现在这套方案（双击脚本 + 终端输出）零成本、可审计、出问题能看到完整日志。真要图形化，等有签名证书时再考虑，别先用未签名的 exe 把"未知发布者"的印象坐实。

## 二十三、恢复 Windows exe 安装器（2026-12-11，产出 1.7.3）

用户的要求很直接："windows 用 exe，和之前的一样"。1.6.4 停掉 `setup.exe` 之后，Windows 上的安装变成"解压 + 双击 cmd"，能用但不是大家习惯的那条路。这一版把它做回来。

### 23.1 设计取舍

外面有很多做法（NSIS、自解压 7z、GUI 框架）。这里选的是 **Go 单文件 + go:embed**：

- 一个 exe 就带全套发行包，不需要额外下载安装器运行时；
- 标准库够用（`archive/tar`、`compress/gzip`、`embed`），不引第三方依赖，构建可复现；
- 安装逻辑不重写。exe 只做两件事：解包到临时目录、调用包里的 `bootstrap.ps1`。装 Node、校验 SHA256、装 dsh 与插件、建快捷方式都还在脚本里——重写一遍就会分叉。

GUI 没做。理由和 1.7.2 一样：图形界面要么带未签名的 stub 让 SmartScreen 更难看，要么买证书。终端里推进 + 结束停住窗口，对"点两下装完"这个目标够用。

### 23.2 实现要点

- `-yes` 跳过询问；`-dry-run` 只解包不安装；`-keep` 装完保留临时文件——后两个是为了让问题能在用户机器上被看见。
- **剥掉发行包第一层版本目录**。tar 里是 `dsh-console-1.7.3/...`，不剥的话脚本落在子目录里，`bootstrap.ps1` 就找不到自己。
- 只处理普通文件，目录项和符号链接直接跳过；每个目标路径都校验前缀，防 `../` 穿越。
- 保留 tar 里的可执行位（`bootstrap.sh`、`install.command` 为 755）。
- `console_windows.go` 调 `SetConsoleOutputCP(65001)`：源码里的中文是 UTF-8，Windows 中文控制台默认 936，不切就是乱码。
- 失败时打印子进程退出码、常见原因（网络/代理/杀毒）以及 `serve.log` 路径，再停住窗口。

### 23.3 验证（在 Linux 上）

Windows 真机没有，所以能验的都验了：

1. **交叉编译**：`GOOS=windows GOARCH=amd64 CGO_ENABLED=0` 通过，产物 `PE32+ executable (console) x86-64`，3.3 MB。
2. **解包正确性**：用同源码编 Linux 版，`-dry-run` 解真包 → 27 个文件，`diff -r` 与发行包完全一致，`bootstrap.sh`/`install.command` 权限 755。
3. **执行与失败路径**：换假 payload 跑两遍——脚本 exit 0 → 打印完成并停住；脚本 exit 3 → 打印 `[失败] 安装没有完成：exit status 3` + 排查提示 + 退出码 1。
4. **内嵌版本自证**：`-dry-run` 解出的 `dsh-console.js` 中 `VERSION = "1.7.3"`，与 1.7.3 发行包逐文件一致。

### 23.4 发布

- 1.7.3：tar 1216791 B / zip 1224609 B / **setup.exe 3345408 B**；`SHA256SUMS` 23 行，签名与 `verify` 通过。
- exe 作为独立附件上传，不进压缩包（与 1.6.3 的做法一致）；客户端选资产的 `/dsh-console-.*\.tar\.gz$/` 不会误取 exe。
- 安装器源码进仓库 `installer/`，`build.sh <版本>` 一步重建，签名流程不变。

### 23.5 遗留

- SmartScreen 提示无法消除，除非买代码签名证书（年费约 €29 起，且必须硬件令牌/云 HSM）。
- 安装器在 Windows 上的真实运行未验证：`powershell` 调用、快捷方式创建、UAC 行为都只有代码层依据。

## 二十四、安装器参数对齐旧版（2026-12-12，产出 1.7.4）

用户的意见是"参照之前版本的，你接手之前的版本是正常使用的"。翻回 1.6.3 的实装记录，旧安装器的调用方式是：

```
dsh-console-1.6.3-linux-x64-installer -dir <目录> -no-start -yes
```

也就是它支持指定安装目录、不启动、跳过询问。1.7.3 的 exe 只有一个 `-yes`，目录还写死在脚本里——形式像了，契约没对上。

### 24.1 补了什么

- `install.ps1` / `bootstrap.ps1` 支持 `DSH_CONSOLE_PREFIX`（与 `install.sh` 同名同义）。之前 `install.sh` 认这个变量、`install.ps1` 只认 `%LOCALAPPDATA%`，等于同一套参数在两个平台上不是一回事；`bootstrap.ps1` 里生成快捷方式用的路径也是独立硬编码，改目录后会"脚本装到 A、快捷方式指向 B"。
- `bootstrap.ps1` 的配置路径改为跟随 `DSH_CONSOLE_HOME`，与 sh 版一致。原来固定读 `%USERPROFILE%\.dsh-console\config.json`，设了该变量就拿不到控制台地址。
- exe 增加 `-dir <路径>` 与 `-no-start`，把目录作为 `DSH_CONSOLE_PREFIX` 传给子进程、把 `-NoStart` / `--no-start` 传给脚本；`-yes` 保留。这样两个平台共用一套参数含义，exe 不用为两端各写一份。

### 24.2 过程中抓到的 bug

加 `-dir` 之后先跑了一次假 payload 测试，输出里 `DSH_CONSOLE_PREFIX` 指向的却是临时解包目录。原因：`main()` 里 `dir, err := os.MkdirTemp(...)` 用了 `:=`，在函数作用域内**遮蔽**了 flag 变量 `dir`，于是传进 `runBootstrap` 的永远是临时目录——用户指定 `-dir D:\apps\console` 会静默装到 `%TEMP%\dsh-console-setup-xxxx`，装完临时目录一删就全没了。

这种 bug 只有跑一遍才看得见，编译和 vet 都不会报。修法是把两个变量分名（`workDir` / `targetDir`）。修完重测：`-dir /tmp/my-console -no-start` → 子进程收到 `DSH_CONSOLE_PREFIX=/tmp/my-console` 与 `--no-start`；不带参数 → 变量为空、参数为空，走脚本默认值。

### 24.3 验证与发布

- 测试 87 → 88：`install.sh` / `install.ps1` / `bootstrap.ps1` 都必须读 `DSH_CONSOLE_PREFIX`，防止以后只改一边。
- exe 构建后 `-dry-run` 解出的 `dsh-console.js` 为 `VERSION = "1.7.4"`，与 1.7.4 源码树 `diff -r` 一致。
- 补丁更新到 1.6.3 → 1.7.4（15 文件 / 4297 行），回放重建一致。
- 发布 v1.7.4：tar 1218439 B / zip 1225364 B / exe 3348480 B，`SHA256SUMS` 26 行并重新签名。

### 24.4 仍然没验证的

Windows 真机。`DSH_CONSOLE_PREFIX` 本身是普通环境变量，没有平台特殊行为；但"PowerShell 读环境变量 → 装到该目录 → 快捷方式指向新目录"这条链只有代码层依据。等有 Windows 时，先跑 `-dry-run` 看解包是否正常，再用 `-dir` 装到非默认目录验证一次。

## 二十五、Windows 图形安装/卸载向导（2026-12-12，产出 1.7.5）

1.7.3/1.7.4 的 exe 是控制台程序：双击出来一个黑窗口。用户要的是有界面的向导，所以这一轮换成 NSIS 做的图形安装器，卸载也是图形界面。

### 25.1 为什么用 NSIS

| 方案 | 问题 |
|---|---|
| Go + Win32 手写界面 | 完全可控，但控件布局、字体、DPI 都得手写；在 Linux 上编译得出、看不到效果，改一次赌一次 |
| Go + GUI 第三方库 | 需要 cgo/mingw 交叉编译，环境依赖重 |
| HTML + WebView2 | 依赖目标机有 WebView2 运行时，还得处理 COM |
| **NSIS** | 成熟的 Windows 安装器框架，自带向导页面/卸载程序/控制面板集成，Linux 上 `makensis` 直接交叉编译 |

NSIS 的代价是界面是经典样式（不是网页那种现代感），但换来的是：向导、卸载项、静默安装、`/D=` 目录参数全都是框架提供的，不用自己实现一遍再承担未验证的风险。

### 25.2 安装器做什么

界面之外只做"铺地板"：解包 27 个文件到目标目录、建快捷方式、写 `HKCU\...\Uninstall\DSHConsole`、把脚本输出实时滚到详情框。

真正的安装仍然由包里的脚本完成，双方只通过一个约定通信：`SetEnvironmentVariable("DSH_CONSOLE_PREFIX", $INSTDIR)`。

页面：欢迎 → 选择目录（默认 `%LOCALAPPDATA%\dsh-console`）→ 选项（是否装 dsh/pnpm/插件、是否建桌面快捷方式、完成后是否启动）→ 进度（实时日志）→ 完成。

卸载页：先列出将删除的内容，再给两个复选框——保留 DeepSeek Harness（默认勾选）、连配置与会话数据一起删（默认不勾），然后把选择翻译成 `uninstall.ps1 -Yes [-KeepDsh|-Purge]`。

### 25.3 顺带修掉的四个真问题

1. **`install.ps1` 在安装目录内重跑会崩**。图形安装器先把文件铺到 `$INSTDIR` 再调脚本，脚本的 `$Self` 与 `$Target` 是同一处，`Copy-Item` 报"无法覆盖自身"，整个安装失败。加了同目录判断，跳过复制、只建入口。
2. **`uninstall.ps1` 不认自定义目录**。`$Target` 写死 `%LOCALAPPDATA%`，用 `-dir` 装到别处后卸载会找不到程序。现在读 `DSH_CONSOLE_PREFIX`；配置目录也跟随 `DSH_CONSOLE_HOME`。
3. **`bootstrap.ps1` 吞掉子步骤失败**。`install.ps1` 或 `setup` 失败后脚本照常往下走，最后打印"完成"，安装器拿到退出码 0，用户以为装好了。现在检查 `$LASTEXITCODE` 并抛错。
4. **静默安装会被弹窗卡死**。两处 `MessageBox` 缺 `/SD IDOK`，`/S` 模式下无人点击就永远停在那里。

### 25.4 能验证到什么程度

没有 Windows 真机，所以做了三层替代验证：

1. **编译层**：`makensis` 无警告通过；产物 `PE32 executable (GUI)`，`Subsystem = Windows GUI`——不会是控制台窗口。
2. **内容层**：`7z l` 列出 exe 内的文件，与发行包 27 个文件逐一比对，**文件名完全一致**，含 `setup.cmd`、`install.command`、`uninstall.ps1`、`dsh-console.js`、`test/console.test.js`。空目录（`assets/`、`docs/`）由安装器 `CreateDirectory` 补建。
3. **脚本层**：新增两条用例（90 通过）——`install.ps1` 必须含同目录跳过逻辑、`bootstrap.ps1` 必须检查 `$LASTEXITCODE`。

做不到的：界面实际渲染、点击流程、`nsExec` 与 PowerShell 的交互、卸载时删除自身目录的行为。这些只能在 Windows 上跑。

### 25.5 发布

- 1.7.5：tar 1219980 B / zip 1226934 B / **setup.exe 1335832 B**（lzma 整包压缩，比上一版 Go 版 3.3 MB 小一半多）。
- `SHA256SUMS` 29 行，签名与 `verify` 通过。
- 安装器源码：`installer/nsis/setup.nsi` + `installer/build-installer.sh`；Go 版源码从仓库移除（1.7.3/1.7.4 的 Release 里仍可下载那个产物）。
- 参数兼容：`/S`、`/D=路径`、`-dir <目录>`、`-no-start`。

## 二十六、安装器收尾：图标、升级提示、路径解析（2026-12-12，产出 1.7.6）

### 26.1 起因

1.7.5 只做到"能装、能卸、有界面"，还缺一个正经软件该有的样子：窗口图标是系统默认的、快捷方式图标指向 `dsh-console.js`（Windows 显示成脚本图标或空白）、「设置 → 应用」里那条目没有图标。另外装过旧版的人再双击安装器，无法从界面判断这是升级还是重装。

### 26.2 图标

照 `ui.html` 的品牌标记画：`--brand: #16a34a` 的渐变（`#22c55e → #15803d`）圆角方块 + 白色折线，折线路径直接抄 SVG 的 `M3 12h4l2.5-7 5 14 2.5-7H21`（viewBox 24×24），线宽也用 `stroke-width` 的 2.2。生成脚本 `installer/nsis/make-icon.py`，入库，改颜色重跑即可。

踩到的坑：

- **PIL 的 `save(format="ICO")` 不能用**。它在 128/256 这类尺寸上写 PNG 压缩条目，NSIS 的图标加载器只认经典 BMP 条目，编译直接报 `Error while loading icon from "nsis/app.ico": can't open file`——错误信息完全没提格式，像是路径问题。改成手工拼 ICO：`BITMAPINFOHEADER` + BGRA 倒序像素 + 1bpp AND 掩码，全 32 位 BMP。
- **尺寸取舍**。一开始做到 256，ICO 372 KB，exe 从 1.33 MB 涨到 1.75 MB。去掉 256、留 128/64/48/32/24/16 后 102 KB，exe 1.43 MB。128 在高 DPI 大图标视图会略糊，换 130 KB 的下载量，划算。

### 26.3 升级识别

`.onInit` 读 `HKCU\...\Uninstall\DSHConsole\DisplayVersion`，与 `APPVER` 不同就 `MessageBox MB_YESNO` 提示"检测到已安装 1.7.x，将升级到 1.7.6，配置、插件和会话都保留"，并预填上次的 `InstallDir`。选「否」`Abort`，一个文件都不动。

顺手去掉了 `InstallDirRegKey`：它和 `-dir` 参数是两套目录来源，先后顺序在 NSIS 内部不明确，一旦打架就是"参数被静默忽略"。现在只有一条链路：命令行 `-dir` → 注册表记录 → `$LOCALAPPDATA\dsh-console`。

### 26.4 两个编译期错误

1. **`MessageBox` 不接受输出变量**。写成 `MessageBox ... /SD IDYES $R4` 直接报用法错误——它只有 `/SD <返回值>` 和 `return_check label` 两种形态，没有"结果写进变量"。改成 `/SD IDYES IDYES .upgrade_ok` + 失败 `Abort`。
2. **`${__FILEDIR__}` 是相对路径**。`build-installer.sh` 里传 `nsis/setup.nsi`，宏展开成 `nsis/`，`Icon "${__FILEDIR__}app.ico"` 就变成 `nsis/app.ico`，而 makensis 的图标加载走的是另一套文件打开逻辑，报 `can't open file`。构建脚本改成传绝对路径 `"$(pwd)/nsis/setup.nsi"`。

### 26.5 其它

- `-dir "C:\某个 目录"`：先 `StrRep` 剥掉单双引号。`GetOptions` 遇空格就截断，**带空格路径只能走 `/D=路径`**（NSIS 规定放最后），文档里写明。
- 完成页文案改掉：入口在哪、以后怎么卸载。
- `ui.html` 加内联 SVG favicon 与 `theme-color #16a34a`，浏览器标签和手机地址栏终于是品牌绿。
- 仓库 README 修一处自相矛盾：安装章节开头还写着"没有图形安装向导——旧版 setup.exe 已停用"，而下面表格就在讲图形向导。

### 26.6 验证

- 测试 90 → 93：ICO 魔数/尺寸数 ≥ 6、`ui.html` 必须有 `rel="icon"` 与 `theme-color`、`assets/app.ico` 必须存在（防再漏二进制，`donate.png` 那次就是这么丢的）。
- `makensis` 通过；`objdump -p` → `Subsystem = Windows GUI`。
- `7z x` 解出 28 个文件，`diff -r` 与 `dist` 逐字节一致（另有 4 个 `$PLUGINSDIR` 运行时插件：`modern-wizard.bmp`、`nsDialogs.dll`、`System.dll`、`nsExec.dll`）。
- 1.7.6：tar 1238551 B / zip 1245235 B / **setup.exe 1429883 B**；`SHA256SUMS` 32 行，签名与 `verify` 通过。

## 二十七、桌面快捷方式：从"能点"到"点开就看到界面"（2026-12-12，产出 1.7.7）

### 27.1 问题出在快捷方式的目标

1.7.6 的桌面快捷方式指向 `dsh-console.cmd serve`。这个 cmd 内部是 `start "" /min node dsh-console.js serve`，所以双击的真实效果是：

1. 黑框闪一下；
2. 任务栏里出现一个**最小化的 node 窗口**，关掉它就等于停服务；
3. **浏览器不会打开**，用户得自己去想地址和 token。

第一次装的人看到的就是"我点了个图标，屏幕上什么也没发生"。这不是快捷方式参数写错，而是把"后台进程入口"当成"用户入口"用了。

### 27.2 改成启动器

新增两个文件，职责分开：

- `dsh-console-launch.vbs`：由 `wscript.exe` 执行，`shell.Run cmd, 0, False` 以隐藏窗口调起 PowerShell，自己立刻退出。选 vbs 而不是让快捷方式直接指向 `powershell.exe`，是因为后者是控制台程序，`-WindowStyle Hidden` 仍会闪一下窗口。
- `launch.ps1`：真正的逻辑。读 `config.json` 拿 `consolePort` → `TcpClient.ConnectAsync` 探端口 → 没在跑就用 `Start-Process -WindowStyle Hidden` 起 `serve`，每 500 ms 探一次、最多 30 秒 → 端口通了**重新读一次配置**（首次启动才会生成 token）→ `Start-Process "http://127.0.0.1:port/?token=..."`。已经在跑就跳过启动，只开浏览器。

浏览器地址从配置里拼，不是写死 3088；`consoleHost` 是 `0.0.0.0`/`::` 时用 `127.0.0.1`。失败全部走 `WScript.Shell.Popup`：找不到 Node、30 秒超时（附 `serve.log` 尾部 5 行）、安装目录被移走。

### 27.3 两处编码坑

1. **`launch.ps1` 必须带 UTF-8 BOM**。PowerShell 5.1 对无 BOM 文件按系统 ANSI（简体中文是 GBK）解码，里面的中文弹窗会变乱码。测试里加了前三字节断言。
2. **`dsh-console-launch.vbs` 必须纯 ASCII**。VBScript 同样按 ANSI 读脚本，且不做 BOM 识别。第一版写了中文注释和中文 MsgBox，390 个非 ASCII 字节——在中文 Windows 上正好"碰巧"能显示（GBK 解码 UTF-8 是乱码，不是），实际会是乱码方块。改成英文注释与英文提示，中文提示交给 `launch.ps1`。测试断言"非 ASCII 字节数 = 0"。

### 27.4 顺带修掉的两处

- **`bootstrap.ps1` 的快捷方式没有 `IconLocation`**。它在安装过程中被 NSIS 调用，执行顺序在 NSIS 建快捷方式之前，所以最终图标是 NSIS 设的；但用户之后只要重跑一次 bootstrap（或从控制台触发），图标就被覆盖成空白。现在 bootstrap 也写 `IconLocation`，并且改用同一套启动器。
- **`uninstall.ps1` 完全不删快捷方式**。图形卸载器自己会删，但 `dsh-console uninstall` 命令、以及 zip 解压后跑 `install.ps1` 这两条路径都只调 `uninstall.ps1`——删完程序目录，桌面上留一个指向空路径的白色图标。现在卸载时清桌面 `DSH Console.lnk` / `dsh-console.lnk` 与开始菜单 `DSH Console` 目录（当前用户与所有用户两处都看）。
- `install.ps1` 的复制清单补上 `launch.ps1`、`dsh-console-launch.vbs`、`setup.cmd`，否则 zip 安装路径下快捷方式指向不存在的文件。

### 27.5 NSIS 侧

快捷方式目标按机器实际情况选：

- 默认 `wscript.exe` + `dsh-console-launch.vbs`；
- 包内没有启动器（理论上不会）→ 退回 `dsh-console.cmd serve`；
- 有启动器但 `$SYSDIR\wscript.exe` 不存在（组策略关掉 Windows Script Host 的机器）→ `powershell.exe -WindowStyle Hidden -File launch.ps1`。

`CreateShortCut` 补了 description："启动 DSH Console 并在浏览器中打开"。

### 27.6 验证

- 测试 93 → 100（BOM、隐藏启动、端口探测、token 拼接、vbs 纯 ASCII、bootstrap 指向 vbs + IconLocation、uninstall 清 .lnk、install 复制清单）。
- `makensis` 通过；`7z x` 解出 **30 个文件**，`diff -r` 与 dist 逐字节一致（新增 `launch.ps1` 3855 B、`dsh-console-launch.vbs` 1170 B）；`Subsystem = Windows GUI`。
- 1.7.7：tar 1246048 B / zip 1250142 B / **setup.exe 1432928 B**；`SHA256SUMS` 35 行，签名与 `verify` 通过。
- 仍然没有 Windows 真机：`launch.ps1` 的 PowerShell 语法只经过人工审查（无 BOM 与 ANSI 编码问题已用断言覆盖），双击实际效果需要用户第一次安装时确认。

### 27.7 流程上的一个自伤

验证 NSIS 语法时用了 `./build-installer.sh 1.7.6`，而脚本把产物固定写到 `releases/dsh-console-1.7.6-setup.exe`——**把已发布的 1.7.6 安装包覆盖成本地新编译的版本**（内容里是新的快捷方式逻辑，包内却没有 `launch.vbs`，会走 fallback）。随后 `sign` 又按被覆盖的文件重算了清单，于是 `SHA256SUMS` 与线上 1.7.6 对不上。

发现方式：`git status` 里出现 `M releases/dsh-console-1.7.6-setup.exe`，而本轮根本没打算改 1.7.6。处理：从 Gitee 重新下载线上 1.7.6（哈希回到 `3e1d9ba6…`），重跑 `sign` 与 `verify`，再用 `sha256sum -c SHA256SUMS` 全量复核 35 个文件。

根因是构建脚本没有"只验证"的出口。已加第二个参数：`./build-installer.sh 1.7.7 /tmp/verify-build.exe`，产物只写 /tmp。验证本次 1.7.7 在 /tmp 重编与 `releases/` 里的产物哈希完全相同（`ab864388…`），说明 NSIS 构建确定性没问题，也说明以后做语法验证不会再误伤已发布文件。

## 二十八、脚本层审计：六处边界缺陷（2026-12-12，产出 1.7.8）

### 28.1 这轮怎么找的

前几轮偏功能，这轮专门打边界：

1. **真跑**。在 Linux 上起一个真实控制台实例（独立 `DSH_CONSOLE_HOME`、独立端口），用 curl 把 20 个 API 端点逐个打一遍，包括非法参数（`lines=0`、`lines=abc`、`lines=-5`、`lines=999999`）。
2. **无头浏览器**。`chromium --headless=new --dump-dom` 打开带 token 的页面，确认前端 JS 真的执行（DOM 里出现 15 处由 JS 生成的 `plugin-row` / `setup-step`），并从 stderr 抓 console 输出——只有一个浏览器自带的"password field not in form"提示，代码层面无报错。
3. **脚本层逐行推演**。Windows 三个 ps1 与 Linux 四个 sh 按"最坏环境"过一遍：无桌面会话、PATH 为空、端口被别人占、IPv6、进程秒退。
4. **实跑新启动器**。`dsh-console-launch.sh` 在 Linux 上能真跑，三种场景都验了（见 28.5）。

### 28.2 两个会让功能直接失效的

**`uninstall.ps1` 在无桌面会话里崩在第一步。** 1.7.7 加的快捷方式清理这么写：

```powershell
$DesktopDir = [Environment]::GetFolderPath("Desktop")
foreach ($Lnk in @((Join-Path $DesktopDir "DSH Console.lnk"), ...)) { ... }
```

服务账户、远程会话、部分精简系统上 `GetFolderPath("Desktop")` 返回空串，`Join-Path` 收到空串直接抛 `Cannot bind argument to parameter 'Path' because it is an empty string.`。脚本开头是 `$ErrorActionPreference = "Stop"`，异常一路冒出去，**停控制台进程、删程序目录、清 PATH 全部没执行**——界面上看是"卸载完成"，实际只删了个快捷方式。改成空值就跳过对应分支，`APPDATA` / `ProgramData` 同样处理。

**`install.sh` 漏拷启动器。** 1.7.7 让 `.desktop` 指向 `dsh-console-launch.sh`，但 `install.sh` 的复制清单还是老的七个文件。用 zip 解压 + `install.sh` 装完，`Exec` 指向一个不存在的文件——双击应用菜单项没有任何反应，只能重跑 bootstrap。

### 28.3 启动器的三个误判

1. **端口被别的程序占着 → 误判成"已在运行"**。原来只探 TCP：端口通就打开浏览器。如果用户先开了别的服务占了 3088，双击图标会把浏览器送到那个服务上（401 或一片乱码）。改成请求 `/api/health`，只有 DSH Console 自己应答 `{ok:true,version:...}` 才认；TCP 通但 health 不通则明确报"端口被别的程序占用"。
2. **进程秒退还等满 30 秒**。`serve` 遇到 EADDRINUSE、Node 版本不足、依赖缺失都是立即退出，而启动器还在每 500 ms 轮询端口，用户干等半分钟才看到一句"起不来"。改用 `-PassThru` 拿进程对象，`HasExited` 一为真就带退出码和日志尾部报错。
3. **IPv6 地址拼出无效 URL**。`consoleHost` 允许 IPv6 字面量，而 `http://fe80::1:3088/` 不是合法 URL——必须 `[fe80::1]`。补了方括号。

另外 `Test-Port` 里 `TcpClient` 从不 `Dispose`，30 秒轮询最多漏 60 个 socket，顺手改成 `finally { $client.Dispose() }`。

### 28.4 Linux 侧的两个体验缺陷

`bootstrap.sh` 生成的 `.desktop` 是：

```
Exec="$BIN_DIR/dsh-console" serve
Terminal=true
```

双击 = 开一个终端跑前台进程，浏览器要用户自己去 `serve.log` 里翻带 token 的地址；而且没有 `Icon=`，应用菜单里显示空白图标。1.7.7 刚把 Windows 的"双击=开浏览器"做对，Linux 这边还是旧样子。

新增 `dsh-console-launch.sh`（Windows 版 launch.ps1 的 sh 对应物），`.desktop` 改成：

```
Exec="$PREFIX/dsh-console-launch.sh"
Icon=$PREFIX/assets/app.png
Terminal=false
```

图标从同一套 SVG 路径渲染成 256×256 PNG（`assets/app.png`，与 `app.ico` 同源）。

`install.sh` 里还有一个 `set -e` 陷阱：想给新增的启动器补可执行位，写成 `[ -f x ] && chmod +x x` 的话，文件不存在时条件为假、整条命令返回 1，脚本直接退出。改成 `if ... then ... fi`。

### 28.5 启动器实测（Linux，真跑）

| 场景 | 结果 |
|---|---|
| 首次双击（无实例） | 0.66 s 返回 0，`serve.log` 正常，端口 3088 进入 LISTEN |
| 再双击（已运行） | 0.22 s 返回 0，不重复起进程 |
| 端口被 `python -m http.server` 占着 | 立即报"端口 3089 被别的程序占用，但它不是 DSH Console"，退出码 1，不打开错误页面 |

### 28.6 发布

- 测试 100 → **107**（空路径保护、PATH 前导分号、health 探测、`HasExited`、IPv6 方括号、launch.sh 可执行位、`.desktop` 的 `Terminal=false` 与 `Icon=`、install.sh 复制清单）。
- `7z x` 解出 **32 个文件**，与 dist 逐字节一致；`Subsystem = Windows GUI`；包内 `launch.sh` 通过 `sh -n`。
- 1.7.8：tar 1267320 B / zip 1272707 B / **setup.exe 1453073 B**；`SHA256SUMS` 38 行，`verify` 通过，`sha256sum -c` 全量匹配。
- 流程教训：这轮先打了包再改 CHANGELOG/README，导致包内文档是旧的，只能重打 tar/zip、重编 exe、重算哈希。以后文档改完再打包。

## 二十九、日志与快捷方式的自愈（2026-12-12，产出 1.7.9）

### 29.1 两个"看起来在工作、其实什么都没发生"

**日志从未落盘（Windows）**。`log()` 只写 `process.stdout`，`serve.log` 是启动器用 `> serve.log` 重定向造出来的。Linux 的 `bootstrap.sh` / `launch.sh` 都这么做，所以那边一直有日志；但 Windows 的 `bootstrap.ps1` 与 `launch.ps1` 用的是

```powershell
Start-Process -WindowStyle Hidden -FilePath $Console -ArgumentList "serve"
```

没有重定向。隐藏窗口里的 stdout 直接丢了，`serve.log` 要么不存在、要么是某次手动重定向留下的旧文件。而 1.7.7 的启动器在失败时恰恰让人「看 serve.log」——指向一个空文件。

**更新不修快捷方式**。更新包只覆盖程序文件（`APPLY_SCRIPT` 里对 stage 目录整体 `cpSync`），完全不碰桌面图标。1.7.6 以前装的用户走自动更新升到最新，桌面图标仍指 `dsh-console.cmd`：双击留一个最小化黑窗口、不打开浏览器——1.7.7 修好的那件事，对老用户没生效。

### 29.2 日志改由程序自己写

- 新增 `SERVE_LOG = $HOME/serve.log` 与 `enableServeLog()`，在 `serve` 入口调用：先截断（保留"每次启动一份新日志"的语义），之后 `log()` 每行同步 `appendFileSync`。同步写是有意的：进程退出前最后几行必须落盘，异步流会丢。
- 写失败（磁盘满、只读）只吞掉异常，不能因为写日志把服务搞挂。
- 顺带接管 `uncaughtException` / `unhandledRejection`：写进日志再 `exit(1)`。Windows 隐藏窗口崩溃原来一无所有，现在至少有堆栈。
- Linux 启动器改为 `>/dev/null 2>>"$LOG"`：正文由程序写，stderr 追加，stdout 丢弃——否则每行出现两次。

实测（Linux）：

| 启动方式 | serve.log |
|---|---|
| `node dsh-console.js serve` 直接跑 | 3 行，内容正确 |
| `dsh-console-launch.sh` 拉起 | 3 行（不是 6 行），无重复 |

### 29.3 快捷方式自愈

`refreshShortcuts()` 在 `serve` 启动 1.2 秒后异步执行，条件只有一个：`$HOME/.shortcut-version` 里的版本 ≠ 当前版本。

- **Windows**：`%USERPROFILE%\Desktop\DSH Console.lnk` 存在才处理（用户没勾桌面图标就不主动创建）。用一段临时 PowerShell 改写：`TargetPath = wscript.exe`、`Arguments = "…\dsh-console-launch.vbs"`、`WorkingDirectory`、`IconLocation = assets\app.ico,0`、`Description`。脚本带 UTF-8 BOM 写盘（PS 5.1 否则按 GBK 解码中文描述），路径里的单引号按 PowerShell 规则转义成两个，执行完删除。
- **Linux/macOS**：`~/.local/share/applications/dsh-console.desktop` 存在才处理，重写成 `Exec="…/dsh-console-launch.sh"`、`Icon=…/assets/app.png`、`Terminal=false`，并顺手给启动器补可执行位。
- 整个过程包在 try/catch 里：快捷方式修不好不能影响控制台启动。

实测（Linux，隔离 `HOME`）：预置一份旧样式 `.desktop`（`Exec=dsh-console serve` + `Terminal=true`），启动控制台后文件被改写成启动器版本，`Terminal=false`、`Icon=` 齐全、结尾有换行，`.shortcut-version` 写入 `1.7.9`。

顺带修了生成 `.desktop` 时 `filter(Boolean)` 会把结尾空行滤掉的问题——有些桌面环境解析器会读到 EOF。

### 29.4 发布

- 测试 107 → **111**（日志自写与 serve 调用、异常捕获、启动器不再重定向 stdout、快捷方式自愈的四个关键点）。
- `7z x` 解出 32 个文件、逐字节一致；`Subsystem = Windows GUI`。
- 1.7.9：tar / zip / **setup.exe 1455317 B**；`SHA256SUMS` 41 行，`verify` 通过，`sha256sum -c` 全量匹配。具体哈希见 `releases/SHA256SUMS`。
- 加固：`log()` 的 `process.stdout.write` 包了 try/catch，并给 stdout 挂了 `error` 监听——Windows 隐藏窗口下 stdout 可能是失效句柄，EPIPE 不该连累启动（这一条是写审计时想到的，属于预防性修复，未在真机复现）。
- 仍未验证：Windows 上那段临时 PowerShell 的实际效果（`WScript.Shell` COM、图标、description）。下一轮有真机先说这件事。

## 三十、"能点但其实打不开"的地址（2026-12-12，产出 1.7.10）

### 30.1 场景：控制台在服务器上，人在手机上

用户的实际用法是手机浏览器连服务器上的控制台：打开 `http://<服务器地址>:3088/?token=…`，点「启动 dsh」，再点「打开」进 dsh 的界面。

但 dsh 启动时在日志里打印的是**它自己的监听地址**：

```
[dsh] Listening on http://127.0.0.1:3080/?token=AbC…
```

`readAccessUrl()` 就是拿正则从日志里抓这串，原样交给前端显示。`config.host` 默认又是 `127.0.0.1`（`isValidHost` 明确拒绝 `0.0.0.0`，只允许具体 IP）。于是在手机上点「打开」，浏览器跳的是**手机自己**的 3080 端口——必然失败，而且没有任何提示，看起来像 dsh 没起来。

同一个根因还牵出两处：

- `dsh-console serve --host 0.0.0.0` 时，启动日志打印 `http://0.0.0.0:3088/?token=…`。这串在某些桌面浏览器里会被自动纠正，复制到手机上就是打不开的地址。
- 端口被占用时的提示只说「换个端口：`dsh-console serve --port 3089`」，而 `--port` 只改本次运行、不写回 `config.json`（`loadConfig` 在改端口之前就已写盘）。用户照做，这次能起来，下次从快捷方式启动又撞同一个端口。

### 30.2 四个修复

| # | 问题 | 修法 |
|---|---|---|
| 1 | 手机上「打开」跳 `127.0.0.1` | 前端 `usableAccessUrl(raw, listenHost)` 按 dsh 实际监听地址重写 |
| 2 | 只听本机时仍给「打开」按钮 | 返回空串，隐藏按钮，改为写明怎么才能访问 |
| 3 | 启动日志打印 `0.0.0.0` | 通配地址换成 `127.0.0.1`，另行列网卡 IPv4（过滤 `169.254.x.x`） |
| 4 | `--port` 被当成永久生效 | 提示写明「仅本次有效」，并给永久改端口的两条路 |

`usableAccessUrl` 的判定顺序（`ui.html`）：

1. 日志里的地址不是回环（`dsh.example.com`、`10.0.0.7` 等）→ 原样用，这是反代或已绑具体网卡。
2. dsh 监听 `0.0.0.0` / `::` → 把主机名换成**当前访问控制台用的主机名**；当前就在本机看则保持原样。
3. dsh 监听某个具体 IP → 换成那个 IP（那是真实可达地址）。
4. dsh 只听回环：本机浏览器看照旧可用；其他设备看到的是「打不开」，返回空串走说明分支。

说明文案不再让人去填 `0.0.0.0`（后端会拒绝），而是给出当前访问地址里的 IPv4（手机连 `192.168.1.5:3088` 时就直接建议填 `192.168.1.5`），拿不到 IP 时退化成「这台机器的局域网 IP」，并带上端口号。

`lanAddresses()` 过滤 `169.254.0.0/16`：云主机的 metadata 网卡常挂在这个段上，列出来纯属误导。本次测试机就只有一个 `169.254.118.135`，过滤后正确地不打印「其他设备可用」那一行。

### 30.3 顺带修掉的日志乱码

`tail(file, lines)` 只读末尾 256 KB。切点落在行中间时，`split(/\r?\n/)` 的第一段是半行；落在汉字 UTF-8 字节中间时还会多一个 `U+FFFD`。这半行原样拼进结果，日志面板顶部就是半句日志加 `�`——1.7.9 之前一直如此，只是文件小于 256 KB 时看不出来。

修法：`start > 0` 时丢掉第一段残行。代价是切点恰好在行首时会少一行历史，可以接受。

实测：造 6000 行、约 420 KB 的中文日志，`tail(file, 50)` 返回 50 行，逐行匹配 `^2026-12-12 10:00:00 INFO 一条完整的中文日志行…$`，不含 `U+FFFD`。

### 30.4 验证

- `usableAccessUrl` 10 组用例全过：本机看回环（保留）、手机看回环（空）、监听 `0.0.0.0` + 手机（换成手机访问的主机名）、监听 `0.0.0.0` + 本机（保留）、监听具体 IP（换成该 IP）、反代域名（原样）、IPv6 `[::1]` + 远程（空）、空地址（空）。
- 真实实例（`--host 0.0.0.0 --port 3420`，隔离 `HOME`）：启动日志打出 `控制台: http://127.0.0.1:3420/?token=…`，`169.254` 网卡被过滤后不再打印误导地址；页面 200，`/api/status` 正常，页面里 `access-hint` 已存在。
- 测试 111 → **117**（tail 残行、地址改写、`0.0.0.0` 提示、`isValidHost` 语义与文案一致、`--port` 提示、通配地址不再当访问地址）。
