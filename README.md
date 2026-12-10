# DSH Console

DeepSeek Harness 的独立控制台：既可以在**桌面窗口**里使用，也可以直接用**浏览器**访问。

> 作者：辉夜 · 邮箱：jmagi563ckbz1@163.com
> 最新版本：**1.6.3**

本仓库只放安装包、截图与自动更新说明，**不含源代码**。

## 两种使用方式

| 方式 | 说明 |
|---|---|
| 桌面窗口 | 安装后双击桌面快捷方式，以 Edge/Chrome 应用窗口打开，无地址栏 |
| 网页访问 | 直接打开控制台打印的 `http://127.0.0.1:3088/?token=...` |

两种方式可以同时使用，数据互通。

## 下载

最新版：<https://gitee.com/kaguyaliu/dsh-console-download/releases/latest>

| 平台 | 文件 | 说明 |
|---|---|---|
| Windows 10/11 x64 | `dsh-console-1.6.3-setup.exe` | 安装向导，自动下载并校验 Node.js |
| Linux x64 | `dsh-console-1.6.3-linux-x64-installer` | 单文件安装器，自动下载并校验 Node.js |
| Windows / Linux 通用 | `dsh-console-1.6.3.zip` / `.tar.gz` | 需自备 Node.js 24.9+ |

校验值见 `SHA256SUMS`。

## 功能

- **服务管理**：启动 / 停止 / 重启，状态、PID、运行时长、自动重启
- **访问地址**：自动生成带 token 的地址，支持复制、打开、轮换
- **桌面模式**：独立应用窗口、软件图标、桌面快捷方式
- **插件管理**：查看已安装插件、启用状态，更新插件、一键安装推荐插件
- **反向代理**：内置 HTTPS 反代、Basic Auth、TLS 证书与到期提示
- **运行日志**：实时刷新、当前/上次日志、下载、清空
- **自动更新**：强制自动或提示后更新，支持检查、立即更新、回滚
- **安装向导**：环境自检、可选跳过推荐插件、失败重试、入口校验
- **支持作者**：内置支付宝 / 微信收款码

## Windows 安装

1. 下载 `dsh-console-1.6.3-setup.exe` 并双击运行
2. 安装向导自动下载 Node.js 24.9，校验 SHA256 后释放
3. 创建桌面快捷方式、开始菜单项和软件图标
4. 启动后首次点击「开始一键配置」，安装 DeepSeek Harness 与推荐插件

无需预装 Node.js / npm；首次安装与首次配置需要联网。

## Linux 安装

```bash
chmod +x dsh-console-1.6.3-linux-x64-installer
./dsh-console-1.6.3-linux-x64-installer
```

安装器会：

- 下载并校验 Node.js
- 安装到 `~/.local/share/dsh-console`
- 创建 `~/.local/bin/dsh-console`（命令行）和 `dsh-console-app`（桌面窗口）
- 创建应用菜单入口、图标和卸载动作

也可以使用通用包手动运行：

```bash
tar -xzf dsh-console-1.6.3.tar.gz
cd dsh-console-1.6.3
npm install -g @deepseek-ai/dsh@latest
node dsh-console.js serve
```

## 卸载

- **Windows**：开始菜单「卸载 DSH Console」，或运行 `DSH Console.exe --uninstall`
- **Linux**：应用菜单中的「卸载 DSH Console」，或运行安装目录下 `uninstall.sh`

卸载会删除程序、快捷方式和卸载项，保留 `~/.dsh-console` 用户配置。

## 自动更新

控制台启动后自动检查本仓库最新 Release：

- **强制自动更新**（默认）：发现新版本直接下载、校验、替换并重启
- **提示后更新**：在设置页显示可用版本，手动点击更新
- 设置页支持「检查更新」「立即更新」「回滚上一版本」
- 更新前完整备份程序、presets、assets 与配置
- 安装/配置任务进行时暂停自动更新

调试时可设置 `DSH_CONSOLE_DISABLE_UPDATE=1` 临时关闭。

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

**安装时提示无法下载 Node.js？**
安装器会依次尝试 nodejs.org 与 npmmirror，并校验 SHA256；请检查网络或代理。

**3080 / 3088 端口被占用？**
3080 是 dsh，3088 是控制台。可在设置页修改控制台端口；dsh 端口修改后需重启 dsh。

**Windows 提示未知发布者？**
安装器暂未做代码签名，可核对 `SHA256SUMS` 后运行。代码签名与更新清单签名的完整方案见 [SECURITY.md](SECURITY.md)。

**`npm install -g @deepseek-ai/dsh` 报 ETARGET？**
`@deepseek-ai/dsh` 目前只有预发布版本，semver 的 `*` 范围不匹配预发布版。请显式写 `@latest` 或具体版本，例如 `npm install -g @deepseek-ai/dsh@0.2.2-rc.5`。

**桌面窗口为什么是 Edge/Chrome 样式？**
桌面模式使用系统浏览器的应用窗口模式，不额外捆绑 Chromium，体积更小。

**用户数据在哪里？**
配置、日志与安装状态在 `~/.dsh-console`（Windows 为 `%USERPROFILE%\.dsh-console`）。

## 作者与版权

- 作者：辉夜
- 邮箱：jmagi563ckbz1@163.com
- 软件版权归作者所有，源代码不公开
- 第三方组件遵循其各自许可证
