// 学生端截图：CDP 驱动真实页面完成「加入 → 签到」，再截图
// 用法：node shot-student.cjs <sid> <name> <输出png>
const fs = require("fs");
const http = require("http");

const [, , sid, name, out] = process.argv;
const BASE = "http://127.0.0.1:8787";

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: 9222, path }, (res) => {
      let b = "";
      res.on("data", (d) => (b += d));
      res.on("end", () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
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
  const sid2 = a.result.sessionId;

  const evalJs = async (expr, waitAfter) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, sid2);
    if (waitAfter) await new Promise((res) => setTimeout(res, waitAfter));
    return r.result && r.result.result ? r.result.result.value : null;
  };

  await send("Emulation.setDeviceMetricsOverride", { width: 920, height: 1450, deviceScaleFactor: 1, mobile: false }, sid2);
  await send("Page.enable", {}, sid2);
  await send("Page.navigate", { url: BASE + "/?role=student" }, sid2);
  await new Promise((r) => setTimeout(r, 2000));

  // 固定设备号，清掉旧票据，模拟「一台新设备」
  await evalJs(`localStorage.setItem("cf_live_device","shot-dev-student");
    localStorage.removeItem("cf_live_ticket_${sid}");
    localStorage.removeItem("cf_live_sid"); "ok"`);

  await send("Page.navigate", { url: BASE + "/?role=student&sid=" + sid }, sid2);
  await new Promise((r) => setTimeout(r, 2000));

  // 填表并点「加入并签到」
  await evalJs(`(function(){
      document.getElementById("sSid").value = ${JSON.stringify(sid)};
      document.getElementById("sName").value = ${JSON.stringify(name)};
      document.getElementById("sMajor").value = "档案学";
      document.getElementById("btnJoin").click();
      return "clicked";
    })()`, 2500);

  const state = await evalJs(`fetch("/api/state?role=student&sid=${sid}").then(r=>r.json()).then(j=>JSON.stringify({me:j.me,hasQ:!!j.question,ticket:!!localStorage.getItem("cf_live_ticket_${sid}")}))`);
  console.log("页面状态：" + state);

  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }, sid2);
  fs.writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  console.log("已保存 " + out + "  " + fs.statSync(out).size + " B");
  await send("Target.closeTarget", { targetId });
  ws.close();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
