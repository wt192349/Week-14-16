/**
 * ClassFlow Live v2 —— 本地可跑的课堂互动原型（零依赖 Node）
 *
 * 一个进程同时充当：状态中枢（内存）+ 实时推送（SSE）+ 导出落盘。
 * 在 v1「加入签到 → 弹幕 → 发题 → 答题 → 实时统计 → 导出」闭环之上，补齐四类课堂真实问题：
 *
 *  1) 防冒名：教师先导入名单（学号+姓名），学生加入必须「学号 + 姓名」与名单完全一致；
 *     首次加入签发会话票据（ticket），换设备/换人拿不到票据就被拒；
 *     同一浏览器指纹（device_id）出现多个学号 → 风险面板告警并计入导出。
 *  2) 中途退出：学生端每 10s 心跳，页面关闭用 sendBeacon 主动上报；
 *     30s 无心跳由服务端判为「中途退出（超时）」，记录 left_at / 在场时长 / 重进次数。
 *  3) 随机点名：教师抽人后学生端出现「你被点到」，须在 30s 内用**本机票据**应答；
 *     超时记「未应答」，他人代答因票据不符被拒——这是「只签到不参与」的堵口。
 *  4) 教师端保护：教师口令访问，未登录的 role=teacher 请求一律降级为学生视图并记一次越权尝试。
 *
 * 边界（如实登记）：
 *  - 演示原型：数据仅在内存 + 本机 data/；不连 Supabase、不写云端生产数据、不落 PAT、不推 GitHub；
 *  - 监听 0.0.0.0:8787，同网段学生可经启动时打印的局域网地址访问，出局域网需另做穿透或云部署；票据与指纹只能证明「同一浏览器」，不能代替实名认证；
 *  - 口令与票据均为本机演示级，生产应由服务端会话 + 学校统一身份替代。
 *
 * 启动：node server.js      初始教师口令 123456（可用 teacher-code.txt 或环境变量 TEACHER_CODE 覆盖）
 *  教师端 http://localhost:8787/?role=teacher
 *  学生端 http://localhost:8787/?role=student
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");
const os = require("os");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const MAT_DIR = path.join(DATA_DIR, "materials");   // 教师上传的课堂资料，已被 .gitignore 排除
const MAT_MAX = 12 * 1024 * 1024;                   // 单个文件上限 12 MB
const EMBED_DIR = path.join(ROOT, "..", "embed");
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.CF_HOST || "0.0.0.0";   // 绑全网卡：学生用手机扫同一个局域网地址即可打开
const CODE_FILE = path.join(ROOT, "teacher-code.txt");

const ID_RE = /^\d{8,12}$/;
const HEARTBEAT_MS = 10000;      // 学生端心跳间隔
const STALE_MS = 30000;          // 超过这么久没心跳 → 判为中途退出
const ROLLCALL_MS = 30000;       // 点名应答时限

let CFArchive = null;
try {
  CFArchive = require(path.join(ROOT, "..", "src", "archive.js"));
} catch (e) {
  console.warn("[warn] 未加载 src/archive.js，导出会退化为纯 JSON：" + e.message);
}

/* ------------------------------ 数字教材（读 embed/config.json） ------------------------------ */

/**
 * 教材只描述「哪一章挂哪道题」，正文不复制进本仓库。
 * 章节列表完全由 ../embed/config.json 决定：换章节只改那个文件，不动这里的代码。
 */
let TEXTBOOK = { title: "数字教材", chapters: [] };
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(EMBED_DIR, "config.json"), "utf8"));
  TEXTBOOK = {
    title: (cfg.textbook && cfg.textbook.title) || "数字教材",
    chapters: (cfg.chapters || []).map((c) => ({ id: c.id, title: c.title, quiz: c.quiz ? c.quiz.id : "" })),
  };
} catch (e) {
  console.warn("[warn] 未读到 embed/config.json，教材下发不可用：" + e.message);
}

/* ------------------------------ 教师口令 ------------------------------ */

const FALLBACK_TEACHER_CODE = "123456";   // 初始演示密码；环境变量 / teacher-code.txt 可覆盖

function loadTeacherCode() {
  if (process.env.TEACHER_CODE) return String(process.env.TEACHER_CODE).trim();
  try {
    const s = fs.readFileSync(CODE_FILE, "utf8").trim();
    if (s) return s;
  } catch (e) { /* 首次运行没有文件 */ }
  try { fs.writeFileSync(CODE_FILE, FALLBACK_TEACHER_CODE + "\n", "utf8"); } catch (e) { /* 只读目录也不致命 */ }
  return FALLBACK_TEACHER_CODE;
}

const TEACHER_CODE = loadTeacherCode();
const teacherTokens = new Set();   // 登录成功后签发的令牌，进程重启即失效

/* ------------------------------ 状态 ------------------------------ */

const d0 = new Date();
const ymd = d0.getFullYear() + pad(d0.getMonth() + 1) + pad(d0.getDate());

const state = {
  classroomId: "CF-" + ymd,
  rosterLock: null,     // null=未导入名单（自由加入）；否则 Map: sid -> {name, major}
  roster: [],           // {student_id, name, major, device_id, ticket, joined_at, seq}
  attendance: {},       // sid -> {status, note, first_join_at, last_seen_at, left_at, left_reason, dwell_ms, seg_start, rejoin_count, device_ids, ticket_conflicts}
  danmaku: [],
  questions: [],
  answers: [],
  activeQuestionId: null,
  rollcall: null,       // {id, student_id, issued_at, deadline, ack_at, state}
  rollcalls: [],        // 历史 {id, student_id, state, issued_at, ack_at, ms}
  chapter: null,        // 已下发教材 {id, title, at, opens:[{student_id, at}]}
  materials: [],        // 课堂资料 {id, name, kind:"file"|"link", url, size, at}
  materialSeq: 0,
  risks: [],            // {at, type, sid_tail, detail}
  authFails: 0,
  seq: { danmaku: 0, question: 0, answer: 0, rollcall: 0 },
};

const sseClients = new Set();

function pad(n) { return n < 10 ? "0" + n : String(n); }
function nowISO() { return new Date().toISOString(); }
function idNum(n) { return String(n).padStart(4, "0"); }
function randHex(n) { return crypto.randomBytes(n).toString("hex"); }
function tail(sid) { const s = String(sid || ""); return s.length <= 4 ? s : s.slice(-4); }

function maskName(name) {
  const s = String(name || "");
  if (s.length <= 1) return s;
  if (s.length === 2) return s[0] + "*";
  return s[0] + "*".repeat(s.length - 2) + s.slice(-1);
}

function risk(type, sid, detail) {
  state.risks.push({ at: nowISO(), type: type, sid_tail: sid ? tail(sid) : "", detail: detail || "" });
  if (state.risks.length > 200) state.risks.shift();
}

/* ------------------------------ 名单 ------------------------------ */

/**
 * 解析教师粘贴/上传的名单文本，得到 {sid: {name, major}}。
 * 容忍：逗号 / 制表符 / 分号 / 顿号 / 多空格分隔；表头行自然被跳过（没有 8–12 位数字学号）。
 */
function parseRosterText(text) {
  const map = new Map();
  const skipped = [];
  const lines = String(text || "").split(/\r?\n/);
  lines.forEach((line, i) => {
    const raw = line.trim();
    if (!raw) return;
    const cells = raw.split(/[,\t;，、|]+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
    // 学号后面紧跟的两列依次是姓名、专业（列序见 D7 §7.4.4：学号,姓名,专业）
    const idx = cells.findIndex((c) => ID_RE.test(c));
    if (idx < 0) { if (i < 200 && /[\u4e00-\u9fa5A-Za-z]/.test(raw)) skipped.push(i + 1); return; }
    const sid = cells[idx];
    const rest = cells.slice(idx + 1);
    const name = String(rest[0] || "").trim().slice(0, 20);
    if (!name || ID_RE.test(name)) { skipped.push(i + 1); return; }
    const major = String(rest[1] || "").trim().slice(0, 20) || "未填写";
    if (map.has(sid)) return;
    map.set(sid, { name: name, major: major });
  });
  return { map: map, skipped: skipped };
}

function importRoster(body) {
  const text = String(body.text || "");
  if (!text.trim()) return { ok: false, error: "名单内容为空" };
  const parsed = parseRosterText(text);
  if (!parsed.map.size) return { ok: false, error: "没解析出任何「学号+姓名」，请检查列顺序（建议：学号,姓名,专业）" };
  state.rosterLock = parsed.map;
  risk("ROSTER_IMPORTED", "", "锁定 " + parsed.map.size + " 人");
  return {
    ok: true,
    total: parsed.map.size,
    skipped: parsed.skipped.length,
    skippedLines: parsed.skipped.slice(0, 10),
    preview: Array.from(parsed.map.entries()).slice(0, 5).map(([sid, v]) => ({ id_tail: tail(sid), name: v.name, major: v.major })),
  };
}

/* ------------------------------ 领域动作 ------------------------------ */

function ensureAttendance(sid) {
  if (!state.attendance[sid]) {
    const t = nowISO();
    state.attendance[sid] = {
      status: "正常", note: "", first_join_at: t, last_seen_at: t,
      left_at: null, left_reason: "", dwell_ms: 0, seg_start: Date.now(),
      rejoin_count: 0, device_ids: [], ticket_conflicts: 0, updated_at: t,
    };
  }
  return state.attendance[sid];
}

/** 校验票据：本人浏览器才持有；不一致记风险并拒绝 */
function checkTicket(sid, ticket, action) {
  const person = state.roster.find((s) => s.student_id === sid);
  if (!person) return { ok: false, error: "请先加入课堂" };
  if (!person.ticket) return { ok: true, person: person };
  if (!ticket) {
    risk("NO_TICKET", sid, action + " 未带票据");
    return { ok: false, error: "缺少本机会话票据，请在这台设备上重新加入课堂" };
  }
  if (String(ticket) !== person.ticket) {
    const a = state.attendance[sid];
    if (a) a.ticket_conflicts += 1;
    risk("TICKET_MISMATCH", sid, action + " 票据不符（疑似他人代操作）");
    return { ok: false, error: "会话票据不符：该学号已在另一台设备登录，或有人冒用" };
  }
  return { ok: true, person: person };
}

function joinClass(body) {
  const sid = String(body.student_id || "").trim();
  const name = String(body.name || "").trim().slice(0, 20);
  const major = String(body.major || "").trim().slice(0, 20);
  const deviceId = String(body.device_id || "").trim().slice(0, 40);
  const ticket = String(body.ticket || "").trim();

  if (!ID_RE.test(sid)) return { ok: false, error: "学号需 8–12 位数字" };
  if (!name) return { ok: false, error: "请填姓名" };
  if (!deviceId) return { ok: false, error: "缺少设备标识，请刷新页面重试" };

  // 1) 名单锁定：学号 + 姓名必须双匹配
  if (state.rosterLock) {
    const rec = state.rosterLock.get(sid);
    if (!rec) {
      risk("NOT_IN_ROSTER", sid, "名单中无此学号");
      return { ok: false, error: "名单中没有这个学号，请核对后重试" };
    }
    if (rec.name !== name) {
      risk("NAME_MISMATCH", sid, "姓名与名单不一致：" + name);
      return { ok: false, error: "学号与姓名不匹配（防冒名校验未通过）" };
    }
    if (major && rec.major && rec.major !== "未填写" && major !== rec.major) {
      risk("MAJOR_MISMATCH", sid, "专业与名单不一致：" + major);
      // 专业只提示不拦截
    }
  } else {
    risk("NO_ROSTER", sid, "未导入名单，自由加入模式");
  }

  // 2) 一人一票：同一学号换设备必须由教师重置
  const exists = state.roster.find((s) => s.student_id === sid);
  if (exists) {
    if (exists.ticket && !ticket) {
      risk("DEVICE_CONFLICT", sid, "同一学号在新设备尝试签到");
      return {
        ok: false, kind: "device_conflict",
        error: "该学号已在一台设备签到。换设备请让教师在「风险与重置」里重置该学号后再加入。",
      };
    }
    if (exists.ticket && ticket && ticket !== exists.ticket) {
      risk("DEVICE_CONFLICT", sid, "票据不符，疑似冒名");
      return { ok: false, kind: "device_conflict", error: "该学号已在另一台设备签到（票据不符）" };
    }
    exists.name = name;
    if (major) exists.major = major;
    exists.device_id = exists.device_id || deviceId;
    // 教师重置后票据被清空：这一次加入就是"新设备首次加入"，必须重新签发票据，
    // 否则新设备永远拿不到票、也永远进不来（重置等于无效）。
    if (!exists.ticket) exists.ticket = randHex(8);
  } else {
    state.roster.push({
      student_id: sid, name: name, major: major || "未填写",
      device_id: deviceId, ticket: randHex(8), joined_at: nowISO(),
      seq: state.roster.length + 1,
    });
  }

  const rec = state.roster.find((s) => s.student_id === sid);
  const a = ensureAttendance(sid);
  if (a.device_ids.indexOf(deviceId) < 0) a.device_ids.push(deviceId);
  a.status = a.status === "请假" ? "请假" : "正常";
  a.last_seen_at = nowISO();
  a.left_at = null;
  a.left_reason = "";
  if (a.seg_start == null) a.seg_start = Date.now();
  a.updated_at = nowISO();

  // 3) 同一设备多个学号 → 告警（机房共用电脑可继续，但要留痕）
  const sameDevice = state.roster.filter((s) => s.device_id === deviceId && s.student_id !== sid);
  if (sameDevice.length) {
    risk("SHARED_DEVICE", sid, "同设备另有学号：" + sameDevice.map((s) => tail(s.student_id)).join("/"));
  }

  return { ok: true, ticket: rec.ticket, student_id: sid, rosterLocked: !!state.rosterLock, joined: state.roster.length };
}

function heartbeat(body) {
  const sid = String(body.student_id || "").trim();
  const chk = checkTicket(sid, body.ticket, "心跳");
  if (!chk.ok) return chk;
  const a = ensureAttendance(sid);
  const wasLeft = a.status === "中途退出";
  if (wasLeft) { a.rejoin_count += 1; a.status = "正常"; risk("REJOIN", sid, "中途退出后重新进入"); }
  a.last_seen_at = nowISO();
  a.left_at = null; a.left_reason = ""; a.updated_at = nowISO();
  if (a.seg_start == null) a.seg_start = Date.now();
  return { ok: true, status: a.status, dwell_ms: dwellOf(a), rejoin_count: a.rejoin_count };
}

function dwellOf(a) {
  const base = a.dwell_ms || 0;
  return base + (a.seg_start ? Date.now() - a.seg_start : 0);
}

function markLeft(sid, reason) {
  const a = state.attendance[sid];
  if (!a) return;
  if (a.status === "请假") return;
  a.dwell_ms = dwellOf(a);
  a.seg_start = null;
  a.status = "中途退出";
  a.left_at = nowISO();
  a.left_reason = reason;
  a.updated_at = nowISO();
}

function leave(body) {
  const sid = String(body.student_id || "").trim();
  if (!state.attendance[sid]) return { ok: false, error: "该学号尚未加入课堂" };
  markLeft(sid, String(body.reason || "pagehide"));
  return { ok: true };
}

function setAttendance(body) {
  const sid = String(body.student_id || "").trim();
  const allowed = ["正常", "请假", "缺勤", "迟到", "早退", "中途退出"];
  const status = String(body.status || "");
  if (!state.attendance[sid]) return { ok: false, error: "该学号尚未加入课堂" };
  if (allowed.indexOf(status) < 0) return { ok: false, error: "状态不合法" };
  const a = state.attendance[sid];
  if (status === "中途退出") markLeft(sid, "teacher");
  else {
    a.status = status;
    if (status === "正常" || status === "迟到") { a.updated_at = nowISO(); if (a.seg_start == null) a.seg_start = Date.now(); }
    a.updated_at = nowISO();
  }
  return { ok: true };
}

function sendDanmaku(body) {
  const sid = String(body.student_id || "").trim();
  const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!text) return { ok: false, error: "内容为空" };
  const chk = checkTicket(sid, body.ticket, "弹幕");
  if (!chk.ok) return chk;
  state.seq.danmaku += 1;
  state.danmaku.push({
    id: state.seq.danmaku, content: text, nickname: maskName(chk.person.name),
    student_id: sid, created_at: nowISO(), visible: true,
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
    id: "Q" + idNum(state.seq.question), stem: stem, options: options,
    answer: answer, published: true, created_at: nowISO(), status: "live",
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
  const chk = checkTicket(sid, body.ticket, "答题");
  if (!chk.ok) return chk;
  const prev = state.answers.find((a) => a.question_id === qid && a.student_id === sid);
  if (prev) {
    prev.choice = choice;
    prev.created_at = nowISO();
    prev.updated = true;
    return { ok: true, updated: true };
  }
  state.seq.answer += 1;
  state.answers.push({
    id: state.seq.answer, question_id: qid, choice: choice, created_at: nowISO(),
    display_name: maskName(chk.person.name), student_id: sid, device_id: chk.person.device_id,
  });
  return { ok: true };
}

/* ------------------------------ 随机点名 ------------------------------ */

function drawRollcall(body) {
  const pool = state.roster.filter((s) => {
    const a = state.attendance[s.student_id];
    return !a || a.status !== "请假";
  });
  if (!pool.length) return { ok: false, error: "没有可点名的学生（先让学生加入课堂）" };
  // 本轮已点过的人先排除，全点过一轮后再放开
  const drawn = new Set(state.rollcalls.map((r) => r.student_id));
  const fresh = pool.filter((s) => !drawn.has(s.student_id));
  const candidates = fresh.length ? fresh : pool;
  const pick = candidates[crypto.randomInt(0, candidates.length)];
  state.seq.rollcall += 1;
  state.rollcall = {
    id: "R" + idNum(state.seq.rollcall),
    student_id: pick.student_id,
    name: pick.name,
    issued_at: nowISO(),
    deadline: Date.now() + ROLLCALL_MS,
    ack_at: null,
    state: "待应答",
  };
  state.rollcalls.push({ ...state.rollcall });
  return { ok: true, rollcall: state.rollcall };
}

function ackRollcall(body) {
  const sid = String(body.student_id || "").trim();
  const rc = state.rollcall;
  if (!rc) return { ok: false, error: "当前没有进行中的点名" };
  if (rc.student_id !== sid) {
    risk("ACK_WRONG_PERSON", sid, "非被点名学生尝试应答 " + rc.id);
    return { ok: false, error: "这次点的不是你" };
  }
  if (rc.ack_at) return { ok: true, duplicate: true, rollcall: rc };
  if (Date.now() > rc.deadline) {
    rc.state = "超时";
    return { ok: false, error: "应答已超时" };
  }
  const chk = checkTicket(sid, body.ticket, "点名应答");
  if (!chk.ok) return chk;
  rc.ack_at = nowISO();
  rc.state = "已应答";
  const rec = state.rollcalls.find((r) => r.id === rc.id);
  if (rec) { rec.ack_at = rc.ack_at; rec.state = "已应答"; }
  return { ok: true, rollcall: rc };
}

/* ------------------------------ 教材下发 ------------------------------ */

/** 教师下发一章：章节必须存在于 embed/config.json */
function dispatchChapter(body) {
  const id = String(body.chapter_id || body.id || "").trim();
  if (!TEXTBOOK.chapters.length) return { ok: false, error: "未读到 embed/config.json，无法下发教材" };
  const ch = TEXTBOOK.chapters.find((c) => c.id === id);
  if (!ch) {
    return { ok: false, error: "没有这一章：" + id + "（可用：" + TEXTBOOK.chapters.map((c) => c.id).join(" / ") + "）" };
  }
  state.chapter = { id: ch.id, title: ch.title, at: nowISO(), opens: [] };
  risk("CHAPTER_PUSH", "", "下发教材 " + ch.id + " " + ch.title);
  return { ok: true, chapter: { id: ch.id, title: ch.title, at: state.chapter.at } };
}

function closeChapter() {
  if (!state.chapter) return { ok: true, none: true };
  risk("CHAPTER_CLOSE", "", "收起教材 " + state.chapter.id);
  state.chapter = null;
  return { ok: true };
}

/**
 * 学生上报「我打开了这一章」。同样要本机票据：
 * 没有票据的请求记风险，防止有人挂着别人的学号替全班刷「打开」。
 */
function openChapter(body) {
  if (!state.chapter) return { ok: false, error: "老师还没下发教材" };
  const sid = String(body.student_id || "").trim();
  const ck = checkTicket(sid, body.ticket, "chapter_open");
  if (!ck.ok) return ck;
  const id = String(body.chapter_id || state.chapter.id).trim();
  if (id !== state.chapter.id) return { ok: false, error: "这一章已不是当前下发的章节，请刷新" };
  if (!state.chapter.opens.some((o) => o.student_id === sid)) {
    state.chapter.opens.push({ student_id: sid, at: nowISO() });
    risk("CHAPTER_OPEN", sid, "打开教材 " + id);
  }
  return { ok: true, opened: state.chapter.opens.length, total: state.roster.length };
}

/* ------------------------------ 课堂资料（上传文件 / 外部链接） ------------------------------ */

/** 文件名只留安全字符：去掉路径分隔符与控制字符，中文保留 */
function safeFileName(s) {
  const base = String(s || "").split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  return cleaned.slice(0, 120) || ("资料-" + Date.now());
}

function nextMaterialId() {
  state.materialSeq += 1;
  return "M" + idNum(state.materialSeq);
}

/** 下发一个外部链接（PPT 网盘、真实教材站、视频等都可以） */
function addMaterialLink(body) {
  const name = String(body.name || "").trim().slice(0, 120);
  const url = String(body.url || "").trim();
  if (!name) return { ok: false, error: "请填资料名称" };
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: "链接需以 http:// 或 https:// 开头" };
  const item = { id: nextMaterialId(), name: name, kind: "link", url: url, size: 0, at: nowISO() };
  state.materials.push(item);
  risk("MATERIAL_ADD", "", "下发链接 " + name);
  return { ok: true, material: item };
}

function addMaterialFile(buf, rawName) {
  if (!buf || !buf.length) return { ok: false, error: "文件是空的" };
  if (buf.length > MAT_MAX) return { ok: false, error: "文件超过 12 MB，请改用链接下发" };
  const name = safeFileName(rawName);
  const id = nextMaterialId();
  fs.mkdirSync(MAT_DIR, { recursive: true });
  const stored = id + "-" + name;
  fs.writeFileSync(path.join(MAT_DIR, stored), buf);
  const item = { id: id, name: name, kind: "file", url: "/materials/" + encodeURIComponent(stored), size: buf.length, at: nowISO() };
  state.materials.push(item);
  risk("MATERIAL_ADD", "", "上传文件 " + name + "（" + buf.length + " B）");
  return { ok: true, material: item };
}

function removeMaterial(body) {
  const id = String(body.id || "").trim();
  const i = state.materials.findIndex((m) => m.id === id);
  if (i < 0) return { ok: false, error: "没有这份资料" };
  const item = state.materials.splice(i, 1)[0];
  if (item.kind === "file") {
    const stored = decodeURIComponent(String(item.url).replace(/^\/materials\//, ""));
    try { fs.unlinkSync(path.join(MAT_DIR, safeFileName(stored))); } catch (e) { /* 删不掉不影响列表 */ }
  }
  risk("MATERIAL_REMOVE", "", "移除资料 " + item.name);
  return { ok: true, id: id };
}

function sweep() {
  const now = Date.now();
  Object.keys(state.attendance).forEach((sid) => {
    const a = state.attendance[sid];
    if (a.status === "请假" || a.status === "缺勤" || a.status === "早退") return;
    const last = a.last_seen_at ? Date.parse(a.last_seen_at) : 0;
    if (a.status !== "中途退出" && last && now - last > STALE_MS) {
      markLeft(sid, "timeout");
      risk("LEFT_TIMEOUT", sid, "超过 " + Math.round(STALE_MS / 1000) + "s 无心跳");
    }
  });
  const rc = state.rollcall;
  if (rc && !rc.ack_at && now > rc.deadline && rc.state === "待应答") {
    rc.state = "超时";
    const rec = state.rollcalls.find((r) => r.id === rc.id);
    if (rec) rec.state = "超时";
    risk("ROLLCALL_MISS", rc.student_id, rc.id + " 未在时限内应答");
    broadcast();
  }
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
  return {
    joined, present, late: 0, danmaku: state.danmaku.length, answered,
    questions: state.questions.length,
    left: Object.keys(state.attendance).filter((k) => state.attendance[k].status === "中途退出").length,
    risks: state.risks.length,
    authFails: state.authFails,
    rollcall: state.rollcall ? state.rollcall.state : "",
  };
}

function exportArchive() {
  if (!CFArchive) return { ok: false, error: "src/archive.js 未加载，无法生成六文件" };
  const students = state.roster.map((s) => ({ student_id: s.student_id, name: s.name, major: s.major }));
  const attendance = state.roster.map((s) => {
    const a = state.attendance[s.student_id] || {};
    const hit = state.rollcalls.filter((r) => r.student_id === s.student_id && r.state === "已应答").length;
    const miss = state.rollcalls.filter((r) => r.student_id === s.student_id && r.state === "超时").length;
    return {
      student_id: s.student_id,
      status: a.status || "正常",
      note: a.note || "",
      updated_at: a.updated_at || "",
      first_join_at: a.first_join_at || "",
      last_seen_at: a.last_seen_at || "",
      left_at: a.left_at || "",
      left_reason: a.left_reason || "",
      dwell_seconds: Math.round(dwellOf(a) / 1000),
      rejoin_count: a.rejoin_count || 0,
      device_count: (a.device_ids || []).length,
      rollcall_hit: hit,
      rollcall_miss: miss,
    };
  });
  const built = CFArchive.buildArchiveFiles({
    classroomId: state.classroomId,
    students: students,
    attendance: attendance,
    danmaku: state.danmaku.map((x) => ({
      id: x.id, student_id: x.student_id, content: x.content,
      nickname: x.nickname, hidden: !x.visible, created_at: x.created_at,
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
    written.push({ file: name, bytes: Buffer.byteLength(built.files[p], "utf8"), url: "/data/" + state.classroomId + "/" + name });
  });
  // 风险与点名明细单独落一个附文件，不进六文件规范
  const extra = {
    classroomId: state.classroomId,
    exportedAt: nowISO(),
    risks: state.risks,
    authFails: state.authFails,
    rollcalls: state.rollcalls,
    chapter: state.chapter ? { id: state.chapter.id, title: state.chapter.title, at: state.chapter.at } : null,
    chapterOpens: state.chapter ? state.chapter.opens : [],
  };
  fs.writeFileSync(path.join(dir, "audit.json"), JSON.stringify(extra, null, 2), "utf8");
  written.push({ file: "audit.json", bytes: Buffer.byteLength(JSON.stringify(extra, null, 2), "utf8"), url: "/data/" + state.classroomId + "/audit.json" });

  // 教材打开明细：只有本堂课下发过教材才落这个文件
  if (state.chapter) {
    const nameOf = (sid) => (state.roster.find((s) => s.student_id === sid) || {}).name || "";
    const rows = ["student_id,name,chapter_id,chapter_title,opened_at"];
    state.chapter.opens.forEach((o) => {
      rows.push([o.student_id, nameOf(o.student_id), state.chapter.id, state.chapter.title, o.at]
        .map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","));
    });
    if (state.chapter.opens.length === 0) rows.push("");
    const csv = rows.join("\n") + "\n";
    fs.writeFileSync(path.join(dir, "chapter-opens.csv"), csv, "utf8");
    written.push({ file: "chapter-opens.csv", bytes: Buffer.byteLength(csv, "utf8"), url: "/data/" + state.classroomId + "/chapter-opens.csv" });
  }
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(publicState(true), null, 2), "utf8");

  // 课堂资料清单（不含文件本体：文件在 data/materials/，不随导出复制）
  if (state.materials.length) {
    const mat = state.materials.map((m) => ({ id: m.id, name: m.name, kind: m.kind, size: m.size, url: m.url, at: m.at }));
    fs.writeFileSync(path.join(dir, "materials.json"), JSON.stringify(mat, null, 2), "utf8");
    written.push({ file: "materials.json", bytes: Buffer.byteLength(JSON.stringify(mat, null, 2), "utf8"), url: "/data/" + state.classroomId + "/materials.json" });
  }
  return { ok: true, dir: dir, files: written, counts: built.counts, meta: built.meta };
}

/* ------------------------------ 下发状态 ------------------------------ */

function tallyOf(qid) {
  const t = { A: 0, B: 0, C: 0, D: 0 };
  state.answers.filter((a) => a.question_id === qid).forEach((a) => { if (t[a.choice] != null) t[a.choice] += 1; });
  return t;
}

/**
 * 视图分层：教师拿全量；学生只拿自己那一条 + 打码后的名单长度与选项计数。
 * 学生拿不到别人的学号、姓名全文、正确答案，也拿不到风险日志。
 */
function publicState(asTeacher, meSid) {
  const base = {
    classroomId: state.classroomId,
    counts: counts(),
    rosterLocked: !!state.rosterLock,
    rollcall: state.rollcall
      ? (asTeacher
        ? { id: state.rollcall.id, student_id: state.rollcall.student_id, name: state.rollcall.name, state: state.rollcall.state, deadline: state.rollcall.deadline, ack_at: state.rollcall.ack_at }
        : (state.rollcall.student_id === meSid
          ? { id: state.rollcall.id, mine: true, state: state.rollcall.state, deadline: state.rollcall.deadline, ack_at: state.rollcall.ack_at }
          : { id: state.rollcall.id, mine: false, state: state.rollcall.state }))
      : null,
    questions: state.questions.map((q) => ({
      id: q.id, stem: q.stem, options: q.options, published: q.published, created_at: q.created_at,
      answer: asTeacher ? q.answer : undefined,
    })),
    activeQuestionId: state.activeQuestionId,
    danmaku: state.danmaku.slice(-60).map((x) => ({ id: x.id, content: x.content, nickname: x.nickname, created_at: x.created_at })),
    tally: state.activeQuestionId ? tallyOf(state.activeQuestionId) : { A: 0, B: 0, C: 0, D: 0 },
    // 教材：学生拿到标题、地址与「我是否打开过」；教师额外拿到打开明细
    chapter: state.chapter
      ? {
        id: state.chapter.id,
        title: state.chapter.title,
        at: state.chapter.at,
        url: "/embed/chapter-demo.html?chapter=" + encodeURIComponent(state.chapter.id),
        openedCount: state.chapter.opens.length,
        rosterSize: state.roster.length,
        openedByMe: asTeacher ? undefined : state.chapter.opens.some((o) => o.student_id === meSid),
        opens: asTeacher ? state.chapter.opens : undefined,
      }
      : null,
    chapters: asTeacher ? TEXTBOOK.chapters : undefined,
    textbookTitle: TEXTBOOK.title,
    // 课堂资料：两份视图都下发（学生要能点开），格式已收敛，不泄露学号
    materials: state.materials.map((m) => ({ id: m.id, name: m.name, kind: m.kind, url: m.url, size: m.size, at: m.at })),
    // 学生入口：教师端要把局域网链接 / 二维码分享给同一 Wi-Fi 下的学生
    lan: { port: PORT, ips: lanIPs() },
  };

  if (asTeacher) {
    base.roster = state.roster.map((s) => ({ student_id: s.student_id, name: s.name, major: s.major, joined_at: s.joined_at, devices: state.attendance[s.student_id] ? state.attendance[s.student_id].device_ids.length : 0 }));
    base.attendance = state.attendance;
    base.answers = state.answers;
    base.risks = state.risks.slice(-50);
    base.rollcalls = state.rollcalls.slice(-20);
    base.rosterLockSize = state.rosterLock ? state.rosterLock.size : 0;
    return base;
  }

  base.rosterSize = state.roster.length;
  const mineAns = state.activeQuestionId
    ? state.answers.find((a) => a.question_id === state.activeQuestionId && a.student_id === meSid)
    : null;
  base.myAnswer = mineAns ? { question_id: mineAns.question_id, choice: mineAns.choice } : null;
  base.me = meSid && state.attendance[meSid]
    ? {
      student_id: meSid,
      name: (state.roster.find((s) => s.student_id === meSid) || {}).name || "",
      status: state.attendance[meSid].status,
      dwell_ms: dwellOf(state.attendance[meSid]),
      rejoin_count: state.attendance[meSid].rejoin_count,
    }
    : null;
  return base;
}

/* ------------------------------ HTTP ------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8",
  ".jsonl": "application/x-ndjson; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".pdf": "application/pdf", ".mp4": "video/mp4",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".zip": "application/zip",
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

/** 读原始二进制（上传资料用），超上限直接断掉 */
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) { reject(new Error("文件超过 " + Math.round(limit / 1024 / 1024) + " MB 上限")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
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
    try { c.res.write("data: " + JSON.stringify(publicState(c.teacher, c.sid)) + "\n\n"); }
    catch (e) { sseClients.delete(c); }
  }
}

function tokenOf(req, u) {
  const h = req.headers["x-cf-teacher"];
  if (h) return String(h);
  return u.searchParams.get("token") || "";
}
function isTeacher(req, u) {
  const t = tokenOf(req, u);
  return !!(t && teacherTokens.has(t));
}

/** 教师专属接口的保护点：无令牌一律 403，并计一次越权尝试 */
function guardTeacher(req, res, u, what) {
  if (isTeacher(req, u)) return true;
  state.authFails += 1;
  risk("AUTH_FAIL", "", what + " 未授权访问");
  sendJSON(res, 403, { ok: false, error: "需要教师口令", needAuth: true });
  return false;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const p = decodeURIComponent(u.pathname);

  if (p === "/api/stream") {
    const teacher = isTeacher(req, u);
    if (u.searchParams.get("role") === "teacher" && !teacher) {
      state.authFails += 1;
      risk("AUTH_FAIL", "", "SSE 以教师身份订阅被拒");
      return sendJSON(res, 403, { ok: false, error: "需要教师口令", needAuth: true });
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache", Connection: "keep-alive",
    });
    const sid = String(u.searchParams.get("sid") || "");
    res.write("retry: 1500\n\n");
    res.write("data: " + JSON.stringify(publicState(teacher, sid)) + "\n\n");
    const client = { res: res, teacher: teacher, sid: sid };
    sseClients.add(client);
    req.on("close", () => sseClients.delete(client));
    return;
  }

  if (p === "/api/state") {
    const wantTeacher = u.searchParams.get("role") === "teacher";
    const teacher = wantTeacher && isTeacher(req, u);
    if (wantTeacher && !teacher) {
      state.authFails += 1;
      risk("AUTH_FAIL", "", "state 以教师身份请求被降级");
    }
    return sendJSON(res, 200, publicState(teacher, String(u.searchParams.get("sid") || "")));
  }

  // 上传课堂资料：原始二进制上传，零依赖、不解析 multipart
  if (p === "/api/material/upload" && req.method === "POST") {
    if (!guardTeacher(req, res, u, p)) return;
    let buf;
    try { buf = await readRaw(req, MAT_MAX); }
    catch (e) { return sendJSON(res, 400, { ok: false, error: e.message }); }
    const out = addMaterialFile(buf, u.searchParams.get("name") || "");
    if (out.ok !== false) broadcast();
    return sendJSON(res, out.ok === false ? 400 : 200, out);
  }

  if (p.indexOf("/api/") === 0 && req.method === "POST") {
    let body;
    try { body = await readBody(req); }
    catch (e) { return sendJSON(res, 400, { ok: false, error: e.message }); }

    // 教师专属动作
    const teacherOnly = ["/api/roster", "/api/question", "/api/attendance", "/api/export", "/api/reset", "/api/draw", "/api/rollcall/close", "/api/unlock", "/api/chapter", "/api/chapter/close", "/api/material", "/api/material/remove"];
    if (teacherOnly.indexOf(p) >= 0 && !guardTeacher(req, res, u, p)) return;

    let out;
    try {
      if (p === "/api/teacher/login") {
        const code = String(body.code || "").trim();
        if (code && code === TEACHER_CODE) {
          const tk = randHex(16);
          teacherTokens.add(tk);
          risk("TEACHER_LOGIN", "", "口令登录成功");
          out = { ok: true, token: tk };
        } else {
          state.authFails += 1;
          risk("AUTH_FAIL", "", "教师口令错误");
          out = { ok: false, error: "口令不正确" };
        }
      } else if (p === "/api/roster") out = importRoster(body);
      else if (p === "/api/join") out = joinClass(body);
      else if (p === "/api/hb") out = heartbeat(body);
      else if (p === "/api/leave") out = leave(body);
      else if (p === "/api/attendance") out = setAttendance(body);
      else if (p === "/api/danmaku") out = sendDanmaku(body);
      else if (p === "/api/question") out = publishQuestion(body);
      else if (p === "/api/answer") out = submitAnswer(body);
      else if (p === "/api/draw") out = drawRollcall(body);
      else if (p === "/api/rollcall/ack") out = ackRollcall(body);
      else if (p === "/api/rollcall/close") {
        if (state.rollcall && !state.rollcall.ack_at) { state.rollcall.state = "超时"; risk("ROLLCALL_MISS", state.rollcall.student_id, "教师手动结束"); }
        out = { ok: true };
      } else if (p === "/api/unlock") {
        const sid = String(body.student_id || "").trim();
        const person = state.roster.find((s) => s.student_id === sid);
        if (!person) out = { ok: false, error: "该学号尚未加入" };
        else {
          // 票据必须清空（不能换一个新值）：新设备手上没有票，
          // 若把 ticket 换成新随机值，join 会一直判 device_conflict，重置就没用了。
          person.ticket = "";
          person.device_id = "";
          const a = state.attendance[sid];
          if (a) a.device_ids = [];
          risk("UNLOCK", sid, "教师重置该学号的设备绑定");
          out = { ok: true, student_id: sid };
        }
      } else if (p === "/api/chapter") out = dispatchChapter(body);
      else if (p === "/api/chapter/close") out = closeChapter();
      else if (p === "/api/chapter/open") out = openChapter(body);
      else if (p === "/api/material") out = addMaterialLink(body);
      else if (p === "/api/material/remove") out = removeMaterial(body);
      else if (p === "/api/export") out = exportArchive();
      else if (p === "/api/reset") {
        state.roster = []; state.attendance = {}; state.danmaku = [];
        state.questions = []; state.answers = []; state.activeQuestionId = null;
        state.rollcall = null; state.rollcalls = []; state.risks = []; state.authFails = 0;
        state.chapter = null;
        state.materials = []; state.materialSeq = 0;
        try { fs.rmSync(MAT_DIR, { recursive: true, force: true }); } catch (e) { /* 目录不存在也无所谓 */ }
        state.seq = { danmaku: 0, question: 0, answer: 0, rollcall: 0 };
        out = { ok: true };
      } else out = { ok: false, error: "未知接口" };
    } catch (e) {
      out = { ok: false, error: e.message };
    }
    if (out.ok !== false) broadcast();
    return sendJSON(res, out.ok === false ? 400 : 200, out);
  }

  // 课堂资料下载：学生要能直接点开，所以不对学生设令牌；只允许读 materials 目录、只读 GET
  if (p.indexOf("/materials/") === 0) {
    if (req.method !== "GET") return send(res, 405, "method not allowed", "text/plain; charset=utf-8");
    const rel = decodeURIComponent(p.replace(/^\/materials\//, ""));
    const target = path.normalize(path.join(MAT_DIR, safeFileName(rel)));
    if (target.indexOf(MAT_DIR) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
    return serveFile(res, target);
  }

  // 教材静态资源走同一个端口：学生端 iframe 与章节页同源，postMessage 校验才通得过
  if (p === "/embed" || p.indexOf("/embed/") === 0) {
    const rel = p.replace(/^\/embed\/?/, "") || "chapter-demo.html";
    const target = path.normalize(path.join(EMBED_DIR, rel));
    if (target.indexOf(EMBED_DIR) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
    return serveFile(res, target);
  }

  if (p === "/data" || p.indexOf("/data/") === 0) {
    if (!isTeacher(req, u)) {
      state.authFails += 1;
      return send(res, 403, "教师数据需要口令访问", "text/plain; charset=utf-8");
    }
    const rel = p.replace(/^\/data\/?/, "");
    const target = path.normalize(path.join(DATA_DIR, rel));
    if (target.indexOf(DATA_DIR) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
    return serveFile(res, target);
  }

  const file = p === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, p.replace(/^\/+/, ""));
  if (file.indexOf(ROOT) !== 0) return send(res, 403, "forbidden", "text/plain; charset=utf-8");
  serveFile(res, file);
});

setInterval(sweep, 5000).unref();

function lanIPs() {
  const out = [];
  const it = os.networkInterfaces();
  Object.keys(it).forEach((k) => {
    (it[k] || []).forEach((a) => {
      if (a.family === "IPv4" && !a.internal) out.push(a.address);
    });
  });
  return out;
}

server.listen(PORT, HOST, () => {
  const lan = lanIPs();
  console.log("ClassFlow Live v2 已启动（监听 " + HOST + ":" + PORT + "）");
  console.log("  教师端  http://localhost:" + PORT + "/?role=teacher");
  console.log("  学生端  http://localhost:" + PORT + "/?role=student");
  lan.forEach((ip) => console.log("  同一局域网学生用  http://" + ip + ":" + PORT + "/?role=student"));
  console.log("  教师口令 " + TEACHER_CODE + "（同目录 teacher-code.txt，可用环境变量 TEACHER_CODE 覆盖）");
  console.log("  教材章节 " + (TEXTBOOK.chapters.length ? TEXTBOOK.chapters.map((c) => c.id).join(" / ") : "未读到 embed/config.json") + "（换章节只改 embed/config.json）");
  console.log("  数据目录 " + DATA_DIR);
});
