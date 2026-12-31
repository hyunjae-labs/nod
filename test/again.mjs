// The same person opens the link again in another window: a private tab is a new phone to nod every time. When may that
// window go on, and when must it stay out? Raw connections play the phones, so that the internet connection each one
// comes from can be chosen (as Cloudflare reports it); real phone pages check what is seen on the screen.
// Runs in nod's own browser. E2E_AT=chrome | aside | ego: only what depends on the browser, in a tab there.
// PHONE_ENGINE=webkit: the phone pages in Safari's engine.
import { chromium, webkit, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cftExe, fetchBrowser } from "../src/fetchbrowser.mjs";
import { killProfile } from "../src/browser.mjs";
import { OTHERS, toolOf } from "../src/others.mjs";
import { K } from "../src/keys.mjs";
import { launchChrome } from "./launch.mjs";

const KIND = process.env.E2E_AT || "", AT = KIND ? ["--" + KIND] : [];
if (OTHERS[KIND] && !toolOf(KIND)) { console.log("skipped: " + OTHERS[KIND].name + " is not on this computer"); process.exit(0); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), DIR = mkdtempSync(join(tmpdir(), "nod-again-")), NAME = "nod test " + process.pid;
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await sleep(100); } return false; };

// A login page. Told to, it goes on without anybody touching it, as after an approval in an app: to another address
// ("next"), or in the same one ("swap").
const FORM = `<form onsubmit="event.preventDefault()"><label for=em>이메일</label><input id=em type=email oninput="fetch('/wrote'+location.pathname+'?'+this.value)" style="position:absolute;left:10px;top:40px;width:200px;height:30px"><label for=pw>비밀번호</label><input id=pw type=password style="position:absolute;left:10px;top:140px;width:200px;height:30px"><button style="position:absolute;left:10px;top:240px;width:200px;height:30px">로그인</button></form><script>fetch("/size?" + innerWidth + "x" + innerHeight)</script>`;
const POLL = `<script>const look = setInterval(async () => { const t = await (await fetch("/told" + location.pathname)).text(); if (!t) return; clearInterval(look); if (t === "next") location.href = location.pathname + "/inside"; else { document.body.innerHTML = "<h1>받은 메일</h1><p>안녕하세요"; fetch("/swapped" + location.pathname); } }, 300)</script>`;
const told = new Map(), seen = new Set();
let size = [1, 1]; // of the page opened last, as it says itself: nobody can look into the user's own browser
const spotAt = (top) => ({ x: 110 / size[0], y: (top + 15) / size[1] });
const site = createServer((q, r) => {
  r.setHeader("content-type", "text/html; charset=utf-8");
  seen.add(q.url);
  if (q.url.startsWith("/size?")) size = q.url.slice(6).split("x").map(Number);
  if (q.url.startsWith("/told/")) return r.end(told.get(q.url.slice(5)) || "");
  if (/^\/w.*inside$/.test(q.url)) { r.write("<!doctype html><meta charset=utf-8><title>시험</title><body><h1>받은 메일</h1>"); return setTimeout(() => r.end("<p>안녕하세요"), 6000); } // takes long to load
  r.end(`<!doctype html><meta charset=utf-8><title>시험</title><body>${/inside$/.test(q.url) ? "<h1>받은 메일</h1>" : FORM + (/^\/[mw]/.test(q.url) ? POLL : "")}`);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const cft = process.env.NOD_CFT || (existsSync(cftExe(join(homedir(), ".nod")) || "") ? cftExe(join(homedir(), ".nod")) : KIND ? await fetchBrowser(DIR) : "");
const env = { ...process.env, NOD_DIR: DIR, NOD_NAME: NAME, NOD_NO_TUNNEL: "1", NOD_HEADLESS: "1", NOD_SETTLE_MS: "1500", NOD_PORT: String(46000 + Math.floor(Math.random() * 900)), ...(cft ? { NOD_CFT: cft } : {}) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
let daemon, users;
const start = () => { daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" }); };
start();
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
let n = 0;
const links = [];
const ask = async (kind = "p") => {
  const path = `/${kind}${++n}`, { out } = await cli("ask", "--open", SITE + path, ...AT, "--no-wait");
  const a = { path, link: (out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id: (out.match(/nod wait (\S+)/) || [])[1] };
  if (!a.link) throw new Error("no link: " + out);
  links.push(a);
  return a;
};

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
    const { msg } = await K.open(k, "c", o.conn, m.data);
    if (msg.t !== "pong") o.got.push(msg); // "connected", before the page has been read
  };
  await until(() => o.got.length || o.closed);
  o.out = o.got.some((m) => m.why === "other-phone");
  o.in = !o.out && o.got.some((m) => m.t === "state");
  return o;
}
const typed = { op: "edit", s: "me" }, scrolled = { op: "scroll", dy: 1 };
// The page goes on by itself while the first window only looked at it.
const goesOn = async (a, how) => { told.set(a.path, how); const ok = await until(() => seen.has(how === "next" ? a.path + "/inside" : "/swapped" + a.path)); await sleep(500); return ok; };

// ---- in every browser
async function everywhere() {
  { // opened and only looked at: as before, any window may take it, also from KakaoTalk's browser to Safari
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    check("처음 여는 창은 들어감", one.in);
    const two = await phone(a.link, "B", ELSEWHERE);
    check("열어 보기만 한 링크는 다른 창이 바로 이어받음", two.in && (await until(() => one.closed === 4001, 3000)), JSON.stringify(two.got).slice(0, 200));
    await two.act(scrolled);
    await two.leave();
    check("움직여 보고 닫았어도 화면이 그대로면 다른 인터넷에서 이어서 됨", (await phone(a.link, "C", ELSEWHERE + "9")).in);
  }
  for (const [how, name] of [["next", "화면이 저절로 다음 주소로 넘어갔으면"], ["swap", "주소는 그대로인데 화면만 저절로 바뀌었으면"]]) {
    const a = await ask("m");
    const one = await phone(a.link, "A", HOME);
    await sleep(4500); // longer than a page may take to build itself up
    check(`(대조) ${name}: 넘어감`, one.in && (await goesOn(a, how)));
    const far = await phone(a.link, "B", ELSEWHERE);
    check(`${name}: 보기만 했어도 다른 인터넷에서는 막음`, far.out && !far.in && !one.closed, JSON.stringify(far.got).slice(0, 200));
    check(`${name}: 첫 창을 보고 있으면 같은 인터넷이어도 막음`, (await phone(a.link, "B", HOME)).out && !one.closed);
    await one.leave();
    check(`${name}: 첫 창을 닫아도 다른 인터넷에서는 막음`, (await phone(a.link, "B", ELSEWHERE)).out);
    check(`${name}: 첫 창을 닫으면 같은 인터넷에서 이어서 됨`, (await phone(a.link, "B", HOME)).in);
  }
  {
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    await one.act({ op: "tap", ...spotAt(40), i: 1 });
    await one.act({ op: "edit", s: "me@example.com" });
    check("(대조) 넣은 아이디가 사이트에 실제로 들어감", await until(() => seen.has(`/wrote${a.path}?me@example.com`), 5000));
    await one.act({ op: "tap", ...spotAt(240), i: 2 });
    await one.leave();
    check("넣어 보냈으면 다른 인터넷에서는 막음", (await phone(a.link, "B", ELSEWHERE)).out);
    check("넣어 보냈어도 같은 인터넷이면 이어서 됨", (await phone(a.link, "B", HOME)).in);
  }
}

// ---- in nod's own browser, where the test can look into the page
async function closely() {
  let pb;
  const connect = async () => {
    const control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
    const cdp = await (await fetch(`http://127.0.0.1:${control.port}/api/cdp`, { headers: { authorization: "Bearer " + control.token } })).json();
    pb = await chromium.connectOverCDP(`http://127.0.0.1:${cdp.port}`);
  };
  const free = async () => { for (const a of links.splice(0)) await cli("cancel", a.id); }; // nobody gets hold of the browser while a link is in use
  await free();
  await connect();
  const page = (path) => pb.contexts()[0].pages().find((p) => p.url().startsWith(SITE + path));
  const spot = async (path, sel) => page(path).evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: (r.left + 20) / innerWidth, y: (r.top + 10) / innerHeight }; }, sel);

  { // only looked, nothing typed
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    const early = await phone(a.link, "B", HOME);
    check("먼저 연 창을 보고 있으면 같은 인터넷이어도 막음", early.out && !one.closed);
    await one.leave();
    const two = await phone(a.link, "B", ELSEWHERE);
    check("칸만 눌러 보고 닫았으면 다른 인터넷에서도 이어서 됨", two.in);
    await two.act(scrolled);
    await two.leave();
    const three = await phone(a.link, "C");
    check("그 뒤에 또 새 창으로 열어도 됨(인터넷을 몰라도)", three.in);
    await three.leave();
  }
  { // something was typed
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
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
    const old = daemon;
    old.kill();
    await until(() => old.exitCode !== null || old.signalCode !== null);
    start();
    await until(async () => (await cli("status")).code === 0, 30000);
    check("nod를 다시 켜도 다른 인터넷이면 막음", (await phone(a.link, "C", ELSEWHERE)).out);
    const after = await phone(a.link, "C", HOME);
    check("nod를 다시 켜도 같은 인터넷이면 이어서 됨", after.in);
    await after.leave();
    check("기록과 저장 파일에 인터넷 주소가 없음", ![HOME, ELSEWHERE].some((ip) => readFileSync(join(DIR, "daemon.log"), "utf8").includes(ip) || readFileSync(join(DIR, "sessions.json"), "utf8").includes(ip)));
    await free();
    await pb.close().catch(() => {});
    await connect();
  }
  { // shut out, the user asks for a new link: it has to be one that lets them in, to the page as it is
    const a = await ask(), again = async () => { const { out } = await cli("ask", "--match", a.path, "--no-wait"); return { out, link: out.match(/https?:\/\/\S+#k=\S+/)?.[0], id: out.match(/nod wait (\S+)/)?.[1] }; };
    check("아직 안 연 링크를 또 부탁하면 같은 링크", (await again()).link === a.link);
    const waiting = cli("wait", a.id, "--timeout", "60");
    const one = await phone(a.link, "A", HOME);
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    await one.act(typed);
    const busy = await again();
    check("보고 있는 링크를 또 부탁하면 같은 링크이고, 지금 열려 있다고 알림", busy.link === a.link && /open in a window right now/.test(busy.out) && !one.closed, busy.out);
    await one.leave();
    check("(대조) 다른 인터넷이라 막힘", (await phone(a.link, "B", ELSEWHERE)).out);
    const b = await again();
    check("막힌 뒤 또 부탁하면 새 링크가 나오고 까닭을 알림", b.link && b.link !== a.link && /new one for the same page/.test(b.out), b.out);
    const old = await phone(a.link, "A", HOME);
    check("옛 링크는 처음 창에서도 더는 안 됨", !old.in && old.got.some((m) => m.t === "deny"), JSON.stringify(old.got));
    const two = await phone(b.link, "B", ELSEWHERE);
    check("새 링크로 들어가고, 넣은 글자가 그대로 있음", two.in && (await page(a.path).inputValue("#em")) === "me");
    await two.act({ op: "done" });
    const [w1, w2] = await Promise.all([waiting, cli("wait", b.id, "--timeout", "30")]);
    check("옛 링크를 기다리던 wait도 새 링크가 끝날 때 함께 끝남", w1.code === 0 && w2.code === 0, w1.out + w2.out);
  }
  { // a phone that changes the end of its IPv6 address by itself
    const a = await ask();
    const one = await phone(a.link, "A", "2001:db8:1:2:aaaa::1");
    await one.act({ op: "tap", ...(await spot(a.path, "#em")), i: 1 });
    await one.act(typed);
    await one.leave();
    check("IPv6: 다른 통신망이면 막음", (await phone(a.link, "B", "2001:db8:1:3::1")).out);
    const same = await phone(a.link, "B", "2001:db8:1:2:bbbb:cccc:dddd:eeee");
    check("IPv6: 같은 통신망이면 뒷자리가 바뀌어도 이어서 됨", same.in);
    await same.leave();
  }
  { // a button pressed, and a phone that changes from Wi-Fi to mobile data
    const a = await ask();
    const one = await phone(a.link, "A", HOME);
    await one.act({ op: "tap", ...(await spot(a.path, "button")), i: 1 });
    await one.leave();
    check("단추를 눌렀으면 다른 인터넷에서는 막음", (await phone(a.link, "B", ELSEWHERE)).out);
    const moved = await phone(a.link, "A", ELSEWHERE);
    check("같은 창은 인터넷이 바뀌어도 그대로 이어짐", moved.in);
    await moved.leave();
    check("그 창이 쓰던 두 번째 인터넷에서도 새 창이 이어서 됨", (await phone(a.link, "B", ELSEWHERE)).in);
  }
  await pb.close().catch(() => {});
}

// ---- what is seen on the phone
async function onScreen() {
  const browser = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : await launchChrome({ otherwise: cft });
  const sees = (p, id) => p.waitForSelector(`#${id}:not([hidden])`, { timeout: 15000 }).then(() => true, () => false);
  const drawn = async (p) => (await sees(p, "s-screen")) && (await p.waitForSelector("#shot-wait", { state: "hidden", timeout: 15000 }).then(() => true, () => false));
  const hide = (p, on) => p.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, on);
  const open = async (link) => {
    const p = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
    await p.addInitScript(() => { const W = WebSocket; window.__opened = 0; window.WebSocket = class extends W { constructor(...x) { super(...x); window.__opened++; window.__ws = this; } }; });
    await p.goto(link);
    return p;
  };
  try {
    { // two windows of one phone, as with private tabs in Safari
      const a = await ask(), first = await open(a.link);
      await drawn(first);
      const i = await first.locator("#shot-img").boundingBox(), em = spotAt(40);
      await first.touchscreen.tap(i.x + em.x * i.width, i.y + em.y * i.height); // it has done something: opened only, any window may take the link
      check("(대조) 첫 창에서 칸을 누르면 자판이 뜸", await until(() => first.evaluate(() => document.activeElement.id === "typer"), 5000));
      await sleep(700);
      const blocked = await open(a.link);
      check("막힌 창은 무엇을 하면 되는지 말해 줌", (await sees(blocked, "s-end")) && (await blocked.textContent("#end-p")).includes("새 링크를 달라고"));
      if (process.env.E2E_SHOT) await blocked.screenshot({ path: process.env.E2E_SHOT });
      await hide(first, true);
      await blocked.reload();
      check("먼저 연 탭이 뒤로 가면, 막혔던 창을 새로 고쳐 이어서 됨", await drawn(blocked));
      check("먼저 연 탭은 다른 창에서 하고 있다고 말함", (await sees(first, "s-end")) && (await first.textContent("#end-h")).includes("다른 창에서"));
    }
    { // a connection that dies behind another window does not come back by itself and take the link away
      const a = await ask(), p = await open(a.link);
      await drawn(p);
      await hide(p, true);
      await p.evaluate(() => window.__ws.close());
      await sleep(3000);
      check("뒤에 있는 창은 끊겨도 스스로 다시 붙지 않음", (await p.evaluate(() => window.__opened)) === 1);
      await hide(p, false);
      check("그 창으로 돌아오면 바로 다시 이어짐", await until(async () => (await p.evaluate(() => window.__opened)) === 2 && (await p.evaluate(() => window.__ws.readyState)) === 1 && (await p.isVisible("#s-screen")), 8000));
    }
    { // back from the app that approved the login: the line is found dead only then, and the next page is still loading
      const a = await ask("w"), p = await open(a.link);
      await drawn(p);
      await p.evaluate(() => { const l = document.getElementById("s-lost"); window.__lost = 0; new MutationObserver(() => { if (!l.hidden) window.__lost++; }).observe(l, { attributes: true }); });
      await hide(p, true);
      check("(대조) 다녀오는 사이 다음 화면으로 넘어감", await goesOn(a, "next"));
      await hide(p, false);
      await p.evaluate(() => window.__ws.close());
      check("돌아와서 다시 이어짐", await until(async () => (await p.evaluate(() => window.__opened)) === 2 && (await p.evaluate(() => window.__ws.readyState)) === 1, 8000));
      await sleep(4500);
      check("다음 화면이 늦게 떠도 '잠깐 끊겼어요'는 안 보임", (await p.evaluate(() => window.__lost)) === 0);
    }
    { // everything stands still right after the line broke, as in a phone that shows another app
      const a = await ask(), p = await open(a.link);
      await drawn(p);
      await p.evaluate(() => { const l = document.getElementById("s-lost"); window.__lost = 0; new MutationObserver(() => { if (!l.hidden) window.__lost++; }).observe(l, { attributes: true }); window.__ws.addEventListener("close", () => setTimeout(() => { const t = Date.now(); while (Date.now() - t < 4000); }, 0)); window.__ws.close(); });
      await sleep(6000);
      check("멈췄다 깨어나도 '잠깐 끊겼어요' 없이 이어짐", (await p.evaluate(() => window.__lost)) === 0 && (await p.evaluate(() => window.__ws.readyState)) === 1);
    }
  } finally { await browser.close(); }
}

try {
  await until(async () => (await cli("status")).code === 0, 40000);
  if (KIND === "chrome") {
    await cli("chrome");
    users = spawn(cft, [`--user-data-dir=${join(DIR, "users")}`, "--no-first-run", "--no-default-browser-check", "--headless=new", ...(process.platform === "darwin" ? ["--use-mock-keychain"] : ["--password-store=basic"]), ...(process.platform === "linux" ? ["--no-sandbox"] : []), `--load-extension=${join(DIR, "chrome-extension")}`, "about:blank"], { stdio: "ignore" });
    check("크롬이 연결됨", await until(async () => (await cli("chrome")).code === 0, 40000));
  }
  await everywhere();
  if (!KIND) { await closely(); await onScreen(); }
} catch (e) {
  check("진행 중 오류: " + String(e.stack).split("\n").slice(0, 3).join(" "), false);
}
for (const a of links) await cli("cancel", a.id);
if (OTHERS[KIND]) for (let i = 1; i <= n; i++) for (const k of ["p", "m"]) await cli("close", ...AT, "--match", `${SITE}/${k}${i}`);
if (results.includes(false)) try { console.log(readFileSync(join(DIR, "daemon.log"), "utf8")); } catch {}
for (const p of [users, daemon]) p?.kill();
for (const d of ["users", "browser-profile"]) killProfile(join(DIR, d));
site.close();
if (KIND === "ego") await new Promise((r) => { const d = spawn(toolOf("ego"), ["nodejs"], { stdio: ["pipe", "ignore", "ignore"] }); d.stdin.end(`for (const x of await listTaskSpaces()) if (x.name.startsWith("${NAME}")) await (await useTaskSpace(x.name)).finish({ keep: [] });`); d.on("exit", r); });
await sleep(1000);
try { rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
console.log(results.every(Boolean) ? `all passed (${results.length})` : `${results.filter((x) => !x).length} failed`);
process.exit(results.every(Boolean) ? 0 : 1);
