// The real program and browser, with a phone that does things at the wrong moment: cut off while sending, answering a
// question that is gone, two of a kind at once. The phone speaks nod's own words here, without a page.
// node test/late.mjs [part of a name]: only those.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { killProfile } from "../src/browser.mjs";
import { K } from "../src/keys.mjs";
import { Vault } from "../src/vault.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), DIR = mkdtempSync(join(tmpdir(), "nod-late-")), only = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) try { const v = await f(); if (v) return v; } catch {} return false; };
const need = async (what, f, ms) => { const v = await until(f, ms); if (!v) throw new Error(what); return v; };

const login = (js) => `<h1>로그인</h1><form id=f><p><label for=em>이메일</label> <input id=em name=em></p><p><label for=pw>비밀번호</label> <input id=pw name=pw type=password></p><button>로그인</button></form><script>f.onsubmit=async(e)=>{e.preventDefault();${js}}</script>`;
const P = {
  "/plain": `<h1 id=h>처음</h1><input id=t style="position:absolute;left:0;top:100px;width:300px;height:60px">`,
  "/files": `<input type=file multiple id=m style="position:absolute;left:0;top:0;width:400px;height:200px"><script>m.onchange=async()=>{window.got=(await Promise.all([...m.files].map(async(f)=>f.name+":"+await f.text()))).join()}</script>`,
  "/slow": login("await fetch('/wait');location.href='/home'"),
  "/silent": login("location.reload()"),
  "/home": `<h1>환영합니다</h1><a href=#>로그아웃</a>`,
};
const site = createServer(async (q, r) => { if (q.url === "/wait") await sleep(16500); r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta charset=utf-8><title>${q.url}</title>${P[q.url.split("?")[0]] || ""}`); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_HEADLESS: "1", NOD_DIALOG_MS: "3000", NOD_PORT: String(44200 + Math.floor(Math.random() * 700)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const raw = async (path, body) => {
  const c = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
  const r = await fetch(`http://127.0.0.1:${c.port}${path}`, { method: body === undefined ? "GET" : "POST", headers: { authorization: "Bearer " + c.token }, body });
  return { code: r.status, ...(await r.json()) };
};
const api = (path, body) => raw(path, body && JSON.stringify(body));
await need("daemon", async () => (await api("/api/status?quick")).code === 200, 30000);
const BROWSER = `http://127.0.0.1:${(await api("/api/cdp")).port}`, pb = await chromium.connectOverCDP(BROWSER);
const watched = new WeakSet();
const page = (path) => need("page " + path, () => pb.contexts()[0].pages().find((x) => { if (!watched.has(x)) { watched.add(x); x.on("dialog", () => {}); } return x.url() === SITE + path; })); // its questions are for the phone
const later = (p, js) => p.evaluate((x) => { setTimeout(() => eval(x), 50); }, js);

// A phone: what it was told is in "heard"; pictures are counted, and acknowledged only when "seeing".
class Phone {
  constructor(link) { this.url = new URL(link); this.device = K.b64u(crypto.getRandomValues(new Uint8Array(24))); this.seeing = true; }
  async join() {
    const k = (this.k ||= await K.derive(this.url.hash.slice(3))), ws = (this.ws = new WebSocket(`ws://${this.url.host}/ws`));
    let conn = null, q = Promise.resolve();
    ws.binaryType = "arraybuffer"; this.heard = []; this.pictures = 0; this.seq = 0;
    this.send = (m) => (q = q.then(async () => ws.send(await K.seal(k, "p", conn, ++this.seq, m))));
    ws.onmessage = async ({ data }) => {
      if (typeof data !== "string") { this.pictures++; if (this.seeing) this.send({ op: "seen" }); return; }
      if (!conn) { conn = JSON.parse(data).n; ws.send(JSON.stringify({ id: k.id, proof: await K.prove(k, conn) })); this.send({ op: "hello", device: this.device }); return; }
      this.heard.push((await K.open(k, "c", conn, data)).msg);
    };
    await this.hears("state");
    return this;
  }
  hears(t, n = 1, ms) { return need("phone: " + t, () => this.heard.filter((m) => m.t === t)[n - 1], ms); }
  cut() { this.ws.close(); return sleep(300); }
}
const results = [];
async function t(name, f) {
  if (only && !name.includes(only)) return;
  const tabs = new Set((await api("/api/cdp").catch(() => ({}))) && pb.contexts()[0].pages());
  let ok = false, note = "";
  try { note = (await f()) || ""; ok = true; } catch (e) { note = String(e.stack).split("\n").slice(0, 3).join(" "); }
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${note ? " · " + note : ""}`);
  for (const s of (await api("/api/status")).sessions || []) await api("/api/cancel", { id: s.id });
  for (const p of pb.contexts()[0].pages()) if (!tabs.has(p)) await p.close().catch(() => {});
}
const same = (got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${JSON.stringify(got)} instead of ${JSON.stringify(want)}`); };
const link = async (path) => { const a = await api("/api/ask", { open: SITE + path, noSaved: true }); return { p: await new Phone(a.link).join(), site: await page(path), a }; };
const tap = async (p, s, x, y) => { const [w, h] = await s.evaluate(() => [innerWidth, innerHeight]); return p.send({ op: "tap", i: 1, x: x / w, y: y / h }); };
const b64 = (s) => Buffer.from(s).toString("base64");

await t("파일을 보내다 끊기고 다시 보내면 처음부터 새로 받음", async () => {
  const { p, site } = await link("/files");
  await tap(p, site, 50, 20); await p.hears("file");
  await p.send({ op: "file", i: 0, name: "a.txt", data: b64("half"), end: false }); await sleep(300);
  await p.cut(); await p.join();
  await p.send({ op: "file", i: 0, name: "a.txt", data: b64("whole"), end: true });
  same(await need("파일", () => site.evaluate(() => window.got)), "a.txt:whole");
});
await t("파일이 너무 많으면 말해 주고, 다음 것은 제대로 받음", async () => {
  const { p, site } = await link("/files");
  await tap(p, site, 50, 20); await p.hears("file");
  for (let i = 0; i < 22; i++) await p.send({ op: "file", i, name: i + ".txt", data: b64("x"), end: i === 21 });
  if (!(await p.hears("notice")).text.includes("20개")) throw new Error("다른 말");
  await tap(p, site, 50, 20); await p.hears("file", 2);
  await p.send({ op: "file", i: 0, name: "b.txt", data: b64("b"), end: true });
  same(await need("파일", () => site.evaluate(() => window.got)), "b.txt:b");
});
await t("늦은 답은 다른 질문의 답이 되지 않음", async () => {
  const { p, site } = await link("/plain");
  await later(site, "window.a=confirm('하나');window.b=confirm('둘');window.c=confirm('셋')");
  const one = await p.hears("ask"), two = await p.hears("ask", 2);
  await p.send({ op: "dialog", n: one.n, ok: true });
  const three = await p.hears("ask", 3); await p.send({ op: "dialog", n: three.n, ok: true });
  same(await need("답", () => site.evaluate(() => window.c !== undefined && [a, b, c])), [false, false, true]);
  same([one.text, two.text, three.text], ["하나", "둘", "셋"]);
});
await t("번호를 모르는 옛 휴대폰 화면: 답은 물어본 순서대로", async () => {
  const { p, site } = await link("/plain");
  await later(site, "window.a=confirm('하나');window.b=confirm('둘')");
  await p.hears("ask"); await p.hears("ask", 2);
  await p.send({ op: "dialog", ok: true }); // to the first, which is gone
  await sleep(500); await p.send({ op: "dialog", ok: false });
  same(await need("답", () => site.evaluate(() => window.b !== undefined && [a, b])), [false, false]);
  await later(site, "window.d=confirm('셋')"); await p.hears("ask", 3); await p.send({ op: "dialog", ok: true });
  same(await need("답", () => site.evaluate(() => window.d !== undefined && [d])), [true]);
});
await t("질문이 떠 있는 동안에도 기다리던 화면이 나감", async () => {
  const { p, site } = await link("/plain");
  await sleep(1000); p.seeing = false; const n = p.pictures;
  for (const c of ["red", "green", "blue", "gold"]) { await site.evaluate((c) => { document.body.style.background = c; }, c); await sleep(300); }
  same(p.pictures, n + 2);
  await later(site, "window.a=confirm('?')"); await p.hears("ask");
  await p.send({ op: "seen" }); await p.send({ op: "seen" });
  await need("화면이 안 나감", () => p.pictures === n + 3, 1500);
});
await t("같은 탭을 동시에 둘이 부탁해도 링크는 하나", async () => {
  const { id: tab } = await api("/api/open", { url: SITE + "/plain" });
  const l = await Promise.all([1, 2, 3].map(() => api("/api/ask", { tab })));
  same(new Set(l.map((x) => x.id)).size, 1); same((await api("/api/status")).sessions.length, 1);
});
await t("nod run이 연 사이트의 창은 닫히고, 무엇이었는지 알려 줌", async () => {
  const { id: tab } = await api("/api/open", { url: SITE + "/plain" }), run = (js) => api("/api/page", { tab, what: "run", js });
  await page("/plain");
  let r = await run("confirm('지울까요?')"); same([r.code, r.value, r.windows], [200, false, [{ type: "confirm", text: "지울까요?", ok: false }]]);
  r = await run("alert('안내'), 7"); same([r.code, r.value, r.windows?.[0]?.text], [200, 7, "안내"]);
  r = await api("/api/page", { tab, what: "read" }); same([r.code, r.windows], [200, []]);
  await run("setTimeout(()=>{window.z=confirm('정말요?')},4000),1"); await sleep(5000); // it asks when the command is long over
  r = await run("window.z"); same([r.code, r.value, r.windows], [200, false, [{ type: "confirm", text: "정말요?", ok: false }]]);
});
await t("너무 긴 명령과 깨진 명령은 거절함", async () => {
  const { id: tab } = await api("/api/open", { url: SITE + "/plain" });
  const r = await api("/api/page", { tab, what: "run", js: "1//" + "x".repeat(150000) }); same([r.code, r.error], [413, "too-long"]);
  same((await raw("/api/page", '{"what":"ru')).code, 400);
});
await t("컴퓨터 창이 열려 있을 때 다시 부르면 그 창을 기다림", async () => {
  const ask = (more) => api("/api/by-hand", { url: SITE + "/plain?hand", timeout: 1, ...more }), open = async () => (await (await fetch(BROWSER + "/json/list")).json()).filter((x) => x.url === SITE + "/plain?hand");
  let r = await ask(); same([r.code, r.open, r.again], [200, true, false]);
  r = await ask(); same([r.code, r.open, r.again], [200, true, true]); same((await open()).length, 1);
  same((await api("/api/open", { url: SITE + "/home" })).code, 409);
  await fetch(`${BROWSER}/json/close/${(await open())[0].id}`);
  await need("닫힌 줄 모름", async () => (await ask({ wait: true })).open === false); same((await open()).length, 0);
});
const vault = new Vault(DIR), signIn = async (path) => { await vault.save(SITE, { user: "someone", pass: "Pw-nod-late" }); const r = await api("/api/ask", { open: SITE + path }); return [r.saved, (await vault.list())[0].bad]; };
await t("저장된 로그인: 느린 사이트는 틀린 것이 아님", async () => same(await signIn("/slow"), ["done", false]));
await t("저장된 로그인: 말없이 다시 묻는 사이트에는 한 번만", async () => same(await signIn("/silent"), ["wrong", true]));

await vault.reset();
await pb.close().catch(() => {});
daemon.kill();
killProfile(join(DIR, "browser-profile"));
site.close(); site.closeAllConnections();
await sleep(1000);
if (results.includes(false)) console.log(readFileSync(join(DIR, "daemon.log"), "utf8").split("\n").slice(-25).join("\n"));
try { rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.includes(false) ? 1 : 0);
