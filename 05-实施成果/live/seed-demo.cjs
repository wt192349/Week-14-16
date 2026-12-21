/**
 * seed-demo.cjs —— 给现场演示一键灌一组「像真的」数据（零依赖）
 *
 * 做的事：口令登录 → 清空 → 导入 5 人名单 → 4 人签到（其中 1 人中途退出、1 人与别人共用电脑）
 *        → 制造 2 次冒名/换设备 → 发 1 题并作答 → 2 条弹幕 → 抽点名（抽到学生01 为止）→ 打印教师令牌
 *
 * 用法： node seed-demo.cjs            （默认 http://127.0.0.1:8787）
 *        PORT=8790 node seed-demo.cjs
 * 说明：只在本地内存里造数据，不写云端、不推仓库；演示完点「清空本堂课」即可。
 */
"use strict";

const fs = require("fs");
const path = require("path");

const BASE = "http://127.0.0.1:" + (process.env.PORT || 8787);
const ROOT = __dirname;

function code() {
  if (process.env.TEACHER_CODE) return process.env.TEACHER_CODE.trim();
  try { return fs.readFileSync(path.join(ROOT, "teacher-code.txt"), "utf8").trim(); }
  catch (e) { return ""; }
}

async function post(p, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + p, { method: "POST", headers: headers, body: JSON.stringify(body || {}) });
  return r.json().catch(() => ({}));
}

const ROSTER = [
  "学号,姓名,专业",
  "2303408050,学生01,档案学",
  "2303408051,学生02,档案学",
  "2303408052,学生03,信息资源管理",
  "2303408053,学生04,档案学",
  "2303408054,学生05,信息资源管理",
].join("\n");

(async function main() {
  const c = code();
  if (!c) { console.error("找不到教师口令：先启动 server.js 生成 teacher-code.txt，或设 TEACHER_CODE"); process.exit(1); }

  const login = await post("/api/teacher/login", { code: c });
  if (!login.ok) { console.error("口令登录失败：" + login.error); process.exit(1); }
  const TK = login.token;

  await post("/api/reset", {}, TK);
  const imp = await post("/api/roster", { text: ROSTER }, TK);
  console.log("名单：" + imp.total + " 人（跳过 " + imp.skipped + " 行）");

  const people = [
    ["2303408050", "学生01", "档案学", "dev-1"],
    ["2303408051", "学生02", "档案学", "dev-2"],
    ["2303408052", "学生03", "信息资源管理", "dev-3"],
    ["2303408053", "学生04", "档案学", "dev-1"],   // 与 学生01 共用一台电脑 → SHARED_DEVICE
  ];
  const tickets = {};
  for (const [sid, name, major, dev] of people) {
    const r = await post("/api/join", { student_id: sid, name: name, major: major, device_id: dev });
    tickets[sid] = r.ticket || "";
    console.log("签到 " + sid + " " + name + " → " + (r.ok ? "ok" : r.error));
  }

  // 冒名：姓名不符 + 换设备
  await post("/api/join", { student_id: "2303408050", name: "学生02", device_id: "dev-9" });
  await post("/api/join", { student_id: "2303408050", name: "学生01", device_id: "dev-9" });
  console.log("已制造 2 次冒名/换设备尝试（应被拒并留痕）");

  const q = await post("/api/question", {
    stem: "档案鉴定工作的核心是（　）。",
    options: ["判定档案价值、确定保管期限", "编制检索工具", "修复破损档案", "全文数字化扫描"],
    answer: "A",
  }, TK);
  const qid = q.question.id;
  await post("/api/answer", { student_id: "2303408050", question_id: qid, choice: "A", ticket: tickets["2303408050"] });
  await post("/api/answer", { student_id: "2303408051", question_id: qid, choice: "B", ticket: tickets["2303408051"] });
  await post("/api/answer", { student_id: "2303408053", question_id: qid, choice: "A", ticket: tickets["2303408053"] });
  console.log("发题 " + qid + "，3 人作答");

  await post("/api/danmaku", { student_id: "2303408050", text: "票据校验通过，弹幕正常上墙", ticket: tickets["2303408050"] });
  await post("/api/danmaku", { student_id: "2303408052", text: "换设备被拦了，老师帮我重置一下", ticket: tickets["2303408052"] });
  console.log("2 条弹幕上墙");

  await post("/api/leave", { student_id: "2303408052", reason: "pagehide" });
  console.log("学生03 主动离场 → 记「中途退出」");

  let rc = null;
  for (let i = 0; i < 12; i++) {
    rc = (await post("/api/draw", {}, TK)).rollcall;
    if (rc && rc.student_id === "2303408050") break;
  }
  console.log("点名：" + (rc ? rc.id + " → " + rc.name + "（" + rc.state + "）" : "失败"));

  const st = await fetch(BASE + "/api/state?role=teacher", { headers: { "X-CF-Teacher": TK } }).then((r) => r.json());
  console.log("counts：" + JSON.stringify(st.counts));
  console.log("风险事件：" + (st.risks || []).map((x) => x.type).join("、"));
  console.log("");
  console.log("教师令牌（可直接拼 URL 打开，供截图用）：");
  console.log("  " + BASE + "/?role=teacher&token=" + TK);
  console.log("学生端（学生01）：");
  console.log("  " + BASE + "/?role=student&sid=2303408050");
})();
