import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { findBrowser, plainStore } from "../src/browser.mjs";
import { cftPlatform, cftExe, unzip } from "../src/fetchbrowser.mjs";
import { OtherBrowser, toolOf } from "../src/others.mjs";
import { releaseAsset, pidIs } from "../src/tunnel.mjs";

test("the program, the plugin and the skill name the same version", () => {
  const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), { version } = JSON.parse(read("package.json"));
  assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).version, version);
  assert.ok(read("src/daemon.mjs").includes(`VERSION = "${version}"`));
  assert.ok(read("skills/nod/SKILL.md").includes(`older than ${version},`)); // an older program is installed again
});

test("a frame under the finger has one name in the page, the browser and Aside", () => {
  const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8"), name = read("browser.mjs").match(/expression: "(window\.__\w+)"/)[1];
  assert.ok(read("page.mjs").includes(name + " = e;"));
  assert.ok(read("sides/aside.js").includes(`q.expression === "${name}"`) && read("sides/aside.js").includes(name + ".contentWindow"));
});

test("finds the browser that is there: only Edge, only Chrome, none", () => {
  const edge = join("C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe");
  const chrome = join("C:/Program Files", "Google/Chrome/Application/chrome.exe");
  const env = { PROGRAMFILES: "C:/Program Files", "PROGRAMFILES(X86)": "C:/Program Files (x86)", LOCALAPPDATA: "C:/Users/a/AppData/Local" };
  assert.equal(findBrowser(env, "win32", (p) => p === edge), edge);
  assert.equal(findBrowser(env, "win32", (p) => p === chrome), chrome);
  assert.equal(findBrowser(env, "win32", () => false), null);
  const macEdge = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
  assert.equal(findBrowser({ HOME: "/Users/a" }, "darwin", (p) => p === macEdge), macEdge);
  assert.equal(findBrowser({ PATH: "/usr/bin" }, "linux", (p) => p === join("/usr/bin", "chromium")), join("/usr/bin", "chromium"));
});

test("the Keychain is used only by browsers that own their item", () => {
  assert.equal(plainStore("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "darwin", {}), false);
  assert.equal(plainStore(cftExe("/x", "mac-arm64").replace(/\\/g, "/"), "darwin", {}), true);
  assert.equal(plainStore("C:/chrome.exe", "win32", {}), false);
  assert.equal(plainStore("/usr/bin/google-chrome", "linux", {}), true); // a locked keyring would ask in a window
});

test("downloads exist for every system we support, with a checksum", () => {
  for (const [p, a] of [["darwin", "arm64"], ["darwin", "x64"], ["win32", "x64"], ["win32", "arm64"], ["linux", "x64"], ["linux", "arm64"]]) assert.match(releaseAsset(p, a).sha256, /^[0-9a-f]{64}$/);
  assert.equal(releaseAsset("freebsd", "x64"), null);
  assert.equal(cftPlatform("linux", "arm64"), "linux-arm64");
});

test("a saved pid of another program is not ours", () => {
  assert.equal(pidIs(process.pid, "cloudflared"), false);
  assert.equal(pidIs(process.pid, "node"), true);
  assert.equal(pidIs(-1, "node"), false);
});

function zip(name, data) {
  const c = deflateRawSync(data), n = Buffer.from(name);
  const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(c.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26);
  const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(8, 10); d.writeUInt32LE(c.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + c.length, 16);
  return Buffer.concat([l, n, c, d, n, e]);
}
test("unzip writes files, and never outside its folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "uz-"));
  unzip(zip("a/b.txt", Buffer.from("hello")), dir);
  assert.equal(readFileSync(join(dir, "a", "b.txt"), "utf8"), "hello");
  assert.throws(() => unzip(zip("../x.txt", Buffer.from("no")), dir), /UNSAFE/);
  rmSync(dir, { recursive: true });
});

test("a cloudflared that cannot be started is reported, not a crash", async () => {
  const { Tunnel } = await import("../src/tunnel.mjs");
  const { mkdtempSync, writeFileSync, chmodSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const d = mkdtempSync(join(tmpdir(), "nod-unit-"));
  process.env.NOD_CLOUDFLARED = join(d, "cloudflared.exe");
  writeFileSync(process.env.NOD_CLOUDFLARED, "not a program");
  chmodSync(process.env.NOD_CLOUDFLARED, 0o644);
  const said = [];
  const t = new Tunnel(d, 1, (m) => said.push(m));
  await Promise.race([t.start().catch((e) => said.push(e.message)), new Promise((r) => setTimeout(r, 1500))]);
  assert.ok(said.some((m) => /did not start|EACCES|UNKNOWN|start/i.test(m)), said.join());
  t.kill?.();
  delete process.env.NOD_CLOUDFLARED;
  rmSync(d, { recursive: true, force: true });
});

test("a new address is looked up only where a \"not there yet\" is not remembered", async () => {
  const dgram = await import("node:dgram"), { inDns } = await import("../src/tunnel.mjs");
  const srv = dgram.createSocket("udp4"); let asked = 0;
  srv.on("message", (q, r) => {
    asked++;
    const a = Buffer.from(q); a[2] = 0x85; // an authoritative answer: twice "no such name", then an address
    if (asked < 3) { a[3] = 3; return srv.send(a, r.port, r.address); }
    a[3] = 0; a[7] = 1; let e = 12; while (q[e]) e += q[e] + 1; // end of the question, without extra records
    a[10] = a[11] = 0;
    srv.send(Buffer.concat([a.subarray(0, e + 5), Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 1, 2, 3, 4])]), r.port, r.address);
  });
  await new Promise((r) => srv.bind(0, "127.0.0.1", r));
  assert.equal(await inDns("new-name.example.com", { servers: ["127.0.0.1:" + srv.address().port] }), true);
  assert.equal(asked, 3);
  srv.close();
  assert.equal(await inDns("new-name.example.com", { servers: [], blind: 1 }), null);
});

test("the phone's keyboard fits what the field takes", () => {
  const src = readFileSync(new URL("../src/phone.html", import.meta.url), "utf8");
  const keysFor = new Function(/const PHONE = .*/.exec(src)[0] + /const keysFor = .*/.exec(src)[0] + "return keysFor;")();
  for (const [label, want] of [["이메일 또는 휴대전화", "email"], ["Email or phone", "email"], ["아이디 또는 전화번호", "text"], ["카카오메일 아이디, 이메일, 전화번호", "email"],
    ["Phone, email, or username", "email"], ["Username or phone number", "text"], ["아이디", "text"], ["휴대폰 번호", "tel"], ["전화번호", "tel"], ["Phone number", "tel"], ["Mobile number", "tel"]]) assert.equal(keysFor(label), want, label);
});

test("every sentence the phone can show has its English", () => {
  const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
  const html = read("phone.html"), at = html.indexOf("const EN = {"), to = html.indexOf("\n  };", at);
  const EN = new Function(html.slice(at, to + 5) + "return EN;")();
  const code = html.slice(html.indexOf("<script>"), at) + html.slice(to);
  const said = [...(code + read("daemon.mjs")).split("\n").filter((l) => !/^\s*\/\/|KO \?|const (PHONE|keysFor|whyLine) /.test(l) || /T\(/.test(l)).join("\n").matchAll(/"([^"\n]*[가-힣][^"\n]*)"/g)].map((m) => m[1])
    .filter((s) => !/^(ko|오후 7:29)$/.test(s));
  assert.ok(said.length > 60);
  assert.deepEqual(said.filter((s) => !EN[s]), []);
  for (const [ko, en] of Object.entries(EN)) { assert.ok(!/[가-힣]/.test(en), en); assert.deepEqual(en.match(/\{\d\}/g), ko.match(/\{\d\}/g), ko); }
});

test("another browser's tool: only with nod's key and never from a web page; whole-browser commands stay out", { skip: process.platform === "win32" && "needs a script that can be run by its name" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "nod-other-")), tool = join(dir, "ego-browser");
  // Stands in for ego lite: keeps the script and says hello the way it would.
  writeFileSync(tool, `#!/usr/bin/env node
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", async () => {
  const at = s.match(/http:\\/\\/127\\.0\\.0\\.1:\\d+\\/[\\w-]+/)[0], post = (u, o, h = {}) => fetch(u, { method: "POST", body: JSON.stringify(o), headers: h }).then((r) => r.status);
  const codes = [await post(at + "/in", {}, { origin: "https://evil.example" }), await post(at.replace(/[^/]+$/, "guess") + "/in", {})];
  await post(at + "/out", [{ hello: {} }]);
  for (;;) { const { bye, list } = await (await fetch(at + "/in", { method: "POST", body: "{}" })).json(); if (list.length) await post(at + "/out", list.map((c) => ({ n: c.n, result: { codes, op: c.op } }))); if (bye) process.exit(); }
});`);
  chmodSync(tool, 0o755);
  process.env.NOD_EGO = tool;
  assert.equal(toolOf("ego"), tool);
  assert.equal(toolOf("ego", { NOD_EGO: join(dir, "missing") }), null);
  const b = new OtherBrowser(dir, "ego", { name: "test" });
  try {
    await b.start();
    assert.deepEqual(await b.bridge.ask("list"), { codes: [403, 403], op: "list" });
    await assert.rejects(b.bridge.ask("cmd", { target: "x", method: "Network.getAllCookies", params: {} }), /NOT_IN_USERS_CHROME/);
  } finally { b.stop(); b.bridge.stop?.(); delete process.env.NOD_EGO; rmSync(dir, { recursive: true, force: true }); }
});
