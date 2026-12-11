# 更新通道安全与代码签名

> **当前状态（1.7.0）**：问题已修复。从 1.6.4 起内置发布公钥、更新包强制验签（验不过即拒绝，`DSH_CONSOLE_ALLOW_UNSIGNED_UPDATE=1` 才会放行），清单由 Ed25519 私钥在本地签名。本文保留为问题记录与方案说明。

本文说明 1.6.3 及之前版本在「自动更新」上的一个安全问题，以及修复方式。**建议所有分发渠道尽快跟进，并在下一个版本里内置公钥。**

## 问题

自动更新的原有流程是：

1. 拉 Gitee Release 的 `latest`
2. 下载 `dsh-console-*.tar.gz`
3. 拉同一个 Release 里的 `SHA256SUMS`
4. 比对下载包的 SHA256
5. 解压、备份、替换 `dsh-console.js`、重启

问题在于：**更新包和哈希清单由同一个仓库、同一个账号发布**。只要 Gitee 账号失守，或者下载链路被劫持（镜像、代理、DNS、CDN），攻击者可以同时替换包和哈希，第 4 步必然通过。

另外原实现里 `if (line)` 是「清单里找不到对应行就跳过校验」，删掉那一行哈希即可绕过。

结论：现有的 SHA256 校验只能防**传输损坏**，不能防**篡改**。而自动更新的产物是 `dsh-console.js` 本身，一旦被替换就是任意代码执行。

## 为什么「给 exe 签名」不够

发行结构决定了签名的覆盖面：

| 产物 | 作用 | 签名后保护到了什么 |
|---|---|---|
| `dsh-console-1.6.3-setup.exe` | 安装器，装出程序文件 | 首次安装的可信来源 |
| `dsh-console.js` | 实际运行的进程 | **自动更新换的就是它** |

所以只签 exe：首装显示「已验证发布者」，之后每次自动更新换进来的 JS 完全没有签名保护。**必须同时给更新清单签名**，签名才有意义。

## 修复：两层

### 第一层：清单签名（Ed25519，必做）

- 发布时对 `SHA256SUMS` 的完整内容做 Ed25519 签名，产出 `SHA256SUMS.sig`
- 客户端**内置公钥**（不通过网络获取）
- 更新流程改为：下载包 → 拉清单和签名 → 用内置公钥验签 → 通过后才比对包哈希
- fail-closed：缺 `.sig`、验签失败、清单里找不到包名，一律拒绝更新

因为公钥在客户端里，攻击者没有私钥就伪造不出能通过验签的清单，替换包和哈希都没用。

私钥必须**离线保管**，绝不进仓库、不进 CI 明文变量。

### 第二层：Authenticode 签名（解决「未知发布者」）

给 exe / installer 做代码签名。注意选择支持云端签名的方案，否则拿不到 USB 令牌就没法签：

| 方案 | 适用情况 |
|---|---|
| Azure Trusted Signing | 约 $9.99/月，纯 API，适合无 Windows 机器的场景 |
| SSL.com eSigner / DigiCert KeyLocker | 云端 HSM，兼容 `osslsigncode` |
| 传统 OV/EV + USB token | 必须插硬件令牌 |

Linux 上签 Windows 产物：

```bash
osslsigncode sign \
  -certs cert.pem -key key.pem \
  -ts http://timestamp.digicert.com \
  -in dsh-console-1.6.3-setup.exe \
  -out dsh-console-1.6.3-setup-signed.exe
```

`-ts` 时间戳不能省，否则证书到期后所有旧签名一起失效。

关于 SmartScreen：2023 年后微软取消了 EV 证书的即时豁免，OV/EV 都要积累下载声誉，签完不会立刻不弹警告。

## 落地步骤

### 1. 生成发布密钥（只做一次，免费）

不需要向任何 CA 申请。本地生成 Ed25519 密钥对即可：

```bash
node tools/release.mjs init
```

密钥存放在 `~/.dsh-release/`（私钥权限自动 600），**不在仓库里**。输出会打印公钥 base64 和 SHA256 指纹。

私钥务必离线备份（加密 U 盘）。丢了只能换密钥发新版，泄露了要立刻更换。

### 2. 把公钥写进代码

```bash
node tools/inject-pubkey.mjs
```

自动把公钥填入 `dsh-console.js` 的 `UPDATE_PUBKEY`，幂等，不会叠加。装了控制台的话再对安装目录那份执行一次：

```bash
node tools/inject-pubkey.mjs ~/.local/share/dsh-console/dsh-console.js
```

### 3. 公开公钥指纹（关键，免费的第二信源）

```bash
node tools/release.mjs fingerprint
```

把这串指纹贴到**仓库之外**的地方——博客、公众号、群公告都行。因为哈希清单和更新包在同一个仓库，一旦账号失守两者都能被替换；指纹独立发布，等于多一道人工比对。用户拿到更新时可以核对手上的公钥指纹是否一致。

### 4. 发布时签名

```bash
node tools/release.mjs sign releases/
```

产出 `SHA256SUMS` 和 `SHA256SUMS.sig`，**两者都要上传到 Release**。漏传 `.sig` 会导致客户端拒绝更新。

### 5. 发布前自检

```bash
node tools/release.mjs verify releases/
```

### 6. 应用补丁

```bash
cd dsh-console-1.6.3
patch -p1 < ../patches/installer-and-console-fixes.patch
```

这个补丁同时包含更新验签、安装脚本校验修复等 6 个文件的改动，逐条说明见 [AUDIT.md](AUDIT.md)。

补丁包含两处修复：

- 更新验签（`verifySumsSignature` + `performUpdate` 改为 fail-closed）
- 修正 `installDsh()` 的包规格：`@deepseek-ai/dsh` 目前只有预发布版（`0.2.2-rc.5`），semver 的 `*` 范围不匹配预发布版，直接写包名会 `ETARGET` 失败；改为 `@latest` 走 dist-tag

## 费用说明

| 项目 | 费用 |
|---|---|
| 更新清单签名（Ed25519） | **免费**，本地自行生成 |
| 公钥指纹公示 | **免费** |
| Windows 代码签名（Authenticode） | 无免费可信方案，见下文 |

代码签名证书不存在类似 Let's Encrypt 的免费方案——CA/B Forum 要求私钥存放在硬件令牌或云端 HSM，成本转移到了证书上。自签名证书免费，但只对手动导入根证书的机器有效，公众用户仍会看到「未知发布者」。

如果需要转正，最低成本是 Certum 的开源证书（约 €29/年）。SignPath Foundation 对 OSI 开源项目免费，但要求公开源码，本仓库只分发二进制，通常不满足条件。

**结论**：清单签名免费且是防篡改的核心，应当立刻上线；exe 签名在拿到证书前宁可保持未签名并在文档里说明，也不要用自签名证书制造「已签名但仍被拦截」的困惑。

## 环境变量

| 变量 | 作用 |
|---|---|
| `DSH_CONSOLE_UPDATE_PUBKEY` | 覆盖内置公钥，用于自建更新源 |
| `DSH_CONSOLE_UPDATE_API` | 覆盖更新源 API |
| `DSH_CONSOLE_DSH_SPEC` | 覆盖 dsh 安装规格（默认 `@deepseek-ai/dsh@latest`） |
| `DSH_CONSOLE_ALLOW_UNSIGNED_UPDATE=1` | 退化为旧的仅哈希校验，**不建议** |
| `DSH_CONSOLE_DISABLE_UPDATE=1` | 完全关闭自动更新 |

## 验证

```bash
node tools/test-verify.mjs
```

覆盖 5 个场景：正常签名、缺签名、签名截断、清单篡改、换私钥签名。

手工验证篡改防护：

```bash
# 改包内容
echo "malicious" > releases/dsh-console-1.6.3.tar.gz
node tools/release.mjs verify releases/   # 哈希不符，退出码 1

# 攻击者同时重算哈希表
sha256sum releases/*.tar.gz > releases/SHA256SUMS
node tools/release.mjs verify releases/   # 清单验签失败，退出码 1
```

第二种情况是关键：旧实现会放行，新实现拒绝。

## 工具清单

```
tools/
├── release.mjs         # init / sign / verify / fingerprint 四合一
├── inject-pubkey.mjs   # 把公钥写入 UPDATE_PUBKEY，幂等
├── sign-release.mjs    # 独立签名脚本（CI 用）
├── verify-release.mjs  # 独立校验脚本（CI 用）
└── test-verify.mjs     # verifySumsSignature 隔离测试

patches/
├── installer-and-console-fixes.patch
└── README.md
```

## CI 集成

```yaml
# 发布流水线里加一步，失败即阻断
- run: node tools/release.mjs verify releases/
```

私钥放 CI 的加密变量或 secret 里，绝不写进仓库。更稳妥的做法是签名在本地做，CI 只做校验——私钥不上任何联网机器。
