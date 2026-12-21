/**
 * live v2 接口自测：防冒名 / 中途退出 / 点名应答 / 教师端保护 / 导出扩展列
 *
 * 用法：node test-v2.cjs            （自动在 8799 端口起一个临时服务，跑完即关）
 * 产物：控制台逐条 PASS/FAIL + 末行汇总；配合 evidence/live-v2-check.txt 入档。
 */
"use strict";

const path = require("path");
const { spawn } = require("child_process");
const fs = require("fs");

const PORT = 8799;
const BASE = "http://127.0.0.1:" + PORT;
const CODE = "test-code-2026";
const ROOT = __dirname;

let pass = 0, fail = 0;
const lines = [];
function ok(cond, name, extra) {
  if (cond) { pass++; lines.push("  PASS  " + name); }
  else { fail++; lines.push("  FAIL  " + name + (extra ? "  ← " + extra : "")); }
}
function info(s) { lines.push("  ·     " + s); }

async function post(p, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + p, { method: "POST", headers: headers, body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function get(p, token) {
  const headers = {};
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + p, { headers: headers });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

function waitReady(ms) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    (function tick() {
      fetch(BASE + "/api/state").then(() => resolve()).catch(() => {
        if (Date.now() - t0 > ms) return reject(new Error("服务未在 " + ms + "ms 内就绪"));
        setTimeout(tick, 200);
      });
    })();
  });
}

(async function main() {
  const srv = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(PORT), TEACHER_CODE: CODE }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  srv.stdout.on("data", (b) => { serverLog += b.toString(); });
  srv.stderr.on("data", (b) => { serverLog += b.toString(); });

  try {
    await waitReady(8000);
    info("临时服务已启动（PORT=" + PORT + "，口令来自环境变量，不读 teacher-code.txt）");

    /* ---------- 1. 教师端保护 ---------- */
    let r = await post("/api/question", { stem: "x", options: ["a", "b"], answer: "A" });
    ok(r.status === 403 && r.body.needAuth === true, "无口令发题被拒（403 needAuth）", JSON.stringify(r.body));
    r = await post("/api/teacher/login", { code: "wrong" });
    ok(r.body.ok === false, "错误口令登录失败");
    r = await post("/api/teacher/login", { code: CODE });
    ok(r.body.ok === true && !!r.body.token, "正确口令拿到令牌");
    const TK = r.body.token;

    const degraded = await get("/api/state?role=teacher");
    ok(degraded.body.roster === undefined && degraded.body.attendance === undefined,
      "不带令牌请求 role=teacher 被降级（拿不到名单与考勤）");

    r = await get("/api/state?role=teacher", TK);
    const authFails1 = r.body.counts.authFails;
    ok(authFails1 >= 2, "越权尝试被计数（authFails=" + authFails1 + "）");

    /* ---------- 2. 名单锁定与双匹配 ---------- */
    r = await post("/api/roster", {
      text: "学号,姓名,专业\n2303408050,张三,档案学\n2303408051,李四,信息资源管理\n2303408052,王五,档案学\n",
    }, TK);
    ok(r.body.ok === true && r.body.total === 3, "导入名单 3 人（表头自动跳过）", JSON.stringify(r.body));

    r = await post("/api/join", { student_id: "2303409999", name: "张三", device_id: "dev-A" });
    ok(r.body.ok === false, "名单外学号被拒");
    r = await post("/api/join", { student_id: "2303408050", name: "李四", device_id: "dev-A" });
    ok(r.body.ok === false && /不匹配/.test(r.body.error), "学号与姓名不符被拒（防冒名）", JSON.stringify(r.body));

    r = await post("/api/join", { student_id: "2303408050", name: "张三", device_id: "dev-A" });
    ok(r.body.ok === true && !!r.body.ticket, "双匹配通过并签发会话票据");
    let T1 = r.body.ticket;

    r = await post("/api/join", { student_id: "2303408050", name: "张三", device_id: "dev-B" });
    ok(r.body.ok === false && r.body.kind === "device_conflict", "同一学号换设备且无票据 → 拒绝", JSON.stringify(r.body));

    r = await post("/api/join", { student_id: "2303408050", name: "张三", device_id: "dev-A", ticket: T1 });
    ok(r.body.ok === true, "原设备带票重复加入 → 允许（刷新页面不丢签到）");

    /* ---------- 2b. 教师重置后新设备必须能进来（回归） ---------- */
    r = await post("/api/unlock", { student_id: "2303408050" }, TK);
    ok(r.body.ok === true, "教师重置该学号的设备绑定");
    r = await post("/api/join", { student_id: "2303408050", name: "张三", device_id: "dev-C" });
    ok(r.body.ok === true && !!r.body.ticket, "重置后新设备可加入并拿到新票据", JSON.stringify(r.body));
    const T1b = r.body.ticket;
    r = await post("/api/join", { student_id: "2303408050", name: "张三", device_id: "dev-A", ticket: T1 });
    ok(r.body.ok === false && r.body.kind === "device_conflict", "旧设备的旧票据在重置后失效");
    r = await post("/api/hb", { student_id: "2303408050", device_id: "dev-C", ticket: T1b });
    ok(r.body.ok === true, "新票据可用于心跳（重置后链路打通）");
    T1 = T1b;

    /* ---------- 3. 同设备多学号留痕 ---------- */
    const r2 = await post("/api/join", { student_id: "2303408051", name: "李四", device_id: "dev-C" });
    ok(r2.body.ok === true, "同设备第二个学号允许加入（机房共用电脑）");
    r = await get("/api/state?role=teacher", TK);
    ok((r.body.risks || []).some((x) => x.type === "SHARED_DEVICE"), "同设备多学号写入风险日志");

    /* ---------- 4. 答题需票据 ---------- */
    r = await post("/api/question", { stem: "档案鉴定的核心是？", options: ["定价值定期限", "编检索工具", "修破损档案"], answer: "A" }, TK);
    ok(r.body.ok === true, "教师发题成功");
    const qid = r.body.question.id;

    r = await post("/api/answer", { student_id: "2303408050", question_id: qid, choice: "B", ticket: "bogus" });
    ok(r.body.ok === false && /票据/.test(r.body.error), "伪造票据答题被拒");
    r = await post("/api/answer", { student_id: "2303408052", question_id: qid, choice: "B", ticket: "x" });
    ok(r.body.ok === false && /先加入/.test(r.body.error), "未加入者答题被拒");

    r = await post("/api/answer", { student_id: "2303408050", question_id: qid, choice: "A", ticket: T1 });
    ok(r.body.ok === true, "本人带票答题成功");
    r = await post("/api/answer", { student_id: "2303408050", question_id: qid, choice: "B", ticket: T1 });
    ok(r.body.ok === true && r.body.updated === true, "同人改选覆盖（人数不重复计）");

    r = await post("/api/danmaku", { student_id: "2303408050", text: "票据校验演示", ticket: T1 });
    ok(r.body.ok === true, "带票发弹幕成功");

    /* ---------- 5. 学生视图不可见他人数据 ---------- */
    const sv = await get("/api/state?role=student&sid=2303408050");
    ok(sv.body.roster === undefined, "学生视图不返回完整名单（拿不到别人学号）");
    ok(sv.body.rosterSize === 2 && !!sv.body.me, "学生视图只给自己的状态与总人数");
    ok(sv.body.questions[0] && sv.body.questions[0].answer === undefined, "学生视图不含正确答案");
    ok(sv.body.answers === undefined, "学生视图不含全班答卷");
    ok(sv.body.myAnswer && sv.body.myAnswer.choice === "B", "学生视图回显自己的选择");

    /* ---------- 6. 心跳 / 中途退出 / 重进 ---------- */
    r = await post("/api/hb", { student_id: "2303408050", ticket: T1 });
    ok(r.body.ok === true && r.body.status === "正常", "心跳正常");

    r = await post("/api/leave", { student_id: "2303408050", reason: "pagehide" });
    ok(r.body.ok === true, "主动离场（sendBeacon）上报成功");
    r = await get("/api/state?role=teacher", TK);
    const att1 = r.body.attendance["2303408050"];
    ok(att1.status === "中途退出" && !!att1.left_at && att1.left_reason === "pagehide", "考勤记为「中途退出」并留时间与原因", JSON.stringify(att1));
    ok(att1.dwell_ms > 0, "累计在场时长已结算（" + Math.round((att1.dwell_ms || 0) / 1000) + "s）");

    r = await post("/api/hb", { student_id: "2303408050", ticket: T1 });
    ok(r.body.ok === true && r.body.status === "正常" && r.body.rejoin_count === 1, "重新心跳 → 恢复在场并记重进 1 次");

    /* ---------- 7. 点名应答 ---------- */
    r = await post("/api/draw", {}, TK);
    ok(r.body.ok === true && !!r.body.rollcall, "教师抽人成功");
    const target = r.body.rollcall.student_id;
    const other = target === "2303408050" ? "2303408051" : "2303408050";
    const otherTicket = target === "2303408050" ? r2.body.ticket : T1;

    r = await post("/api/rollcall/ack", { student_id: other, ticket: otherTicket });
    ok(r.body.ok === false && /不是你/.test(r.body.error), "非被点名学生应答被拒");

    const targetTicket = target === "2303408050" ? T1 : r2.body.ticket;
    r = await post("/api/rollcall/ack", { student_id: target, ticket: "bogus" });
    ok(r.body.ok === false && /票据/.test(r.body.error), "被点名学生用伪造票据应答被拒（防代答）");
    r = await post("/api/rollcall/ack", { student_id: target, ticket: targetTicket });
    ok(r.body.ok === true && r.body.rollcall.state === "已应答", "本人带票应答成功");

    r = await post("/api/rollcall/close", {}, TK);
    ok(r.body.ok === true, "教师可手动结束点名");
    r = await get("/api/state?role=teacher", TK);
    ok((r.body.rollcalls || []).length >= 1, "点名历史可追溯");

    /* ---------- 8. 导出 ---------- */
    r = await get("/data/" + (await get("/api/state", TK)).body.classroomId + "/attendance.csv");
    ok(r.status === 403, "无口令下载导出文件被拒");

    r = await post("/api/export", {}, TK);
    ok(r.body.ok === true, "带令牌导出成功");
    const files = (r.body.files || []).map((f) => f.file);
    ok(files.indexOf("audit.json") >= 0, "额外落盘 audit.json（风险 + 点名明细）");
    const dir = r.body.dir;
    const att = fs.readFileSync(path.join(dir, "attendance.csv"), "utf8").split("\n");
    ok(att[0].indexOf("dwell_seconds") >= 0 && att[0].indexOf("left_reason") >= 0, "attendance.csv 扩展列已生效： " + att[0]);
    ok(att[0].indexOf("rollcall_hit") >= 0 && att[0].indexOf("rollcall_miss") >= 0, "attendance.csv 含点名命中/未应答列");
    const roster = JSON.parse(fs.readFileSync(path.join(dir, "roster.json"), "utf8"));
    ok(roster.length === 2 && !JSON.stringify(roster).includes("2303408050"), "roster.json 仍伪名化（只留学号后 4 位）");
    const audit = JSON.parse(fs.readFileSync(path.join(dir, "audit.json"), "utf8"));
    ok((audit.risks || []).some((x) => x.type === "TICKET_MISMATCH") && (audit.risks || []).some((x) => x.type === "AUTH_FAIL"),
      "audit.json 记录了票据不符与越权访问");

    /* ---------- 9. 清空 ---------- */
    r = await post("/api/reset", {}, TK);
    ok(r.body.ok === true, "清空本堂课");
    r = await get("/api/state", TK);
    ok(r.body.counts.joined === 0 && r.body.counts.authFails === 0, "清空后计数归零");
  } catch (e) {
    fail++;
    lines.push("  FAIL  测试脚本异常：" + e.message);
    if (serverLog) lines.push("  ·     服务日志尾部：" + serverLog.split("\n").slice(-6).join(" | "));
  } finally {
    srv.kill();
  }

  const head = [
    "ClassFlow Live v2 接口自测",
    "时间：" + new Date().toISOString(),
    "端口：" + PORT + "（临时进程，跑完即关）",
    "",
  ].join("\n");
  const tail = ["", "通过 " + pass + " 项 / 失败 " + fail + " 项"].join("\n");
  const out = head + lines.join("\n") + tail;
  console.log(out);
  process.exit(fail ? 1 : 0);
})();
