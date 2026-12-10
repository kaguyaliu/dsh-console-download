# DSH Console 下载

DeepSeek Harness 的独立 Web 控制台，支持 Windows / Linux / macOS。
本仓库仅存放安装包、截图与自动更新说明，不含源代码。

## 下载

- **Windows 安装包（自动下载并校验 Node，无需预装环境）**：`dsh-console-1.6.1-setup.exe`
- **Linux 安装向导（自动下载并校验 Node，无需预装环境）**：`dsh-console-1.6.1-linux-x64-installer`
- 通用包：`dsh-console-1.6.1.zip` / `dsh-console-1.6.1.tar.gz`


- 最新版：[Releases](https://gitee.com/kaguyaliu/dsh-console-download/releases/latest)
- 文件：
  - `dsh-console-1.6.1.zip`（Windows）
  - `dsh-console-1.6.1.tar.gz`（Linux / macOS）
  - `SHA256SUMS`

## 安装

1. 安装 Node.js 24.9+
2. 安装 DeepSeek Harness：`npm install -g @deepseek-ai/dsh`
3. 解压后运行：
   - Windows：`install.ps1`，或 `node dsh-console.js serve`
   - Linux/macOS：`./install.sh`，或 `node dsh-console.js serve`

## 自动更新

控制台启动后会自动检查本仓库的最新 Release：
- 有新版本时强制下载、校验、替换并重启
- 无需手动操作；更新源仅为本仓库
- 可通过环境变量 `DSH_CONSOLE_DISABLE_UPDATE=1` 临时关闭（调试用）

## 插件

兼容插件包（第三方，保留原许可证）：https://gitee.com/kaguyaliu/dsh-plugins

## 截图

![服务](screenshots/service.png)

![插件](screenshots/plugins.png)

![支持](screenshots/donate.png)

## 版权

软件版权归作者所有，源代码不公开。第三方组件遵循其各自许可证。
