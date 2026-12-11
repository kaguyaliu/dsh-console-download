# Windows 安装程序（setup.exe）

一个 Go 单文件程序，把发行包整体嵌进 exe，双击后解包并调用包里那套 `bootstrap.ps1`。
它自己**不实现**安装逻辑——装 Node、校验 SHA256、装 dsh 与插件、建快捷方式，全在脚本里。
重复实现一套只会让两边慢慢漂移。

```
installer/
├── main.go              # 解包 + 调用引导脚本
├── console_windows.go   # 控制台切 UTF-8（否则中文在 GBK 代码页下是乱码）
├── console_other.go
├── build.sh             # 打包成 exe
└── payload/             # 构建时放 dsh-console-<版本>.tar.gz（不进仓库）
```

## 构建

```bash
# 先有 releases/dsh-console-1.7.3.tar.gz
cd installer && ./build.sh 1.7.3
# → releases/dsh-console-1.7.3-setup.exe

cd .. && node tools/release.mjs sign releases/   # exe 会一起写进 SHA256SUMS
```

## 行为

- 双击打开控制台窗口，中文提示，回车开始。
- 参数与旧安装器一致：`-yes` 不询问、`-dir <路径>` 指定安装目录（转成 `DSH_CONSOLE_PREFIX` 交给脚本）、`-no-start` 装完不启动。
- 另有 `-dry-run` 只解包不安装、`-keep` 装完保留临时文件，两个都是排查用。
- 解包时剥掉发行包的第一层版本目录，目录项与符号链接一律跳过（不处理链接就不会有路径穿越）。
- 失败时打印子进程退出码、常见原因与日志位置，然后停住窗口。

## 已知限制

- **没有代码签名**。首次运行会弹 SmartScreen「Windows 已保护你的电脑」。消除它需要 CA 签发的证书（CA/B Forum 要求硬件令牌或云端 HSM），没有免费方案。
- 不请求管理员权限，装到 `%LOCALAPPDATA%\dsh-console`。
- 内核逻辑在 Linux 上用一个假发行包验证过（解包/权限/失败退出码），Windows 真机行为未验证。
