# 教材嵌入组件（方向 4）

在数字教材章节页里就地出一道随堂题，学生不跳页就能作答并看到判定——这是任务书加分项"教材嵌入"的落点，对应 D2 的 FR-12 / FR-13、TC-13 / TC-14。

## 一、文件

| 文件 | 作用 |
| --- | --- |
| `quiz.html` | 组件本体，放在 iframe 里运行；接收父页下发的题目、回传作答、显示判定 |
| `chapter-demo.html` | 仿真章节页（第五章 档案鉴定），含完整浮层与 **可直接复制的注入脚本**（文末 BEGIN/END 之间） |
| `dev-server.js` | 零依赖静态服务，端口 8788。**必须走 http**，理由见第三节 |
| `mobile-preview.html` | 375px 视口预览（固定 375×812 的 iframe），用于兼容性截图 |
| `selftest.html` | 协议自测页：8 条断言，结果落 `evidence/embed-selftest.txt` |

## 二、跑起来（两条命令）

```powershell
cd 05-实施成果\embed
node dev-server.js
# 章节页          http://localhost:8788/chapter-demo.html
# 自动演示（点开+作答+判定）http://localhost:8788/chapter-demo.html?auto=1
# 协议自测        http://localhost:8788/selftest.html
# 375px 预览      http://localhost:8788/mobile-preview.html
```

## 三、为什么要 http 而不是双击

`postMessage` 的校验里有 `e.origin !== location.origin` 这一条。用 `file://` 打开时，父页与 iframe 的 `origin` 都是字符串 `"null"`，白名单对不上，消息会被全部丢弃，表现为「点了没反应」——这是最难自查的一类失败。
组件对这种情况做了显式降级：检测到 `file://` 就在卡片顶部显示黄色提示「请用本地服务打开」，而不是静默失效。

## 四、消息协议（与 D3 §3.5.4 一致）

| 方向 | 消息 | payload | 说明 |
| --- | --- | --- | --- |
| 组件 → 父页 | `cf:quiz_ready` | `{classroom}` | 组件加载完成，握手；父页收到后再发题，避免时序竞态 |
| 父页 → 组件 | `cf:quiz_open` | `{id, stem, options[], autoChoice?}` | 下发题目；`autoChoice` 只用于自动演示/截图 |
| 组件 → 父页 | `cf:quiz_submit` | `{id, choice}` | 学生提交；父页可转发到课堂接口，或本地判定 |
| 父页 → 组件 | `cf:quiz_result` | `{correct, answer}` | 判定回执，组件据此标绿/标红并禁用选项 |
| 父页 → 组件 | `cf:quiz_close` | — | 收起浮层 |
| 组件 → 父页 | `cf:quiz_closed` | — | 收起确认 |

**三重校验**（对应 D3 TB-2）：`origin` 必须是同源、`source` 必须是父窗口、`type` 必须在白名单内，任一不符静默丢弃。

## 五、接到真教材页

1. 把 `quiz.html` 放到教材站点的同源目录（例如 `html教材/embed/quiz.html`）。
2. 打开任一 `html教材/chNN.html`，把 `chapter-demo.html` 文末 BEGIN/END 之间的片段粘到 `</body>` 之前。
3. 改两处：`QUIZ_SRC` 指向组件路径；`QUESTION` 换成该章题目（生产环境改为向课堂接口取题）。
4. 不要动 `app.js` 与正文——这正是 D3 §3.4.4 选 iframe 而非改 `app.js` 的原因。

已用课程仓库 `DSDH-ar/ISAD` 的**真实** `html教材/ch05.html`（第 5 章 知识库设计与提示词工程）做过注入验证，效果见 `evidence/embed-real-ch05.png`：真页面样式、侧边目录、ClassFlow 悬浮条都在，组件浮层正常作答并显示「回答正确」。该验证在本地克隆副本上进行，只读原仓库、未提交未推送，也不把教材正文复制进本仓库。

## 六、自测结果（2026-12-21）

`node dev-server.js` 后访问 `selftest.html`，8 条断言全通过，原始输出见 `evidence/embed-selftest.txt`：

1. 组件就绪向父页发 `cf:quiz_ready`
2. 父页下发 `cf:quiz_open` 后题干正确渲染
3. 伪造 `origin`（`https://evil.example`）的消息被丢弃
4. `origin` 对但 `source` 不是父页的消息被丢弃
5. 非白名单 `type` 被静默丢弃
6. 组件向父页发 `cf:quiz_submit`，`payload={"id":"Q1","choice":"C"}`
7. 回执后显示「已提交 · 回答错误（正确答案 A）」，四选项禁用
8. 375px 视口无横向滚动，选项触控高度 46px（≥40）

## 七、边界

- 题目由父页内置或课堂接口下发，组件自身**不判分、不存证**；判定逻辑在父页（真接口里应在服务端）。
- 没有做多题切换、倒计时、成绩回传，属于最小可用集。
- 真教材页的注入验证在本地副本完成；仓库内只有仿真章节页，避免把课程教材正文复制进来。
