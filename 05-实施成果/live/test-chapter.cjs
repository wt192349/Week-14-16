/**
 * 教材下发自测：教师下发 → 学生同源打开 → 打开留痕 → 导出 → 收起/清空
 *
 * 用法：node test-chapter.cjs         （自动在 8801 端口起临时服务，跑完即关）
 * 产物：控制台逐条 PASS/FAIL + 末行汇总；原始输出存 evidence/live-chapter-check.txt
 */
"use strict";

const path = require("path");
const { spawn } = require("child_process");

const PORT = 8801;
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
async function getJSON(p, token) {
  const headers = {};
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + p, { headers: headers });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function getRaw(p, token) {
  const headers = {};
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + p, { headers: headers });
  return { status: r.status, type: r.headers.get("content-type") || "", text: await r.text().catch(() => "") };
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
  let log = "";
  srv.stdout.on("data", (b) => { log += b.toString(); });
  srv.stderr.on("data", (b) => { log += b.toString(); });

  try {
    await waitReady(8000);
    info("临时服务已启动（PORT=" + PORT + "）");

    /* ---------- 1. 只有教师能下发 ---------- */
    let r = await post("/api/chapter", { chapter_id: "ch05" });
    ok(r.status === 403 && r.body.needAuth === true, "学生身份下发教材被拒（403 needAuth）", JSON.stringify(r.body));
    r = await post("/api/chapter/close", {});
    ok(r.status === 403, "学生身份收起教材被拒（403）");

    r = await post("/api/teacher/login", { code: CODE });
    const TK = r.body.token;
    ok(!!TK, "教师口令换到令牌");

    /* ---------- 2. 章节必须来自 config.json ---------- */
    r = await post("/api/chapter", { chapter_id: "ch99" }, TK);
    ok(r.status === 400 && /可用/.test(String(r.body.error || "")), "不存在的章节被拒且给出可用章节", JSON.stringify(r.body));
    r = await getJSON("/api/state?role=teacher", TK);
    ok(Array.isArray(r.body.chapters) && r.body.chapters.length >= 2, "教师端能拿到章节清单（来自 embed/config.json）", JSON.stringify(r.body.chapters));
    ok(r.body.chapters.every((c) => c.id && c.title), "章节清单含 id 与标题");

    /* ---------- 3. 下发 ---------- */
    r = await post("/api/chapter", { chapter_id: "ch05" }, TK);
    ok(r.body.ok === true && r.body.chapter.id === "ch05", "下发第 5 章成功", JSON.stringify(r.body));

    const st1 = await getJSON("/api/state?role=student&sid=2303408050");
    ok(st1.body.chapter && st1.body.chapter.id === "ch05", "学生端立刻看到当前章节");
    ok(st1.body.chapter.opens === undefined, "学生拿不到别人的打开明细（字段不下发）");
    ok(/^\/embed\/chapter-demo\.html\?chapter=ch05$/.test(st1.body.chapter.url), "章节地址是同源 /embed 路径", st1.body.chapter.url);
    ok(st1.body.chapters === undefined, "学生拿不到教师章节清单接口字段");

    /* ---------- 4. 教材静态资源与同源 ---------- */
    const page = await getRaw("/embed/chapter-demo.html");
    ok(page.status === 200 && /text\/html/.test(page.type), "同源能直接打开章节页（8787 /embed/）", page.status + " " + page.type);
    ok(page.text.indexOf("chapter") > 0, "章节页内容非空且含章节切换逻辑");
    const cfg = await getRaw("/embed/config.json");
    ok(cfg.status === 200 && /ch05/.test(cfg.text), "章节页能读到 config.json");
    const bad = await getRaw("/embed/..%2Fconfig.json");
    ok(bad.status === 403, "越出 embed 目录的路径被拒（403）", String(bad.status));

    /* ---------- 5. 学生打开要票据 ---------- */
    r = await post("/api/chapter/open", { student_id: "2303408050", ticket: "whatever" });
    ok(r.body.ok === false && /加入课堂/.test(String(r.body.error || "")), "未加入的学号打开教材被拒", JSON.stringify(r.body));

    const j = await post("/api/join", { student_id: "2303408050", name: "学生01", major: "档案学", device_id: "d-ch1", ticket: "" });
    ok(j.body.ok === true && !!j.body.ticket, "学生 01 正常加入并拿到票据");
    const tk1 = j.body.ticket;

    r = await post("/api/chapter/open", { student_id: "2303408050", chapter_id: "ch05", ticket: "fake-ticket" });
    ok(r.body.ok === false, "票据不符的「打开」被拒（防代刷）", JSON.stringify(r.body));

    r = await post("/api/chapter/open", { student_id: "2303408050", chapter_id: "ch05", ticket: tk1 });
    ok(r.body.ok === true && r.body.opened === 1, "本人带票据打开成功并计 1 人", JSON.stringify(r.body));

    r = await post("/api/chapter/open", { student_id: "2303408050", chapter_id: "ch05", ticket: tk1 });
    ok(r.body.ok === true && r.body.opened === 1, "同一人重复打开不重复计数", JSON.stringify(r.body));

    r = await post("/api/chapter/open", { student_id: "2303408051", chapter_id: "ch03", ticket: "x" });
    ok(r.body.ok === false, "别的学号打开未下发章节被拒");

    const st2 = await getJSON("/api/state?role=student&sid=2303408050");
    ok(st2.body.chapter.openedByMe === true && st2.body.chapter.openedCount === 1, "学生看到「我已读过」与已读人数");
    const st3 = await getJSON("/api/state?role=student&sid=2303408052");
    ok(st3.body.chapter.openedByMe === false, "其他学生看不到「我已读过」");

    const tt = await getJSON("/api/state?role=teacher", TK);
    ok(tt.body.chapter.opens.length === 1 && tt.body.chapter.opens[0].student_id === "2303408050", "教师端拿到打开明细（学号 + 时间）");

    /* ---------- 6. 导出 ---------- */
    r = await post("/api/export", {}, TK);
    const names = (r.body.files || []).map((f) => f.file);
    ok(r.body.ok === true && names.indexOf("chapter-opens.csv") >= 0, "导出含 chapter-opens.csv", JSON.stringify(names));
    const csv = await getRaw((r.body.files.find((f) => f.file === "chapter-opens.csv") || {}).url, TK);
    ok(/student_id,name,chapter_id/.test(csv.text) && /2303408050/.test(csv.text), "CSV 表头与学号都在", csv.text.slice(0, 80));

    /* ---------- 7. 收起与清空 ---------- */
    r = await post("/api/chapter/close", {}, TK);
    ok(r.body.ok === true, "教师收起教材成功");
    const st4 = await getJSON("/api/state?role=student&sid=2303408050");
    ok(st4.body.chapter === null, "学生端教材卡片随之下线");

    await post("/api/chapter", { chapter_id: "ch03" }, TK);
    await post("/api/reset", {}, TK);
    const st5 = await getJSON("/api/state?role=student&sid=2303408050");
    ok(st5.body.chapter === null, "清空本堂课会同时清掉已下发教材");
  } catch (e) {
    fail++;
    lines.push("  FAIL  运行异常：" + e.message);
  } finally {
    srv.kill();
  }

  console.log(lines.join("\n"));
  console.log("\n通过 " + pass + " 项 / 失败 " + fail + " 项");
  if (fail) { console.log("\n服务端日志：\n" + log); process.exitCode = 1; }
})();
