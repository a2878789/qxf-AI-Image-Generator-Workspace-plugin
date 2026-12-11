$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Show-Banner {
    Write-Host ""
    Write-Host "=====================================================" -ForegroundColor Cyan
    Write-Host "   AI 生图工作台 · 四端合一安装器 (Windows)" -ForegroundColor Cyan
    Write-Host "   Photoshop · Illustrator · WPS 演示 · WPS 文字" -ForegroundColor DarkCyan
    Write-Host "=====================================================" -ForegroundColor Cyan
    Write-Host ""
}

function Install-Photoshop {
    Write-Host ">>> 正在安装 [Photoshop UXP 面板]..." -ForegroundColor Yellow
    $src = Join-Path $ScriptDir "photoshop"
    $manifest = Join-Path $src "manifest.json"
    if (-not (Test-Path $manifest)) {
        throw "未找到 photoshop\manifest.json"
    }
    $targetRoot = Join-Path $env:APPDATA "Adobe\UXP\Plugins\External"
    $target = Join-Path $targetRoot "aiimgbrg"
    $stage = "$target.new"
    $old = "$target.old"

    if (-not (Test-Path $targetRoot)) {
        New-Item -ItemType Directory -Path $targetRoot -Force | Out-Null
    }
    if (Test-Path $stage) { Remove-Item -Path $stage -Recurse -Force }
    if (Test-Path $old) { Remove-Item -Path $old -Recurse -Force }
    New-Item -ItemType Directory -Path $stage -Force | Out-Null

    $exclude = @("Install-Windows.bat", "Install-macOS.command", "README.md")
    Get-ChildItem -Path $src -Force | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination $stage -Recurse -Force
    }

    if (Test-Path $target) { Move-Item -Path $target -Destination $old -Force }
    try {
        Move-Item -Path $stage -Destination $target -Force
    } catch {
        if (Test-Path $old) { Move-Item -Path $old -Destination $target -Force }
        throw
    }
    if (Test-Path $old) { Remove-Item -Path $old -Recurse -Force }
    Write-Host "[OK] Photoshop 插件已安装到: $target" -ForegroundColor Green
}

function Invoke-SubInstaller([string]$Label, [string]$RelScript) {
    Write-Host ">>> 正在安装 [$Label]..." -ForegroundColor Yellow
    $scriptPath = Join-Path $ScriptDir $RelScript
    if (-not (Test-Path $scriptPath)) {
        throw "未找到安装脚本: $scriptPath"
    }
    & powershell -NoProfile -ExecutionPolicy Bypass -File $scriptPath
    if ($LASTEXITCODE -ne 0) {
        throw "$Label 安装脚本返回错误码 $LASTEXITCODE"
    }
    Write-Host "[OK] $Label 安装完成" -ForegroundColor Green
}

Show-Banner
Write-Host "请选择安装方式：" -ForegroundColor White
Write-Host "  [1] 一键安装全部四端 (Photoshop + Illustrator + WPS 演示 + WPS 文字)" -ForegroundColor Green
Write-Host "  [2] 仅安装 Adobe 系列 (Photoshop + Illustrator)" -ForegroundColor White
Write-Host "  [3] 仅安装 WPS 系列 (WPS 演示 + WPS 文字)" -ForegroundColor White
Write-Host "  [4] 按需自定义选装" -ForegroundColor Yellow
Write-Host "  [0] 退出" -ForegroundColor DarkGray
Write-Host ""

$choice = (Read-Host "请输入选项编号 (默认 1)").Trim()
if ($choice -eq "") { $choice = "1" }
if ($choice -eq "0") {
    Write-Host "已取消安装。" -ForegroundColor DarkGray
    exit 0
}

$selected = @()
switch ($choice) {
    "1" { $selected = @("ps", "ai", "ppt", "word") }
    "2" { $selected = @("ps", "ai") }
    "3" { $selected = @("ppt", "word") }
    "4" {
        Write-Host ""
        Write-Host "可选组件：" -ForegroundColor Cyan
        Write-Host "  1 = Photoshop (UXP 面板)"
        Write-Host "  2 = Illustrator (CEP 面板)"
        Write-Host "  3 = WPS 演示 (PPT)"
        Write-Host "  4 = WPS 文字 (Word)"
        $raw = (Read-Host "请输入要安装的编号，用空格或逗号分隔 (例如: 1,2)").Trim()
        $tokens = $raw -split '[,\s]+' | Where-Object { $_ -ne "" }
        foreach ($t in $tokens) {
            switch ($t) {
                "1" { if ($selected -notcontains "ps") { $selected += "ps" } }
                "2" { if ($selected -notcontains "ai") { $selected += "ai" } }
                "3" { if ($selected -notcontains "ppt") { $selected += "ppt" } }
                "4" { if ($selected -notcontains "word") { $selected += "word" } }
            }
        }
    }
    default {
        Write-Host "[错误] 无效选项: $choice" -ForegroundColor Red
        exit 1
    }
}

if ($selected.Count -eq 0) {
    Write-Host "未选择任何组件，已退出。" -ForegroundColor Yellow
    exit 0
}

$okList = @()
$failList = @()

Write-Host ""
foreach ($item in $selected) {
    try {
        switch ($item) {
            "ps"   { Install-Photoshop; $okList += "Photoshop" }
            "ai"   { Invoke-SubInstaller "Illustrator CEP 面板" "illustrator\install.ps1"; $okList += "Illustrator" }
            "ppt"  { Invoke-SubInstaller "WPS 演示 (PPT)" "wps-ppt\install.ps1"; $okList += "WPS 演示" }
            "word" { Invoke-SubInstaller "WPS 文字 (Word)" "wps-word\install.ps1"; $okList += "WPS 文字" }
        }
    } catch {
        Write-Host "[失败] $item 安装出错: $_" -ForegroundColor Red
        $failList += $item
    }
    Write-Host ""
}

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "安装汇总：" -ForegroundColor White
if ($okList.Count -gt 0) {
    Write-Host ("  成功 (" + $okList.Count + "): " + ($okList -join "、")) -ForegroundColor Green
}
if ($failList.Count -gt 0) {
    Write-Host ("  失败 (" + $failList.Count + "): " + ($failList -join "、")) -ForegroundColor Red
}
Write-Host ""
Write-Host "请完全退出并重启对应软件：" -ForegroundColor White
if ($okList -contains "Photoshop")   { Write-Host "  - Photoshop  : 增效工具(Plugins) -> Custom AI Image Bridge -> AI 生图工作台" -ForegroundColor Gray }
if ($okList -contains "Illustrator") { Write-Host "  - Illustrator: 窗口 -> 扩展（旧版）-> AI 生图工作台" -ForegroundColor Gray }
if ($okList -contains "WPS 演示")    { Write-Host "  - WPS 演示   : 顶部「AI 生图工作台」选项卡" -ForegroundColor Gray }
if ($okList -contains "WPS 文字")    { Write-Host "  - WPS 文字   : 顶部「AI 生图工作台」选项卡" -ForegroundColor Gray }
Write-Host "=====================================================" -ForegroundColor Cyan
