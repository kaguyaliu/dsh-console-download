// dsh-console 安装程序：单文件 exe，内嵌发行包，双击即装。
//
// 做的事很少，也很直白：把内嵌的压缩包解到临时目录，然后调用包里那套
// 已经验证过的引导脚本（Windows 上是 bootstrap.ps1）。装 Node、校验 SHA256、
// 装 DSH 与插件、建快捷方式，全在脚本里，这里不重复实现一遍——重复实现
// 就意味着两套行为会慢慢漂移。
package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	_ "embed"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

//go:embed payload/dsh-console.tar.gz
var payload []byte

// 构建时用 -ldflags "-X main.version=1.7.3" 覆盖
var version = "dev"

func main() {
	var assumeYes bool
	var keep bool
	var dry bool
	var targetDir string
	var noStart bool
	flag.BoolVar(&assumeYes, "yes", false, "不再询问，直接开始安装")
	flag.StringVar(&targetDir, "dir", "", "安装目录（默认 %LOCALAPPDATA%\\dsh-console）")
	flag.BoolVar(&noStart, "no-start", false, "装完不启动控制台")
	flag.BoolVar(&keep, "keep", false, "安装结束后保留解压出的临时文件（排查用）")
	flag.BoolVar(&dry, "dry-run", false, "只解压，不执行安装（排查用）")
	flag.Parse()

	setupConsole()

	fmt.Println()
	fmt.Printf("  DSH Console %s  安装程序\n", version)
	fmt.Println("  DeepSeek Harness 的浏览器控制台")
	fmt.Println("  ------------------------------------------------------")
	fmt.Println()
	where := targetDir
	if where == "" {
		where = installHint()
	}
	fmt.Println("  安装位置：", where)
	fmt.Println("  需要联网：首次安装会下载 Node.js 与 DeepSeek Harness（几百兆）。")
	fmt.Println()

	if !assumeYes {
		fmt.Print("  按回车开始安装，输入 n 取消：")
		var answer string
		fmt.Scanln(&answer)
		if strings.EqualFold(strings.TrimSpace(answer), "n") {
			fmt.Println("  已取消，什么都没改。")
			pause()
			return
		}
	}

	workDir, err := os.MkdirTemp("", "dsh-console-setup-*")
	if err != nil {
		fail("无法创建临时目录：" + err.Error())
		return
	}
	if !keep && !dry {
		defer os.RemoveAll(workDir)
	}

	fmt.Println()
	fmt.Println("  [1/2] 解压安装文件...")
	if err := extract(workDir); err != nil {
		fail("解压失败：" + err.Error())
		return
	}

	if dry {
		fmt.Println("  已解压到：", workDir)
		fmt.Println("  按 -dry-run 的要求停在这里，没有执行任何安装动作。")
		pause()
		return
	}

	script := bootstrapScript(workDir)
	if _, err := os.Stat(script); err != nil {
		fail("安装包里没有找到引导脚本：" + script)
		return
	}

	fmt.Println("  [2/2] 开始安装（下面这段输出很长，装完会自动停住）...")
	fmt.Println()

	err = runBootstrap(script, targetDir, noStart)
	fmt.Println()
	if err != nil {
		fail("安装没有完成：" + err.Error())
		fmt.Println("  常见原因：网络不通、代理拦住了 nodejs.org、杀毒软件拦下了下载的 node.exe。")
		fmt.Println("  排查可以看日志：", logHint())
		pause()
		os.Exit(1)
	}

	fmt.Println()
	fmt.Println("  装好了。控制台页面应该已经在浏览器里打开；")
	fmt.Println("  以后从桌面快捷方式「DSH Console」启动。")
	if keep {
		fmt.Println("  临时文件保留在：", workDir)
	}
	pause()
}

// installHint 只是给人看的说明，真实路径由安装脚本决定。
// logHint 单独成函数：含 %USERPROFILE% 的字符串直接喂给 Println 会被 vet 当作格式串。
func logHint() string {
	if runtime.GOOS == "windows" {
		return `%USERPROFILE%\.dsh-console\serve.log`
	}
	return "~/.dsh-console/serve.log"
}

func installHint() string {
	if runtime.GOOS == "windows" {
		return `%LOCALAPPDATA%\dsh-console`
	}
	return "~/.local/share/dsh-console"
}

func bootstrapScript(dir string) string {
	if runtime.GOOS == "windows" {
		return filepath.Join(dir, "bootstrap.ps1")
	}
	return filepath.Join(dir, "bootstrap.sh")
}

// runBootstrap 把安装目录与"不启动"交给包里那套脚本。
// 目录走环境变量 DSH_CONSOLE_PREFIX：install.sh / install.ps1 认的就是这个名，
// 这样 exe 不需要为两个平台各写一套参数。
func runBootstrap(script, dir string, noStart bool) error {
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		args := []string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script}
		if noStart {
			args = append(args, "-NoStart")
		}
		cmd = exec.Command("powershell", args...)
	} else {
		args := []string{script}
		if noStart {
			args = append(args, "--no-start")
		}
		cmd = exec.Command("sh", args...)
	}
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if dir != "" {
		abs, err := filepath.Abs(dir)
		if err != nil {
			return err
		}
		cmd.Env = append(os.Environ(), "DSH_CONSOLE_PREFIX="+abs)
	}
	return cmd.Run()
}

func fail(message string) {
	fmt.Println()
	fmt.Println("  [失败] " + message)
}

func pause() {
	fmt.Println()
	fmt.Print("  按回车关闭窗口...")
	var dummy string
	fmt.Scanln(&dummy)
}

// extract 把内嵌的 tar.gz 解开到 dir。目录项与符号链接一律跳过：
// 安装器不需要它们，而处理链接是路径穿越的常见来源。
func extract(dir string) error {
	zr, err := gzip.NewReader(bytes.NewReader(payload))
	if err != nil {
		return err
	}
	defer zr.Close()

	tr := tar.NewReader(zr)
	root := filepath.Clean(dir) + string(os.PathSeparator)
	for {
		header, err := tr.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		if header.Typeflag != tar.TypeReg {
			continue
		}
		// 发行包的第一层是版本目录（dsh-console-1.7.3/），剥掉它，
		// 让 bootstrap 脚本直接落在解压根目录下，路径不依赖版本号。
		parts := strings.SplitN(filepath.ToSlash(header.Name), "/", 2)
		if len(parts) < 2 || parts[1] == "" {
			continue
		}
		target := filepath.Join(dir, filepath.FromSlash(parts[1]))
		if !strings.HasPrefix(filepath.Clean(target)+string(os.PathSeparator), root) {
			return fmt.Errorf("压缩包里有越界路径：%s", header.Name)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		mode := os.FileMode(0o644)
		if header.FileInfo().Mode()&0o111 != 0 {
			mode = 0o755
		}
		file, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
		if err != nil {
			return err
		}
		if _, err := io.Copy(file, tr); err != nil {
			file.Close()
			return err
		}
		file.Close()
	}
}
