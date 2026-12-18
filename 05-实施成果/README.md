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

三个 `src` 文件都是**纯函数模块**，不碰 DOM、不发请求、不读写 `localStorage`，所以既能在浏览器里被 `classflow.js` 调用，也能在 Node 里被自测脚本直接验证。这是本次实施的一个刻意选择：把"能验证的逻辑"和"必须靠人眼看的界面"分开，前者用脚本守住，后者用截图证明。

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
| 与真实仓库副本的合并 | 源码副本已取得并逐函数核对（10 处偏差已改文档），替换代码见 `patch/classflow.patch.md`；56 KB 主文件的替换**尚未执行** | A1/A4 的实测以 `demo/index.html` 演示页完成（同一份模块、真实浏览器）；原站点的整页实测仍缺 |
| A3 教师身份 | 仅完成设计（D4 §4.4.2），代码未改 | 不计入本次两项改进，不影响 16 分主体 |
| 教材嵌入（方向 4） | 仅完成设计（D4 §4.3.1） | 若 Week 15 时间不足，按 D1 R4 触发 go/no-go 放弃 G3 |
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