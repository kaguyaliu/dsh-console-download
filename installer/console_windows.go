//go:build windows

package main

import "syscall"

var setConsoleOutputCP = syscall.NewLazyDLL("kernel32.dll").NewProc("SetConsoleOutputCP")

// Windows 控制台默认是本地代码页（中文系统为 936/GBK）。
// 源码里的中文是 UTF-8，不切到 65001 就会显示成乱码。
func setupConsole() {
	setConsoleOutputCP.Call(65001)
}
