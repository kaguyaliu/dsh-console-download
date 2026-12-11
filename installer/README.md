# Windows 图形安装器

NSIS 脚本，产出单文件 `setup.exe`：欢迎 → 选目录 → 勾选项 → 进度（实时日志）→ 完成。
卸载走同一套界面，入口在开始菜单和「设置 → 应用 → 已安装的应用」。

```
installer/
├── nsis/setup.nsi        # 安装与卸载向导
└── build-installer.sh    # 打 exe
```

## 构建

```bash
# 先有 releases/dsh-console-1.7.5.tar.gz
sudo apt-get install -y nsis        # 只需一次
cd installer && ./build-installer.sh 1.7.5
# → releases/dsh-console-1.7.5-setup.exe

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
| `-dir 路径` | 同上，兼容旧版安装器 |
| `-no-start` | 装完不启动控制台 |
| `uninst.exe /S` | 静默卸载 |

## 已知限制

- **没有代码签名**，首次运行会弹 SmartScreen「Windows 已保护你的电脑」。消除它需要 CA 证书（硬件令牌或云端 HSM），没有免费方案。
- 安装器是 32 位程序（NSIS 默认），在 64 位 Windows 上通过 WOW64 运行，不影响安装结果。
- 界面与流程在 Linux 上只能验证到"编译通过 + 文件全部打包 + PE 是 GUI 子系统"，**没有 Windows 真机跑过**。
