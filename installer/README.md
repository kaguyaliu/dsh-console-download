# Windows 图形安装器

NSIS 脚本，产出单文件 `setup.exe`：欢迎 → 选目录 → 勾选项 → 进度（实时日志）→ 完成。
卸载走同一套界面，入口在开始菜单和「设置 → 应用 → 已安装的应用」。

```
installer/
├── nsis/setup.nsi        # 安装与卸载向导
├── nsis/app.ico          # 图标（安装器窗口、快捷方式、控制面板条目）
├── nsis/make-icon.py     # 生成 app.ico，改颜色重跑这个
└── build-installer.sh    # 打 exe
```

图标不用 PIL 的 `save(format="ICO")`：它在 128/256 这类尺寸上会写 PNG 压缩条目，
NSIS 的加载器只认经典 BMP 条目，会报 `can't open file`。`make-icon.py` 里手工拼的 ICO。

## 构建

```bash
# 先有 releases/dsh-console-1.7.7.tar.gz
sudo apt-get install -y nsis        # 只需一次
cd installer && ./build-installer.sh 1.7.7
# → releases/dsh-console-1.7.7-setup.exe

# 只想验证能不能编译，别碰 releases/（否则清单哈希会和线上对不上）
./build-installer.sh 1.7.7 /tmp/verify-build.exe

cd .. && node tools/release.mjs sign releases/
```

## 它做什么，不做什么

只做界面和"铺地板"：解包文件、建快捷方式、写控制面板卸载项、把脚本输出滚到详情框。

安装动作本身仍然由包里的 `install.ps1` / `bootstrap.ps1` 完成，卸载由 `uninstall.ps1` 完成。
安装器和脚本之间只通过一个约定通信：环境变量 `DSH_CONSOLE_PREFIX`（安装目录）。

这样脚本改了，安装器不用跟着改；反过来界面改版也不会碰安装逻辑。

## 命令行

| 参数 | 作用 |
|---|---|
| `/S` | 静默安装（不显示向导） |
| `/D=路径` | 指定安装目录（必须放在最后，NSIS 标准） |
| `-dir 路径` | 同上，兼容旧版安装器（引号会被剥掉；路径带空格请用 `/D=`） |
| `-no-start` | 装完不启动控制台 |
| `uninst.exe /S` | 静默卸载 |

## 快捷方式指向哪

桌面与开始菜单的快捷方式不指向 `dsh-console.cmd`——那会留一个最小化黑窗口，而且浏览器不会自己打开。
改为 `wscript.exe` + `dsh-console-launch.vbs`（无窗口）→ `launch.ps1`（探端口、按需启动、开浏览器到带 token 的地址）。
`$SYSDIR\wscript.exe` 不存在时（组策略禁用 Windows Script Host）退回 `powershell.exe -WindowStyle Hidden -File launch.ps1`。

`launch.ps1` 必须带 UTF-8 BOM，`dsh-console-launch.vbs` 必须纯 ASCII——PowerShell 5.1 和 VBScript 都按系统 ANSI 代码页读脚本，编码错了中文就是乱码。测试里有断言。

## 升级

装过旧版时，向导启动先读 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\DSHConsole`
的 `DisplayVersion`：版本不同就弹一句"检测到 1.7.x，将升级到 1.7.6，配置、插件和会话都保留"，
并把安装目录预填成上次那个。选「否」直接退出，不动任何文件。

## 已知限制

- **没有代码签名**，首次运行会弹 SmartScreen「Windows 已保护你的电脑」。消除它需要 CA 证书（硬件令牌或云端 HSM），没有免费方案。
- 安装器是 32 位程序（NSIS 默认），在 64 位 Windows 上通过 WOW64 运行，不影响安装结果。
- 界面与流程在 Linux 上只能验证到"编译通过 + 文件全部打包 + PE 是 GUI 子系统"，**没有 Windows 真机跑过**。
