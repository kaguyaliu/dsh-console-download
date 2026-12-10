# 更新通道安全与代码签名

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

### 1. 生成发布密钥（只做一次）

```bash
node -e "const c=require('crypto'),f=require('fs');const{pub,prv}=c.generateKeyPairSync('ed25519');f.writeFileSync('release.key',prv.export({type:'pkcs8',format:'pem'}));console.log(pub.export({type:'spki',format:'der'}).subarray(-32).toString('base64'))"
```

私钥 `release.key` 离线保存，公钥填进 `dsh-console.js` 的 `UPDATE_PUBKEY`。

### 2. 发布时签名

```bash
node tools/sign-release.mjs releases/ release.key
```

产出 `releases/SHA256SUMS` 和 `releases/SHA256SUMS.sig`，两者都要上传到 Release。

### 3. 发布前自检

```bash
node tools/verify-release.mjs releases/ release.pub
```

### 4. 应用补丁

```bash
patch -p0 < patches/update-signature.patch
```

补丁包含两处修复：

- 更新验签（`verifySumsSignature` + `performUpdate` 改为 fail-closed）
- 修正 `installDsh()` 的包规格：`@deepseek-ai/dsh` 目前只有预发布版（`0.2.2-rc.5`），semver 的 `*` 范围不匹配预发布版，直接写包名会 `ETARGET` 失败；改为 `@latest` 走 dist-tag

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
node tools/verify-release.mjs releases/ release.pub   # 哈希不符，退出码 1

# 攻击者同时重算哈希表
sha256sum releases/*.tar.gz > releases/SHA256SUMS
node tools/verify-release.mjs releases/ release.pub   # 清单验签失败，退出码 1
```

第二种情况是关键：旧实现会放行，新实现拒绝。
