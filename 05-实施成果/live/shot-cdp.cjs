// 用 CDP 截图：绕过「页面里有 SSE 长连接导致 headless 等不到 idle」的问题
// 用法：node shot-cdp.cjs <url> <输出png> [宽] [高]
const fs = require("fs");
const http = require("http");

const [, , url, out, wArg, hArg] = process.argv;
const W = Number(wArg || 1500);
const H = Number(hArg || 1900);

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: 9222, path }, (res) => {
      let b = "";
      res.on("data", (d) => (b += d));
      res.on("end", () => {
        try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
      });
    }).on("error", reject);
  });
}

(async () => {
  const ver = await getJson("/json/version");
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params, sessionId) =>
    new Promise((resolve) => {
      const mid = ++id;
      pending.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params: params || {}, sessionId }));
    });

  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };

  const t = await send("Target.createTarget", { url: "about:blank" });
  const targetId = t.result.targetId;
  const a = await send("Target.attachToTarget", { targetId, flatten: true });
  const sid = a.result.sessionId;

  await send("Emulation.setDeviceMetricsOverride",
    { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sid);
  await send("Page.enable", {}, sid);
  await send("Page.navigate", { url }, sid);
  await new Promise((r) => setTimeout(r, 3500)); // 固定等渲染，不等 idle

  const shot = await send("Page.captureScreenshot",
    { format: "png", captureBeyondViewport: true }, sid);
  if (!shot.result || !shot.result.data) {
    console.error("截图失败", JSON.stringify(shot).slice(0, 300));
    process.exit(1);
  }
  fs.writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  console.log("已保存 " + out + "  " + fs.statSync(out).size + " B");
  await send("Target.closeTarget", { targetId });
  ws.close();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
