# CHANGELOG

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号沿用课程项目的阶段划分。
每条记录四项：改动文件 / 改动原因 / 验证命令 / 验证结果。Date 为实际改动日期。

## [0.15.3] - 2026-12-25 —— 教师初始口令改为 123456，登录界面提示初始密码

### Changed
- `live/server.js`：口令回落值由随机 6 位数字改为初始口令 `123456`；优先级仍是环境变量 `TEACHER_CODE` > `teacher-code.txt` > 初始口令
- `live/index.html`：登录卡片文案与输入框占位提示「初始密码 123456」
- `README.md`、根 `index.html`、`05-实施成果.md`、`07-部署交付.md`：口令说明同步改为初始口令 `123456`，并注明可被环境变量 / 文件覆盖
- 改动原因：课堂演示要求新机器开箱即用，无需去控制台或文件里找口令
- 安全边界：`123456` 是演示级弱口令，会随公开仓库源码可见，仅限本机课堂演示；正式使用应由环境变量或服务端会话口令替换
- 验证命令：`node --check 05-实施成果/live/server.js`；`node 05-实施成果/live/test-v2.cjs`；`test-chapter.cjs`；`test-material.cjs`；登录接口实测 `123456` 通过、错误口令被拒
- 验证结果：语法 exit 0；断言 48/48、29/29、22/22，失败 0

## [0.15.2] - 2026-12-23 —— 教师口令支持固定值，文案去掉"6 位"限定

### Changed
- `live/index.html`：口令输入框占位由"6 位教师口令"改为"教师口令"（口令支持字母数字，不再限定 6 位数字）
- `99-一键入口/entry.ps1`：手动输入提示同步改为"教师口令"
- `03-总体设计.md`、`05-实施成果.md`、`05-实施成果/README.md`、`07-部署交付.md`、`99-一键入口/README.md`：把"6 位口令"改为"教师口令"；D5 边界行说明口令来源优先级（环境变量 > `teacher-code.txt` > 随机生成 6 位数字）
- 改动原因：演示机在 `teacher-code.txt` 写入固定口令，代码比对不限制长度与字符集，旧文案与实际不符
- 安全边界：固定口令只写在本机 gitignored 的 `teacher-code.txt` / `口令.txt`，不进入源码、不提交 Git
- 验证命令：`node --check 05-实施成果/live/server.js`；`node 05-实施成果/live/test-v2.cjs`；`test-chapter.cjs`；`test-material.cjs`；登录接口实测固定口令通过、旧随机口令被拒
- 验证结果：语法 exit 0；断言 48/48、29/29、22/22，失败 0

## [0.15.1] - 2026-12-23 —— 终审核对：文档口径与实现对齐

### Changed
- `03-总体设计.md`、`05-实施成果.md`、`05-实施成果/README.md`、`07-部署交付.md`、`05-实施成果/live/server.js` 头注释：原"只监听 127.0.0.1 / 手机扫码不可用 / 角色仅靠 URL 参数"的表述改为与现状一致——监听 `0.0.0.0:8787`，同网段经局域网地址访问，出局域网需穿透或云部署；教师侧口令换令牌、学生侧名单双匹配 + 本机票据
- 教师写接口口径统一为 13 个（12 个教师专属动作 + 资料上传）；本地接口数 23 个；断言计数更新为 v2 治理 48 + 教材 29 + 资料 22 = 99
- `08-AI交互过程证明.md`：分工表与核验记录 V11、附四轮次 3 的断言数对齐复测结果（初测 44/44 保留为历史记录，复测 48/48）；A3 放弃范围写明为"基线 cloud.js 云端哈希改造"，`live/` 本地闸门另计
- 改动原因：终审对照任务书 4.7"文档描述与成果实现不一致每处 −3"，消除旧口径残留
- 验证命令：`node --check 05-实施成果/live/server.js`；`node 05-实施成果/live/test-v2.cjs`；`node 05-实施成果/live/test-chapter.cjs`；`node 05-实施成果/live/test-material.cjs`
- 验证结果：语法 exit 0；断言 48/48、29/29、22/22，失败 0

## [0.15.0] - 2026-12-23 —— 教师端学生入口：局域网链接 + 二维码 + 防火墙放行

### Added
- `live/server.js`：`publicState()` 下发 `lan: { port, ips }`（本机局域网 IPv4 列表，供教师端拼学生地址）
- `live/index.html`：教师端新增「⓪ 学生入口」卡片——学生局域网地址、复制链接、二维码（qrserver 图床，加载失败自动隐藏）、多 IP 提示与排障说明；`169.254.*` 虚拟网卡地址过滤
- `start-all.ps1` / `99-一键入口/entry.ps1`：启动后尝试添加入站防火墙规则 `ClassFlow 8787`（TCP 8787，Any Profile）；非管理员失败时给手动放行提示，不中断启动
- 文档：`07-部署交付.md` 新增 §7.4.8（同一 Wi-Fi 链接 / 二维码 / 内网穿透 / 云部署三种路径与边界）；实拍 `evidence/live5-share-teacher.png`

### 验证
- 回归：test-v2 48/48、test-chapter 29/29、test-material 22/22
- 实测：`/api/state` 返回 `lan.ips=[10.56.47.219]`；教师端卡片渲染出地址与二维码

### Known limits
- 内网穿透（cloudflared / ngrok）与云主机部署未在本仓库内置脚本；公网链接属方式二 / 方式三，步骤见 D7 §7.4.8
- 防火墙规则需管理员：当前非管理员会话只能手动放行 Node 8787 入站
- 二维码依赖在线图床；离线环境下卡片保留纯文本地址，可手输
## [0.14.1] - 2026-12-23 —— 修复一键入口 .cmd 被切碎导致起不来

### Fixed
- 四个 `.cmd`（`99-一键入口\一键入口.cmd`、`05-实施成果\一键启动.cmd`、`一键停止.cmd`、`live\启动课堂.cmd`）原本是 LF 换行 + UTF-8 无 BOM，cmd.exe 按 GBK 解析时把中文/行尾切碎，报 `'01' is not recognized`、`'assFlow' is not recognized`，启动命令可能被吃掉。现统一改为**纯 ASCII + CRLF**：`.cmd` 不放任何中文，中文提示只留在 `.ps1` 里
- `99-一键入口\entry.ps1`：UTF-8 BOM + CRLF；`live` 目录找不到时向上逐级找 5 级；node 未在 PATH 时探测常见安装目录；启动后台 node 时把 stdout/stderr 重定向到 `live/run.out.log` / `run.err.log`；修掉 8767 笔误（应为 8787）
- 文档：`99-一键入口\README.md` 补"必须在本机资源管理器双击、GitHub 网页预览不能执行"与脚本格式约定；`07-部署交付.md` 新增 §7.4.0a 排障

### 验证
- 冷启动 `一键入口.cmd`：8787 正常起、登录换令牌成功、生成三个 `.url` / `口令.txt`，无 `not recognized` 报错
- 回归：test-v2 48/48、test-chapter 29/29、test-material 22/22
## [0.14.0] - 2026-12-21 —— 课堂资料下发（上传文件 / 外部链接）

教材下发之后补齐另一半：老师课上要发的 PPT、讲义、示例图片、网盘链接，不必再改配置。

### Added
- `05-实施成果/live/server.js`（1001 行）：新增 `POST /api/material`（下发链接，仅 http/https）、`POST /api/material/upload`（原始二进制上传，≤12 MB，零 multipart）、`POST /api/material/remove`（移除并删落盘文件）、`GET /materials/<文件>`（同源只读，学生不带令牌可下载）；`publicState()` 下发 `materials`；导出多写 `materials.json`；`reset` 连同 `data/materials/` 一起清掉；MIME 扩到 pdf/docx/pptx/xlsx/zip/mp4/jpg
  - 改动原因：教材只能发 `embed/config.json` 里那两章的仿真页，老师手里现成的 PDF/PPT 发不出去
  - 验证命令：`node 05-实施成果/live/test-material.cjs`
  - 验证结果：通过 22 项 / 失败 0 项（原始输出 `evidence/live-material-check.txt`）
- `05-实施成果/live/index.html`（789 行）：教师端「④ 下发资料」（选文件上传 / 名称+URL 下发链接 / 列表带大小与移除）；学生端「课堂资料」卡片
- `05-实施成果/live/test-material.cjs`（142 行，22 断言）：越权 403、中文名保留、路径穿越剥名、空文件拒、`javascript:` 链接拒、学生无令牌下载、目录穿越 403、导出清单、移除与清空连带

### Changed
- `03-总体设计.md` §3.5.5 接口 20 → 23；`06-测试报告.md` 新增记录 11；`07-部署交付.md` 新增 §7.4.7（换教材 / 改正文 / 发其他文件三件事分开写）；`05-实施成果/README.md` 增 §9.3；`live/README.md` 接口与产物表；根 `README.md` 自测命令

### Known limits
- 资料没有"谁下载了"的留痕（教材有打开记录，资料没有，属有意取舍，见 D7 §7.4.7）
- 12 MB 上限之外没有断点续传，超大文件需先传网盘再发链接
- `data/materials/` 没有定期清理策略，长时间使用需手工清
## [0.13.0] - 2026-12-21 —— 教材下发进课堂（教师选章 → 学生端打开 → 已读留痕 → 导出）

方向 4 从"章节页里能做题"推进到"课堂上能把这一章发给全班、并知道谁打开了"。

### Added
- `05-实施成果/live/server.js`（890 行）：新增 `POST /api/chapter`（教师下发，章节须在 `embed/config.json` 里）、`POST /api/chapter/close`（收起）、`POST /api/chapter/open`（学生带票据上报打开）；`/embed/*` 同源静态（章节页、组件、配置走同一个端口）；`publicState()` 的 `chapter` 字段按角色分层；导出多落 `chapter-opens.csv`（仅在当堂下发过教材时）
  - 改动原因：教材组件只会"在章节页里作答"，没有下发、没有同源、学生要单独记 8788 端口、无法知道谁读了
  - 验证命令：`node 05-实施成果/live/test-chapter.cjs`
  - 验证结果：通过 29 项 / 失败 0 项（原始输出 `evidence/live-chapter-check.txt`）
- `05-实施成果/live/index.html`（703 行）：教师端「③ 下发数字教材」卡片（下拉选章 + 下发/收起 + 「已打开 x / N 人」+ 已读尾号）；学生端教材卡片 + 页面内 iframe 浮层；`beat()` 把"还没签到"的心跳提示从「被拒」改为「等待加入」
- `05-实施成果/live/test-chapter.cjs`（161 行，29 断言）：自动在 8801 起临时进程，覆盖越权 403、未知章节、字段隔离、目录穿越、票据校验、重复打开不计数、导出 CSV、收起与清空连带
- `99-一键入口/entry.ps1`：新增局域网探活，额外生成「学生端-手机用.url」（`http://<局域网IP>:8787/?role=student`），`口令.txt` 增局域网地址与教材操作一行

### Changed
- 服务默认监听 `0.0.0.0`（原 `127.0.0.1`），启动时逐条打印局域网地址；学生手机与教师机同 Wi-Fi 即可打开
- `05-实施成果/live/README.md`、`05-实施成果/README.md` §9.2、根 `README.md`、`03-总体设计.md` §3.5.5（接口 17 → 20）、`06-测试报告.md`（新增记录 10）、`07-部署交付.md`（新增 §7.4.6）、`08-AI交互过程证明.md` 同步本轮口径

### Fixed
- 学生端带 `?sid=` 但尚未点「加入并签到」时，心跳提示显示「心跳被拒：请先加入课堂」，容易被当成故障；改为「等待加入（先点「加入并签到」）」

### Known limits
- 教材内的随堂题判定仍在前端，答题成绩没有回传进课堂统计；章节页是仿真页，真教材页仅做过本地注入验证
- 打开记录只证明"点开过"，不证明"读完了"

## [0.12.0] - 2026-12-21 —— 课堂治理 v2（防冒名 / 中途退出 / 点名 / 教师端保护）+ 教材配置化 + 地址单一来源

四问四制，全部落在 `live/` 与 `embed/` 里，并顺手把"代码指 A 仓库、文档指 B 仓库"的隐患收口。

### Added
- `05-实施成果/live/server.js`（重写，767 行）：教师口令 → 32 位令牌；名单导入 + 双匹配加入；本机票据；心跳与离场；点名应答；`publicState()` 视图分层；`audit.json` 审计
  - 改动原因：v1 谁都能用别人学号签到、关页面不留痕、学生把地址改成 `?role=teacher` 就能看到全班答案与正确答案
  - 验证命令：`node 05-实施成果/live/test-v2.cjs`
  - 验证结果：通过 48 项 / 失败 0 项（原始输出 `evidence/live-v2-check.txt`）
- `05-实施成果/live/index.html`（重写，596 行）：口令闸门、名单导入面板、点名卡片、风险与重置面板、在场时长列
- `05-实施成果/live/test-v2.cjs`（223 行，48 断言）：自动在 8799 起临时进程（口令走环境变量、不读 `teacher-code.txt`），按真实调用顺序打接口，跑完自动关
- `05-实施成果/live/seed-demo.cjs`（104 行）：一键灌 5 人名单 / 4 人签到 / 2 次冒名 / 1 题 3 答 / 2 条弹幕 / 1 人离场 / 1 次点名，打印带 `token` 的教师端地址
- `99-一键入口/`（仓库最底部）：`一键入口.cmd` + `entry.ps1` 生成 `教师端.url`（带令牌免输口令）、`学生端.url`、`口令.txt`；服务没起会先起 8787，口令按 `-Code` → `TEACHER_CODE` → `live/teacher-code.txt` 顺序查找，三条都不通则提示手输
  - 改动原因：上课时要记端口、翻口令文件、手动拼 `?role=teacher`，现场容易慌
  - 验证命令：`powershell -ExecutionPolicy Bypass -File 99-一键入口/entry.ps1 -Code 971577`
  - 验证结果：生成 `教师端.url`（113 B）、`学生端.url`（74 B）、`口令.txt`（493 B）；用该 token 请求 `/api/state?role=teacher` 返回真实名单，确认直达有效
- `05-实施成果/embed/config.json`（63 行）+ `embed/build-embed.cjs`（167 行，`--list/--check/--chapter`）：章节与题目配置化，生成 `embed/generated/inject-<id>.html`（ch05 3,506 B、ch03 3,497 B）
  - 改动原因：换一章要手改注入片段里的题干与答案，容易和演示页、文档三处不一致
  - 验证命令：`node 05-实施成果/embed/build-embed.cjs`
  - 验证结果：两章题干/选项/答案自洽校验通过，片段生成成功；`chapter-demo.html` 改读同一份 `config.json`（带 `file://` 兜底）

### Changed
- `05-实施成果/src/archive.js`：`buildAttendanceCsv()` 改为**条件扩展**——记录含 `dwell_seconds` 时输出 14 列，否则仍输出 v1 的 5 列
  - 改动原因：v2 要落出勤时长与点名结果，但 `tests/run-all.cjs` 第 119 行硬校验 5 列表头
  - 验证结果：`run-all.cjs` 48/48、`merge-smoke.cjs` 6/6 全绿
- `classflow.js`：顶部新增 `REPO_OWNER / REPO_NAME / GH_BRANCH` → 派生 `REPO_WEB / REPO_BLOB / REPO_RAW / CLOUD_BLOB_URL`；两处遗留的 `DSDH-Python/ISAD` 硬编码（上传面板文案、上传结果链接回退）改走常量；`openArchive()` 面板显示 blob 地址并注明"页面加载必须用 raw"；`window.ClassFlow.REPO` 暴露
  - 改动原因：用户要求把数据地址统一为 `https://github.com/wt192349/Week-14-16/blob/main/classflow-cloud.js`，而 blob 地址返回 HTML，不能直接当 `<script src>`
- `classflow-cloud.js`：文件头写入 blob 与 raw 两条地址及区别，评审不必翻文档

### Fixed
- `live/server.js`：教师「重置」后学生仍进不来（`/api/unlock` 把票据换成新随机值，而非清空）→ 改为清空票据，下次加入重新签发；`join` 在票据为空时补发票据
  - 改动原因：换设备是这四个治理问题的第一条，重置无效等于这条能力形同虚设
  - 验证结果：`test-v2.cjs` 新增 #35「重置后新设备可加入并拿新票」、#36「旧票据失效」两条断言，48/48 通过
- `live/test-v2.cjs`：断言 44 → 48；「同设备多学号」用例的设备号随之改为 `dev-C`
- 证据截图流程：新增 `live/shot-cdp.cjs`、`live/shot-student.cjs`（CDP 直连截图，绕开 SSE 页面 headless 等不到 idle 的老问题），产出 `evidence/live2-teacher.png`、`live2-student.png`

### Docs
- `03-总体设计.md`：§3.2.3 增 TB-6（本地课堂服务）/TB-7（设备票据），鉴权点由三处改五处并加"本地原型级身份"口径声明；新增 §3.5.5 本地课堂服务 17 接口表
- `04-详细设计.md`：新增 §4.1.5 出勤与风险扩展字段（14 列 + `audit.json` + 出勤状态机 + 为什么不做迟到早退自动判定）
- `05-实施成果.md`：§2.7 四问四制；§2.5 文件行数改 767/596
- `06-测试报告.md`：新增记录 9（36 行断言表 + 14 列落盘表头 + 截图证据 + 回归说明 + 未覆盖三项）；§6.7 补 v2 口径；§6.8 加 `test-v2.cjs`
- `07-部署交付.md`：§7.4.3 改为 config 驱动；新增 §7.4.4 操作手册（口令/名单/点名/中途退出/5 分钟演示脚本）；新增 §7.4.5 地址单一来源（blob vs raw）
- `05-实施成果/README.md`：新增 §8.2 课堂治理 v2、§9.1 换章节只改 `config.json`

### Known limits
- 票据只证明"同一浏览器"，同机真人替点拦不住；口令仅本机有效，属本地原型级身份，不等同于云端教师账号体系（不据此主张 TC-07/08 通过）
- 清缓存即变新设备，需教师单行重置
- 30 秒超时在弱网下可能误判，靠 `left_reason` 事后区分
---

## [0.11.1] - 2026-12-21 —— Node 环境落地与脚本自寻 node

### Added
- 本机安装 Node v22.23.2：官方 `node-v22.23.2-win-x64.zip` 便携版解压到 `%LOCALAPPDATA%\Programs\nodejs`，该目录追加到用户级 `PATH`（无管理员权限、不改系统级 PATH）
  - 改动原因：此前脚本能跑只是因为命令行环境里有 agent 沙箱自带的 node；从资源管理器双击 `.cmd` 时该 PATH 不存在，会误报「未检测到 Node.js」
  - 验证命令：`powershell -NoProfile -Command "$env:Path=[Environment]::GetEnvironmentVariable(\"Path\",\"Machine\"); node -v"`
  - 验证结果：`C:\Users\ZhuanZ1\AppData\Local\Programs\nodejs\node.exe` → `v22.23.2`，npm `10.9.8`

### Fixed
- `05-实施成果/start-all.ps1`：`node` 不再只认 PATH——先 `Get-Command node`，取不到则按 `%LOCALAPPDATA%\Programs\nodejs` → `C:\Program Files\nodejs` → `C:\Program Files (x86)\nodejs` → agent 沙箱 runtime 的顺序探测，`Start-Process` 用解析出的绝对路径
  - 验证结果：把 PATH 剥到只剩机器级（模拟资源管理器旧环境）冷启动，脚本定位 `%LOCALAPPDATA%\Programs\nodejs\node.exe`，8787/8788 均起服务，`/api/state?role=teacher` 与 `/selftest.html` 返回 200
- `07-部署交付.md` §7.4.0：补「Node 从哪来」与本机安装现状

---

## [0.11.0] - 2026-12-21 —— 一键启动脚本（降低现场演示门槛）

### Added
- `05-实施成果/start-all.ps1`：在一条脚本里检查 Node → 按端口探测 → 后台起 `live/server.js`（8787）与 `embed/dev-server.js`（8788）→ 轮询端口可连（最多 10 s）→ 打开教师端 / 学生端 / 教材章节页；`-Stop` 按端口结束这两个服务，`-NoBrowser` 只起服务
  - 改动原因：现场演示要开口令、切目录、记两个端口，用户多次反馈「只看到一串串代码、不知道怎么运行」；把运行收敛成双击
  - 验证命令：`powershell -File 05-实施成果/start-all.ps1 -Stop` 后 `... -NoBrowser`，再 `Invoke-WebRequest` 探活
  - 验证结果：冷启动 `[OK] 已启动 8787` / `[OK] 已启动 8788`，`/api/state?role=teacher` 与 `/selftest.html` 均 200；`-Stop` 正确结束 pid 并按端口退出（不误杀其他 node 程序）
- `05-实施成果/一键启动.cmd`、`一键停止.cmd`：双击外壳（`chcp 65001` + 调 `start-all.ps1` + `pause` 保留输出）
- `07-部署交付.md` §7.4.0：一键启动表、三种调用方式、脚本行为（未装 Node 提示退出 / 端口占用跳过 / 等端口再开页面 / 日志落盘）
- `05-实施成果/README.md` §一之二与目录树：新增上面三个文件的行与用法

### Fixed
- `start-all.ps1` 以 UTF-8 BOM 落盘：无 BOM 时 Windows PowerShell 5.1 按 ANSI 读取，中文与 `✓/×` 变乱码并破坏引号导致 ParserError；同时把状态标记换成纯 ASCII `[OK]/[--]`
- 停止逻辑改为按端口取 `OwningProcess`：原按命令行匹配 `server.js` 会连带命中 `dev-server.js`，也可能误杀其他项目的同名进程

---
## [0.10.0] - 2026-12-21 —— 教材嵌入实施（方向 4）

### Added
- `05-实施成果/embed/quiz.html`：教材内嵌组件本体（iframe 运行），收 `cf:quiz_open` 渲染题目、发 `cf:quiz_submit` 回传作答、收 `cf:quiz_result` 标绿/标红并禁用选项；`file://` 下显式降级提示
  - 改动原因：方向 4 此前只有设计（D3 §3.4.4/§3.5.4、D4 §4.3.1），代码为零，D6 的 TC-13/TC-14 记「未执行」，兼容类没有一条实测；任务书加分项"教材嵌入"也因此拿不到
  - 验证命令：`node 05-实施成果/embed/dev-server.js` 后访问 `selftest.html`；无头浏览器截图三种形态
  - 验证结果：协议断言 8/8 通过（含伪造 origin、伪造 source、非白名单 type 均被丢弃）；仿真页桌面态/375px、真教材页 ch05 注入均正常作答并显示判定
- `05-实施成果/embed/chapter-demo.html`：仿真章节页（第五章 档案鉴定）+ 浮层 + 可直接复制的注入片段（BEGIN/END）
- `05-实施成果/embed/dev-server.js`：零依赖静态服务（8788），并带 `/__log` 通道接收自测结果落盘
- `05-实施成果/embed/mobile-preview.html`：375×812 固定视口预览页
- `05-实施成果/embed/selftest.html`：协议自测页（8 条断言）
- `05-实施成果/embed/README.md`：文件说明、启动、消息协议表、接真教材页四步、自测结果、边界
- `05-实施成果/evidence/embed-selftest.txt`、`embed-selftest.png`、`embed-desktop.png`、`embed-mobile-375.png`、`embed-real-ch05.png`：自测原始输出与四种形态截图
- `05-实施成果.md` §2.6：教材内嵌组件的实现要点、8 条实测表、真教材页验证与边界
- `06-测试报告.md` 记录 8：教材内嵌组件全链路；TC-13/TC-14 由「未执行」改为「通过」，总体结论由「8 条已执行」改为「11 条已执行」
- `07-部署交付.md` §7.4.3：`embed/` 的本地演示、接真教材页四步、4 条验收判据、为什么要 http

### Note
- 真教材页验证在课程仓库 `DSDH-ar/ISAD` 的**本地克隆副本**上完成：只新增 `ch05-embed.html` 副本并注入，原文件未改、未提交、未推送；本仓库不保存教材正文，避免把课程材料复制进提交仓库。
- 组件不判分、不存证，判定在父页（生产环境应在服务端）；未做多题切换、倒计时、成绩回传。

---
## [0.9.0] - 2026-12-21 —— 可运行课堂互动原型（live/）

### Added
- `05-实施成果/live/server.js`：零依赖 Node 服务，一个进程承担状态中枢（内存）+ SSE 实时推送 + 导出落盘
  - 改动原因：需求从"能看"升级为"能上课"——要能交互、能实时看数据、后台能导出，形态对齐雨课堂最小集；同时不得连 Supabase、不得写云端生产数据
  - 验证命令：`node --check server.js`；`Invoke-RestMethod` 按真实上课顺序打 9 个接口；`POST /api/export`
  - 验证结果：exit 0；11 条断言全通过（非法学号拒绝、加入即签到、请假后签到率 75%、弹幕 60 字截断、同人改选不重复计数、未加入者答题被拒、学生端拿不到 answer 与 student_id、导出六文件 388/202/361/342/144/236 B）
- `05-实施成果/live/index.html`：同页双角色前端（`?role=teacher|student`），SSE 自动刷新、纯 CSS 柱状图、弹幕墙、导出结果面板；支持 `?sid=` 预置学生身份
- `05-实施成果/live/启动课堂.cmd`：双击起服务并同时打开教师端、学生端
- `05-实施成果/live/README.md`：启动方式、6 步演示脚本、接口表、边界声明
- `05-实施成果/evidence/live-teacher.png` / `live-student.png`：两端页面真实渲染截图
- `05-实施成果/evidence/live-api-check.txt`：接口全链路自检的原始输出
- `.gitignore`：排除 `live/data/`、`live/run.*.log`、`live/shot-*.png` 等运行期产物
- `05-实施成果.md` §2.5：课堂互动原型的实现要点、实测表与边界
- `06-测试报告.md` 记录 7：课堂互动原型全链路（11 条断言）
- `07-部署交付.md` §7.4.2：`live/` 的部署步骤、6 步演示脚本、30 秒自检、演示前需说明的边界

### Note
- 定位：`live/` 是"能现场演一遍的最小系统"，用于证明合并后的名单校验与六文件归档逻辑能支撑真实交互；**不作为 D3 云端架构已落地的证据**，云端层（L3）口径不变（无授权课堂号，未实测）。
- 导出产物遵循 D4 §4.1.3 六文件规范：学号只留后 4 位、姓名不入库，`data/` 目录被 `.gitignore` 排除，避免真实学号进公开仓库。

---
## [0.7.1] - 2026-12-18 —— 班级名单入库

### Added
- `05-实施成果/tests/fixtures/roster-class.txt`：75 人班级名单样本（去姓名，学号保留真实格式）
- `05-实施成果/demo/index.html`：新增「载入班级名单（75 人）」按钮，支持 `?class=1` 直接载入
- `05-实施成果/evidence/class-roster-check.txt`：75 人整表校验的运行输出
  - 改动原因：原有用例只有 8 行脏数据，撑不起"一节 75 人"的真实规模；且演示现场需要一份像真班级的名单
  - 验证命令：`node -e "CFRoster.validate(roster-class.txt)"`、内联脚本 `node --check`
  - 验证结果：成功 75 行 / 跳过 0 行；脚本 exit 0
- `06-测试报告.md` 记录 6：真实班级规模名单校验

### Note
- 姓名在入库版本中被替换为 `学生NN`，学号保留。理由：仓库为 Public，姓名 + 学号组合可直接识别到人，与 D3/D4 的伪名化设计冲突；本地演示想用真名，直接把记分册内容粘进文本框即可，不经过仓库。

---
## [0.7.0] - 2026-12-18 —— Week 16：主文件合并落地

### Added
- 仓库根目录 `classflow.js`：按 18 处定点改动合并（A1 名单校验、A4 统计空状态与 CSV、A5 带路径归档与可复现点名、仓库常量参数化）
  - 改动文件：新增（发放版同名文件）
  - 改动原因：任务书 4.5 的任务 B 要求 `node --check classflow.js` 通过且不破坏 v1.0 五类功能；此前仓库里没有该文件，B 项无从验证
  - 验证命令：`node --check classflow.js`、`node 05-实施成果/tests/merge-smoke.cjs`、`node 05-实施成果/tests/run-all.cjs`
  - 验证结果：双文件 exit 0；运行级自检 6 项通过 0 失败；适配层回归 48 项通过 0 失败
- 仓库根目录 `classflow-cloud.js`：发放版原样入库，供任务 B 的第二个 `node --check` 使用
- `05-实施成果/tests/merge-smoke.cjs`：vm 最小 DOM 环境下的运行级自检脚本
- `05-实施成果.md` §2.4：合并落地记录（12 类改动表 + 验证命令与结果 + 两处与补丁文档的偏差）
- `06-测试报告.md` 记录 5：合并后主文件的运行级自检

### Changed
- 仓库口径统一为 `wt192349/Week-14-16` 的 `main`：`01` / `03` / `04` / `07` / `05` / `README` / `patch/*` 中残留的 `isad-classflow-2504408016` 与 `dev` 双轨表述全部改齐
  - 改动原因：代码常量已指向本人仓库，文档若仍写 `dev` + 旧仓库名，属 4.7「文档与实现不一致」（−3/处）
  - 验证命令：`Select-String -Pattern 'isad-classflow-2504408016|尚未执行|dev` 分支的上一 tag'`
  - 验证结果：0 命中
- `05-实施成果.md` / `README.md`：删除"56 KB 主文件替换尚未执行"的过时表述

---
## [0.6.0] - 2026-12-18 —— Week 16：可运行补齐与交付修正

### Added
- `05-实施成果/demo/index.html`：模块演示页，直接加载 `src/` 三个模块，双击可开
  - 改动文件：新增
  - 改动原因：A1/A4/A5 此前只有 Node 断言，没有浏览器里的可见证据；任务书 4.5 要求"实测可运行并附截图或运行输出"
  - 验证命令：Edge `--headless=new --screenshot` 渲染 `demo/index.html?auto=1`；另用 Node 复跑三条数据链路
  - 验证结果：A1「成功 4 行 / 跳过 4 行」、A4「正确率 50% + 暂无作答」、A5「六文件 1782 B + 预检通过 + seed 3751828989」
- `05-实施成果/evidence/demo-full.png`：上述渲染截图（1200×2100）
- `07-部署交付.md` §7.10–7.12：运维监控五项指标与阈值、项目时间日志、GitHub Issue 提交模板、现场演示记录表、sharecode 传递要求
  - 改动原因：阶段七的四项要求（监控 / 时间日志 / 提交方式 / 演示记录）原稿整块缺失
  - 验证命令：`Select-String -Path 07-部署交付.md -Pattern '监控指标|时间日志|Issue|sharecode'`
  - 验证结果：四处均命中
- `08-AI交互过程证明.md` 附一至附三：人机分工表、采纳/修改/弃用理由、V1–V10 核验记录
  - 改动原因：任务书 1.4 对 D8 要求 ①–⑤ 五项，原稿只有 ①②，缺 ③④⑤ 触 4.7 的 −3
  - 验证命令：人工对照 1.4 条目逐项打勾
  - 验证结果：五项齐备，与 11 张截图一一对应

### Changed
- `05-实施成果/README.md`：补第六节演示页实测表，修正"无源码副本"的过时表述
  - 改动原因：源码已核对，"无副本"不再成立，继续保留属文档与事实不一致
  - 验证命令：对照 `patch/接口核对结果.md` 的 10 处偏差清单
  - 验证结果：口径一致
- `07-部署交付.md` §7.1：commit 列由全空改为回填 `3dcbb20` / `2f5830a` / `8f063a8`
  - 验证命令：`git -C <repo> log --oneline`
  - 验证结果：三条短 hash 与仓库一致

---

## [Unreleased] —— Week 15 剩余工作

### 待办
- ~~与仓库副本合并：替换 4 个函数体~~ → 已改为 18 处定点改动，见 [0.7.0]
- 浏览器实测截图：重复高亮、非法学号、汇总条、统计页、空状态、CSV 导出
- A3 教师身份改造（设计见 `04-详细设计.md` §4.4.2）
- ~~教材嵌入 go/no-go 决策~~ 已于 2026-12-21 实施（见 0.10.0），不再触发放弃

---

## [0.5.0] - 2026-12-18 —— Week 15 详细设计与实施（逻辑层）

### Added
- `04-详细设计.md`：ER 图、三张新表 DDL、入仓文件规范、两张时序图、线框稿与状态图、威胁模型与公平性机制
- `05-实施成果/src/roster.js`：名单校验与预览渲染（A1）
  - 改动文件：新增
  - 改动原因：原 `parseRosterText()` 无重复学号与格式校验，脏名单会被固化进仓库版本历史
  - 验证命令：`node --check src/roster.js`；`node tests/run-all.cjs`
  - 验证结果：exit 0；A1 段 14 项断言全通过
- `05-实施成果/src/stats.js`：统计计算、CSV 导出、空状态（A4）
  - 改动文件：新增
  - 改动原因：原 `showStats()` 只有单维计数，无占比与正确率，无作答时除零得到 NaN
  - 验证命令：`node --check src/stats.js`；`node tests/run-all.cjs`
  - 验证结果：exit 0；A4 段 11 项断言全通过
- `05-实施成果/src/archive.js`：归档构建、伪名化、体积预检、可复现点名（A5）
  - 改动文件：新增
  - 改动原因：课堂过程数据只留在 localStorage 与云端表，仓库里只有名单，无法追溯（P1、P2）
  - 验证命令：`node --check src/archive.js`；`node tests/run-all.cjs`
  - 验证结果：exit 0；A5 段 23 项断言全通过
- `05-实施成果/tests/run-all.cjs`：零依赖自测脚本
  - 改动文件：新增
  - 改动原因：任务书要求"实测可运行"，且加分项要求可重复运行的测试脚本
  - 验证命令：`node tests/run-all.cjs`
  - 验证结果：`结果：通过 48 项，失败 0 项 / 全部通过 ✓`（完整输出见 `tests/last-run.txt`）
- `05-实施成果/tests/fixtures/roster-dirty.txt`：含 2 个重复学号、2 个非法学号的测试名单
  - 验证结果：`成功 4 行 / 跳过 4 行`，四条提示均带正确行号

### Changed
- `03-总体设计.md`：架构图把 `localStorage` 提为独立的第五部分（E5）；TB-1 措辞由"不持有任何凭据"改为"不持有可长期复用的凭据"；§3.6 核对命令改为 PowerShell `Select-String`
  - 改动原因：任务书要求架构图"五部分齐全"，且原表述与 TB-4 的 PAT 内存驻留自相矛盾
  - 验证命令：人工核对 §3.2.1 分区数与 §3.2.3 鉴权点
  - 验证结果：5 个分区、3 处鉴权点
- `02-需求分析.md`：新增用例 `UC15 校验作答资格`，`UC06` 的 include 关系改指 UC15；FR-05 口径由"加盐哈希"改为"伪名化 + 课程内序号"
  - 改动原因：原 `UC06 include UC07` 语义不成立；哈希方案经核验不构成匿名化
  - 验证结果：用例数 15、关系 7 条，编号与 §2.7 一致
- `01-规划与可行性.md`：风险计数 5→7；去重代码量 5 行→30 行；学号脱敏 Could→Must

### Fixed
- `03-总体设计.md` 表头被格式化工具截断（`数字教材嵌入（` 后缺失"方向 4）"）
  - 验证结果：重新读取确认表头完整

---

## [0.4.0] - 2026-12-18 —— Week 14 一致性复核

### Changed
- `01`/`02`/`03` 三份文档交叉核对，修正 10 处编号与口径不一致
  - 改动原因：三份文档分批写成，出现"5 项风险/7 项风险""5 行/30 行""Could/Must"等漂移
  - 验证命令：`Select-String -Pattern "7 项风险|约 30 行|15 个用例|11 条 Must"` 逐条抽查
  - 验证结果：全部命中，无残留旧值

---

## [0.3.0] - 2026-12-11 —— Week 14 可行性核验

### Changed
- `01-规划与可行性.md` §1.3 四维可行性、§1.4.1 风险登记，共 6 处修订
  - 改动原因：初稿存在事实性错误（`node --check` 的能力边界、Contents API 单文件上限、Supabase 免费项目暂停机制）与过度承诺（"零人工步骤"）
  - 验证命令：`node --check` 对语法错误/运行时错误两文件的对照实测；GitHub 与 Supabase 官方文档查证；《个人信息保护法》第 6/13/17 条核对
  - 验证结果：见 `可行性核对记录.md` 第二至五节，逐条给出结论与依据
- 新增 `可行性核对记录.md`（作为 D8 的核验记录附件）

---

## [0.2.0] - 2026-12-11 —— Week 14 分析与设计初稿

### Added
- `01-规划与可行性.md`：7 条痛点（含函数级证据）、3 个目标与 MoSCoW、四维可行性、风险与里程碑
- `02-需求分析.md`：15 个用例、6 条用户故事、14 条功能需求、9 条非功能需求、追踪矩阵
- `03-总体设计.md`：五部分架构与信任边界、五子系统模块结构、三个技术选型论证、14 个接口
- `08-AI交互过程证明.md`：D8 骨架与 Week 14 交互索引

### 验证
- 编号交叉核对：P1–P7 → FR-01…FR-14 → TC-01…TC-14，无断链（详见 `02-需求分析.md` §2.6 断链自查）

---

## 版本说明

| 版本 | 日期 | 对应课程阶段 | 主要交付 |
| --- | --- | --- | --- |
| 0.2.0 | 2026-12-11 | Week 14 阶段一至三 | D1、D2、D3 初稿 |
| 0.3.0 | 2026-12-11 | Week 14 复核 | 四维可行性修订、核对记录 |
| 0.4.0 | 2026-12-18 | Week 14 定稿 | 三份文档一致性修正 |
| 0.5.0 | 2026-12-18 | Week 15 阶段四至五 | D4、D5 逻辑层与自测脚本 |