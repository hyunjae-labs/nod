// The same person opens the link again in another window: a private tab is a new phone to nod every time. When may that
// window go on, and when must it stay out? Raw connections play the phones, so that the internet connection each one
// comes from can be chosen (as Cloudflare reports it); real phone pages check what is seen on the screen.
import { chromium, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, killProfile } from "../src/browser.mjs";
import { K } from "../src/keys.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-again-"));
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await sleep(100); } return false; };

const site = createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta charset=utf-8><title>시험</title><body><form onsubmit="event.preventDefault()"><label for=em>이메일</label><input id=em type=email style="position:absolute;left:10px;top:40px;width:200px;height:30px"><label for=pw>비밀번호</label><input id=pw type=password style="position:absolute;left:10px;top:140px;width:200px;height:30px"><button style="position:absolute;left:10px;top:240px;width:200px;height:30px">로그인</button></form>`); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_HEADLESS: "1", NOD_PORT: String(46000 + Math.floor(Math.random() * 900)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
let daemon;
const start = () => { daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" }); };
start();
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
let n = 0;
const ask = async () => { const r = await cli("ask", "--open", `${SITE}/p${++n}`, "--no-wait"); return { link: (r.out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id: (r.out.match(/nod wait (\S+)/) || [])[1], path: "/p" + n }; };

const HOME = "203.0.113.7", ELSEWHERE = "198.51.100.9";
async function phone(link, name, ip) {
  const k = await K.derive(link.split("#k=")[1]);
  const ws = new WebSocket(new URL(link).origin.replace(/^http/, "ws") + "/ws", { headers: ip ? { "cf-connecting-ip": ip } : {} });
  const o = { got: [], closed: 0, seq: 0 };
  o.send = async (msg) => ws.send(await K.seal(k, "p", o.conn, ++o.seq, msg));
  o.leave = async () => { ws.close(); await until(() => o.closed); await sleep(300); };
  o.act = async (msg) => { await o.send(msg); await sleep(700); };
  ws.onclose = (e) => { o.closed = e.code || 1; };
  ws.onmessage = async (m) => {
    if (typeof m.data !== "string") return;
    const d = JSON.parse(m.data);
    if (d.t === "nonce") { o.conn = d.n; ws.send(JSON.stringify({ id: k.id, proof: await K.prove(k, d.n) })); return o.send({ op: "hello", device: name.repeat(32) }); }
    if (d.t) return o.got.push(d);
    o.got.push((await K.open(k, "c", o.conn, m.data)).msg);
  };
  await until(() => o.got.length || o.closed);
  o.out = o.got.some((m) => m.why === "other-phone");
  o.in = !o.out && o.got.some((m) => m.t === "state");
  return o;
}
const typed = { op: "edit", s: "me" };
const live = async (p) => { await p.act({ op: "screen" }); await until(() => p.got.some((m) => m.t === "state" && m.step === "screen")); };

try {
  await until(async () => (await cli("status")).code === 0, 30000);
  let pb;
  const connect = async () => {
    const control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
    const cdp = await (await fetch(`http://127.0.0.1:${control.port}/api/cdp`, { headers: { authorization: "Bearer " + control.token } })).json();
    pb = await chromium.connectOverCDP(`http://127.0.0.1:${cdp.port}`);
  };
  await connect();
  const page = (path) => pb.contexts()[0].pages().find((p) => p.url().startsWith(SITE + path));
  const spot = async (path, sel) => page(path).evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: (r.left + 20) / innerWidth, y: (r.top + 10) / innerHeight }; }, sel);

  { // only looked, nothing typed
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    check("처음 여는 창은 들어감", one.in);
    await live(one);
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    const early = await phone(a.link, "B", HOME);
    check("먼저 연 창을 보고 있으면 같은 인터넷이어도 막음", early.out && !one.closed);
    await one.leave();
    const two = await phone(a.link, "B", ELSEWHERE);
    check("칸만 눌러 보고 닫았으면 다른 인터넷에서도 이어서 됨", two.in);
    await two.act({ op: "scroll", dy: 1 });
    await two.leave();
    const three = await phone(a.link, "C");
    check("그 뒤에 또 새 창으로 열어도 됨(인터넷을 몰라도)", three.in);
    await three.leave();
    await cli("cancel", a.id);
  }
  { // something was typed
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    await live(one);
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    await one.act(typed);
    check("(대조) 넣은 글자가 실제로 들어감", (await page(a.path).inputValue("#em")) === "me");
    const early = await phone(a.link, "B", HOME);
    check("입력한 창을 보고 있으면 막음", early.out && !one.closed);
    await one.act({ op: "away", on: true });
    const far = await phone(a.link, "B", ELSEWHERE);
    check("입력한 뒤에는 다른 인터넷이면 막음", far.out && !far.in && !one.closed);
    const blind = await phone(a.link, "B");
    check("입력한 뒤에는 인터넷을 모르면 막음", blind.out && !blind.in);
    const near = await phone(a.link, "B", HOME);
    check("먼저 연 창이 뒤로 가 있고 같은 인터넷이면 이어서 됨", near.in);
    check("그때 먼저 연 창은 닫힘", await until(() => one.closed === 4001, 3000), String(one.closed));
    check("넣은 글자가 그대로 있음", (await page(a.path).inputValue("#em")) === "me");
    const back = await phone(a.link, "A", HOME);
    check("이어 쓰는 창을 보고 있으면 옛 창이 빼앗지 못함", back.out && !near.closed);
    await near.leave();
    const restarted = daemon; daemon = null;
    restarted.kill();
    await until(() => restarted.exitCode !== null || restarted.signalCode !== null);
    start();
    await until(async () => (await cli("status")).code === 0, 30000);
    check("nod를 다시 켜도 다른 인터넷이면 막음", (await phone(a.link, "C", ELSEWHERE)).out);
    const after = await phone(a.link, "C", HOME);
    check("nod를 다시 켜도 같은 인터넷이면 이어서 됨", after.in);
    await after.leave();
    check("기록과 저장 파일에 인터넷 주소가 없음", ![HOME, ELSEWHERE].some((ip) => readFileSync(join(DIR, "daemon.log"), "utf8").includes(ip) || readFileSync(join(DIR, "sessions.json"), "utf8").includes(ip)));
    await cli("cancel", a.id); // nobody gets hold of the browser while a link is in use
    await pb.close().catch(() => {});
    await connect();
  }
  { // a phone that changes the end of its IPv6 address by itself
    const a = await ask();
    const one = await phone(a.link, "A", "2001:db8:1:2:aaaa::1");
    await live(one);
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    await one.act(typed);
    await one.leave();
    check("IPv6: 다른 통신망이면 막음", (await phone(a.link, "B", "2001:db8:1:3::1")).out);
    const same = await phone(a.link, "B", "2001:db8:1:2:bbbb:cccc:dddd:eeee");
    check("IPv6: 같은 통신망이면 뒷자리가 바뀌어도 이어서 됨", same.in);
    await same.leave();
  }
  { // a button pressed, and a page that moved on by itself (an approval in an app)
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    await live(one);
    await one.act({ op: "tap", ...(await spot(a.path, "button")), i: 1 });
    await one.leave();
    check("단추를 눌렀으면 다른 인터넷에서는 막음", (await phone(a.link, "B", ELSEWHERE)).out);
    const b = await ask();
    const two = await phone(b.link, "A", HOME);
    await two.act({ op: "scroll", dy: 1 });
    await two.leave();
    await page(b.path).goto(`${SITE}${b.path}/inside`);
    check("화면이 저절로 다음으로 넘어갔으면 다른 인터넷에서는 막음", (await phone(b.link, "B", ELSEWHERE)).out);
    check("같은 인터넷이면 이어서 됨", (await phone(b.link, "B", HOME)).in);
  }
  { // two real windows of one phone, as with private tabs in Safari
    const a = await ask();
    const browser = await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
    const open = async () => { const p = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage(); await p.goto(a.link); return p; };
    const hide = (p, on) => p.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, on);
    const sees = (p, id) => p.waitForSelector(`#${id}:not([hidden])`, { timeout: 15000 }).then(() => true, () => false);
    const first = await open();
    await sees(first, "s-card");
    await first.click("#card-screen");
    await sees(first, "s-screen");
    await first.click("#screen-card");
    await sees(first, "s-card");
    const blocked = await open();
    check("막힌 창은 무엇을 하면 되는지 말해 줌", (await sees(blocked, "s-end")) && (await blocked.textContent("#end-p")).includes("새 링크를 달라고"));
    await hide(first, true);
    await blocked.reload();
    check("먼저 연 탭이 뒤로 가면, 막혔던 창을 새로 고쳐 이어서 됨", await sees(blocked, "s-card"));
    await blocked.click("#card-screen");
    await sees(blocked, "s-screen");
    check("먼저 연 탭은 다른 창에서 하고 있다고 말함", (await sees(first, "s-end")) && (await first.textContent("#end-h")).includes("다른 창에서"));
    await browser.close();
  }
  { // a connection that dies behind another window does not come back by itself and take the link away
    const a = await ask();
    const browser = await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
    const p = await (await browser.newContext({ locale: "ko-KR" })).newPage();
    await p.addInitScript(() => { const W = WebSocket; window.__opened = 0; window.WebSocket = class extends W { constructor(...x) { super(...x); window.__opened++; window.__ws = this; } }; });
    await p.goto(a.link);
    await p.waitForSelector("#s-card:not([hidden])");
    const set = (h) => p.evaluate((on) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => on }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (on ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, h);
    await set(true);
    await p.evaluate(() => window.__ws.close());
    await sleep(3000);
    check("뒤에 있는 창은 끊겨도 스스로 다시 붙지 않음", (await p.evaluate(() => window.__opened)) === 1);
    await set(false);
    check("그 창으로 돌아오면 바로 다시 이어짐", await until(async () => (await p.evaluate(() => window.__opened)) === 2 && (await p.evaluate(() => window.__ws.readyState)) === 1 && (await p.isVisible("#s-card")), 8000));
    await browser.close();
  }
  await pb.close().catch(() => {});
} catch (e) {
  check("진행 중 오류: " + String(e.stack).split("\n").slice(0, 3).join(" "), false);
} finally {
  daemon?.kill();
  killProfile(join(DIR, "browser-profile"));
  site.close();
  await sleep(800);
  try { if (results.includes(false)) console.log(readFileSync(join(DIR, "daemon.log"), "utf8")); } catch {}
  try { rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
}
console.log(results.every(Boolean) ? `all passed (${results.length})` : `${results.filter((x) => !x).length} failed`);
process.exit(results.every(Boolean) ? 0 : 1);
