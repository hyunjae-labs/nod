// Things real sites do: alert() on a wrong password, a confirm(), an error line in the page, a login in its own
// window, a login that takes its time, a jump to another site while the person types. And what an attacker
// tries: replay, a second phone, a cancelled link, the agent's API through the tunnel, broken requests.
import { chromium, webkit, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect as tcp } from "node:net";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { killProfile } from "../src/browser.mjs";
import { K } from "../src/keys.mjs";
import { launchChrome } from "./launch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-pages-"));
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await sleep(150); } return false; };

const form = (js) => `<form onsubmit="event.preventDefault();(${js})(document.getElementById('pw').value)"><label for=em>이메일</label><input id=em type=email><label for=pw>비밀번호</label><input id=pw type=password><button>로그인</button><p class="error-msg"></p></form>`;
const OK = `document.body.innerHTML='<h1>환영합니다</h1>';document.title='완료'`;
const PAGES = {
  "/alert": form(`(v)=>{if(v!=='good')alert('비밀번호가 맞지 않습니다');else{${OK}}}`),
  "/line": form(`(v)=>{if(v!=='good')document.querySelector('.error-msg').textContent='아이디 또는 비밀번호를 확인해 주세요';else{${OK}}}`),
  "/confirm": form(`(v)=>{if(confirm('이 기기를 기억할까요?')){document.title='예'}else document.title='아니오';setTimeout(()=>{document.body.innerHTML='<h1>환영합니다</h1>'},300)}`),
  "/slow": form(`(v)=>{document.querySelector('button').disabled=true;setTimeout(()=>{document.body.innerHTML='<label for=c>인증번호</label><input id=c autocomplete=one-time-code maxlength=6>'},6500)}`),
  "/opener": `<input id=q placeholder=검색><button id=go onclick="window.open('/popup','p','width=400,height=600')">카카오로 로그인</button>`,
  "/popup": form(`()=>{opener.document.body.innerHTML='<h1>환영합니다</h1>';window.close()}`),
  "/plain": form(`()=>{}`),
};
PAGES["/focus"] = PAGES["/plain"].replace("id=pw", "id=pw autofocus"); // the cursor is in the password box at once
const site = createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>시험</title><body>${PAGES[q.url] || ""}`); });
await new Promise((r) => site.listen(0, "0.0.0.0", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_PORT: String(45000 + Math.floor(Math.random() * 900)) };
if (!process.env.E2E_HEADED) env.NOD_HEADLESS = "1";
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
let crashed = false;
daemon.on("exit", () => { crashed = true; });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const ask = async (path) => { const r = await cli("ask", "--why", "시험", "--open", SITE + path, "--no-wait"); return { link: (r.out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id: (r.out.match(/nod wait (\S+)/) || [])[1], out: r.out }; };

const browser = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : await launchChrome();
const newPhone = async (link) => { const p = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage(); await p.goto(link); return p; };
const shown = (p, id, ms = 15000) => p.waitForSelector(`#${id}:not([hidden])`, { timeout: ms }).then(() => true, () => false);
const live = async (p) => (await shown(p, "s-screen")) && (await until(() => p.isHidden("#shot-wait"), 15000));
// On the site's own page, as a finger does it: a tap on the picture, then the phone's keyboard. What stands in a box
// already is taken out first.
const middle = (site, sel) => site.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: (r.x + r.width / 2) / innerWidth, y: (r.y + r.height / 2) / innerHeight }; });
const spot = async (p, site, sel) => { const at = await middle(site, sel), i = await p.locator("#shot-img").boundingBox(), s = await p.locator("#shot").boundingBox(), x = i.x + at.x * i.width, y = i.y + at.y * i.height; return { x, y, s, in: x > s.x && x < s.x + s.width && y > s.y && y < s.y + s.height }; };
const tap = async (p, site, sel) => {
  await sleep(300);
  let at = await spot(p, site, sel);
  if (!at.in) { // moved into sight first, with one finger
    const x = at.s.x + at.s.width / 2, y = at.s.y + at.s.height / 2;
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + x - at.x, y + y - at.y, { steps: 6 }); await p.mouse.up(); await sleep(300);
    at = await spot(p, site, sel);
  }
  await p.touchscreen.tap(at.x, at.y); await sleep(400);
};
const write = async (p, site, sel, text) => { await tap(p, site, sel); for (let n = (await site.inputValue(sel)).length; n > 0; n--) await p.keyboard.press("Backspace"); await p.keyboard.type(text); return until(async () => (await site.inputValue(sel)) === text, 4000); };
const login = async (p, site, pw) => { await write(p, site, "#em", "me@example.com"); await write(p, site, "#pw", pw); await tap(p, site, "button"); };

try {
  await until(async () => (await cli("status")).code === 0, 30000);
  let control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
  const api = (path, o = {}) => fetch(`http://127.0.0.1:${control.port}${path}`, { ...o, headers: { authorization: "Bearer " + control.token, "content-type": "application/json" } });
  const pb = await chromium.connectOverCDP(`http://127.0.0.1:${(await (await api("/api/cdp")).json()).port}`);
  const page = (path) => pb.contexts()[0].pages().find((p) => p.url() === SITE + path);

  // --- what sites do
  for (const [path, text] of [["/alert", "비밀번호가 맞지 않습니다"], ["/line", "아이디 또는 비밀번호를 확인해 주세요"]]) {
    const a = await ask(path);
    const p = await newPhone(a.link);
    await live(p);
    await login(p, page(path), "wrong");
    check(`${path}: 사이트의 오류 말이 휴대폰에 보임`, await until(async () => (await p.isVisible("#screen-alert")) && (await p.textContent("#screen-alert")).includes(text)));
    await sleep(500);
    check(`${path}: 그 말이 떠도 다시 넣을 칸이 가려지지 않음`, (await spot(p, page(path), "#em")).in && (await spot(p, page(path), "#pw")).in);
    check(`${path}: 다시 넣을 수 있고, 아이디는 남아 있음`, (await write(p, page(path), "#pw", "good")) && (await page(path).inputValue("#em")) === "me@example.com");
    await tap(p, page(path), "button");
    check(`${path}: 맞게 넣으면 저절로 끝남`, await shown(p, "s-done"));
    await p.context().close();
  }
  {
    const a = await ask("/confirm");
    const p = await newPhone(a.link);
    let asked = "";
    p.on("dialog", (d) => { asked = d.message(); d.dismiss(); });
    await live(p);
    await login(p, page("/confirm"), "x");
    check("사이트의 확인 창을 휴대폰에서 묻고 답을 그대로 전함", await until(async () => asked.includes("기억할까요") && (await page("/confirm").title()) === "아니오"), asked);
    check("확인 창 뒤에도 저절로 끝남", await shown(p, "s-done"));
    await p.context().close();
  }
  {
    const a = await ask("/slow");
    const p = await newPhone(a.link);
    await live(p);
    await login(p, page("/slow"), "x");
    let early = false;
    const next = await until(async () => { early ||= await p.isVisible("#s-done"); return (await page("/slow").locator("#c").count()) === 1; }, 11000);
    await sleep(1500);
    check("느린 로그인(6.5초)도 다음 단계(인증번호)로 저절로 넘어감", next && !early && (await live(p)) && (await write(p, page("/slow"), "#c", "482913")));
    await p.context().close();
  }
  {
    const a = await ask("/opener");
    const p = await newPhone(a.link);
    await live(p);
    await page("/opener").click("#go");
    await until(() => p.isVisible("#keep")); // the login page has it, the page before has not
    await live(p);
    check("로그인 창이 따로 열리면 휴대폰이 그 창으로 옮겨 감", (await write(p, page("/popup"), "#em", "me@example.com")) && (await write(p, page("/popup"), "#pw", "x")));
    await tap(p, page("/popup"), "button");
    check("그 창이 닫히면 원래 화면으로 돌아와 끝남", await shown(p, "s-done"));
    await p.context().close();
  }
  {
    const a = await ask("/plain");
    const p = await newPhone(a.link);
    await live(p);
    await tap(p, page("/plain"), "#pw");
    await page("/plain").goto(`http://localhost:${site.address().port}/focus`);
    await p.keyboard.type("for-the-first-site");
    await sleep(1500);
    const moved = pb.contexts()[0].pages().find((x) => x.url().startsWith("http://localhost"));
    check("그사이 다른 사이트로 바뀌었으면 비밀번호를 넣지 않음", (await moved.inputValue("#pw")) === "");
    check("그 비밀번호의 일부도 새 사이트의 다른 칸에 없음", (await moved.inputValue("#em")) === "");
    check("바뀐 주소를 휴대폰에 보여 줌", await until(async () => (await p.textContent("#s-screen .host")).startsWith("localhost") && (await p.isVisible("#screen-alert")) && /주소가 .*localhost.*바뀌었어요/.test(await p.textContent("#screen-alert"))));
    check("주소를 보고 칸을 다시 누르면 새 사이트에도 넣을 수 있음", await write(p, moved, "#pw", "for-the-second-site"));
    await p.context().close();
  }

  // --- what an attacker tries
  async function phoneWsRaw(link, device) {
    const k = await K.derive(link.split("#k=")[1]);
    const ws = new WebSocket(new URL(link).origin.replace(/^http/, "ws") + "/ws");
    const o = { ws, k, got: [], sent: [], closed: false, seq: 0 };
    o.send = async (msg) => { const t = await K.seal(k, "p", o.conn, ++o.seq, msg); o.sent.push(t); ws.send(t); };
    ws.onclose = () => { o.closed = true; };
    ws.onmessage = async (m) => {
      if (typeof m.data !== "string") return; // a picture
      const d = JSON.parse(m.data);
      if (d.t === "nonce") { o.conn = d.n; ws.send(JSON.stringify({ id: k.id, proof: await K.prove(k, d.n) })); return o.send({ op: "hello", device }); }
      if (d.t) return o.got.push(d);
      o.got.push((await K.open(k, "c", o.conn, m.data)).msg);
    };
    await until(() => o.got.length > 0 || o.closed);
    return o;
  }
  const mine = "A".repeat(32), theirs = "B".repeat(32);
  const a = await ask("/plain");
  const one = await phoneWsRaw(a.link, mine);
  const target = () => pb.contexts()[0].pages().filter((p) => p.url() === SITE + "/plain").at(-1);
  await one.send({ op: "tap", i: 1, ...(await middle(target(), "#em")) });
  await one.send({ op: "edit", s: "recorded@example.com" });
  check("(대조) 처음 보낸 메시지는 실제로 들어감", await until(async () => (await target().inputValue("#em")) === "recorded@example.com"));
  await target().evaluate(() => { document.getElementById("em").value = ""; });
  const two = await phoneWsRaw(a.link, mine); // the same phone again
  for (const t of one.sent) two.ws.send(t);
  await sleep(1200);
  check("녹음한 메시지를 다시 보내도 아무 일도 안 일어남", (await target().inputValue("#em")) === "");
  const thief = await phoneWsRaw(a.link, theirs);
  check("링크를 베껴도 다른 휴대폰은 못 들어옴", thief.got.some((m) => m.t === "end" && m.why === "other-phone") && !thief.got.some((m) => m.t === "state"));
  check("그때 원래 휴대폰은 끊기지 않음", !two.closed);
  await api("/api/cancel", { method: "POST", body: JSON.stringify({ id: a.id }) });
  check("에이전트가 취소하면 연결이 바로 닫힘", await until(() => two.closed, 3000));
  const late = await phoneWsRaw(a.link, mine);
  check("취소된 링크는 되살릴 수 없음", late.got.some((m) => m.t === "deny"));

  const base = new URL(a.link).origin, port = +new URL(base).port;
  const raw = (text, ms = 1500) => new Promise((res) => { const c = tcp(port, "127.0.0.1"); let out = ""; c.on("data", (d) => (out += d.toString("latin1"))); c.on("error", () => res(out)); c.on("close", () => res(out)); c.write(text); setTimeout(() => { c.destroy(); res(out); }, ms); });
  check("휴대폰 쪽 통로로는 에이전트 API에 닿지 않음", (await fetch(base + "/api/status", { headers: { authorization: "Bearer " + control.token } })).status === 404);
  check("다른 이름으로 온 요청은 거절", (await raw("GET / HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n")).includes(" 421 "));
  await raw("GET // HTTP/1.1\r\nHost: x\r\n\r\n");
  await raw("GET http://[ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
  const up = `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: x\r\n`;
  check("다른 사이트에서 연 웹소켓은 거절", !(await raw(up + "Origin: https://evil.example\r\n\r\n")).includes("101"));
  const big = Buffer.alloc(14); big[0] = 0x01; big[1] = 0xff; big.writeBigUInt64BE(BigInt(1e9), 2);
  check("너무 큰 메시지는 바로 끊음", (await raw(Buffer.concat([Buffer.from(up + "\r\n"), big]))).length > 0);
  check("파일·설정 화면은 휴대폰에 넘기지 않음", (await cli("ask", "--why", "x", "--open", "file:///etc/hosts", "--no-wait")).code === 3);
  check("이상한 요청을 받아도 상주 프로그램이 살아 있음", !crashed && (await cli("status")).code === 0);
  if (process.platform !== "win32") check("설정·기록 파일은 본인만 읽음", ["", "control.json", "sessions.json", "daemon.log", "browser-profile"].every((f) => (statSync(join(DIR, f)).mode & 0o077) === 0));
  const log = readFileSync(join(DIR, "daemon.log"), "utf8");
  check("기록에 비밀번호·열쇠·전체 주소가 없음", !/for-the-first-site|wrong|recorded@|\/plain|\/alert/.test(log) && !log.includes(a.link.split("#k=")[1]));
  await pb.close().catch(() => {});
} catch (e) {
  check("진행 중 오류: " + String(e.stack).split("\n").slice(0, 3).join(" "), false);
} finally {
  await browser.close().catch(() => {});
  daemon.kill();
  killProfile(join(DIR, "browser-profile"));
  site.close();
  await sleep(800);
  try { if (results.includes(false)) console.log(readFileSync(join(DIR, "daemon.log"), "utf8")); } catch {}
  try { rmSync(DIR, { recursive: true, force: true }); } catch {}
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.includes(false) ? 1 : 0);
}
