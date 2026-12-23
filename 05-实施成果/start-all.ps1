<#
  ClassFlow 一键启动 / 停止
  用法（一般不用手敲，双击同目录下的 .cmd 即可）：
    启动：powershell -ExecutionPolicy Bypass -File start-all.ps1
    停止：powershell -ExecutionPolicy Bypass -File start-all.ps1 -Stop
    只看不弹窗：加 -NoBrowser
#>
param(
  [switch]$Stop,
  [switch]$NoBrowser
)

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$liveDir = Join-Path $root "live"
$embedDir = Join-Path $root "embed"

function Test-Port([int]$port) {
  try { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }
  catch { return $false }
}

function Stop-Port([int]$port) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if (-not $conns) { Write-Host ("  [--] 端口 " + $port + " 没有在跑的服务"); return }
  foreach ($c in $conns) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Host ("  [OK] 已停止端口 " + $port + "（pid=" + $c.OwningProcess + "）")
  }
}

# 同一局域网的学生要能连进来：放行 8787 入站（非管理员会失败，给提示不中断）
function Ensure-FirewallRule {
  $existing = Get-NetFirewallRule -DisplayName "ClassFlow 8787" -ErrorAction SilentlyContinue
  if ($existing) { return }
  try {
    New-NetFirewallRule -DisplayName "ClassFlow 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Any -ErrorAction Stop | Out-Null
    Write-Host "  [OK] 已添加防火墙入站规则：TCP 8787（同一局域网可访问）"
  } catch {
    Write-Host "  [--] 未加防火墙规则（需管理员）：若学生连不上，在防火墙里放行 Node 的 8787 入站，或以管理员身份重跑本脚本"
  }
}

# 找 node：优先 PATH；找不到再探常见安装位置
# （资源管理器可能在 PATH 生效前就启动了，双击场景下 PATH 可能是旧的）
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
  $cands = @(
    (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe"),
    "C:\Program Files\nodejs\node.exe",
    "C:\Program Files (x86)\nodejs\node.exe"
  )
  $cands += Get-ChildItem (Join-Path $env:LOCALAPPDATA "Doubao\User Data\sandbox_runtime\bases") -Directory -ErrorAction SilentlyContinue |
             ForEach-Object { Join-Path $_.FullName "node\node.exe" }
  foreach ($c in $cands) { if ($c -and (Test-Path $c)) { $nodeExe = $c; break } }
}
if (-not $nodeExe) {
  Write-Host "未检测到 Node.js。请到 https://nodejs.org 安装 LTS 版，或把 node.exe 放到 %LOCALAPPDATA%\Programs\nodejs\" -ForegroundColor Red
  exit 1
}
Write-Host ("  [OK] node " + (& $nodeExe -v) + "  ->  " + $nodeExe)

if ($Stop) {
  Write-Host "正在停止 ClassFlow 服务……"
  Stop-Port 8787
  Stop-Port 8788
  Write-Host "完成。"
  exit 0
}

Write-Host "ClassFlow 启动中……"

if (Test-Port 8787) {
  Write-Host "  [--] 8787 已在运行，跳过（课堂互动原型）"
} else {
  Start-Process -FilePath $nodeExe -ArgumentList "server.js" -WorkingDirectory $liveDir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $liveDir "run.out.log") -RedirectStandardError (Join-Path $liveDir "run.err.log")
  Write-Host "  [OK] 已启动 8787（课堂互动原型）"
}
Ensure-FirewallRule

if (Test-Port 8788) {
  Write-Host "  [--] 8788 已在运行，跳过（教材嵌入）"
} else {
  Start-Process -FilePath $nodeExe -ArgumentList "dev-server.js" -WorkingDirectory $embedDir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $embedDir "srv.out.log") -RedirectStandardError (Join-Path $embedDir "srv.err.log")
  Write-Host "  [OK] 已启动 8788（教材嵌入）"
}

for ($i = 0; $i -lt 20; $i++) {
  if ((Test-Port 8787) -and (Test-Port 8788)) { break }
  Start-Sleep -Milliseconds 500
}

$okLive = Test-Port 8787
$okEmbed = Test-Port 8788
$m1 = if ($okLive) { "[OK]" } else { "[--]" }
$m2 = if ($okEmbed) { "[OK]" } else { "[--]" }

Write-Host ""
Write-Host "可用地址：" -ForegroundColor Cyan
Write-Host ("  " + $m1 + "  教师端      http://localhost:8787/?role=teacher")
Write-Host ("  " + $m1 + "  学生端      http://localhost:8787/?role=student")
Write-Host ("  " + $m2 + "  教材章节页  http://localhost:8788/chapter-demo.html?auto=1")
Write-Host ("  " + $m2 + "  协议自测    http://localhost:8788/selftest.html")
Write-Host ""

if (-not $NoBrowser) {
  if ($okLive) {
    Start-Process "http://localhost:8787/?role=teacher"
    Start-Process "http://localhost:8787/?role=student"
  }
  if ($okEmbed) { Start-Process "http://localhost:8788/chapter-demo.html?auto=1" }
  Write-Host "已打开浏览器。演示完双击「一键停止.cmd」即可关掉服务。" -ForegroundColor Green
} else {
  Write-Host "（-NoBrowser：未打开浏览器）"
}
