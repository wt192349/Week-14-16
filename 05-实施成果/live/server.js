/**
 * ClassFlow Live —— 本地可跑的课堂互动原型（零依赖 Node）
 *
 * 一个进程同时充当：状态中枢（内存）+ 实时推送（SSE）+ 导出落盘（六文件）。
 * 教师端与学生端各开一个浏览器窗口，指向同一个 localhost，即可完成
 * 「加入签到 → 发弹幕 → 发题 → 答题 → 实时统计 → 导出归档」的完整闭环。
 *
 * 定位与边界：
 *  - 演示用最小可用系统，不连 Supabase、不写任何云端生产数据、不落 PAT、不推 GitHub；
 *  - 数据只在内存与本机 data/ 目录，进程退出即清空（导出后的文件保留）；
 *  - 不依赖 npm 包，只用 Node 内置模块。
 *
 * 启动：node server.js            （或双击「启动课堂.cmd」）
 *  教师端 http://localhost:8787/?role=teacher
 *  学生端 http://localhost:8787/?role=student
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const PORT = Number(process.env.PORT || 8787);

let CFArchive = null;
try {
  CFArchive = require(path.join(ROOT, "..", "src", "archive.js"));
} catch (e) {
  console.warn("[warn] 未加载 src/archive.js，导出会退化为纯 JSON：" + e.message);
}

const d = new Date();
const ymd = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());

const state = {
  classroomId: "CF-" + ymd,
  roster: [],          // {student_id, name, major}
  attendance: {},      // student_id -> {status, note, updated_at}
  danmaku: [],         // {id, content, nickname, created_at, visible}
  questions: [],       // {id, stem, options[], answer, published, created_at}
  answers: [],         // {id, question_id, choice, created_at, display_name, student_id}
  activeQuestionId: null,
  seq: { danmaku: 0, question: 0, answer: 0 },
};

const sseClients = new Set();

function pad(n) { return n < 10 ? "0" + n : String(n); }
function nowISO() { return new Date().toISOString(); }
function idNum(n) { return String(n).padStart(4, "0"); }

/* ------------------------------ 领域动作 ------------------------------ */

const ID_RE = /^\d{8,12}$/;

function maskName(name) {
  const s = String(name || "");
  if (s.length <= 1) return s;
  if (s.length === 2) return s[0] + "*";
  return s[0] + "*".repeat(s.length - 2) + s.slice(-1);
}

function joinClass(body) {
  const sid = String(body.student_id || "").trim();
  const name = String(body.name || "").trim().slice(0, 20);
  const major = String(body.major || "").trim().slice(0, 20);
  if (!ID_RE.test(sid)) return { ok: false, error: "学号需 8–12 位数字" };
  if (!name) return { ok: false, error: "请填姓名" };
  const exists = state.roster.find((s) => s.student_id === sid);
  if (exists) {
    exists.name = name;
    if (major) exists.major = major;
  } else {
    state.roster.push({ student_id: sid, name: name, major: major || "未填写" });
  }
  if (!state.attendance[sid]) {
    state.attendance[sid] = { status: "正常", note: "", updated_at: nowISO() };
  }
  return { ok: true };
}

function setAttendance(body) {
  const sid = String(body.student_id || "").trim();
  const allowed = ["正常", "请假", "缺勤", "迟到", "早退"];
  const status = String(body.status || "");
  if (!state.attendance[sid]) return { ok: false, error: "该学号尚未加入课堂" };
  if (allowed.indexOf(status) < 0) return { ok: false, error: "状态不合法" };
  state.attendance[sid].status = status;
  state.attendance[sid].updated_at = nowISO();
  return { ok: true };
}

function sendDanmaku(body) {
  const sid = String(body.student_id || "").trim();
  const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!text) return { ok: false, error: "内容为空" };
  if (!state.roster.some((s) => s.student_id === sid)) return { ok: false, error: "请先加入课堂" };
  const person = state.roster.find((s) => s.student_id === sid);
  state.seq.danmaku += 1;
  state.danmaku.push({
    id: state.seq.danmaku,
    content: text,
    nickname: maskName(person.name),
    created_at: nowISO(),
    visible: true,
  });
  return { ok: true };
}

function publishQuestion(body) {
  const stem = String(body.stem || "").trim().slice(0, 120);
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options = rawOptions.map((o) => String(o || "").trim().slice(0, 40)).filter(Boolean);
  const answer = String(body.answer || "").trim().toUpperCase();
  if (!stem) return { ok: false, error: "题干不能为空" };
  if (options.length < 2) return { ok: false, error: "至少两个选项" };
  if (["A", "B", "C", "D"].slice(0, options.length).indexOf(answer) < 0) {
    return { ok: false, error: "正确答案需在选项范围内" };
  }
  state.seq.question += 1;
  const q = {
    id: "Q" + idNum(state.seq.question),
    stem: stem,
    options: options,
    answer: answer,
    published: true,
    created_at: nowISO(),
  };
  state.questions.push(q);
  state.activeQuestionId = q.id;
  return { ok: true, question: q };
}

function submitAnswer(body) {
  const sid = String(body.student_id || "").trim();
  const qid = String(body.question_id || "");
  const choice = String(body.choice || "").toUpperCase();
  const q = state.questions.find((x) => x.id === qid);
  if (!q) return { ok: false, error: "题目不存在" };
  if (["A", "B", "C", "D"].slice(0, q.options.length).indexOf(choice) < 0) {
    return { ok: false, error: "选项不合法" };
  }
  const person = state.roster.find((s) => s.student_id === sid);
  if (!person) return { ok: false, error: "请先加入课堂" };
  const prev = state.answers.find((a) => a.question_id === qid && a.student_id === sid);
  if (prev) {
    prev.choice = choice;
    prev.created_at = nowISO();
    return { ok: true, updated: true };
  }
  state.seq.answer += 1;
  state.answers.push({
    id: state.seq.answer,
    question_id: qid,
    choice: choice,
    created_at: nowISO(),
    display_name: maskName(person.name),
    student_id: sid,          // 只在服务端内存与导出中使用，下发学生端时剔除
  });
  return { ok: true };
}

/* ------------------------------ 导出 ------------------------------ */

function counts() {
  const joined = state.roster.length;
  const present = Object.keys(state.attendance).filter(
    (k) => state.attendance[k].status === "正常" || state.attendance[k].status === "迟到"
  ).length;
  const qid = state.activeQuestionId;
  const answered = qid
    ? new Set(state.answers.filter((a) => a.question_id === qid).map((a) => a.student_id)).size
    : 0;
  return { joined, present, late: 0, danmaku: state.danmaku.length, answered, questions: state.questions.length };
}

function exportArchive() {
  if (!CFArchive) return { ok: false, error: "src/archive.js 未加载，无法生成六文件" };
  const students = state.roster.map((s) => ({ student_id: s.student_id, name: s.name, major: s.major }));
  const attendance = state.roster.map((s) => {
    const a = state.attendance[s.student_id] || { status: "正常", note: "", updated_at: nowISO() };
    return { student_id: s.student_id, status: a.status, note: a.note, updated_at: a.updated_at };
  });
  const built = CFArchive.buildArchiveFiles({
    classroomId: state.classroomId,
    students: students,
    attendance: attendance,
    danmaku: state.danmaku.map((x) => ({
      id: x.id, content: x.content, nickname: x.nickname, visible: x.visible, created_at: x.created_at,
    })),
    questions: state.questions,
    answers: state.answers,
    drawSeed: null,
  });
  const pre = CFArchive.precheckSize(built.files);
  if (!pre.ok) return { ok: false, error: "体积预检未通过", detail: pre.oversize };

  const dir = path.join(DATA_DIR, state.classroomId);
  fs.mkdirSync(dir, { recursive: true });
  const written = [];
  Object.keys(built.files).forEach((p) => {
    const name = p.split("/").pop();
    fs.writeFileSync(path.join(dir, name), built.files[p], "utf8");
    written.push({
      file: name,
      bytes: Buffer.byteLength(built.files[p], "utf8"),
      url: "/data/" + state.classroomId + "/" + name,
    });
  });
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(publicState(true), null, 2), "utf8");
  return { ok: true, dir: dir, files: written, counts: built.counts, meta: built.meta };
}

/* ------------------------------ 前端可见状态 ------------------------------ */

function publicState(withAnswer) {
  return {
    classroomId: state.classroomId,
    roster: state.roster.map((s) => ({ student_id: s.student_id, name: s.name, major: s.major })),
    attendance: state.attendance,
    danmaku: state.danmaku.slice(-60),
    questions: state.questions.map((q) => ({
      id: q.id, stem: q.stem, options: q.options, published: q.published, created_at: q.created_at,
      answer: withAnswer ? q.answer : undefined,
    })),
    answers: state.answers.map((a) => ({
      id: a.id, question_id: a.question_id, choice: a.choice, created_at: a.created_at,
      display_name: a.display_name,
      student_id: withAnswer ? a.student_id : undefined,
    })),
    activeQuestionId: state.activeQuestionId,
    counts: counts(),
  };
}

/* ------------------------------ HTTP ------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".jsonl": "application/x-ndjson; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function send(res, code, body, type) {
  res.writeHead(code, { "Content-Type": type || "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}
function sendJSON(res, code, obj) { send(res, code, JSON.stringify(obj)); }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 1e6) { reject(new Error("请求体过大")); req.destroy(); }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error("JSON 解析失败")); }
    });
    req.on("error", reject);
  });
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) return send(res, 404, "not found", "text/plain; charset=utf-8");
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(buf);
  });
}

function broadcast() {
  for (const c of sseClients) {
    try { c.res.write("data: " + JSON.stringify(publicState(c.teacher)) + "\n\n"); }
    catch (e) { sseClients.delete(c); }
  }
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const p = decodeURIComponent(u.pathname);

  if (p === "/api/stream") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const isTeacher = u.searchParams.get("role") === "teacher";
    res.write("retry: 1500\n\n");
    res.write("data: " + JSON.stringify(publicState(isTeacher)) + "\n\n");
    const client = { res: res, teacher: isTeacher };
    sseClients.add(client);
    req.on("close", () => sseClients.delete(client));
    return;
  }

  if (p === "/api/state") {
    return sendJSON(res, 200, publicState(u.searchParams.get("role") === "teacher"));
  }

  if (p.indexOf("/api/") === 0 && req.method === "POST") {
    let body;
    try { body = await readBody(req); }
    catch (e) { return sendJSON(res, 400, { ok: false, error: e.message }); }
    let out;
    try {
      if (p === "/api/join") out = joinClass(body);
      else if (p === "/api/attendance") out = setAttendance(body);
      else if (p === "/api/danmaku") out = sendDanmaku(body);
      else if (p === "/api/question") out = publishQuestion(body);
      else if (p === "/api/answer") out = submitAnswer(body);
      else if (p === "/api/export") out = exportArchive();
      else if (p === "/api/reset") {
        state.roster = []; state.attendance = {}; state.danmaku = [];
        state.questions = []; state.answers = []; state.activeQuestionId = null;
        state.seq = { danmaku: 0, question: 0, answer: 0 };
        out = { ok: true };
      } else out = { ok: false, error: "未知接口" };
    } catch (e) {
      out = { ok: false, error: e.message };
    }
    if (out.ok !== false) broadcast();
    return sendJSON(res, out.ok === false ? 400 : 200, out);
  }

  if (p === "/data" || p.indexOf("/data/") === 0) {
    const rel = p.replace(/^\/data\/?/, "");
    const target = path.normalize(path.join(DATA_DIR, rel));
    if (target.indexOf(DATA_DIR) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
    return serveFile(res, target);
  }

  const file = p === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, p.replace(/^\/+/, ""));
  if (file.indexOf(ROOT) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
  serveFile(res, file);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("ClassFlow Live 已启动");
  console.log("  教师端  http://localhost:" + PORT + "/?role=teacher");
  console.log("  学生端  http://localhost:" + PORT + "/?role=student");
  console.log("  数据目录 " + DATA_DIR);
});
