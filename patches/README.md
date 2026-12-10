# 补丁说明

## installer-and-console-fixes.patch

针对 1.6.3 发行包的综合修复，涉及 7 个文件、453 行改动。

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

背景与逐条说明见 [AUDIT.md](../AUDIT.md)。

## 注意

应用补丁会改变 `dsh-console.js` 的内容。如果同时启用了更新验签，**发布新版本时必须用同一把私钥签名**，否则老客户端会拒绝更新。
