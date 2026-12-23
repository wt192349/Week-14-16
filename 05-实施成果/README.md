# 05 实施成果说明

| 项目 | 内容 |
| --- | --- |
| 对应阶段 | Week 15 阶段五：系统实施（25 分） |
| 改进项 | A1 名单导入健壮性（8 分）、A4 答题统计增强（8 分）、A5 自拟：课堂数据入仓 + 可复现点名（加分项 +3） |
| 版本 / 日期 | v0.1（Week 15 初步结果）/ 2026-12-18 |
| 运行环境 | 浏览器直接加载（无构建）；自测用 Node.js v22.23.2 |

## 一、目录结构

```
05-实施成果/
├── README.md                 # 本文件：接入方式、改动点、验收清单、实测证据
├── 一键启动.cmd              # 双击：起 8787 + 8788 并打开三个页面（见 §一之二）
├── 一键停止.cmd              # 双击：按端口结束这两个服务
├── start-all.ps1             # 上面两个 cmd 的底层脚本，支持 -Stop / -NoBrowser
├── demo/index.html           # 静态演示页：A1 校验 / A4 统计 / A5 归档 / 随机点名
├── embed/                    # 教材内嵌组件（方向 4）
│   ├── quiz.html             # 组件本体：收 cf:quiz_open、发 cf:quiz_submit、收 cf:quiz_result
│   ├── chapter-demo.html     # 仿真章节页 + 浮层 + 可复制的注入片段（BEGIN/END）
│   ├── dev-server.js         # 零依赖静态服务（8788），file:// 会拦掉 postMessage 故必须走 http
│   ├── mobile-preview.html   # 375×812 固定视口预览
│   ├── selftest.html         # 协议自测：8 条断言
│   └── README.md             # 启动、协议表、接真教材页四步、边界
├── live/                     # 可交互的课堂原型（Node 单进程 + 双窗口）★ 现场演示用这个
│   ├── server.js             # 状态中枢 + SSE 实时推送 + 六文件导出落盘（零依赖）
│   ├── index.html            # 同页双角色：?role=teacher / ?role=student
│   ├── 启动课堂.cmd          # 双击起服务并打开两端
│   └── README.md             # 启动方式、6 步演示脚本、接口表、边界
├── evidence/                 # 实测截图与原始输出（demo-*.png、live-*.png、*-check.txt）
├── src/
│   ├── roster.js             # A1：名单校验与预览渲染（纯函数，UMD）
│   ├── stats.js              # A4：统计计算、CSV 导出、空状态渲染（纯函数，UMD）
│   └── archive.js            # A5：归档文件构建、伪名化、体积预检、可复现点名
├── tests/
│   ├── run-all.cjs           # 零依赖自测脚本：48 项断言
│   ├── merge-smoke.cjs       # 合并后主文件的运行级自检：6 项断言（vm 合成 DOM）
│   └── fixtures/roster-class.txt  # 75 人班级名单样本（去姓名）
└── patch/
    └── classflow.patch.md    # 与现有 classflow.js / classflow-cloud.js 的接入补丁说明
```

两种看法：`demo/index.html` 双击即开，看**逻辑正确性**（脏名单 4 行标红、统计空状态、六文件预览）；`live/` 起服务后开两个窗口，看**真实交互**（加入签到、弹幕、发题、实时柱状图、一键导出）。前者证明"算得对"，后者证明"用得起来"。`live/` 的启动与演示脚本见 `live/README.md`，部署步骤见 `07-部署交付.md` §7.4.2。

三个 `src` 文件都是**纯函数模块**，不碰 DOM、不发请求、不读写 `localStorage`，所以既能在浏览器里被 `classflow.js` 调用，也能在 Node 里被自测脚本直接验证。这是本次实施的一个刻意选择：把"能验证的逻辑"和"必须靠人眼看的界面"分开，前者用脚本守住，后者用截图证明。

## 一之二、最快跑起来（双击即可）

| 双击 | 结果 |
| --- | --- |
| `一键启动.cmd` | 后台起 8787（课堂互动）+ 8788（教材嵌入），自动打开教师端 / 学生端 / 教材章节页 |
| `一键停止.cmd` | 按端口结束这两个服务，不碰其他 node 程序 |

底层是 `start-all.ps1`（无 Node 给提示并退出、端口已占用则跳过启动、启动后等端口可连再开页面），参数见 `07-部署交付.md` §7.4.0。

「要直接点的地址 + 当堂口令」：双击仓库最底部的 `99-一键入口/一键入口.cmd`，生成 `教师端.url`（带令牌，免输口令）、`学生端.url`、`口令.txt`。见 `07-部署交付.md` §7.4.0b。

## 二、与现有系统的衔接

### 2.1 加载顺序

在 `classflow.js` 之前插入三个 `<script>`，不需要改任何构建配置：

```html
<script src="src/roster.js"></script>
<script src="src/stats.js"></script>
<script src="src/archive.js"></script>
<script src="classflow-cloud.js"></script>
<script src="classflow.js"></script>
```

模块在浏览器中挂到 `window.CFRoster` / `window.CFStats` / `window.CFArchive`，在 Node 中走 `module.exports`，同一份文件两用。

### 2.2 改动点一览

| 改进 | 改动位置 | 改法 | 破坏风险 |
| --- | --- | --- | --- |
| A1 | `parseRosterText()` | 函数体换成 `CFRoster.validate()`，原解析逻辑保留为回退分支 | 低：入参出参形态不变 |
| A1 | `renderPreview()` | 表格体交给 `CFRoster.renderPreviewRows()`，顶部加汇总条 | 低：仅新增元素 |
| A4 | `showStats()` | 改为 `CFStats.buildStats()` + `renderStatsHtml()` | 中：原统计字段若被别处引用需同步 |
| A4 | 新增 `exportCsv()` | `CFStats.toCsv()` + Blob 下载 | 无 |
| A5 | 新增 `archiveBatch()` | `CFArchive.buildArchiveFiles()` → `precheckSize()` → `putOnline()` | 无（新函数） |
| A5 | 新增 `drawRandomNames()` | `CFArchive.drawNames()` | 无（替换原前端随机） |

具体代码片段见 `patch/classflow.patch.md`。

### 2.3 样式补丁

问题行高亮需要三条 CSS，加在 `classflow.css` 或页面 `<style>` 中：

```css
.row-bad { background: #fff1f0; }
.row-dup { box-shadow: inset 3px 0 0 #d4380d; }
.major-empty { color: #8c8c8c; font-style: italic; }
.summary { padding: 6px 10px; border-radius: 4px; font-size: 14px; }
.summary.warn { background: #fffbe6; border: 1px solid #ffe58f; }
.summary.ok   { background: #f6ffed; border: 1px solid #b7eb8f; }
```

## 三、A1/A4/A5 的验收对照

任务书对每项有四个具体验收点，逐条对上：

### A1 名单导入健壮性（8 分）

| 验收点 | 实现 | 证据 |
| --- | --- | --- |
| 检测重复学号并高亮 | `validate()` 统计出现次数，`isDuplicate` 同时标首条与重复条；`renderPreviewRows()` 输出 `.row-bad.row-dup` | 自测：`重复学号被识别为 dup`、`重复学号的首条也被标记`、`预览含问题行样式类` |
| 学号格式非法（非 8–12 位数字）给出行号提示 | 正则 `/^\d{8,12}$/`；提示文案含行号与原值 | 自测：`非法学号提示带行号与规则`、`边界：8 位与 12 位通过，13 位跳过` |
| 专业为空时填「未填写」并在预览中标注 | `majorFilled` 标记 + `.major-empty` 样式 | 自测：`专业为空填「未填写」并标注` |
| 导入汇总显示「成功 N 行 / 跳过 M 行」 | `summary` 与 `summaryText` | 自测：`汇总：成功 3 行 / 跳过 2 行`、`汇总文案与口径一致` |

### A4 答题统计增强（8 分）

| 验收点 | 实现 | 证据 |
| --- | --- | --- |
| 各选项人数与占比、每题正确率 | `buildStats()` 返回 `perOption[].count/percent` 与 `accuracy`，均保留 1 位小数 | 自测：`各选项人数`、`各选项占比（保留 1 位）`、`正确率 50%`、`人数之和等于总人数` |
| 支持导出 CSV | `toCsv()`，含表头、逗号与引号转义、CRLF | 自测：`CSV 表头正确`、`CSV 行数 = 表头 + 4 个选项 + 1 行空状态`、`CSV 转义逗号与引号` |
| 无作答时显示空状态而非报错 | `empty=true`、占比与正确率为 `null`，渲染「暂无作答」 | 自测：`无作答：empty=true，占比为 null 不产生 NaN`、`空状态渲染「暂无作答」而非报错` |

### A5 自拟：数据入仓 + 可复现点名（加分项 +3）

| 验收点 | 实现 | 证据 |
| --- | --- | --- |
| 五类数据以文本入仓 | `buildArchiveFiles()` 生成 roster.json / attendance.csv / danmaku.jsonl / questions.json / answers.csv + meta.json | 自测：`生成 6 个文件`、`路径符合 data/<classroomId>/ 规范` |
| 字段规范可追溯 | 表头与字段名固化在代码中，与 D4 §4.1.3 逐字一致 | 自测：`考勤表头符合规范`、`答卷表头符合规范`、`名单字段与规范一致` |
| 隐私处理 | 不含姓名、不含完整学号、以 `seq` 为主键 | 自测：`归档不含姓名`、`归档不含完整学号`、`以 seq 为主键、学号留后 4 位` |
| 点名可复现 | `fnv1a(课堂码|时间片)` → `mulberry32` → Fisher–Yates | 自测：`同课堂同时间片：点名结果完全一致`、`种子一致（可复算）`、`不同时间片：点名结果不同` |

## 四、实测证据（可复现）

### 4.1 语法检查

```
> node --check src\roster.js   → exit 0
> node --check src\stats.js    → exit 0
> node --check src\archive.js  → exit 0
> node --check tests\run-all.cjs → exit 0
```

### 4.2 自测脚本

```
> node tests\run-all.cjs
[A1] 名单导入校验 …… 14 项通过
[A4] 答题统计增强 …… 11 项通过
[A5] 归档入仓与可复现点名 …… 23 项通过

结果：通过 48 项，失败 0 项
全部通过 ✓
```

合并后主文件的运行级自检（在仓库根目录跑，验证 18 处改动真的生效而不是只过了语法）：

```
> node 05-实施成果/tests/merge-smoke.cjs
通过 6 项 / 失败 0 项
```

其中包含「成功 4 行 / 跳过 4 行、问题行 4、5、8、9」与「无令牌时 archiveBatch 返回 no-token」。

A1 面板还有「载入班级名单（75 人）」按钮：载入 `tests/fixtures/roster-class.txt` 的同一份数据，点「校验名单」应得「成功 75 行 / 跳过 0 行」。地址后加 `?class=1` 可直接打开该状态。

完整输出已归档为 `tests/last-run.txt`。这个脚本不联网、不依赖第三方包，判卷人可直接 `node tests/run-all.cjs` 复跑——同时满足任务书 §4.6「自动化测试脚本 +3」的认定标准。

## 五、尚未完成的边界（如实说明）

| 项 | 现状 | 影响 |
| --- | --- | --- |
| 与真实仓库副本的合并 | 18 处定点改动已合并进仓库根目录的 `classflow.js`，`node --check` 双文件 exit 0，运行级自检 6/6、回归 48/48 通过（见 `05-实施成果.md` §2.4） | 主文件层面已落地；剩余缺口是站点整页的云端链路实测 |
| A3 教师身份 | 仅完成设计（D4 §4.4.2），代码未改 | 不计入本次两项改进，不影响 16 分主体 |
| 教材嵌入（方向 4） | **已实施**：`embed/`（组件 + 注入片段 + 自测 8/8），见 §九与 D6 记录 8 | 真教材页验证用课程仓库本地副本，本仓库只放仿真章节页 |
| 归档的实际提交 | `putOnlineTo()` + `archiveBatch()` 代码已按核对后的签名写好，未在真实仓库上跑通 | 入仓"最后一公里"待接，需一次真实 PAT 与提交验证 |

**这不是成品，是"逻辑层可验证、界面层待接入"的中间态。** 之所以先做这一层：接口参数还没和源码核对（D3 §3.6），贸然改 `classflow.js` 会有返工；而这三个模块的输入输出已按 D4 的字段规范定死，核对后接入只是替换函数体，不会再动逻辑。

## 六、演示页实测（已完成，可现场复现）

`demo/index.html` 是一个自包含页面，直接加载 `src/` 三个模块，不联网、无构建、无依赖，双击即可打开。它把三个模块的能力摆在一个页面上，判卷人不必改主文件就能看到实际效果。

| 面板 | 操作 | 实测输出（见 `evidence/demo-full.png`） |
| --- | --- | --- |
| A1 | 载入 `tests/fixtures/roster-dirty.txt` 的 9 行 | 「成功 4 行 / 跳过 4 行」；行 4、5、8、9 标红，判定列为「重复学号」或「学号非法」；行 3 专业空 → 显示斜体「未填写」 |
| A4 | 点「计算统计」 | Q101 作答 4 人、正确率 50%，B 选项 50% 标「正确答案」，D 选项 0 人 0%；Q102 无作答显示「暂无作答」而非 0% 或 NaN |
| A4 | 点「导出 CSV」 | 下载 `stats-demo-<时间戳>.csv`，带 UTF-8 BOM，首行 `题号,题干,选项,选项内容,人数,占比(%),正确率(%)` |
| A5 | 点「随机点名 3 人」 | 时间片 2995993、种子 3751828989、抽中 3 人；同一时间片重复点击名单不变 |
| A5 | 点「生成归档文件」 | 六个文件共 462+189+246+466+77+242 B，`meta.json` 含 `drawSeed: 3751828989`、`counts{roster:5, attendance:2, danmaku:2, questions:2, answers:4}`、`schemaVersion:"1.0"`；体积预检「通过（上限 1048576 B）」 |

截图是 Edge 无头模式对 `demo/index.html?auto=1` 的真实渲染，尺寸 1200×2100，一次跑完三个面板。加 `?auto=1` 只是为了免去手动点击，页面逻辑不变。

## 七、接入后的验收步骤（约 40 分钟）

1. 把 `src/*.js` 放进仓库，按 §2.1 调整 `<script>` 顺序。
2. 按 `patch/classflow.patch.md` 替换 4 个函数体。
3. 打开页面，粘贴 `tests/fixtures/roster-dirty.txt` 的内容，截图三张：重复高亮、非法学号提示、汇总条。
4. 发一道题，用两个浏览器各答一次同一学号，截图：第二次 409 提示；再点"导出 CSV"，截图文件内容。
5. 点"结课归档"，检查 `data/<classroomId>/` 六个文件，`git log` 截图。
6. 跑 `node --check classflow.js && node --check classflow-cloud.js`，把输出贴进 `CHANGELOG.md`。

## 八、课堂互动原型实测（`live/`）

`demo/index.html` 是静态的：能验算，不能真的"上课"。`live/` 补的正是这一段——一个 `node server.js`（零依赖）同时做状态中枢、SSE 实时推送和导出落盘，教师端与学生端各开一个窗口，就构成一次完整的课堂互动。

```powershell
cd 05-实施成果\live
node server.js          # 或双击「启动课堂.cmd」
# 教师端 http://localhost:8787/?role=teacher
# 学生端 http://localhost:8787/?role=student
```

| 能力 | 入口 | 实测（见 `evidence/live-api-check.txt`、`live-teacher.png`、`live-student.png`） |
| --- | --- | --- |
| 加入即签到 | `/api/join` | 4 人加入，其中 1 人转「请假」，签到率 75%；学号 `1234` 被拒并提示 8–12 位 |
| 弹幕 | `/api/danmaku` | 60 字上限生效，超长自动截断；姓名打码为「顾*僖」「王*」 |
| 发题 / 答题 | `/api/question`、`/api/answer` | 发布后学生端立即出现；同一人改选覆盖不重复计数；未加入者答题被拒 |
| 实时统计 | `/api/stream`（SSE） | 教师端 5 个 KPI + 柱状图随点击即时变化，正确项绿色带 ✓ |
| 后台导出 | `/api/export` | 六文件落盘 `live/data/CF-20261221/`：388/202/361/342/144/236 B；学号只留后 4 位、姓名不入库 |
| 角色隔离 | `/api/state?role=` | 教师端可见正确答案与学号，学生端两者均为 `null` |

边界：状态在内存（进程停即清）；服务监听 `0.0.0.0:8787`，同一 Wi-Fi / 局域网内学生可用启动时打印的局域网地址访问（教师机与学生端须同网段），出局域网需另做内网穿透或云部署；无账号体系。详见 `live/README.md` 第五节、`07-部署交付.md` §7.4.8。


### 8.2 课堂治理 v2（防冒名 / 中途退出 / 点名 / 教师端保护）

v1 谁都能用别人学号签到、关掉页面就当没来过、学生把地址改成 `?role=teacher` 就能看到全班答案。v2 把这三件事逐条堵上，并保留"零依赖、单文件、双击就能起"的前提。

| 问题 | 做法 | 位置 |
| --- | --- | --- |
| 冒用他人学号 | 教师先导名单（学号,姓名,专业），学生加入必须**双匹配**；首次加入签发 16 位会话票据存本机，换设备无票即拒（`device_conflict`），教师可单行「重置」 | `POST /api/roster`、`/api/join`、`/api/unlock` |
| 只签到不参与 | 教师「抽一个人」→ 只有被点者出现「我在」，30 秒时限，应答须**本机票据**（代答、伪造、超时全部拒绝并记风险）；一轮内不重复抽人 | `POST /api/draw`、`/api/rollcall/ack`、`/api/rollcall/close` |
| 中途退出无记录 | 每 10 秒心跳；关页面时 `sendBeacon` 立即上报；30 秒无心跳判超时；重进累加时长并在 `rejoin_count` 计数 | `POST /api/hb`、`/api/leave` |
| 学生进教师端 | 6 位口令换 32 位令牌（`sessionStorage`）；13 个教师写接口统一校验；无令牌的 `?role=teacher` 降级为学生视图并记 `authFails`；`/data/*` 下载同样要令牌 | `POST /api/teacher/login` |

学生视图只拿得到自己的学号、自己的作答、匿名柱状统计与弹幕，拿不到名单、全班答卷、正确答案、风险日志。考勤导出从 5 列扩到 14 列（新增 `first_join_at,last_seen_at,left_at,left_reason,dwell_seconds,rejoin_count,device_count,rollcall_hit,rollcall_miss`），并多落一个 `audit.json`（风险、越权、点名历史）。

```powershell
cd 05-实施成果\live
node test-v2.cjs        # 48 条断言，自动在 8799 起临时进程，跑完自动关
node seed-demo.cjs      # 一键灌演示数据，打印带 token 的教师端地址
```

原始输出 `evidence/live-v2-check.txt`（末行「通过 48 项 / 失败 0 项」）。操作手册与 5 分钟演示脚本见 `07-部署交付.md` §7.4.4。

截图（2026-12-21 实拍，`evidence/live2-teacher.png`、`evidence/live2-student.png`）：

![教师端 v2](evidence/live2-teacher.png)

![学生端 v2](evidence/live2-student.png)

截图脚本 `live/shot-cdp.cjs`、`live/shot-student.cjs`：走 CDP 直连，绕开「页面里有 SSE 长连接 → headless 等不到 idle → 截不出图」的问题（`--screenshot` 的旧办法在这套页面上必然超时）。

边界（如实登记）：票据只证明"同一浏览器"，同一台电脑上真人替点拦不住；口令只在本机有效，属本地原型级身份，不等同于云端教师账号体系；浏览器清缓存后会被当成新设备，需教师重置。

## 九、教材内嵌组件实测（`embed/`，方向 4）

`live/` 解决"课堂里能互动"，`embed/` 解决"教材里就地练"。组件跑在 iframe 里，章节页只加一个按钮和一段注入脚本，不改 `app.js`、不改正文。

```powershell
cd 05-实施成果\embed
node dev-server.js      # 必须走 http：file:// 下 origin 是 "null"，postMessage 会被白名单拦掉
# http://localhost:8788/chapter-demo.html?auto=1   自动演一遍
# http://localhost:8788/selftest.html              协议自测，应显示通过 8 项
# http://localhost:8788/mobile-preview.html        375px 预览
```

| 能力 | 实测（原始输出 `evidence/embed-selftest.txt`） |
| --- | --- |
| 握手与发题 | 组件发 `cf:quiz_ready`，父页收到后才下发 `cf:quiz_open`；题干四选项正确渲染 |
| 作答上行 | 点 C 提交 → 父页收到 `{"id":"Q1","choice":"C"}` |
| 判定回执 | 父页回 `{correct:false,answer:"A"}` → 显示「回答错误（正确答案 A）」，四选项禁用 |
| 三道防线 | 伪造 origin、origin 对但 source 不对、非白名单 type，三种消息全部被丢弃 |
| 375px 兼容 | 无横向滚动，选项触控高 46px（NFR-07 要求 ≥40） |
| 真教材页 | 在课程仓库 `html教材/ch05.html`（第 5 章）本地副本注入同一片段，浮层与真页面样式共存，完成作答与判定（`evidence/embed-real-ch05.png`） |

边界：组件不判分、不存证（判定在父页，生产环境应在服务端）；未做多题切换、倒计时、成绩回传；真教材页验证在本地副本完成，仓库内不放教材正文。
### 9.1 换章节只改 `config.json`

题目和章节不再写死在注入片段里。`embed/config.json` 是唯一配置：`quizSrc`（组件路径）、`chapters[]`（每章的 `id/title/page/demoNote/sections/quiz`）。改完跑一次生成脚本，两章的注入片段自动重出，html 一个字都不动。

```powershell
cd 05-实施成果\embed
node build-embed.cjs --list      # 看当前配置了哪几章
node build-embed.cjs --check     # 校验：题干/选项/答案是否自洽（答案不在选项里会报错）
node build-embed.cjs             # 生成 generated/inject-ch05.html、inject-ch03.html
node build-embed.cjs --chapter ch05   # 只生成一章
```

`chapter-demo.html` 也改成读同一份配置（`fetch("config.json")`，带 `file://` 兜底配置），所以"演示页看到的题"和"注入到真教材的题"永远一致，不会出现文档一套、页面一套。加第三章只需在 `chapters[]` 里加一项，再跑一次脚本。

### 9.2 课堂上把教材发给学生

`live/server.js` 把 `embed/` 挂在同一个端口的 `/embed/` 下，所以教师端、学生端、章节页同源（`postMessage` 的同源校验才过得去），不必再单开 8788。

| 角色 | 操作 | 结果 |
| --- | --- | --- |
| 教师 | 「③ 下发数字教材」选章 → 下发本章 | 学生端弹出教材卡片；卡片显示「已打开 x / N 人」与已读学号尾号 |
| 学生 | 学号+姓名加入后点「打开教材（就地作答）」 | 章节页在页面内浮层载入，随堂题就在页内；打开动作带票据上报 |
| 教师 | 导出 | 多出 `chapter-opens.csv`（`student_id,name,chapter_id,chapter_title,opened_at`） |

学生用手机：服务默认监听 `0.0.0.0`，启动时打印 `http://<局域网IP>:8787/?role=student`，同 Wi-Fi 直接输；`99-一键入口` 会额外生成「学生端-手机用.url」。自测 `node live/test-chapter.cjs`（29 条），操作说明见 `07-部署交付.md` §7.4.6。

### 9.3 课上发其他文件（PDF / PPT / 图片 / 链接）

教师端「④ 下发资料」：≤12 MB 的文件直接上传（存 `live/data/materials/`，不入库），大文件或网盘/教材站链接用「下发链接」（只收 `http(s)://`）。学生端「课堂资料」卡片列出全部资料，点名称即打开或下载；同源 `GET /materials/<文件>` 不需要令牌，否则学生手机端打不开。

导出多一个 `materials.json` 清单。删掉某份资料点列表里的「移除」，文件型会连同本机文件一起删。自测 `node live/test-material.cjs`（22 条），说明见 `07-部署交付.md` §7.4.7。

### 9.4 把学生端分享给学生

教师端「⓪ 学生入口」卡片给出学生局域网地址 `http://<教师机IP>:8787/?role=student`，配二维码与复制按钮；学生连同一 Wi-Fi/热点后扫码或开地址即可。前提是师生同网段 + 防火墙放行 8787 入站（一键脚本已尝试加规则，非管理员需手动放行）。不在同一网络要走内网穿透或云部署，见 `07-部署交付.md` §7.4.8。

地址口径见 `07-部署交付.md` §7.4.5：文档与人看网页版用 `.../blob/main/classflow-cloud.js`，页面加载必须用 `.../raw.githubusercontent.com/.../classflow-cloud.js`。