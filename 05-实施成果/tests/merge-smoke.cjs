/**
 * merge-smoke.cjs —— 合并后主文件的运行级自检（不只是 node --check）
 *
 * 做法：给 vm 造一个最小 DOM/存储环境，把 /classflow.js 原样跑起来，
 * 再调用它对外暴露的 window.ClassFlow，验证 A1 校验与 A5 可复现点名真的能出结果。
 *
 * 运行：node 05-实施成果/tests/merge-smoke.cjs
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..", "..");

function makeEl(tag) {
  const el = {
    tagName: tag,
    children: [],
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    className: "",
    innerHTML: "",
    textContent: "",
    attributes: {},
    classList: {
      add() {}, remove() {}, toggle() {}, contains() { return false; },
    },
    setAttribute(k, v) { this.attributes[k] = v; },
    getAttribute(k) { return this.attributes[k] == null ? null : this.attributes[k]; },
    removeAttribute(k) { delete this.attributes[k]; },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    click() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    insertAdjacentHTML() {},
    remove() {},
  };
  return el;
}

const documentStub = {
  body: makeEl("body"),
  documentElement: makeEl("html"),
  createElement: makeEl,
  createTextNode(t) { return { textContent: t }; },
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
  execCommand() { return false; },
};

const store = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
};

const sandbox = {
  console,
  document: documentStub,
  localStorage: store(),
  sessionStorage: store(),
  location: { hostname: "localhost", pathname: "/", search: "", hash: "", href: "http://localhost/" },
  navigator: { userAgent: "node" },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Blob: class { constructor(parts) { this.parts = parts; } },
  URL: { createObjectURL: () => "blob:stub", revokeObjectURL() {} },
  fetch: () => Promise.reject(new Error("离线自检：不发起网络请求")),
  Promise,
  Date,
  Math,
  JSON,
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);

function load(rel) {
  const p = path.join(ROOT, rel);
  const code = fs.readFileSync(p, "utf8");
  vm.runInContext(code, sandbox, { filename: p });
}

const results = [];
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then((detail) => {
      results.push({ ok: true, name, detail: detail || "" });
    })
    .catch((err) => {
      results.push({ ok: false, name, detail: err.message });
    });
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  // 先加载适配层（浏览器里就是两个 <script>，这里等价）
  load("05-实施成果/src/roster.js");
  load("05-实施成果/src/archive.js");
  load("classflow.js");

  const CF = sandbox.window.ClassFlow;
  const dirty = fs.readFileSync(path.join(ROOT, "05-实施成果/tests/fixtures/roster-dirty.txt"), "utf8");

  await check("主文件加载后暴露 ClassFlow API", () => {
    assert(CF, "window.ClassFlow 不存在");
    ["parseText", "validateParsed", "drawRandomNames", "archiveBatch", "exportAnswerCsv"].forEach((k) => {
      assert(typeof CF[k] === "function", "缺少 API：" + k);
    });
  });

  await check("parseRosterText 能识别表头与 8 行", () => {
    const parsed = CF.parseText(dirty);
    assert(parsed.rows.length === 8, "行数应为 8，实际 " + parsed.rows.length);
    assert(parsed.hasHeader === true, "应识别到表头");
    return "8 行 / 有表头";
  });

  await check("validateParsed 给出 4 成功 4 跳过", () => {
    const parsed = CF.parseText(dirty);
    const guess = CF.guessMapping(parsed);
    const r = CF.validateParsed(parsed, guess);
    assert(r.summary.total === 8, "total=" + r.summary.total);
    assert(r.summary.success === 4, "success=" + r.summary.success);
    assert(r.summary.skipped === 4, "skipped=" + r.summary.skipped);
    const badLines = r.rows.filter((x) => x.status !== "ok").map((x) => x.line).join(",");
    assert(badLines === "4,5,8,9", "问题行应为 4,5,8,9，实际 " + badLines);
    assert(/成功 4 行 \/ 跳过 4 行/.test(r.summaryText), "汇总文案不符：" + r.summaryText);
    return r.summaryText + "；问题行 " + badLines;
  });

  await check("drawRandomNames 在空名单下不崩且带 seed", () => {
    const a = CF.drawRandomNames(2);
    assert(a && Array.isArray(a.names), "未返回 names 数组");
    assert(typeof a.seed === "number" && a.seed > 0, "seed 应为正整数，实际 " + a.seed);
    return "seed=" + a.seed + " 人数=" + a.names.length + "（本地无名单属预期）";
  });

  await check("CFArchive.drawNames 同 seed 结果可复现", () => {
    const roster = [
      { student_id: "2504408016", name: "王涛" },
      { student_id: "2504408017", name: "李雷" },
      { student_id: "2504408019", name: "韩梅梅" },
    ];
    const slice = sandbox.window.CFArchive.timeSlice(new Date(), 10);
    const a = sandbox.window.CFArchive.drawNames(roster, 2, "c1", slice);
    const b = sandbox.window.CFArchive.drawNames(roster, 2, "c1", slice);
    assert(a.names.length === 2, "抽 2 人，实际 " + a.names.length);
    assert(a.seed === b.seed, "同输入 seed 应一致");
    const n1 = a.names.map((x) => x.name).join(",");
    const n2 = b.names.map((x) => x.name).join(",");
    assert(n1 === n2, "同 seed 抽签结果不一致");
    return "seed=" + a.seed + " 抽中 " + n1;
  });

  await check("无令牌时 archiveBatch 明确拒绝", async () => {
    const r = await CF.archiveBatch("");
    assert(r && r.ok === false, "应返回 ok:false");
    assert(r.reason === "no-token", "reason 应为 no-token，实际 " + r.reason);
    return "reason=" + r.reason;
  });

  const pass = results.filter((r) => r.ok).length;
  results.forEach((r) => {
    console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.detail ? "  →  " + r.detail : ""));
  });
  console.log("通过 " + pass + " 项 / 失败 " + (results.length - pass) + " 项");
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
