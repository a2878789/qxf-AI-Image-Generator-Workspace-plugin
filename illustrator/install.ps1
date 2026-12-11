﻿﻿$ErrorActionPreference = "Stop"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  AI 生图工作台 - Adobe Illustrator CEP 安装器" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExtId = "com.qxf.ai-studio.illustrator"
$SubSourceDir = Join-Path $ScriptDir $ExtId
$IsFlatLayout = $false
if (Test-Path (Join-Path $SubSourceDir "CSXS\manifest.xml")) {
    $SourceDir = $SubSourceDir
} elseif (Test-Path (Join-Path $ScriptDir "CSXS\manifest.xml")) {
    $SourceDir = $ScriptDir
    $IsFlatLayout = $true
} else {
    Write-Host "[错误] 未找到插件目录（缺少 CSXS\manifest.xml）: $ScriptDir" -ForegroundColor Red
    exit 1
}

# 1. 开启 Adobe CEP PlayerDebugMode (支持 CSXS.9 ~ CSXS.13，覆盖 AI 2019 ~ 2026+)
Write-Host "[1/2] 正在为 Adobe CEP 开启本地插件加载权限 (PlayerDebugMode)..." -ForegroundColor Yellow
foreach ($ver in 9..13) {
    $regPath = "HKCU:\Software\Adobe\CSXS.$ver"
    if (-not (Test-Path $regPath)) {
        New-Item -Path $regPath -Force | Out-Null
    }
    Set-ItemProperty -Path $regPath -Name "PlayerDebugMode" -Value "1" -Type String
}
Write-Host "      已配置 CSXS.9 ~ CSXS.13 调试加载权限（无需管理员权限）。" -ForegroundColor Green

# 2. 复制插件到当前用户的 Adobe CEP 扩展目录
$TargetRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$TargetDir = Join-Path $TargetRoot $ExtId

Write-Host "[2/2] 正在安装插件到: $TargetDir" -ForegroundColor Yellow
if (-not (Test-Path $TargetRoot)) {
    New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null
}
if (Test-Path $TargetDir) {
    Remove-Item -Path $TargetDir -Recurse -Force
}
if ($IsFlatLayout) {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    $exclude = @("Install-Illustrator-Windows.bat", "Install-Illustrator-macOS.command", "install.ps1", "README.md")
    Get-ChildItem -Path $SourceDir -Force | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination $TargetDir -Recurse -Force
    }
} else {
    Copy-Item -Path $SourceDir -Destination $TargetDir -Recurse -Force
}

Write-Host ""
Write-Host "[完成] 安装成功！" -ForegroundColor Green
Write-Host "请完全退出并重启 Adobe Illustrator，然后在顶部菜单栏点击：" -ForegroundColor White
Write-Host "  窗口 -> 扩展（旧版）-> AI 生图工作台" -ForegroundColor Cyan
Write-Host ""
