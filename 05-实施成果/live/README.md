# ClassFlow Live · 课堂互动原型（本地可跑）

零依赖、单进程、双窗口。一个 `node server.js` 同时提供：**状态中枢 + 实时推送（SSE）+ 导出落盘**。
教师端与学生端在同一台电脑上各开一个浏览器窗口，就能把「加入签到 → 发弹幕 → 发题 → 答题 → 实时统计 → 导出六文件」跑完整。

## 一、启动（两种方式，任选）

**方式 1：双击**
双击 `启动课堂.cmd`，会自动起服务并打开教师端、学生端两个窗口。

**方式 2：命令行**

```powershell
cd 05-实施成果\live
node server.js
# 教师端 http://localhost:8787/?role=teacher
# 学生端 http://localhost:8787/?role=student
```

要求：Node ≥ 18（实测 v22.23.2），不需要 `npm install`，不需要联网。
端口被占用时：`$env:PORT=8899; node server.js`。

## 二、演示脚本（6 步，约 3 分钟）

摆两个窗口：左边教师端、右边学生端。

| 步 | 在哪个窗口做 | 动作 | 应当看到 |
|---|---|---|---|
| 1 | 学生端 | 填学号（8–12 位）+ 姓名，点「加入并签到」 | 该窗口「我的状态」变已签到；教师端「已加入/已到/签到率」立即跳变 |
| 2 | 学生端 | 发一条弹幕 | 教师端弹幕墙立刻出现，姓名显示为「王*」 |
| 3 | 教师端 | 填题干 + 4 个选项 + 正确答案，点「发布题目」 | 学生端「随堂练习」出现同一道题 |
| 4 | 学生端 | 点一个选项 | 教师端柱状图长一截；学生端显示「已提交 X，可改选」 |
| 5 | 学生端 | 再换一个选项提交 | 教师端人数不变、分布改变（同一人只算一次） |
| 6 | 教师端 | 点「生成并落盘」 | 输出目录、6 个文件与字节数、`counts`；文件可直接用 Excel 打开 |

故意做错的两件事，用来证明有校验：
- 学生端学号填 `1234` → 提示「学号需 8–12 位数字」，签不进去；
- 未加入就直接答题 → 提示「请先加入课堂」。

## 三、导出产物

落在 `05-实施成果/live/data/<课堂号>/`，与 D4 §4.1.3 的六文件规范一致：

```
roster.json      名单（seq 主键，学号只留后 4 位，不含姓名）
attendance.csv   考勤（seq,id_tail,status,note,updated_at）
danmaku.jsonl    弹幕（一行一条，保留被隐藏的）
questions.json   题目与选项
answers.csv      答卷（question_id,seq,choice,created_at）
meta.json        元信息（schemaVersion、counts、归档时间）
state.json       整堂课的快照（额外，便于复核）
materials.json   课堂资料清单（仅在当堂发过资料时生成）
chapter-opens.csv 教材打开明细（仅在当堂下发过教材时生成）
```

也可直接从浏览器取：`http://localhost:8787/data/<课堂号>/attendance.csv`。

## 四、接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/state?role=teacher\|student` | 当前全量状态；`teacher` 才带正确答案与学号 |
| GET | `/api/stream?role=…` | SSE，状态一变就推，前端无需轮询 |
| POST | `/api/join` | `{student_id,name,major}` 加入即签到 |
| POST | `/api/attendance` | `{student_id,status}` 请假/缺勤/迟到/早退 |
| POST | `/api/danmaku` | `{student_id,text}` ≤60 字 |
| POST | `/api/question` | `{stem,options[],answer}` 发布即成为当前题 |
| POST | `/api/answer` | `{student_id,question_id,choice}` 同人重复提交按最后一次 |
| POST | `/api/export` | 生成六文件并落盘（下发过教材多 `chapter-opens.csv`，发过资料多 `materials.json`） |
| POST | `/api/chapter` | 教师 `{chapter_id}` 下发一章（章节须在 `embed/config.json` 里） |
| POST | `/api/chapter/close` | 教师收起教材（已读记录保留） |
| POST | `/api/chapter/open` | 学生 `{student_id,chapter_id,ticket}` 上报「我打开了本章」，同人不重复计数 |
| GET | `/embed/<文件>` | 同源静态：章节页 `chapter-demo.html`、组件 `quiz.html`、`config.json` |
| POST | `/api/material` | 教师 `{name,url}` 下发链接（仅 http/https） |
| POST | `/api/material/upload?name=…` | 教师原始二进制上传资料，≤12 MB |
| POST | `/api/material/remove` | 教师 `{id}` 移除资料 |
| GET | `/materials/<文件>` | 学生下载/预览资料（同源只读，不需令牌） |
| POST | `/api/reset` | 清空本堂课 |

## 五、边界（写清楚，避免误解）

- **不是线上系统**：状态在内存，进程一停就清空（已导出的文件保留）；没有账号体系、没有多课堂隔离。
- **不连云端**：不碰 Supabase、不写任何线上生产数据，符合任务书"考试期禁写云端生产数据"。
- **只在本机/同一局域网**：服务绑 `0.0.0.0:8787`，同一 Wi-Fi/热点的手机、笔记本可通过 `/api/state` 下发的 `lan.ips` 拼出的局域网地址进入；**不直接面向公网**，校外/不同网络访问需内网穿透或云部署（见 `07-部署交付.md` §7.4.8）。
- **手机参与前提**：师生同网段 + 教师机防火墙放行 8787 入站；教师端「⓪ 学生入口」卡片给出地址与二维码。
- **正确答案的服务端过滤**：学生端拿不到 `answer` 与 `student_id`，教师端才拿；这是唯一一处"角色鉴权"，没有真实登录。

## 六、与主成果的关系

`live/` 是**可运行演示**，不替代 D1–D8 的结论：

- 名单校验规则复用 `src/roster.js` 的 `ID_RE`（8–12 位）；
- 导出复用 `src/archive.js` 的 `buildArchiveFiles()` 与 `precheckSize()`，产物与 D4 规范一致；
- 五类原始功能（名单/考勤/弹幕/练习/上传）在这里以"教师端—学生端"两栏重做了一遍，用来证明合并后的主逻辑能支撑真实交互，而不是只跑单测。
