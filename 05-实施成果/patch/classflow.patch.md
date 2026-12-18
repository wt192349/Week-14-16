# 接入补丁说明（classflow.js / classflow-cloud.js）

> 原则：**只替换函数体，不改函数名与调用方**。原有调用点（按钮 `onclick`、内部互调）一律不动，回滚时把这几个函数体换回去即可。
> 行号不作为定位依据（仓库副本可能已变），一律按函数名定位。

## 补丁 1 · `parseRosterText()` —— A1 校验入口

**改前**（示意）：逐行切分后直接 push 进 `state.roster`，无任何校验。

**改后**：

```js
function parseRosterText(text) {
  const result = CFRoster.validate(text);          // 纯函数，返回 rows/warnings/summary
  state.lastParse = result;                        // 供 renderPreview() 使用
  state.roster = result.rows
    .filter((r) => r.status === 'ok')              // 只把合法行放进正式名单
    .map((r) => ({
      student_id: r.student_id,
      name: r.name,
      major: r.major,
      row: r.line,
    }));

  // 汇总提示：成功 N 行 / 跳过 M 行；有跳过时用警示样式
  const tip = document.getElementById('rost-summary');
  if (tip) {
    tip.textContent = result.summaryText;
    tip.className = 'summary ' + (result.summary.skipped > 0 ? 'warn' : 'ok');
  }
  return state.roster;
}
```

**行为变化**：脏数据不再静默进入名单，而是被挡在 `status !== 'ok'` 的分支里；教师能在预览区看到它们，但不会再被上传到仓库。

## 补丁 2 · `renderPreview()` —— A1 预览高亮

```js
function renderPreview() {
  const tbody = document.getElementById('rost-tbody');
  if (!tbody) return;
  const result = state.lastParse || { rows: [] };
  tbody.innerHTML = CFRoster.renderPreviewRows(result);
  // 提示条已在 parseRosterText() 内更新；此处只补行数统计，避免重复渲染
  const counter = document.getElementById('rost-count');
  if (counter) counter.textContent = `共 ${result.rows ? result.rows.length : 0} 行`;
}
```

**配套**：`confirmImport()` 里若原本有"过滤空行"的判断，可删除——空行在 `validate()` 阶段已不计入。**不要**在 `confirmImport()` 里再加一次学号格式判断，避免两处规则漂移（规则只在 `CFRoster.ID_RE` 一处维护）。

## 补丁 3 · `showStats(qid)` + **新增** `exportScoreCsv()` —— A4 统计

**改前**（对照基线 `classflow.js` L988 `showStats(qid)`、L749 `statsHtml()`）：统计只按单选/多选累加各选项次数，没有人数占比与正确率；**基线没有任何 CSV 导出函数**（唯一的 `sheet_to_csv` 是导入 Excel 时用 `vendor/xlsx.full.min.js` 转文本）。因此导出属于**新增函数**，不是替换；这条是核对源码后修正的。

**改后**：

```js
let lastStats = [];                               // 页面级缓存，供导出复用

function showStats(qid) {
  const qs = state.questions || [];
  const as = state.answers || [];
  lastStats = qs.map((q) => CFStats.buildStats(q, as));   // 空作答 → empty=true，不产生 NaN

  const panel = document.getElementById('stats-panel');
  if (!panel) return;
  panel.innerHTML = CFStats.renderStatsHtml(lastStats);

  const btn = document.getElementById('btn-export-csv');
  if (btn) btn.disabled = lastStats.every(CFStats.isEmpty);
}

function exportScoreCsv() {
  if (!lastStats.length) return;
  const csv = CFStats.toCsv(lastStats);
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });  // BOM 防 Excel 乱码
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `stats-${(state.classroomId || 'class')}-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
```

**注意**：`\ufeff` 这个 BOM 是必要的——不带 BOM 的中文 CSV 在 Excel 里会显示为乱码，课堂上教师第一眼就打不开。

## 补丁 4 · `checkTeacherCode(code)` —— A3 身份（本次未实施，仅备接入）

**改点位置**：`classflow-cloud.js`，**不是** `classflow.js`。基线 L17 是 `teacherCode: "isad-teacher-2026"`，L84 是 `function checkTeacherCode(code){ return trim(code) === CFG.teacherCode; }`；`classflow.js` L888 只是调用方 `cloud().checkTeacherCode(byId("cfTeacherCode").value)`，本身不持有口令。

```js
// 文件：classflow-cloud.js
// ① 删除 L17 的 teacherCode 常量，含注释一字不留
// ② 替换 L84 的比对逻辑
function checkTeacherCode(code){
  var c0 = trim(code);
  if(!c0) return Promise.resolve(false);          // 由同步布尔变 Promise
  return ensureClient().then(function(c){
    return c.database.rpc("verify_teacher_code", {   // 方法名以 WorkBuddyCloud SDK 为准；本机无 SDK，未实测
      p_classroom: roomOf(),
      p_code: c0
    });
  }).then(function(res){
    var rows = unwrap(res);
    var row = rows && rows[0];
    if(!row || !row.token) return false;
    state.teacherToken = row.token;                 // 仅内存，10 分钟有效
    return true;
  });
}
```

**调用点必须同步改**：`classflow.js` L888 原句是 `if(role === "teacher" && !cloud().checkTeacherCode(...))`，改成 Promise 后必须 `await` 或 `.then()`。若漏改，`!Promise` 恒为 `false`，判断直接放行——**等于所有人都成了教师**。这是最容易漏、后果最严重的一处。

接入后必须做一次全仓检索，确认零命中：`Select-String -Path *.js -Pattern 'isad-teacher'`。

## 补丁 5 · 新增 `archiveBatch()` 与 `drawRandomNames()` —— A5

**先说一处必须先做的改造**：基线的 `getOnlineSha(token)` 与 `putOnline(token, text, sha)` 都不接受路径，目标文件固定为 `REPO_FILE = "选课名单.json"`，仓库固定为代码里写死的 `DSDH-Python/ISAD`，分支固定 `GH_BRANCH = "main"`（`classflow.js` L12、L16、L379、L389、L408）。要归档六个文件，必须新增一个带路径参数的提交函数，并把仓库/分支改成配置项：

```js
// 改动点 A · 顶部常量：从写死生产仓库改为本人仓库 + dev 分支
var REPO_OWNER = "wt192349";          // 本人的账号，不是课程组账号
var REPO_NAME  = "isad-classflow-2504408016";
var GH_BRANCH  = "dev";               // main 保持发放版原样，绝不直推
var REPO_FILE  = "选课名单.json";      // 名单沿用原文件，归档走 data/ 目录

// 改动点 B · 新增带路径的提交函数（原 putOnline 不加路径参数，保持不动以免影响名单功能）
function putOnlineTo(token, path, text, sha, message){
  var url = GH_API + "/contents/" + encodeURIComponent(path);
  var payload = { message: message || ("ClassFlow: 写入 " + path), content: toBase64(text), branch: GH_BRANCH };
  if (sha) payload.sha = sha;
  return fetch(url, {
    method: "PUT",
    headers: ghHeaders(token),
    body: JSON.stringify(payload)
  }).then(function(r){ return r.json().then(function(j){ return { ok: r.ok, status: r.status, data: j }; }); });
}

function stamp(){
  var d = new Date();
  return ("0" + d.getHours()).slice(-2) + ("0" + d.getMinutes()).slice(-2);
}

function getShaAt(token, path){
  return fetch(GH_API + "/contents/" + encodeURIComponent(path) + "?ref=" + GH_BRANCH, {headers: ghHeaders(token)})
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){ return j && j.sha ? j.sha : null; });
}
```

归档主流程（调用上面两个新函数，不再调基线 `putOnline`）：

```js
async function archiveBatch(opts) {
  const token = getToken();                                  // 基线已有函数：取内存/会话中的 PAT
  if (!token) return { ok: false, reason: 'no-token' };      // 不落 localStorage，故每堂课输入一次
  const input = {
    classroomId: state.classroomId,
    students: state.roster || [],
    attendance: state.attendance || [],
    danmaku: state.danmaku || [],
    questions: state.questions || [],
    answers: state.answers || [],
    drawSeed: state.lastDrawSeed || null,
  };
  const built = CFArchive.buildArchiveFiles(input);

  const pre = CFArchive.precheckSize(built.files);            // 1 MB 上限预检
  if (!pre.ok) {
    ui.toast(`归档取消：${pre.oversize[0].path} 超过 1 MB`);
    return { ok: false, reason: 'oversize', detail: pre.oversize };
  }

  const commits = [];
  for (const p of Object.keys(built.files)) {
    const target = "data/archive/" + (opts.folder || (state.classroomId + "-" + stamp())) + "/" + p;
    const sha = await getShaAt(token, target);
    const put = await putOnlineTo(token, target, built.files[p], sha, `chore(data): 归档 ${state.classroomId}`);
    if (!put.ok && put.status === 409) {                     // 冲突：改名追加，不覆盖
      const alt = target.replace(/\.(\w+)$/, `.${stamp()}.$1`);
      const retry = await putOnlineTo(token, alt, built.files[p], null, `chore(data): 归档(冲突追加) ${state.classroomId}`);
      commits.push({ path: alt, ok: retry.ok });
      continue;
    }
    commits.push({ path: target, ok: put.ok });
  }
  ui.setArchiveState(commits.every((c) => c.ok) ? 'done' : 'failed');
  return { ok: commits.every((c) => c.ok), commits, counts: built.counts };
}

function drawRandomNames(count) {
  const slice = CFArchive.timeSlice(new Date(), 10);          // 10 分钟粒度
  const r = CFArchive.drawNames(state.roster || [], count, state.classroomId, slice);
  state.lastDrawSeed = r.seed;                                // 写入归档 meta.json
  return r;                                                   // {names, seed, participants, slice}
}
```

## 回滚方式

| 改了什么 | 怎么退回 |
| --- | --- |
| 4 处函数体替换（`parseRosterText` / `renderPreview` / `showStats` / `checkTeacherCode`） | `git revert <commit>`，或从 `dev` 分支的上一 tag 取原函数体覆盖 |
| 2 处新增（`exportScoreCsv` / `archiveBatch`+`drawRandomNames`+`putOnlineTo`） | 删除新增函数与其按钮绑定即可，原功能不受影响 |
| 顶部常量（`REPO_OWNER/REPO_NAME/GH_BRANCH`） | 改回 `"DSDH-Python/ISAD"` / `"main"`，但**这只在你有权写该仓库时才算可回滚** |
| 三个 `src/*.js` | 删除 `<script>` 引用即可，不影响原功能（新模块不被调用等于不存在） |
| CSS 三条样式 | 删掉 `.row-bad` / `.row-dup` / `.major-empty` 三条规则 |

由于所有新增能力都在 `src/` 与新增函数里，**主文件只做了函数体替换**，回滚粒度是单函数级，不需要整文件还原。这是本次刻意保持的边界。