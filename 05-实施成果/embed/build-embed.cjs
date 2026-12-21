/**
 * build-embed.cjs —— 数字教材「换章节 / 换教材」的生成器（零依赖）
 *
 * 为什么要有它：教材嵌入的注入片段里含有题号、题干、选项、组件地址，
 * 这些一旦写死在某一页 HTML 里，换一章就得改代码。现在它们都进 config.json，
 * 本脚本把配置渲染成「可直接粘贴」的片段文件，教材页只需粘一次、以后改配置重跑即可。
 *
 * 用法：
 *   node build-embed.cjs                 # 生成全部章节
 *   node build-embed.cjs --chapter ch03  # 只生成某章
 *   node build-embed.cjs --list          # 只列配置里的章节，不写文件
 *   node build-embed.cjs --check         # 只做配置校验（题干/选项/答案是否自洽）
 *
 * 产物：embed/generated/inject-<章节id>.html
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const CFG_PATH = path.join(ROOT, "config.json");
const OUT_DIR = path.join(ROOT, "generated");

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === "--" + name || a.startsWith("--" + name + "="));
  if (!hit) return def;
  const eq = hit.indexOf("=");
  return eq < 0 ? true : hit.slice(eq + 1);
}

function loadConfig() {
  const raw = fs.readFileSync(CFG_PATH, "utf8");
  const cfg = JSON.parse(raw);
  cfg.chapters = cfg.chapters || [];
  return cfg;
}

/** 配置自检：错误直接报出来，别等到课堂现场才发现题干是空的 */
function validate(cfg) {
  const errs = [];
  const ids = new Set();
  if (!cfg.chapters.length) errs.push("chapters 为空");
  if (!cfg.quizSrc) errs.push("缺少 quizSrc（组件地址）");
  cfg.chapters.forEach((ch, i) => {
    const at = "chapters[" + i + "]";
    if (!ch.id) errs.push(at + " 缺少 id");
    if (ids.has(ch.id)) errs.push(at + " id 重复：" + ch.id);
    ids.add(ch.id);
    if (!ch.title) errs.push(at + " 缺少 title");
    const q = ch.quiz;
    if (!q) { errs.push(at + " 缺少 quiz"); return; }
    if (!q.id) errs.push(at + " quiz.id 缺失");
    if (!q.stem) errs.push(at + " quiz.stem 为空");
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) {
      errs.push(at + " quiz.options 需 2–4 个");
    }
    const legal = ["A", "B", "C", "D"].slice(0, (q.options || []).length);
    if (legal.indexOf(q.answer) < 0) errs.push(at + " quiz.answer 不在选项范围内");
  });
  if (cfg.defaultChapter && !ids.has(cfg.defaultChapter)) errs.push("defaultChapter 不在章节列表里：" + cfg.defaultChapter);
  return errs;
}

/** 生成注入片段：与 chapter-demo.html 里的消息桥保持同一份逻辑 */
function renderSnippet(cfg, ch) {
  const question = JSON.stringify(ch.quiz, null, 2).replace(/\n/g, "\n  ");
  const quizSrc = cfg.quizSrc + (cfg.quizSrc.indexOf("?") >= 0 ? "&" : "?") + "chapter=" + encodeURIComponent(ch.id);
  return `<!-- ===== ClassFlow 教材嵌入片段 · ${ch.id} ${ch.title} =====
     由 build-embed.cjs 从 config.json 生成，请不要直接改本文件；
     要换题/换章节请改 config.json 后重跑：node build-embed.cjs
     放置位置：教材章节页 </body> 之前 -->
<script>
(function () {
  "use strict";
  var QUIZ_SRC = ${JSON.stringify(quizSrc)};
  var FAB_TEXT = ${JSON.stringify(cfg.fabText || "随堂测")};
  var QUESTION = ${question};
  var AUTO = new URLSearchParams(location.search).get("auto") === "1";

  // 1) 建按钮与浮层（不侵入教材原有 DOM）
  var fab = document.createElement("button");
  fab.type = "button"; fab.textContent = FAB_TEXT;
  fab.style.cssText = "position:fixed;right:24px;bottom:24px;z-index:2147483000;min-height:44px;padding:0 20px;" +
    "border-radius:999px;border:0;cursor:pointer;background:#2563eb;color:#fff;font:15px/1 system-ui,sans-serif;font-weight:600;" +
    "box-shadow:0 6px 18px rgba(37,99,235,.32)";
  var layer = document.createElement("div");
  layer.style.cssText = "position:fixed;right:24px;bottom:24px;width:440px;max-width:calc(100vw - 32px);z-index:2147483001;display:none";
  var close = document.createElement("button");
  close.type = "button"; close.textContent = "×"; close.title = "收起";
  close.style.cssText = "position:absolute;top:-12px;right:-4px;width:28px;height:28px;border:1px solid #e5e7eb;background:#fff;" +
    "border-radius:50%;cursor:pointer;font-size:15px;line-height:1;color:#374151;box-shadow:0 2px 6px rgba(0,0,0,.14)";
  var frame = document.createElement("iframe");
  frame.title = FAB_TEXT; frame.src = "about:blank";
  frame.style.cssText = "width:100%;height:448px;border:0;display:block;background:transparent";
  layer.appendChild(close); layer.appendChild(frame);
  document.body.appendChild(fab); document.body.appendChild(layer);

  var opened = false, submitted = null;
  function open() {
    layer.style.display = "block"; fab.style.display = "none";
    if (!opened) { opened = true; frame.src = QUIZ_SRC; }   // 懒加载：点了才建 iframe
  }
  function shut() { layer.style.display = "none"; fab.style.display = ""; }
  fab.addEventListener("click", open);
  close.addEventListener("click", shut);

  // 2) 消息桥：origin 白名单 + source 校验 + type 白名单（D3 §3.5.4、TB-2）
  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin) return;
    if (e.source !== frame.contentWindow) return;
    var msg = e.data || {}, p = msg.payload || {};
    if (msg.type === "cf:quiz_ready") {
      frame.contentWindow.postMessage({ type: "cf:quiz_open",
        payload: Object.assign({}, QUESTION, AUTO ? { autoChoice: QUESTION.answer } : {}) }, location.origin);
      return;
    }
    if (msg.type === "cf:quiz_submit") {
      if (submitted === p.choice) return;
      submitted = p.choice;
      frame.contentWindow.postMessage({ type: "cf:quiz_result",
        payload: { correct: p.choice === QUESTION.answer, answer: QUESTION.answer } }, location.origin);
      return;
    }
    if (msg.type === "cf:quiz_closed") shut();
  });

  if (AUTO) { frame.src = QUIZ_SRC + (QUIZ_SRC.indexOf("?") >= 0 ? "&" : "?") + "auto=1"; opened = true; setTimeout(open, 60); }
})();
</script>
`;
}

function main() {
  let cfg;
  try { cfg = loadConfig(); }
  catch (e) { console.error("[FAIL] 读不到 config.json：" + e.message); process.exit(1); }

  const errs = validate(cfg);
  if (errs.length) {
    console.error("[FAIL] config.json 有 " + errs.length + " 处问题：");
    errs.forEach((x) => console.error("  - " + x));
    process.exit(1);
  }
  console.log("[OK] 配置校验通过：" + cfg.chapters.length + " 章，组件地址 " + cfg.quizSrc);

  if (arg("list", false)) {
    cfg.chapters.forEach((ch) => console.log("  " + ch.id + "  " + ch.title + "  →  " + ch.quiz.id + "  " + ch.quiz.stem));
    return;
  }
  if (arg("check", false)) return;

  const only = arg("chapter", "");
  const list = only ? cfg.chapters.filter((c) => c.id === only) : cfg.chapters;
  if (!list.length) { console.error("[FAIL] 没有匹配的章节：" + only); process.exit(1); }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  list.forEach((ch) => {
    const file = path.join(OUT_DIR, "inject-" + ch.id + ".html");
    fs.writeFileSync(file, renderSnippet(cfg, ch), "utf8");
    const bytes = Buffer.byteLength(fs.readFileSync(file, "utf8"), "utf8");
    console.log("  [OK] " + path.relative(ROOT, file) + "  " + bytes + " B  （题 " + ch.quiz.id + "）");
  });
  console.log("把 generated/inject-<章节id>.html 整段粘到对应章节页 </body> 之前即可；换章节只改 config.json 后重跑本脚本。");
}

main();
