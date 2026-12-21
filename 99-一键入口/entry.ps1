param(
  [string]$Code = "",
  [switch]$Open
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot          # 仓库根 / 桌面 05-实施成果 的上一级
$live = Join-Path $root "05-实施成果\live"
$here = $PSScriptRoot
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

if (-not (Test-Port $port)) {
  Say "[--] 8787 没在跑，先起服务（不自动开浏览器）…"
  # 这里直接起 node，不调 start-all.ps1：那条脚本的输出一旦接管道就会挂住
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
    Say "[!!] 没找到 Node.js。先装 LTS 版，或直接双击 05-实施成果\一键启动.cmd 确认能跑。"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
  $serverJs = Join-Path $live "server.js"
  if (-not (Test-Path -LiteralPath $serverJs)) {
    Say "[!!] 找不到 05-实施成果\live\server.js"
    Read-Host "按回车退出" | Out-Null
    exit 1
  }
  Start-Process -FilePath $node -ArgumentList "server.js" -WorkingDirectory $live -WindowStyle Hidden | Out-Null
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

# ---------- 2. 拿口令 ----------
$candidates = @()
if ($Code) { $candidates += $Code }
if ($env:TEACHER_CODE) { $candidates += $env:TEACHER_CODE }
$codeFile = Join-Path $live "teacher-code.txt"
if (Test-Path -LiteralPath $codeFile) { $candidates += (Get-Content -LiteralPath $codeFile -Raw).Trim() }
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
  Say "[--] 自动读到的口令都登不进去（8767 服务可能不是这个目录起的）。"
  $c = Read-Host "请手动输入 6 位教师口令"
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
