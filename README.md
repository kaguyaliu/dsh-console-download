# DSH Console 下载

DeepSeek Harness 的独立 Web 控制台，支持 Windows / Linux / macOS。
本仓库仅存放安装包、截图与自动更新说明，不含源代码。

## 下载

- **Windows 安装包（自动下载并校验 Node，无需预装环境）**：`dsh-console-1.6.3-setup.exe`
- **Linux 安装向导（自动下载并校验 Node，无需预装环境）**：`dsh-console-1.6.3-linux-x64-installer`
- 通用包：`dsh-console-1.6.3.zip` / `dsh-console-1.6.3.tar.gz`


- 最新版：[Releases](https://gitee.com/kaguyaliu/dsh-console-download/releases/latest)
- 文件：
  - `dsh-console-1.6.3.zip`（Windows）
  - `dsh-console-1.6.3.tar.gz`（Linux / macOS）
  - `SHA256SUMS`

## 安装

### Windows

1. 下载并运行 `dsh-console-1.6.3-setup.exe`
2. 安装向导会自动下载并校验 Node.js，释放到本地目录
3. 完成后启动控制台，首次点击「开始一键配置」安装 DSH 与推荐插件（需要联网）

### Linux x64

```bash
chmod +x dsh-console-1.6.3-linux-x64-installer
./dsh-console-1.6.3-linux-x64-installer
```

安装向导会自动下载并校验 Node.js，创建 `~/.local/bin/dsh-console` 与桌面入口。

### 通用包（需要已有 Node.js 24.9+）

```bash
npm install -g @deepseek-ai/dsh
node dsh-console.js serve
```

## 桌面软件模式

安装向导会创建桌面快捷方式和软件图标：

- Windows：`DSH Console.exe` 启动本地控制台，并用 Edge/Chrome 应用模式打开独立窗口；开始菜单含「卸载 DSH Console」。
- Linux：`dsh-console-app` 启动独立窗口，应用菜单含卸载入口。
- 也可以继续用浏览器访问控制台地址，两种方式任选。

## 自动更新

控制台启动后会自动检查本仓库的最新 Release：
- 默认强制下载、校验、替换并重启；可在设置页改为“提示后更新”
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

## 作者

- 辉夜
- 邮箱：jmagi563ckbz1@163.com
