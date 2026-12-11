# DSH Console

DeepSeek Harness 的独立控制台：在浏览器里管理 dsh 的启停、插件、反向代理、日志和更新。

> 作者：辉夜 · 邮箱：jmagi563ckbz1@163.com
> 最新版本：**1.7.10**（以 [releases/latest](https://gitee.com/kaguyaliu/dsh-console-download/releases/latest) 为准，这一行可能没跟着改）

本仓库只放安装包、截图与自动更新说明，**不含源代码**。

## 下载

| 平台 | 文件 | 说明 |
|---|---|---|
| **Windows** | `dsh-console-1.7.10-setup.exe` | 图形向导：欢迎 → 选目录 → 选项 → 进度 → 完成，自包含（约 1.4 MB），不用解压、不用预装 Node.js。装完双击桌面图标直接打开控制台 |
| Windows / Linux / macOS 通用 | `dsh-console-1.7.10.zip` 或 `.tar.gz` | 解压即用；附带引导脚本，会自动下载并校验 Node.js 24.9 |
| 校验值 | `SHA256SUMS` + `SHA256SUMS.sig` | 清单用 Ed25519 签名，公钥内置在程序里 |

Windows 的 `-setup.exe` 在 1.6.4–1.7.2 之间停过一阵，1.7.3 起恢复，1.7.5 起换成图形向导，1.7.6 补上图标、识别旧版并提示升级，1.7.7 让桌面快捷方式双击后直接打开浏览器（不再留一个最小化黑窗口），1.7.8 修了卸载在无桌面会话下崩溃、启动器误判端口占用等脚本问题，1.7.9 让启动日志真正落盘并在升级后自动修正桌面快捷方式，1.7.10 修了手机上点「打开」跳到 127.0.0.1、日志顶部半行乱码、`--port` 被误当成永久生效。装过旧版的话，运行新安装器会先问一句要不要升级，配置和会话都保留。它**没有代码签名**，首次运行会弹「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」即可——免费方案做不到消除这个提示。

## 安装

### 方式一：双击安装（推荐，不需要预装 Node.js）

**Windows 装 `setup.exe`，其他系统用压缩包里的双击入口**：

| 系统 | 双击这个文件 | 会发生什么 |
|---|---|---|
| Windows | `dsh-console-1.7.10-setup.exe`（先单独下载，不用解压） | 图形向导：可选目录与组件，进度页实时显示脚本输出，装完注册到「设置 → 应用」 |
| Windows | 或压缩包里的 `setup.cmd` | 调用 `bootstrap.ps1` 跑完整流程，结束后停住显示结果（失败会给出原因） |
| macOS | `install.command` | 打开「终端」跑 `bootstrap.sh`；首次被 Gatekeeper 拦就右键「打开」，或 `chmod +x install.command bootstrap.sh` |
| Linux | — | 终端里跑 `sh bootstrap.sh`（桌面双击 .sh 默认是打开文本编辑器，不可靠） |

也可以手动跑脚本：

```powershell
# Windows（PowerShell 5.1 及以上）
powershell -ExecutionPolicy Bypass -File .\bootstrap.ps1
```

```bash
# Linux / macOS
tar -xzf dsh-console-1.7.10.tar.gz && cd dsh-console-1.7.10
sh bootstrap.sh
```

引导脚本会：按平台下载 Node.js 24.9 → 用官方 `SHASUMS256.txt` 校验 → 装到 `~/.local/share/dsh-node`（Windows 为 `%LOCALAPPDATA%\dsh-node`）→ 调 `install.sh` / `install.ps1` 安装控制台 → 首次配置（装 `@deepseek-ai/dsh`、pnpm 和推荐插件）→ 启动并打开带 token 的地址。

装完打印的地址是按你配置里的实际端口生成的（改过控制台端口也不会打错）；起不来时会直接打印日志尾部并给出排查提示，不会给一个打不开的地址。

### 方式二：手动安装（已装 Node.js 24.9+）

```bash
# Linux / macOS
sh install.sh                 # 装到 ~/.local/share/dsh-console
sh install.sh --service       # 顺便装成开机自启（systemd / launchd）
```

```powershell
# Windows
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

装完终端会打印 `http://127.0.0.1:3088/?token=...`，用浏览器打开，点「一键配置」把 dsh 和插件补齐。

### 首次使用

1. 打开带 token 的地址（启动时终端会打印完整地址；token 存在 `~/.dsh-console/config.json`，`dsh-console config` 打印该文件路径）
2. 「服务」页点「一键配置」，等待 dsh 装好
3. 需要外网访问时再配「反向代理」（HTTPS + Basic Auth）

## 卸载

装完之后程序目录里就有卸载脚本，三种入口是同一套逻辑：

```bash
dsh-console uninstall          # 交互确认：卸控制台 + DeepSeek Harness，保留配置和会话数据
dsh-console uninstall --yes    # 不询问，同上
dsh-console uninstall --keep-dsh   # 只卸控制台，保留 DSH
dsh-console uninstall --purge      # 连 ~/.dsh-console、~/.dsh 和便携 Node/pnpm 一起删
```

```bash
sh ~/.local/share/dsh-console/uninstall.sh                                    # Linux / macOS
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\dsh-console\uninstall.ps1"   # Windows
```

卸载会停掉开机自启、停掉正在运行的控制台和 dsh 进程、`npm uninstall -g @deepseek-ai/dsh`（npm 卸不掉时按真实安装目录直接删，连软链和 `dsh` 命令一起清）、删命令行入口、应用菜单项和程序目录。**配置、日志、会话数据默认保留**，要一起删加 `--purge`。

## 自动更新

控制台启动后自动检查本仓库最新 Release：

- **强制自动更新**（默认）：发现新版本直接下载、校验、替换并重启
- **提示后更新**：在设置页显示可用版本，手动点击更新
- 设置页支持「检查更新」「立即更新」「回滚上一版本」
- 更新前完整备份程序、presets、assets 与配置
- 从 1.6.4 起更新包强制验签：清单 `SHA256SUMS` 必须带 Ed25519 签名，验不过就拒绝更新

调试时可设置 `DSH_CONSOLE_DISABLE_UPDATE=1` 临时关闭。签名方案与威胁模型见 [SECURITY.md](SECURITY.md)。

## 常用命令

```bash
dsh-console                  # 启动控制台（默认 127.0.0.1:3088）
dsh-console serve --port 3090 --host 127.0.0.1
dsh-console start|stop|restart
dsh-console status [--json]
dsh-console logs [--lines 200]
dsh-console setup            # 一键安装 dsh、pnpm 和推荐插件
dsh-console install-service | uninstall-service
dsh-console uninstall [--yes] [--keep-dsh] [--purge]
dsh-console doctor           # 环境自检
dsh-console config           # 打印配置文件路径
```

## 配置与数据

- 配置：`~/.dsh-console/config.json`（Windows 为 `%USERPROFILE%\.dsh-console\config.json`）
- 日志：`~/.dsh-console/dsh-web.log`
- dsh 自己的数据：`~/.dsh`（可用 `DSH_HOME` 覆盖）
- 可用环境变量 `DSH_CONSOLE_HOME` 覆盖控制台目录

## 插件源

推荐插件与第三方兼容插件来自公开仓库：

<https://gitee.com/kaguyaliu/dsh-plugins>

插件包保留原始 LICENSE；SkillHub 与免费模型使用 npm 官方包。

## 截图

![服务](screenshots/service.png)

![插件](screenshots/plugins.png)

![支持](screenshots/donate.png)

更多截图见 [SCREENSHOTS.md](SCREENSHOTS.md)。

## 常见问题

**下载 Node.js 失败或校验不过？**
引导脚本会依次尝试 nodejs.org 与 npmmirror，下载完必须与官方 `SHASUMS256.txt` 对上才继续，对不上直接中止——不会装一个来路不明的 Node。检查网络或代理后重试。

**3080 / 3088 端口被占用？**
3080 是 dsh，3088 是控制台。可在设置页修改控制台端口（改完要重启控制台生效）；dsh 端口修改后需重启 dsh。

**Windows 提示未知发布者 / SmartScreen 拦截？**
安装包没有代码签名证书（CA 的代码签名要硬件令牌，作者没有），可先核对 `SHA256SUMS` 再放行。更新通道是另一套机制，用 Ed25519 签名，不依赖证书，见 [SECURITY.md](SECURITY.md)。

**`npm install -g @deepseek-ai/dsh` 报 ETARGET？**
`@deepseek-ai/dsh` 目前只有预发布版本，semver 的 `*` 范围不匹配预发布版。请显式写 `@latest` 或具体版本，例如 `npm install -g @deepseek-ai/dsh@0.2.2-rc.5`。

**桌面快捷方式在哪？**
Windows 引导脚本会在桌面创建 `DSH Console.lnk`；Linux 引导脚本会写 `~/.local/share/applications/dsh-console.desktop`；macOS 不创建。没有独立窗口程序，点开就是用系统浏览器访问带 token 的地址。

**卸载之后还有什么留着？**
默认保留 `~/.dsh-console`（配置、日志）和 `~/.dsh`（会话数据）。要清干净用 `dsh-console uninstall --purge`，或手动删这两个目录。

## 作者与版权

- 作者：辉夜
- 邮箱：jmagi563ckbz1@163.com
- 软件版权归作者所有，源代码不公开
- 第三方组件遵循其各自许可证
