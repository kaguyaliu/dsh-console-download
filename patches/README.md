# 补丁说明

## installer-and-console-fixes.patch

针对 1.6.3 发行包的综合修复（四轮累计），涉及 11 个文件、1330 行改动，含一套 56 用例的测试。

应用方式：

```bash
tar -xzf releases/dsh-console-1.6.3.tar.gz
cd dsh-console-1.6.3
patch -p1 < ../patches/installer-and-console-fixes.patch
```

修改内容：

- `dsh-console.js`：更新清单验签（Ed25519）、npm 包规格改 `@latest`、systemd 单元路径加引号
- `bootstrap.sh`：Node.js 下载改为多源重试 + 强制 SHA256 校验
- `bootstrap.ps1`：拿不到官方哈希时拒绝安装，不再静默跳过
- `uninstall.sh`：rm 安全护栏、精确停止残留进程、清理桌面菜单项
- `install.sh` / `install.ps1`：npm 命令补 `@latest`
- `presets/plugins.json`：插件地址钉到 commit sha，并写入 sha256
- `dsh-console.js`（第三轮）：token 落盘、一键配置包名补 `@latest`、配置原子保存、
  macOS 进程识别走 `ps`、路径前缀误判、CLI 参数校验、Node 要求提示
- `ui.html`：token 用完从地址栏清除（`history.replaceState`）
- `README.md`：安装命令补 `@latest`
- `test/console.test.js`：新增 56 个用例的测试套件（`npm test`）
- `package.json`：测试脚本与 `files` 列表带上 `test`

背景与逐条说明见 [AUDIT.md](../AUDIT.md)。

## 跑测试

```bash
cd dsh-console-1.6.3
node --test test/console.test.js   # 或 npm test
```

需要 Node 20+（`node:test` 的 describe/it）。测试不联网、不需要装 dsh，全程在临时目录里跑。

## 注意

应用补丁会改变 `dsh-console.js` 的内容。如果同时启用了更新验签，**发布新版本时必须用同一把私钥签名**，否则老客户端会拒绝更新。
