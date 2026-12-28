// Aside and ego lite (--aside, --ego), the real programs: everything a person may meet on the phone, in a tab there.
// node test/others.mjs aside | ego. Skipped when that browser is not on this computer (so never on GitHub).
import { devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cftExe } from "../src/fetchbrowser.mjs";
import { killProfile } from "../src/browser.mjs";
import { OTHERS, toolOf } from "../src/others.mjs";
import { launchChrome } from "./launch.mjs";

const KIND = process.argv[2], IN = "--" + KIND;
if (!OTHERS[KIND]) { console.log("usage: node test/others.mjs aside | ego"); process.exit(1); }
if (!toolOf(KIND)) { console.log("skipped: " + OTHERS[KIND].name + " is not on this computer"); process.exit(0); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), DIR = mkdtempSync(join(tmpdir(), "nod-" + KIND + "-"));
const NAME = "nod test " + process.pid;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && extra ? " · " + String(extra).replace(/\n/g, " ").slice(0, 300) : ""}`); };
const until = async (f, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f()) return true; return false; };

const got = {};
const site = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), member = /member=1/.test(q.headers.cookie || ""), v = u.searchParams.get("v");
  const at = (top, more = "") => `style="position:absolute;left:20px;top:${top}px;width:200px;height:36px;${more}"`;
  const html = (title, body) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta name=viewport content="width=device-width"><title>${title}</title><body style="margin:20px;font:18px sans-serif"><p id=who>${member ? "회원님" : "손님"}</p>${body}<script>fetch("/size?v="+innerWidth+"x"+innerHeight)</script>`); };
  if (u.pathname === "/start") { r.writeHead(302, { "set-cookie": "member=1; Path=/", location: "/code" }); return r.end(); }
  if (u.pathname === "/code") return html("인증번호", `<form action=/all><label for=c>인증번호</label><input id=c name=v autocomplete=one-time-code inputmode=numeric ${at(110)}><button ${at(160)}>확인</button></form>`);
  if (u.pathname === "/all") { got.code = v; got.member = member; return html("여러 가지", `<input type=file id=f ${at(60)} onchange="fetch('/file?v='+encodeURIComponent([...this.files].map((x)=>x.name+x.size+x.type).join()))">
    <button ${at(110)} onclick="window.open('/popup')">새 창 로그인</button><button ${at(160)} onclick="fetch('/ask?v='+confirm('보낼까요?'))">물어보기</button>
    <iframe src="http://localhost:${site.address().port}/frame?order=${"a1b2c3".repeat(50)}" ${at(210, "border:0")}></iframe><input id=t autocomplete=off ${at(260)}><button ${at(310)} onclick="location.href='/done?v='+encodeURIComponent(t.value)">다음</button><button ${at(310, "left:240px;width:100px")} onclick="location.href='/more'">안내 보기</button><script>onmessage=(e)=>{document.title=e.data}</script>`); }
  if (u.pathname === "/frame") { r.setHeader("content-type", "text/html; charset=utf-8"); return r.end(`<body style="margin:0"><input id=card autocomplete=off style="position:absolute;left:0;top:0;width:180px;height:30px" oninput="fetch('/card?v='+encodeURIComponent(this.value))">`); }
  // A payment window of another site over the whole page, as the big payment services do it.
  if (u.pathname === "/pay") return html("주문서", `<iframe title="전자결제" src="http://localhost:${site.address().port}/window?order=${"a1b2c3".repeat(50)}" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>`);
  if (u.pathname === "/window") { r.setHeader("content-type", "text/html; charset=utf-8"); return r.end(`<body style="margin:0;background:#0008"><div style="width:440px;height:560px;margin:40px auto;background:#fff;font:16px sans-serif"><div style="padding:180px 24px 0"><h2>휴대폰 번호를 입력해 주세요</h2><label for=no>휴대폰번호</label><input id=no type=tel autocomplete=off style="position:absolute;top:300px;margin-left:-84px;width:380px;height:50px" oninput="fetch('/card?v='+encodeURIComponent(this.value))"></div></div>`); }
  if (u.pathname === "/popup") got.popup = true;
  if (u.pathname === "/popup") return html("로그인 창", `<form action=/login method=post><label for=i>아이디</label><input id=i name=i autocomplete=username ${at(110)}><label for=p>비밀번호</label><input type=password id=p name=p ${at(160)}><button ${at(210)}>로그인</button></form>`);
  if (u.pathname === "/login") { let b = ""; q.on("data", (d) => (b += d)); return q.on("end", () => { got.login = decodeURIComponent(b); html("됐어요", "<script>opener&&opener.postMessage('로그인됨','*');setTimeout(()=>close(),500)</script>"); }); }
  if (/^\/(file|ask|card)$/.test(u.pathname)) { got[u.pathname.slice(1)] = v; return r.end(); }
  if (u.pathname === "/more") { got.more = true; return html("안내", `<select ${at(60)}><option>하나<option>둘</select><p style="margin-top:80px">${"이용 안내를 읽어 주세요. 예약은 다음 화면에서 이어집니다. ".repeat(12)}</p>`); }
  if (u.pathname === "/done") { got.done = v; return html("완료", "<h1>환영합니다</h1>"); }
  if (u.pathname === "/signin" && q.method === "POST") { let b = ""; q.on("data", (d) => (b += d)); return q.on("end", () => { got.signin = (got.signin || 0) + (/id=kim&pw=pass-1/.test(b) ? 1 : 100); r.writeHead(302, { location: "/home" }); r.end(); }); }
  if (u.pathname === "/signin") return html("로그인", `<form action=/signin method=post><label for=i>아이디</label><input id=i name=id autocomplete=username ${at(110)}><label for=p>비밀번호</label><input type=password id=p name=pw autocomplete=current-password ${at(160)}><button ${at(210)}>로그인</button></form>`);
  if (u.pathname === "/home") return html("내 정보", "<h1>환영합니다</h1><p>김 회원님의 예약 내역이에요.</p><a href=/signin>로그아웃</a>");
  if (u.pathname === "/size") { got.size = u.searchParams.get("v"); return r.end(); }
  if (u.pathname === "/private") return html("내 비밀 메일", "아무에게도 안 보여야 함");
  r.writeHead(404); r.end();
});
await new Promise((r) => site.listen(0, r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const env = { ...process.env, NOD_DIR: DIR, NOD_NAME: NAME, NOD_CFT: process.env.NOD_CFT || cftExe(join(homedir(), ".nod")), NOD_HEADLESS: "1", NOD_NO_TUNNEL: "1", NOD_PORT: String(46000 + Math.floor(Math.random() * 900)) };
const start = () => spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
// A tab the agent opened with the browser's own tool, before nod came into it. It stays until the tool is let go.
function ownTool(url) {
  if (KIND === "ego") {
    const c = spawn(toolOf("ego"), ["nodejs"], { stdio: ["pipe", "ignore", "ignore"] });
    c.stdin.end(`const s = await createTaskSpace("${NAME} other"); await s.page("p1").goto("${url}"); const q = await s.newPage(); await q.goto("${SITE}/private");`);
    return { ready: new Promise((r) => c.on("exit", r)), end: () => new Promise((r) => { const d = spawn(toolOf("ego"), ["nodejs"], { stdio: ["pipe", "ignore", "ignore"] }); d.stdin.end(`for (const x of await listTaskSpaces()) if (x.name.startsWith("${NAME}")) await (await useTaskSpace(x.name)).finish({ keep: [] });`); d.on("exit", r); }) };
  }
  const c = spawn(toolOf("aside"), ["mcp"], { stdio: ["pipe", "pipe", "ignore"] });
  const say = (o) => c.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
  say({ id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "nod-test", version: "1" } } });
  say({ method: "notifications/initialized" });
  say({ id: 2, method: "tools/call", params: { name: "repl", arguments: { code: `await openTab("${url}"); await openTab("${SITE}/private");` } } });
  return { ready: new Promise((r) => { let b = ""; c.stdout.on("data", (d) => { b += d; if (/"id":2/.test(b)) r(); }); }), end: async () => { c.stdin.end(); await sleep(1500); c.kill(); } };
}

let daemon = start(), phones, tool;
try {
  await until(async () => (await cli("status")).code === 0, 20000);
  check("nod status 에 쓸 수 있다고 나옴", new RegExp(IN).test((await cli("status")).out));
  tool = ownTool(SITE + "/start");
  await tool.ready;
  const none = await cli("read", IN);
  check("고르지 않은 탭은 이름도 안 나옴", none.code === 3 && !/비밀|인증/.test(none.out), none.out);
  const ask = await cli("ask", "--why", "예약을 확인하려고 해요", IN, "--match", SITE + "/code", "--no-wait");
  const link = (ask.out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id = (ask.out.match(/nod wait (\S+)/) || [])[1];
  check("AI가 열어 둔 탭으로 링크를 만듦", ask.code === 0 && link, ask.out);
  const waiting = cli("wait", id, "--timeout", "100");

  phones = await launchChrome({ otherwise: env.NOD_CFT });
  const phone = await (await phones.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  phone.on("pageerror", (e) => console.log("휴대폰 오류", e.message));
  phone.on("dialog", (d) => { got.asked = d.message(); d.accept(); });
  await phone.goto(link);
  const live = () => phone.waitForSelector("#s-screen:not([hidden])", { timeout: 15000 }).then(() => phone.waitForFunction(() => document.getElementById("shot-wait").hidden, null, { timeout: 15000 })).then(() => sleep(700));
  // The page is shown at its own size.
  const tap = async (x, y) => { const box = await phone.locator("#shot-img").boundingBox(), k = box.width / +got.size.split("x")[0]; await phone.mouse.click(box.x + x * k, box.y + y * k); };
  const typing = () => phone.waitForFunction(() => document.activeElement?.id === "typer", null, { timeout: 5000 }).then(() => sleep(400)).then(() => true, () => false);
  await live(); await tap(100, 128); await typing(); await phone.keyboard.type("482913"); await sleep(500); await phone.keyboard.press("Enter");
  check("인증번호가 그 탭에 들어감", await until(() => got.code === "482913"), got.code);
  check("원래 있던 로그인이 그대로임", got.member === true);
  await sleep(1200); await live();
  await tap(60, 78);
  check("파일 고르기가 휴대폰에 뜸", await until(() => phone.isVisible("#pick-body input[type=file]")));
  await phone.setInputFiles("#pick-body input", { name: "여권 사진.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(300000, 7) }).catch(() => {});
  check("휴대폰 사진이 사이트에 올라감", await until(() => got.file === "여권 사진.jpg300000image/jpeg"), got.file);
  await live();
  await tap(100, 178);
  // Aside answers such a question itself, at once; the phone then says what was asked.
  if (KIND === "aside") check("브라우저가 스스로 답한 질문을 휴대폰에 알려 줌", (await until(() => got.ask === "true")) && (await until(async () => /물었어요: “보낼까요\?”/.test(await phone.innerText("#screen-alert").catch(() => "")))), JSON.stringify(got));
  else check("사이트가 묻는 창이 휴대폰에 뜨고 답이 전해짐", await until(() => got.ask === "true") && got.asked === "보낼까요?", JSON.stringify(got));
  await tap(60, 225);
  check("다른 사이트가 끼워 넣은 칸에서도 키보드가 열림", await typing());
  await phone.keyboard.type("4242");
  check("주소가 긴 결제창에서도 키보드가 안 닫힘", (await sleep(1500), await phone.evaluate(() => document.activeElement?.id === "typer")));
  check("그 칸에 글자가 들어감", await until(() => got.card === "4242"), got.card);
  await tap(100, 128);
  check("새 창으로 뜬 로그인을 따라감", await until(() => got.popup, 12000));
  await sleep(3000); await live(); await tap(100, 128); await typing(); await phone.keyboard.type("hong"); await sleep(400);
  await tap(100, 178); await typing(); await phone.keyboard.type("s3cret!"); await sleep(400); await tap(100, 228);
  check("아이디와 비밀번호가 들어감", await until(() => got.login === "i=hong&p=s3cret!"), got.login);
  await sleep(1500);
  await live();
  await tap(60, 278);
  check("창이 닫힌 뒤 원래 화면의 칸을 누르면 키보드가 열림", await typing());
  await phone.keyboard.type("한글7k"); await sleep(500);
  await tap(290, 328);
  const there = await until(() => phone.isVisible("#screen-back")); await sleep(500);
  await phone.click("#screen-back", { timeout: 3000 }).catch(() => {});
  check("다른 페이지로 갔다가 이전 페이지로 돌아옴", there && got.more && (await until(async () => !(await phone.isVisible("#screen-back")))) && (await sleep(2500), await phone.isVisible("#s-screen")));
  await tap(60, 278); await typing(); await phone.keyboard.type("!"); await sleep(500);
  await tap(100, 328);
  check("화면을 눌러 쓴 글자가 들어감", await until(() => got.done !== undefined) && /^(한글7k)?!$/.test(got.done), got.done);
  await sleep(1200);
  if (!(await phone.isVisible("#s-done"))) for (const b of await phone.$$("button")) if ((await b.isVisible()) && /다 했/.test(await b.innerText())) { await b.click(); break; }
  const w = await waiting;
  check("에이전트에게 돌아옴", w.code === 0, w.out);
  const after = await cli("run", "document.title + innerWidth", IN, "--match", "/done");
  check("같은 탭에서 이어서 일하고 창 크기도 돌아옴", after.code === 0 && /^완료/.test(after.out) && +after.out.trim().slice(2) > 450, after.out);

  const opened = await cli("open", SITE + "/private", IN), two = await cli("read", IN);
  check("새 탭을 열면 로그인돼 있음", opened.code === 0 && /회원님/.test((await cli("read", IN, "--tab", opened.out.split(" ")[0])).out), opened.out);
  check("탭이 여럿이면 고르게 함", two.code === 3 && /완료/.test(two.out), two.out);
  const first = await cli("ask", "--open", SITE + "/signin", IN, "--no-wait"), page2 = await phones.contexts()[0].newPage();
  await page2.goto(first.out.match(/http\S+#k=\S+/)[0]); await page2.waitForSelector("#s-screen:not([hidden])", { timeout: 15000 }); await page2.waitForSelector("#shot-wait", { state: "hidden", timeout: 15000 }); await sleep(700);
  const tap2 = async (y) => { const box = await page2.locator("#shot-img").boundingBox(), k = box.width / +got.size.split("x")[0]; await page2.touchscreen.tap(box.x + 100 * k, box.y + y * k); await sleep(700); };
  await tap2(128); await page2.keyboard.type("kim"); await sleep(400); await tap2(178); await page2.keyboard.type("pass-1"); await sleep(400); await page2.check("#keep"); await tap2(228);
  const sent = Date.now(), ended = page2.waitForSelector("#s-done:not([hidden])", { timeout: 30000 }).then(() => Date.now() - sent, () => 0);
  check("자동 로그인을 켜고 로그인함", await until(() => got.signin === 1) && (await cli("wait", first.out.match(/nod wait (\S+)/)[1], "--timeout", "30")).code === 0, got.signin + " " + (await page2.innerText("body")));
  check("끝난 것을 바로 알아챔", (await ended) > 0 && (await ended) < 8000, await ended);
  const again = await cli("ask", "--open", SITE + "/signin", IN, "--no-wait");
  check("다음엔 링크 없이 저장된 것으로 로그인함", again.code === 0 && got.signin === 2 && !/#k=/.test(again.out), again.out + got.signin);
  await cli("close", IN, "--match", "/home"); await cli("close", IN, "--match", "/home");
  const gone = await cli("close", IN, "--tab", opened.out.split(" ")[0]), left = await cli("read", IN, "--tab", opened.out.split(" ")[0]);
  check("연 탭을 닫음", gone.code === 0 && left.code === 3, gone.out + left.out);
  const pay = await cli("ask", "--open", SITE + "/pay", IN, "--no-wait"), page3 = await phones.contexts()[0].newPage();
  await page3.goto(pay.out.match(/http\S+#k=\S+/)[0]);
  const big = () => page3.evaluate(() => { const i = document.getElementById("shot-img").getBoundingClientRect(), b = document.getElementById("shot").getBoundingClientRect(); return i.width / b.width; });
  check("결제창의 입력칸이 처음부터 크게 보임", await until(async () => (await big()) > 1.8), await big());
  await sleep(500);
  const mid = await page3.locator("#shot-img").boundingBox(), size = got.size.split("x").map(Number); // the box stands in the middle, 300 to 350 px down
  await page3.touchscreen.tap(mid.x + mid.width / 2, mid.y + (mid.height * 325) / size[1]); await sleep(1500);
  check("그 칸을 누르면 숫자 자판이 뜨고 안 닫힘", (await page3.evaluate(() => [document.activeElement?.id, document.activeElement?.inputMode].join())) === "typer,numeric", await page3.evaluate(() => document.activeElement?.id + document.activeElement?.inputMode));
  got.card = ""; await page3.keyboard.type("0101234"); check("번호가 들어감", await until(() => got.card === "0101234"), got.card);
  await cli("cancel", pay.out.match(/nod wait (\S+)/)[1]); await cli("close", IN, "--match", "/pay");
  daemon.kill(); await sleep(1200); daemon = start();
  await until(async () => (await cli("status")).code === 0, 20000);
  const back = await cli("read", IN, "--match", "/done");
  check("nod가 다시 켜진 뒤에도 그 탭을 찾음", back.code === 0 && /환영합니다/.test(back.out), back.out);
  const theirs = await cli("close", IN, "--match", "/done");
  check(KIND === "aside" ? "남이 연 탭은 못 닫는다고 말함" : "그 탭도 닫음", KIND === "aside" ? theirs.code === 3 && /opened it/.test(theirs.out) : theirs.code === 0, theirs.out);
} catch (e) { check("끝까지 돎", false, e.stack); await phones?.contexts()[0]?.pages()[0]?.screenshot({ path: join(tmpdir(), `nod-${KIND}-fail.png`) }).catch(() => {}); }
await phones?.close();
daemon.kill();
await sleep(1500);
await tool?.end();
killProfile(join(DIR, "browser-profile"));
await sleep(800);
rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
