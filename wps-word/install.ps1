$ErrorActionPreference = "Stop"

try {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $addonName = "WPS_AI_Studio_Word"
    $addonVer = "1.0.0"
    $jsAddonsDir = Join-Path $env:APPDATA "kingsoft\wps\jsaddons"
    $targetDir = Join-Path $jsAddonsDir "${addonName}_${addonVer}"

    Write-Host "================================================" -ForegroundColor Cyan
    Write-Host "  WPS 文字 (Word) AI 配图工作台 - 本地安装程序" -ForegroundColor Cyan
    Write-Host "================================================" -ForegroundColor Cyan
    Write-Host ""

    if (-not (Test-Path $jsAddonsDir)) {
        New-Item -ItemType Directory -Force -Path $jsAddonsDir | Out-Null
    }
    $files = @(
        "index.html",
        "ribbon.xml",
        "main.js",
        "taskpane.html",
        "styles.css",
        "presets.js",
        "preset-sync.js",
        "wps-word-bridge.js",
        "taskpane.js",
        "update-config.js",
        "updater.js",
        "theme.js",
        "net-diag.js",
        "api-profile.js"
    )
    # 先校验源文件齐全，再动安装目录，避免中途失败把已装好的插件删掉
    foreach ($f in $files) {
        $src = Join-Path $scriptDir $f
        if (-not (Test-Path $src)) {
            throw "缺少必要文件: $src （请先完整解压 ZIP 再运行安装脚本）"
        }
    }

    # 先拷到临时目录，成功后再替换旧目录
    $stageDir = "${targetDir}.new"
    $oldDir = "${targetDir}.old"
    if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
    if (Test-Path $oldDir) { Remove-Item -Recurse -Force $oldDir }
    New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
    foreach ($f in $files) {
        Copy-Item -Path (Join-Path $scriptDir $f) -Destination $stageDir -Force
    }
    $jsStage = Join-Path $stageDir "js"
    New-Item -ItemType Directory -Force -Path $jsStage | Out-Null
    Copy-Item -Path (Join-Path $scriptDir "main.js") -Destination (Join-Path $jsStage "main.js") -Force

    if (Test-Path $targetDir) { Move-Item -Path $targetDir -Destination $oldDir -Force }
    try {
        Move-Item -Path $stageDir -Destination $targetDir -Force
    } catch {
        if (Test-Path $oldDir) { Move-Item -Path $oldDir -Destination $targetDir -Force }
        throw
    }
    if (Test-Path $oldDir) { Remove-Item -Recurse -Force $oldDir -ErrorAction SilentlyContinue }

    Write-Host "[1/2] 已复制插件文件到:" -ForegroundColor Green
    Write-Host "      $targetDir"

    $pubPath = Join-Path $jsAddonsDir "publish.xml"
    $xmlDoc = New-Object System.Xml.XmlDocument
    if (Test-Path $pubPath) {
        try {
            $xmlDoc.Load($pubPath)
        } catch {
            # 不要用空配置覆盖：会连带删掉其他 WPS 插件的注册
            $bak = "$pubPath.broken-" + (Get-Date -Format "yyyyMMddHHmmss")
            Copy-Item -Path $pubPath -Destination $bak -Force
            throw "publish.xml 无法解析，已原样备份为 $bak，安装已中止（未修改该文件）。请删除或修复 publish.xml 后重试。"
        }
    } else {
        $xmlDoc.LoadXml('<?xml version="1.0" encoding="UTF-8"?><jsplugins></jsplugins>')
    }

    $root = $xmlDoc.SelectSingleNode("jsplugins")
    if (-not $root) {
        $root = $xmlDoc.CreateElement("jsplugins")
        [void]$xmlDoc.AppendChild($root)
    }

    $existing = $root.SelectNodes("jsplugin[@name='WPS_AI_Studio_Word']")
    foreach ($node in $existing) {
        [void]$root.RemoveChild($node)
    }

    $el = $xmlDoc.CreateElement("jsplugin")
    $el.SetAttribute("name", $addonName)
    $el.SetAttribute("enable", "enable_dev")
    $el.SetAttribute("url", "file://")
    $el.SetAttribute("type", "wps")
    $el.SetAttribute("version", $addonVer)
    [void]$root.AppendChild($el)

    if (Test-Path $pubPath) { Copy-Item -Path $pubPath -Destination "$pubPath.bak" -Force }
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $writer = New-Object System.IO.StreamWriter($pubPath, $false, $utf8NoBom)
    $xmlDoc.Save($writer)
    $writer.Close()

    Write-Host "[2/2] 已成功注册到:" -ForegroundColor Green
    Write-Host "      $pubPath"
    Write-Host ""
    Write-Host "安装成功！请完全退出并重启 WPS 文字 (Word)：" -ForegroundColor Yellow
    Write-Host "在顶部菜单栏点击「AI 配图工作台 -> 打开 AI 工作台」即可使用。" -ForegroundColor Yellow
} catch {
    Write-Host ""
    Write-Host "安装出错: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
