param(
  [string]$Code = "",
  [switch]$Open
)

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

# 定位 live 目录：先按「仓库根/05-实施成果/live」，找不到就向上逐级找
$root = Split-Path -Parent $here
$live = Join-Path $root "05-实施成果\live"
if (-not (Test-Path -LiteralPath (Join-Path $live "server.js"))) {
  $probe = $here
  for ($i = 0; $i -lt 5; $i++) {
    $cand = Join-Path $probe "05-实施成果\live"
    if (Test-Path -LiteralPath (Join-Path $cand "server.js")) { $live = $cand; break }
    $parent = Split-Path -Parent $probe
    if (-not $parent) { break }
    $probe = $parent
  }
}

$port = 8787
$base = "http://127.0.0.1:$port"

# 局域网地址：学生用手机时走这个（服务绑 0.0.0.0）
function Get-LanIp {
  $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.PrefixOrigin -ne "WellKnown" }
  foreach ($x in $ips) {
    if ($x.IPAddress -match "^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\.") { return $x.IPAddress }
  }
  if ($ips) { return @($ips)[0].IPAddress }
  return ""
}

$lanIp = Get-LanIp
$lanBase = if ($lanIp) { "http://${lanIp}:$port" } else { "" }

function Say($t) { Write-Host $t }

# ---------- 1. 服务在不在 ----------
function Test-Port($p) {
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $iar = $c.BeginConnect("127.0.0.1", $p, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(800)
    if ($ok -and $c.Connected) { $c.Close(); return $true }
    $c.Close(); return $false
  } catch { return $false }
}

# 同一局域网的学生要能连进来：放行 8787 入站（非管理员会失败，给提示不中断）
function Ensure-FirewallRule {
  $existing = Get-NetFirewallRule -DisplayName "ClassFlow 8787" -ErrorAction SilentlyContinue
  if ($existing) { return }
  try {
    New-NetFirewallRule -DisplayName "ClassFlow 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Any -ErrorAction Stop | Out-Null
    Say "  [OK] 已添加防火墙入站规则：TCP 8787（同一局域网可访问）"
  } catch {
    Say "  [--] 未加防火墙规则（需管理员）：若学生连不上，在防火墙里放行 Node 的 8787 入站，或以管理员身份重跑"
  }
}

if (-not (Test-Port $port)) {
  Say "[--] 8787 没在跑，先起服务（不自动开浏览器）…"
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  $node = if ($nodeCmd) { $nodeCmd.Source } else { "" }
  if (-not $node) {
    foreach ($p in @(
      "$env:LOCALAPPDATA\Programs\nodejs\node.exe",
      "C:\Program Files\nodejs\node.exe",
      "C:\Program Files (x86)\nodejs\node.exe")) {
      if (Test-Path -LiteralPath $p) { $node = $p; break }
    }
  }
  if (-not $node) {
    Say "[!!] 没找到 Node.js。先装 LTS 版，或直接双击 05-实施成果\live\启动课堂.cmd 确认能跑。"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
  $serverJs = Join-Path $live "server.js"
  if (-not (Test-Path -LiteralPath $serverJs)) {
    Say "[!!] 找不到 05-实施成果\live\server.js（已按脚本所在目录向上找过 5 级）"
    Say "[--] 脚本目录：$here"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
  $outLog = Join-Path $live "run.out.log"
  $errLog = Join-Path $live "run.err.log"
  Start-Process -FilePath $node -ArgumentList "server.js" -WorkingDirectory $live -WindowStyle Hidden `
    -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Port $port) { break }
  }
  if (-not (Test-Port $port)) {
    Say "[!!] 服务没起来，请看 05-实施成果\live\run.err.log"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
  Say "[OK] 8787 已启动"
} else {
  Say "[OK] 8787 已在运行（沿用现有服务）"
}
Ensure-FirewallRule

# ---------- 2. 拿口令 ----------
$candidates = @()
if ($Code) { $candidates += $Code }
if ($env:TEACHER_CODE) { $candidates += $env:TEACHER_CODE }
$codeFile = Join-Path $live "teacher-code.txt"
if (Test-Path -LiteralPath $codeFile) { $candidates += (Get-Content -LiteralPath $codeFile -Raw).Trim() }
$candidates += "123456"   # 初始口令（与 server.js 回落值一致）
$candidates = $candidates | Where-Object { $_ } | Select-Object -Unique

function Try-Login($c) {
  try {
    $r = Invoke-RestMethod -Uri "$base/api/teacher/login" -Method Post -ContentType "application/json" `
      -Body (@{ code = $c } | ConvertTo-Json) -TimeoutSec 6
    if ($r.ok -and $r.token) { return $r.token }
    return ""
  } catch { return "" }
}

$token = ""
$used = ""
foreach ($c in $candidates) {
  $token = Try-Login $c
  if ($token) { $used = $c; break }
}

if (-not $token) {
  Say "[--] 自动读到的口令都登不进去（8787 服务可能不是这个目录起的）。"
  $c = Read-Host "请手动输入教师口令"
  $token = Try-Login $c
  if ($token) { $used = $c } else {
    Say "[!!] 口令不对。可用 -Code 参数，或改 05-实施成果\live\teacher-code.txt 后再试。"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
}

# ---------- 3. 写入口文件 ----------
function Write-Url($file, $url) {
  $txt = "[InternetShortcut]`r`nURL=$url`r`nIconIndex=0`r`n"
  [IO.File]::WriteAllText((Join-Path $here $file), $txt, (New-Object System.Text.ASCIIEncoding))
}

Write-Url "教师端.url" "$base/?role=teacher&token=$token"
Write-Url "学生端.url" "$base/?role=student"
if ($lanBase) { Write-Url "学生端-手机用.url" "$lanBase/?role=student" }

$lanLine = if ($lanBase) { "· 学生用手机：浏览器打开 $lanBase/?role=student （或双击「学生端-手机用.url」），需与教师机同一 Wi-Fi" } else { "· 没探到局域网 IP，手机端暂不可用（连上 Wi-Fi 后重跑本脚本）" }

$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
$pw = @"
ClassFlow 教师端口令：$used
生成时间：$stamp
服务地址：$base
局域网地址：$(if($lanBase){$lanBase}else{"未探测到"})

· 教师端：双击「教师端.url」（已带令牌，免输口令；令牌在服务重启后失效，重跑本脚本即可）
· 学生端：双击「学生端.url」，让学生输学号 + 姓名
$lanLine
· 教材：教师端「③ 下发数字教材」选一章点下发；学生端点「打开教材」就地作答，已读人数实时可见
· 换设备被拦：教师端「在场名单」里点该行的「重置」

本文件与几个 .url 都含口令/令牌，只在本机用，已在 .gitignore 里，不要上传。
"@
[IO.File]::WriteAllText((Join-Path $here "口令.txt"), $pw, (New-Object System.Text.UTF8Encoding($true)))

Say ""
Say "口令：$used"
Say "已生成："
Say "  教师端.url   $base/?role=teacher&token=$($token.Substring(0,8))…"
Say "  学生端.url   $base/?role=student"
if ($lanBase) { Say "  学生端-手机用.url   $lanBase/?role=student" }
Say "  口令.txt"

if ($Open) {
  Start-Process (Join-Path $here "教师端.url")
  Start-Process (Join-Path $here "学生端.url")
  Say "已打开两个页面。"
}
Say ""
Read-Host "按回车关闭（文件已生成）" | Out-Null