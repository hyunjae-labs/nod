// What goes wrong only at the wrong moment: something that is still starting, cut off, asked for twice, or late.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { getHealth, Tunnel, keptBackup, closeBackup } from "../src/tunnel.mjs";
import { Browser } from "../src/browser.mjs";
import { OtherBrowser } from "../src/others.mjs";

const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const temp = (t, name = "nod-moment-") => { const d = mkdtempSync(join(tmpdir(), name)); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); return d; };
const posix = { skip: process.platform === "win32" && "needs a script that can be run by its name" };
const script = (path, text) => { writeFileSync(path, text); chmodSync(path, 0o755); };

test("a health check whose answer stops half-way ends as failed", async () => {
  const srv = createServer((q, r) => { r.writeHead(200, { "content-length": "50" }); r.write("nod "); setTimeout(() => r.socket.destroy(), 100); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  assert.equal(await Promise.race([getHealth(`http://127.0.0.1:${srv.address().port}`, true, request), sleep(3000).then(() => "never answered")]), false);
  srv.close();
});

test("cloudflared that cannot be fetched is tried again", async (t) => {
  const dir = temp(t), was = { ...process.env }, real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; process.env.PATH = was.PATH; });
  delete process.env.NOD_CLOUDFLARED; process.env.PATH = "";
  let asked = 0;
  globalThis.fetch = async () => { asked++; throw new Error("offline"); };
  const tunnel = new Tunnel(dir, 1), down = [];
  tunnel.firstWait = 10; tunnel.on("down", (why) => down.push(why));
  let launched = false;
  tunnel.adopt = async () => (launched = true);
  const going = tunnel.start();
  going.catch(() => {});
  for (let i = 0; i < 100 && asked < 3; i++) await sleep(20);
  assert.ok(asked >= 3, `asked ${asked} time(s)`);
  assert.equal(tunnel.lastError, "no-program"); assert.equal(down[0], "no-program");
  mkdirSync(join(dir, "bin"), { recursive: true }); // it is there now
  writeFileSync(join(dir, "bin", process.platform === "win32" ? "cloudflared.exe" : "cloudflared"), "");
  await going;
  tunnel.stop();
  assert.ok(launched);
});

test("Tailscale left open by an earlier run is found again and closed, also when Tailscale is not up at first", posix, async (t) => {
  const dir = temp(t), bin = temp(t), path = process.env.PATH, web = (on) => JSON.stringify(on ? { Web: { "pc.net:8444": { Handlers: { "/": { Proxy: "http://127.0.0.1:77" } } } } } : {});
  // Stands in for the real one: "down" makes it fail, what it was told is written down.
  script(join(bin, "tailscale"), `#!/bin/sh\n[ -e "${bin}/down" ] && exit 1\necho "$@" >> "${bin}/told"\n[ "$2" = status ] && cat "${bin}/web"\nexit 0\n`);
  process.env.PATH = bin + delimiter + path; const no = process.env.NOD_NO_TAILSCALE; delete process.env.NOD_NO_TAILSCALE;
  t.after(() => { process.env.PATH = path; if (no) process.env.NOD_NO_TAILSCALE = no; });
  writeFileSync(join(bin, "web"), web(true)); writeFileSync(join(bin, "down"), "");
  writeFileSync(join(dir, "backup.json"), JSON.stringify({ target: "http://127.0.0.1:77", name: "pc.net", port: 8444 }));
  assert.equal(keptBackup(dir, 77), "https://pc.net:8444");
  assert.equal(keptBackup(dir, 78), null);
  assert.equal(await closeBackup(dir), false);
  assert.ok(existsSync(join(dir, "backup.json")));
  rmSync(join(bin, "down"));
  assert.equal(await closeBackup(dir), true);
  assert.match(readFileSync(join(bin, "told"), "utf8"), /serve --https=8444 off/);
  assert.equal(keptBackup(dir, 77), null);
});

test("the browser is not updated once somebody uses it again", async (t) => {
  const dir = temp(t), b = new Browser(dir, { bridge: { drop() {} } }), real = globalThis.fetch;
  const { cftExe, cftPlatform } = await import("../src/fetchbrowser.mjs"), exe = cftExe(dir), cft = process.env.NOD_CFT;
  delete process.env.NOD_CFT;
  t.after(() => { globalThis.fetch = real; if (cft) process.env.NOD_CFT = cft; });
  mkdirSync(join(exe, ".."), { recursive: true }); writeFileSync(exe, "old");
  const empty = Buffer.alloc(22); empty.writeUInt32LE(0x06054b50, 0); // a zip with nothing in it
  let used = false;
  globalThis.fetch = async (u) => {
    if (/\.json$/.test(u)) return { json: async () => ({ channels: { Stable: { version: "9", downloads: { chrome: [{ platform: cftPlatform(), url: "x" }] } } } }) };
    used = true; // while it is being downloaded
    return { ok: true, arrayBuffer: async () => empty };
  };
  await assert.rejects(b.update(() => {}, () => !used), /in use again/);
  assert.equal(readFileSync(exe, "utf8"), "old");
});

test("nod's own browser that did not start in time is tried again later", async (t) => {
  const dir = temp(t), cft = process.env.NOD_CFT;
  process.env.NOD_CFT = join(dir, "no-such-browser");
  t.after(() => { if (cft) process.env.NOD_CFT = cft; else delete process.env.NOD_CFT; });
  let there = false;
  const bridge = { port: 1, secret: "x", address: "1/x", ext: null, drop() {}, answers: async () => there, ready: async () => there };
  const b = new Browser(dir, { headless: true, bridge });
  assert.equal(await b.withExtension(), false);
  assert.equal(b.older, true);
  there = true; bridge.answers = async () => !!bridge.ext; bridge.ready = async () => { bridge.ext = {}; return true; };
  assert.equal(await b.withExtension(), false, "not at once");
  b.againAt = 0;
  assert.equal(await b.withExtension(), true);
  bridge.ext = null; b.makeDo(true); b.tryAgain();
  assert.equal(b.older, true, "no build for this computer: for good");
});

// Stands in for ego lite: says hello after a while, then answers every order.
const EGO = (after) => `let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", async () => {
  const at = s.match(/http:\\/\\/127\\.0\\.0\\.1:\\d+\\/[\\w-]+/)[0], post = (u, o) => fetch(at + u, { method: "POST", body: JSON.stringify(o) });
  await new Promise((r) => setTimeout(r, ${after})); await post("/out", [{ hello: {} }]);
  for (;;) { const { bye, list } = await (await post("/in", {})).json(); if (list.length) await post("/out", list.map((c) => ({ n: c.n, result: [] }))); if (bye) process.exit(); }
});`;
async function withEgo(t, tool, f) {
  const was = process.env.NOD_EGO; process.env.NOD_EGO = tool;
  const b = new OtherBrowser(tmpdir(), "ego", { name: "test" });
  try { await f(b); } finally { b.stop(); b.bridge.stop?.(); await sleep(1700); if (was) process.env.NOD_EGO = was; else delete process.env.NOD_EGO; }
}
test("another browser's tool that is slow to start is not given up when something else asks for it", posix, async (t) => {
  const tool = join(temp(t), "ego-browser");
  script(tool, "#!/usr/bin/env node\n" + EGO(6000));
  await withEgo(t, tool, async (b) => {
    const first = b.start(); first.catch(() => {});
    await sleep(500);
    await Promise.all([first, b.start(), b.open("http://127.0.0.1:9/").catch((e) => assert.doesNotMatch(e.message, /NO_OTHER|NO_EXTENSION/))]);
    assert.ok(b.connected);
  });
});
test("a tool in a folder with a space in its name starts (.cmd)", async (t) => {
  const dir = join(temp(t), "John Smith"), tool = join(dir, "ego-browser.cmd"); mkdirSync(dir);
  if (process.platform === "win32") { writeFileSync(join(dir, "tool.js"), EGO(0)); writeFileSync(tool, `@"${process.execPath}" "%~dp0tool.js" %*\r\n`); }
  else script(tool, "#!/usr/bin/env node\n" + EGO(0));
  await withEgo(t, tool, async (b) => { await b.start(); assert.ok(b.connected); });
});

// The side scripts run in the other browser's tool: here with stand-ins for what that tool offers.
const side = (file, upTo, globals) => new Function(...Object.keys(globals), read("sides/common.js") + read("sides/" + file).split(upTo)[0] + "\nreturn { DO, mine };")(...Object.values(globals));
test("two pages opened in ego lite at the same moment get a tab each", async () => {
  for (const later of [0, 8, 14, 20, 30]) {
    const tabs = [];
    const space = {
      tabs: async () => { await sleep(5); return tabs.map((t) => ({ ...t })); },
      page: (label) => ({ label, cdp: async (m, { url }) => { await sleep(20); tabs.find((t) => t.label === label).url = url; } }),
      newPage: async () => { await sleep(5); const label = "t" + (tabs.length + 1); tabs.push({ label, targetId: "id-" + label, url: "about:blank", title: "" }); await sleep(5); return space.page(label); },
    };
    const { DO } = side("ego.js", 'process.on("uncaughtException"', { useTaskSpace: async () => space });
    const [a, b] = await Promise.all([DO.open({ url: "https://a.example/" }), sleep(later).then(() => DO.open({ url: "https://b.example/" }))]);
    assert.notEqual(a.id, b.id, `${later} ms later`);
    assert.deepEqual(tabs.map((t) => t.url).sort(), ["https://a.example/", "https://b.example/"]);
  }
});
test("an Aside tab that could not be reached once is reached the next time", async () => {
  let n = 0;
  const page = { newCDPSession: async () => ({ on() {}, send: async () => ({ ok: 1 }) }), on() {} };
  const { DO, mine } = side("aside.js", "const refilm", { listBrowserTabs: async () => [], attachBrowserTab: async () => { if (!n++) throw new Error("navigating"); return page; } });
  mine.add("a");
  await assert.rejects(DO.cmd({ target: "a", method: "X" }), /navigating/);
  assert.deepEqual(await DO.cmd({ target: "a", method: "X" }), { ok: 1 });
});

test("a look and a finger at the same moment share one connection to the tab, also when the tab changes meanwhile", async () => {
  const code = read("daemon.mjs").match(/^(?:async )?function tabOf[\s\S]*?(?=\n\/\/ Sealing)/m)[0], made = [];
  const attach = async (tab) => { await sleep(20); const c = { tab, heard: [], closed: false, on: (e) => c.heard.push(e), send: async () => ({}), close: () => { c.closed = true; } }; made.push(c); return c; };
  const tabOf = new Function("browserOf", "onFrame", "onDialog", "push", code + "\nreturn tabOf;")(() => ({ attach }));
  const s = { tab: "a" }, [x, y] = await Promise.all([tabOf(s), tabOf(s)]);
  assert.equal(x, y); assert.equal(made.length, 1);
  assert.equal(await tabOf(s), x);
  s.cdp = null; const old = tabOf(s); s.tab = "b"; const now = await tabOf(s);
  assert.equal(await old, now); assert.equal(s.cdp, now); assert.equal(now.tab, "b");
  assert.deepEqual(made.filter((c) => c !== x && c !== now).map((c) => [c.closed, c.heard.length]), [[true, 0]]);
});

test("\"I'm done\" pressed while a look at the page is under way: the phone does not go back to the live screen", async () => {
  const code = read("daemon.mjs").match(/^async function show[\s\S]*?\n}\n/m)[0];
  for (const at of ["vault", "aim", "earlier", "push", null]) {
    const said = [], s = { done: false, phone: { open: true }, here: { n: 1 }, tab: "a" }, step = (name) => async () => { await sleep(1); if (name === at) s.done = "done"; return null; };
    const stubs = { vault: { get: step("vault") }, siteOf: () => "x", aim: step("aim"), earlier: step("earlier"), news: () => true, places: async () => {}, push: async (_, m) => { said.push(m.t); await step("push")(); }, startLive: async () => { said.push("live"); } };
    const show = new Function(...Object.keys(stubs), code + "return show;")(...Object.values(stubs));
    await show(s, { url: "https://x.example/", host: "x.example", login: { pass: 1 }, fields: [], since: 1 });
    assert.deepEqual(said, at === null ? ["state", "live"] : at === "push" ? ["state"] : [], String(at));
  }
});

test("the log names an Android phone and an app's own browser for what they are", () => {
  const kindOf = new Function(read("daemon.mjs").match(/^const kindOf = [\s\S]*?\n(?=const hash)/m)[0] + "return kindOf;")();
  const kakao = "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 KAKAOTALK 11.0";
  assert.equal(kindOf(kakao), "Android KAKAOTALK");
  assert.equal(kindOf(kakao.replace(/ KAKAO.*/, "")), "Android Chrome");
  assert.equal(kindOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"), "iPhone Safari");
  assert.equal(kindOf(""), "? in an app");
});

// Another system's part of service.mjs, in a process of its own, with a stand-in for the system's program and a home
// folder of its own: nothing of this computer's is touched.
function service(t, platform, program, code) {
  const home = temp(t), bin = temp(t), told = join(bin, "told");
  script(join(bin, program), `#!/bin/sh\necho "$@" >> "${told}"\ncase "$*" in *is-system-running*) echo running;; esac\nexit 0\n`);
  const url = new URL("../src/service.mjs", import.meta.url).href;
  const run = () => spawnSync(process.execPath, ["--input-type=module", "-e", `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} }); const s = await import(${JSON.stringify(url)}); ${code}`],
    { env: { HOME: home, NOD_DIR: join(home, "nod"), PATH: `${bin}${delimiter}/usr/bin${delimiter}/bin` }, encoding: "utf8" });
  return { home, dir: join(home, "nod"), run, told: () => readFileSync(told, "utf8") };
}
test("Linux: installing over a running nod starts the new one", posix, (t) => {
  const s = service(t, "linux", "systemctl", `console.log(s.install({ node: "/n", daemon: "/d", dir: process.env.NOD_DIR }));`), r = s.run();
  assert.match(r.stdout, /systemd --user/, r.stderr);
  assert.match(s.told(), /--user enable nod-\w+\.service\n--user restart nod-\w+\.service/);
});
test("macOS: uninstall also stops a nod that launchd did not start", posix, async (t) => {
  const s = service(t, "darwin", "launchctl", `console.log(s.uninstall({ dir: process.env.NOD_DIR }));`);
  mkdirSync(s.dir); writeFileSync(join(s.dir, "supervise.mjs"), "setInterval(() => {}, 1000);");
  const child = spawn(process.execPath, [join(s.dir, "supervise.mjs")], { stdio: "ignore" }), gone = new Promise((r) => child.on("exit", () => r(true)));
  t.after(() => child.kill("SIGKILL"));
  writeFileSync(join(s.dir, "supervisor.pid"), String(child.pid));
  await sleep(300);
  assert.match(s.run().stdout, /launchd job removed/);
  assert.equal(await Promise.race([gone, sleep(3000).then(() => false)]), true);
});
