/**
 * 课堂资料下发自测：上传文件 / 下发链接 / 学生可见可下载 / 越权与边界 / 移除 / 清空
 *
 * 用法：node test-material.cjs        （自动在 8802 端口起临时服务，跑完即关）
 * 产物：控制台逐条 PASS/FAIL + 末行汇总；原始输出存 evidence/live-material-check.txt
 */
"use strict";

const path = require("path");
const { spawn } = require("child_process");

const PORT = 8802;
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
async function upload(buf, name, token) {
  const headers = { "Content-Type": "application/octet-stream" };
  if (token) headers["X-CF-Teacher"] = token;
  const r = await fetch(BASE + "/api/material/upload?name=" + encodeURIComponent(name), { method: "POST", headers: headers, body: buf });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function getJSON(p, token) {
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
  let log = "";
  srv.stdout.on("data", (b) => { log += b.toString(); });
  srv.stderr.on("data", (b) => { log += b.toString(); });

  try {
    await waitReady(8000);
    info("临时服务已启动（PORT=" + PORT + "）");

    /* ---------- 1. 越权 ---------- */
    let r = await upload(Buffer.from("hello"), "a.txt", "");
    ok(r.status === 403, "学生身份上传被拒（403）", String(r.status));
    r = await post("/api/material", { name: "x", url: "https://example.com" }, "");
    ok(r.status === 403, "学生身份下发链接被拒（403）");

    r = await post("/api/teacher/login", { code: CODE });
    const TK = r.body.token;
    ok(!!TK, "教师口令换到令牌");

    /* ---------- 2. 上传文件 ---------- */
    const buf = Buffer.alloc(2048, 7);
    r = await upload(buf, "第5章 讲义.pdf", TK);
    ok(r.body.ok === true && r.body.material.kind === "file", "上传 PDF 成功", JSON.stringify(r.body).slice(0, 120));
    ok(r.body.material.name === "第5章 讲义.pdf", "中文文件名保留", r.body.material.name);
    ok(r.body.material.size === 2048, "体积记录正确", String(r.body.material.size));
    ok(/^\/materials\/M0001-/.test(r.body.material.url), "落盘地址带编号前缀", r.body.material.url);

    r = await upload(Buffer.from("x"), "../../passwd", TK);
    ok(r.body.material.name === "passwd", "路径穿越的文件名被剥成纯文件名", r.body.material.name);

    r = await upload(Buffer.alloc(0), "empty.txt", TK);
    ok(r.body.ok === false && /空/.test(String(r.body.error)), "空文件被拒", JSON.stringify(r.body));

    /* ---------- 3. 下发链接 ---------- */
    r = await post("/api/material", { name: "第 6 章拓展阅读", url: "https://dsdh-ar.github.io/ISAD/" }, TK);
    ok(r.body.ok === true && r.body.material.kind === "link", "下发外部链接成功");
    r = await post("/api/material", { name: "坏链接", url: "javascript:alert(1)" }, TK);
    ok(r.body.ok === false, "非 http(s) 链接被拒（挡 javascript:）");
    r = await post("/api/material", { name: "", url: "https://a.example" }, TK);
    ok(r.body.ok === false, "链接缺名称被拒");

    /* ---------- 4. 学生可见、可下载 ---------- */
    const stu = await getJSON("/api/state?role=student");
    ok(Array.isArray(stu.body.materials) && stu.body.materials.length === 3, "学生端看到 3 份资料（2 文件 + 1 链接）", JSON.stringify((stu.body.materials || []).map((m) => m.name)));
    ok(stu.body.materials.every((m) => m.id && m.name && m.url), "资料项字段齐（id/name/url）");
    const fileUrl = stu.body.materials.find((m) => m.kind === "file").url;
    const dl = await fetch(BASE + fileUrl);
    const got = Buffer.from(await dl.arrayBuffer());
    ok(dl.status === 200 && got.length === 2048, "学生不带令牌也能下载文件", dl.status + " " + got.length + " B");
    ok(/application\/pdf/.test(dl.headers.get("content-type") || ""), "PDF 的 Content-Type 正确", dl.headers.get("content-type"));

    const evil = await fetch(BASE + "/materials/..%2Fstate.json");
    ok(evil.status === 403 || evil.status === 404, "越出 materials 目录被拒", String(evil.status));

    /* ---------- 5. 导出与移除 ---------- */
    r = await post("/api/export", {}, TK);
    ok((r.body.files || []).some((f) => f.file === "materials.json"), "导出含 materials.json",
      JSON.stringify((r.body.files || []).map((f) => f.file)));

    const id1 = stu.body.materials.find((m) => m.kind === "link").id;
    r = await post("/api/material/remove", { id: id1 }, TK);
    ok(r.body.ok === true, "移除链接成功");
    const stu2 = await getJSON("/api/state?role=student");
    ok(stu2.body.materials.length === 2, "移除后学生端剩 2 份（两份文件仍在）", String(stu2.body.materials.length));
    r = await post("/api/material/remove", { id: "M9999" }, TK);
    ok(r.body.ok === false, "移除不存在的资料被拒");

    /* ---------- 6. 清空连带 ---------- */
    r = await post("/api/reset", {}, TK);
    const stu3 = await getJSON("/api/state?role=student");
    ok(stu3.body.materials.length === 0, "清空本堂课会清掉资料清单");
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
