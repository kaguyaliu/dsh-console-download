; DSH Console 图形安装/卸载向导（NSIS 3）
;
; 编译：makensis -DAPPVER=1.7.5 -DDIST=/abs/path/dist -DOUTFILE=/abs/path/out.exe setup.nsi
;
; 安装动作仍然交给发行包里的 install.ps1 / bootstrap.ps1。这里只负责界面、
; 铺文件、快捷方式、控制面板里的卸载项，以及把脚本输出实时滚到详情框里。

Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"

${StrStr}
${StrRep}

!ifndef APPVER
  !define APPVER "0.0.0"
!endif
!ifndef DIST
  !error "缺少 -DDIST=<发行包解包目录>"
!endif
!ifndef OUTFILE
  !define OUTFILE "dsh-console-setup.exe"
!endif

!define APPNAME "DSH Console"
!define PUBLISHER "辉夜"
!define APPURL "https://gitee.com/kaguyaliu/dsh-console-download"
!define REG_APP "Software\DSHConsole"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DSHConsole"

Name "${APPNAME} ${APPVER}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\dsh-console"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
Icon "${__FILEDIR__}app.ico"
UninstallIcon "${__FILEDIR__}app.ico"

Var OptInstallDsh
Var OptDesktop
Var OptStart
Var UnKeepDsh
Var UnPurge
Var HDsh
Var HDesktop
Var HStart
Var HKeepDsh
Var HPurge
Var ArgDir
Var ArgNoStart
Var Installed
Var LaunchExe
Var LaunchArgs

!define MUI_ABORTWARNING
; 窗口左上角、欢迎页与卸载页的图标
!define MUI_ICON "${__FILEDIR__}app.ico"
!define MUI_UNICON "${__FILEDIR__}app.ico"
!define MUI_WELCOMEPAGE_TITLE "安装 ${APPNAME} ${APPVER}"
!define MUI_WELCOMEPAGE_TEXT "这是 DeepSeek Harness 的浏览器控制台。$\r$\n$\r$\n装好之后，在浏览器里管理 dsh 的启停、插件、反向代理和日志。$\r$\n$\r$\n不需要管理员权限，装在当前用户目录下。$\r$\n$\r$\n点「下一步」继续。"
!define MUI_FINISHPAGE_TITLE "${APPNAME} 已经装好"
!define MUI_FINISHPAGE_TEXT "桌面和开始菜单里都有入口，双击就打开控制台。$\r$\n$\r$\n以后要卸载：开始菜单 → DSH Console → 卸载 DSH Console，或者「设置 → 应用」。"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom OptionsPage OptionsLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

UninstPage custom un.OptionsPage un.OptionsLeave
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

; 旧版安装器是 `-dir <目录> -no-start -yes`；图形版继续认，另外认 NSIS 的 /S 与 /D=
Function .onInit
  ${GetParameters} $R0

  ClearErrors
  ${GetOptions} $R0 "-dir" $ArgDir
  ${IfNot} ${Errors}
    ${If} $ArgDir != ""
      ; 允许 -dir "C:\some dir" 这种写法：先剥掉引号。
      ; GetOptions 遇到空格就停，路径带空格请用 NSIS 的 /D=C:\some dir
      ${StrRep} $ArgDir $ArgDir '"' ""
      ${StrRep} $ArgDir $ArgDir "'" ""
      StrCpy $INSTDIR $ArgDir
    ${EndIf}
  ${EndIf}

  ${StrStr} $R1 $R0 "-no-start"
  ${If} $R1 != ""
    StrCpy $ArgNoStart "1"
  ${EndIf}

  StrCpy $OptInstallDsh "1"
  StrCpy $OptDesktop "1"
  StrCpy $OptStart "1"
  ${If} $ArgNoStart == "1"
    StrCpy $OptStart "0"
  ${EndIf}
  StrCpy $UnKeepDsh "0"
  StrCpy $UnPurge "0"

  ; 已装过就沿用上次的目录（命令行明确给了 -dir 时以命令行为准）
  ReadRegStr $R2 HKCU "${REG_APP}" "InstallDir"
  ${If} $R2 != ""
  ${AndIf} $ArgDir == ""
    StrCpy $INSTDIR $R2
  ${EndIf}

  ; 已有安装就提示是升级，别让用户以为是重装
  ReadRegStr $R3 HKCU "${UNINST_KEY}" "DisplayVersion"
  ${If} $R3 != ""
  ${AndIf} $R3 != "${APPVER}"
    MessageBox MB_YESNO|MB_ICONQUESTION "检测到已安装 ${APPNAME} $R3。$\r$\n$\r$\n将升级到 ${APPVER}，原来的配置、插件和会话都保留。$\r$\n安装目录：$INSTDIR$\r$\n$\r$\n现在升级吗？" /SD IDYES IDYES .upgrade_ok
    Abort
    .upgrade_ok:
  ${EndIf}
FunctionEnd

Function OptionsPage
  !insertmacro MUI_HEADER_TEXT "安装选项" "下面两项需要联网，第一次会下载 Node.js 与 DeepSeek Harness，可能要几分钟。"

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 20u "控制台会装到上一步选的目录。"
  Pop $0

  ${NSD_CreateCheckbox} 0 24u 100% 14u "顺便装好 DeepSeek Harness、pnpm 与推荐插件（推荐）"
  Pop $HDsh
  ${NSD_SetState} $HDsh ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 42u 100% 14u "创建桌面快捷方式"
  Pop $HDesktop
  ${NSD_SetState} $HDesktop ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 60u 100% 14u "安装完成后启动控制台"
  Pop $HStart
  ${NSD_SetState} $HStart ${BST_CHECKED}

  ${NSD_CreateLabel} 0 84u 100% 34u "不勾第一项时只装控制台本体。已经有 dsh、或者想自己控制版本时这么选，之后在「服务」页点「一键配置」也能补装。"
  Pop $0

  nsDialogs::Show
FunctionEnd

Function OptionsLeave
  ${NSD_GetState} $HDsh $OptInstallDsh
  ${NSD_GetState} $HDesktop $OptDesktop
  ${NSD_GetState} $HStart $OptStart
FunctionEnd

Section "主程序" SEC_MAIN
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${DIST}\*.*"
  DetailPrint "文件已复制到 $INSTDIR"

  ; 让子脚本装到同一个目录：install.ps1 / uninstall.ps1 都认这个变量
  System::Call 'Kernel32::SetEnvironmentVariable(t, t) i ("DSH_CONSOLE_PREFIX", "$INSTDIR")'

  ${If} $OptInstallDsh == "1"
    DetailPrint "正在准备 Node.js 与 DeepSeek Harness（需要联网，可能要几分钟）..."
    nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\bootstrap.ps1" -NoStart'
    Pop $0
    ${If} $0 != "0"
      DetailPrint "bootstrap.ps1 退出码 $0"
      MessageBox MB_ICONEXCLAMATION|MB_OK "控制台本体已经装好，但 DeepSeek Harness 没有装成功（退出码 $0）。$\r$\n$\r$\n常见原因：网络不通、代理拦住 nodejs.org、杀毒软件拦下 node.exe。$\r$\n装好后可在控制台「服务」页点「一键配置」重试。"
    ${EndIf}
  ${Else}
    DetailPrint "正在安装控制台..."
    nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\install.ps1"'
    Pop $0
    ${If} $0 != "0"
      MessageBox MB_ICONEXCLAMATION|MB_OK "安装控制台失败（退出码 $0）。$\r$\n$\r$\n可以手动运行：powershell -ExecutionPolicy Bypass -File $INSTDIR\install.ps1" /SD IDOK
    ${EndIf}
  ${EndIf}

  ; 快捷方式指向无窗口启动器（wscript + vbs）：
  ; 直接指 dsh-console.cmd 会留一个最小化的黑色窗口在任务栏，浏览器也不会自己打开，
  ; 用户看到的就是"双击图标，什么都没发生"。
  StrCpy $LaunchExe "$SYSDIR\wscript.exe"
  StrCpy $LaunchArgs '"$INSTDIR\dsh-console-launch.vbs"'
  ${IfNot} ${FileExists} "$INSTDIR\dsh-console-launch.vbs"
    StrCpy $LaunchExe "$INSTDIR\dsh-console.cmd"
    StrCpy $LaunchArgs "serve"
  ${ElseIfNot} ${FileExists} "$SYSDIR\wscript.exe"
    ; 组策略禁用 Windows Script Host 的机器上退回 PowerShell（会闪一下窗口）
    StrCpy $LaunchExe "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
    StrCpy $LaunchArgs '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\launch.ps1"'
  ${EndIf}

  ${If} $OptDesktop == "1"
    CreateShortCut "$DESKTOP\DSH Console.lnk" "$LaunchExe" "$LaunchArgs" "$INSTDIR\assets\app.ico" 0 SW_SHOWNORMAL "" "启动 DSH Console 并在浏览器中打开"
    DetailPrint "已创建桌面快捷方式"
  ${EndIf}
  CreateDirectory "$SMPROGRAMS\DSH Console"
  CreateShortCut "$SMPROGRAMS\DSH Console\DSH Console.lnk" "$LaunchExe" "$LaunchArgs" "$INSTDIR\assets\app.ico" 0 SW_SHOWNORMAL "" "启动 DSH Console 并在浏览器中打开"
  CreateShortCut "$SMPROGRAMS\DSH Console\卸载 DSH Console.lnk" "$INSTDIR\uninst.exe" "" "$INSTDIR\assets\app.ico" 0

  WriteUninstaller "$INSTDIR\uninst.exe"

  WriteRegStr HKCU "${REG_APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APPVER}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "URLInfoAbout" "${APPURL}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\assets\app.ico,0"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninst.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninst.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"

  StrCpy $Installed "1"
SectionEnd

; 安装器窗口关掉再启动，否则服务窗口会盖住向导
Function .onGUIEnd
  ${If} $Installed == "1"
  ${AndIf} $OptStart == "1"
    Exec 'cmd /c start "" "$INSTDIR\dsh-console.cmd" serve'
  ${EndIf}
FunctionEnd

Function un.OptionsPage
  !insertmacro MUI_HEADER_TEXT "卸载选项" "控制台会被移除；下面两项默认保留，需要一起清理时再勾。"

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 20u "将删除：程序目录 $INSTDIR、桌面与开始菜单快捷方式、用户 PATH 里的条目、开机自启。"
  Pop $0

  ${NSD_CreateCheckbox} 0 26u 100% 14u "保留 DeepSeek Harness（不勾则连同 npm 全局包 @deepseek-ai/dsh 一起卸载）"
  Pop $HKeepDsh
  ${NSD_SetState} $HKeepDsh ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 44u 100% 14u "同时删除配置、日志与会话数据（~\.dsh-console、~\.dsh、便携 Node）"
  Pop $HPurge
  ${NSD_SetState} $HPurge ${BST_UNCHECKED}

  ${NSD_CreateLabel} 0 68u 100% 36u "会话数据里可能有正在进行的对话。保留它，重装后还能接着用；确定不要了再勾第二项。"
  Pop $0

  nsDialogs::Show
FunctionEnd

Function un.OptionsLeave
  ${NSD_GetState} $HKeepDsh $UnKeepDsh
  ${NSD_GetState} $HPurge $UnPurge
FunctionEnd

Section "Uninstall"
  System::Call 'Kernel32::SetEnvironmentVariable(t, t) i ("DSH_CONSOLE_PREFIX", "$INSTDIR")'

  ${If} $UnKeepDsh == "1"
    nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\uninstall.ps1" -Yes -KeepDsh'
  ${ElseIf} $UnPurge == "1"
    nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\uninstall.ps1" -Yes -Purge'
  ${Else}
    nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\uninstall.ps1" -Yes'
  ${EndIf}
  Pop $0
  ${If} $0 != "0"
    DetailPrint "uninstall.ps1 退出码 $0，继续清理安装器自己创建的内容"
  ${EndIf}

  Delete "$DESKTOP\DSH Console.lnk"
  Delete "$SMPROGRAMS\DSH Console\DSH Console.lnk"
  Delete "$SMPROGRAMS\DSH Console\卸载 DSH Console.lnk"
  RMDir "$SMPROGRAMS\DSH Console"

  RMDir /r "$INSTDIR"

  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "${REG_APP}"
SectionEnd
