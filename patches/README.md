# 补丁说明

## installer-and-console-fixes.patch

从 1.6.3 发行包到 1.7.9 的全部源码改动，16 轮复查累积：涉及 18 个文件、5166 行 diff，测试从 0 个用例长到 111 个。

覆盖的版本：1.6.4–1.7.7（1.7.1 只改文档；1.7.2 补双击安装入口；1.7.3/1.7.4 恢复并完善 exe；1.7.5 换成图形安装/卸载向导；1.7.6 补图标、升级提示与路径解析；1.7.7 重做桌面快捷方式的启动链路；1.7.8 脚本层边界修复与 Linux 启动器；1.7.9 启动日志落盘与快捷方式自愈）。安装器源码在 `installer/`，不属于发行包。打出来的就是 1.7.9 的完整源码树；仓库里的发行包已验证可以由此逐字节重建（图片与 `assets/app.ico` 除外，diff 不含二进制）。

应用方式：

```bash
tar -xzf releases/dsh-console-1.6.3.tar.gz
cd dsh-console-1.6.3
patch -p1 < ../patches/installer-and-console-fixes.patch
```

涉及文件（18）：`dsh-console-launch.sh`（新增，Linux/macOS 启动器）、`launch.ps1`（新增，快捷方式启动器）、`dsh-console-launch.vbs`（新增，无窗口外壳）、`dsh-console.js`、`ui.html`、`package.json`、`README.md`、`CHANGELOG.md`（新增）、`install.sh`、`install.ps1`、`uninstall.sh`、`uninstall.ps1`、`bootstrap.sh`、`bootstrap.ps1`、`presets/plugins.json`、`test/console.test.js`（新增）、`setup.cmd`（新增，Windows 双击入口）、`install.command`（新增，macOS 双击入口）。

主要改动：

**安装入口**
- `install.ps1` / `bootstrap.ps1` / `uninstall.ps1`：支持 `DSH_CONSOLE_PREFIX`（与 `install.sh` 同名同义），配置路径跟随 `DSH_CONSOLE_HOME`；同目录重跑不再因自我复制失败；子步骤失败会中断而不是继续报成功
- `setup.cmd`：Windows 双击跑 bootstrap.ps1，结束后停住显示结果
- `install.command`：macOS 双击在终端跑 bootstrap.sh
- `bootstrap.sh`：地址从 `config.json` 读实际端口与 token（不再写死 3088）、启动失败打印日志并退出 1、`xdg-open` 放后台、日志跟着 `DSH_CONSOLE_HOME` 走

**更新通道**
- 更新清单改为 Ed25519 签名 + 内置公钥，验不过就拒绝（1.6.4）
- 解包前做归档路径校验，防 `../` 逃逸
- 更新检查加超时（原实现超时后 `updateBusy` 永久锁死）
- 拷贝中途失败从备份还原，不留半新半旧
- `restartArgs()`：升级后保留 `--port` / `--host`，不再掉回配置端口

**安装 / 引导**
- `bootstrap.sh` / `bootstrap.ps1` 下载 Node 强制校验 SHA256，拿不到官方哈希就中止（不再静默降级）
- `bootstrap.sh` 按 `uname -s` 选平台包，macOS 不再下 Linux 版
- `bootstrap.ps1` 显式启用 TLS 1.2，修 PowerShell 5.1 的"基础连接已经关闭"

**卸载**
- 卸载脚本随安装落地（以前装完就找不到）
- 默认连 `@deepseek-ai/dsh` 一起卸；npm 卸不掉时按真实包目录清（含软链、`bin/dsh`）
- 修 `[ "$pid" = "$$" ] || continue` 写反导致的"卸载后进程仍在跑"
- `--keep-dsh` / `--purge` / `--yes` 三个开关，交互先列清单再确认

**服务 / 进程**
- macOS 开机自启改用 launchd（原实现往 systemd 目录写 unit，等于空操作）
- systemd 单元 `ExecStart` 路径加引号，支持带空格的安装路径
- `spawn` 加 `guardSpawn`：子进程起不来不再带走整个控制台
- 进程识别 macOS 走 `ps`，Linux 走 `/proc`；停止时不使用 `pkill -f`

**配置 / 界面**
- `config.json` 原子写 + `.bak` 恢复；`applyConfig` 先算后提交
- 设置页 `nodePath` 真正生效（`activeNode()`）
- 反向代理监听地址校验（拒绝域名与乱填）；改控制台端口返回 `needsConsoleRestart` 并提示
- 修 `withBusy()` 无条件解锁按钮、连续弹窗第二个被隐藏
- token 用完从地址栏清除（`history.replaceState`）

背景与逐条说明见 [AUDIT.md](../AUDIT.md)。

## 跑测试

```bash
cd dsh-console-1.6.3        # 打完补丁之后
node --test test/console.test.js   # 或 npm test
```

需要 Node 20+（`node:test` 的 describe/it）。测试不联网、不需要装 dsh，全程在临时目录里跑。

## 注意

应用补丁会改变 `dsh-console.js` 的内容。如果同时启用了更新验签，**发布新版本时必须用同一把私钥签名**，否则老客户端会拒绝更新。
