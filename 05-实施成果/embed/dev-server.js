/**
 * embed 目录的本地静态服务（零依赖）。
 * 为什么需要它：教材页与组件的 postMessage 要做 origin 白名单校验，
 * 直接用 file:// 打开时父页与 iframe 的 origin 都是字符串 "null"，
 * 消息会被全部丢弃（表现为"点了没反应"）。所以演示必须走 http。
 *
 * 启动：node dev-server.js      默认 http://localhost:8788
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8788);
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split("?")[0]);

  // 自测结果回传：页面跑完把断言文本 POST 回来，落成 selftest-result.txt
  // （无头浏览器 --dump-dom 在本机 Edge 上取不到 stdout，所以改走这条通道）
  if (p === "/__log" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      fs.writeFileSync(path.join(ROOT, "selftest-result.txt"), body, "utf8");
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("saved " + Buffer.byteLength(body, "utf8") + " bytes");
    });
    return;
  }

  const rel = p === "/" ? "chapter-demo.html" : p.replace(/^\/+/, "");
  const file = path.normalize(path.join(ROOT, rel));
  if (file.indexOf(ROOT) !== 0) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("forbidden");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("not found: " + rel);
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  });
}).listen(PORT, "127.0.0.1", () => {
  console.log("教材嵌入演示：http://localhost:" + PORT + "/chapter-demo.html");
  console.log("移动端宽度自测：http://localhost:" + PORT + "/chapter-demo.html?auto=1 （窗口调到 375px）");
  console.log("协议自测页：    http://localhost:" + PORT + "/selftest.html");
});
