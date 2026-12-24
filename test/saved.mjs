// Logins the user keeps: saved only when ticked and only after the login went through, then used without the phone,
// typed on the card or on the site's own page alike;
// what only the person can do still comes as a link; a wrong one is tried once; no other address ever gets it.
// node test/saved.mjs [card | page | only | late]: one part alone, so that they can run side by side.
import { chromium, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, killProfile } from "../src/browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-saved-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await f(); if (v) return v; } catch {} await sleep(100); } return false; };
const PASS = "Pw-nod-9731!", NEW = "Pw-nod-2222!", USER = "someone@example.com";
let good = PASS; const got = []; // what the sites received
const page = (b) => `<!doctype html><meta charset=utf-8><title>시험</title>${b}`;
const form = (to, extra = "") => page(`<form method=post action="${to}"><label for=em>이메일</label><input id=em name=em type=email><label for=pw>비밀번호</label><input id=pw name=pw type=password>${extra}<button>로그인</button></form>`);
const OK = page(`<h1>환영합니다</h1><a href=#>로그아웃</a>`);
// With another way in below it, and whatever else the site has.
const mail = (to, { say = "", first = "", eye = "", js = "" } = {}) => page(`<h1>로그인</h1>${say && `<p role=alert>${say}</p>`}<form id=f method=post action="${to}">${first}<p><label for=em>아이디</label> <input id=em name=em><span>@example.com</span></p><p><label for=pw>비밀번호</label> <input id=pw name=pw type=password>${eye}</p><button id=go>로그인</button></form><p><a id=sso href="/home">구글로 로그인</a></p><script>${js}</script>`);
const GET = {
  "/login": form("/in"), "/otp-login": form("/in-otp"), "/cap-login": form("/in-cap"),
  "/id": page(`<h1>로그인</h1><form method=post action="/pw"><label for=em>이메일</label><input id=em name=em type=email><button>다음</button></form>`),
  "/news": page(`<p>${"소식 ".repeat(50)}</p><form method=post action="/newsletter"><label for=em>이메일</label><input id=em name=em type=email><button>다음</button></form>`),
  "/change": page(`<form method=post action="/changed"><label for=a>현재 비밀번호</label><input id=a name=a type=password><label for=b>새 비밀번호</label><input id=b name=b type=password><button>확인</button></form>`),
  "/home": OK,
  // Shown as the site shows them: "@example.com" stands after the box, a choice above it.
  "/mail": page(`<h1>로그인</h1><form method=post action="/in-mail"><p><label for=em>아이디</label> <input id=em name=em><span>@example.com</span></p><p><label for=pw>비밀번호</label> <input id=pw name=pw type=password></p><button>로그인</button></form>`),
  "/id2": page(`<h1>로그인</h1><form method=post action="/pw2"><p><select><option>국내<option>해외</select></p><label for=em>이메일</label><input id=em name=em type=email><button>다음</button></form>`),
  "/pay": page(`<h1>결제</h1><p>38,500원</p><form><p><label for=n>카드번호</label> <input id=n inputmode=numeric></p><p><label for=pw>카드 비밀번호</label> <input id=pw type=password maxlength=2> 앞 2자리</p><button>결제하기</button></form>`),
  "/ways": mail("/in-ways"), "/late": mail("/in-late"), "/six": mail("/in-six"),
  "/eye": mail("/in-ways", { eye: `<button type=button id=eye onclick="pw.type=pw.type==='text'?'password':'text'">보기</button>` }),
  "/scrambled": mail("", { js: "f.onsubmit=(e)=>{e.preventDefault();pw.value='enc:'+btoa(pw.value);setTimeout(()=>{location.href='/home'},2600)}" }),
  "/kind": mail("/in-ways", { first: "<p><select name=kind><option value=''>회원 종류를 고르세요<option>개인<option>법인</select></p>" }),
  "/order": page(`<h1>주문서</h1><p>의자 38,500원</p><p>${USER}</p><form method=post action="/ordered"><p><label for=pw>비밀번호</label> <input id=pw name=pw type=password></p><button>주문하기</button></form>`),
  "/drawn": page(`<h1>처음 화면</h1><button onclick="requestAnimationFrame(()=>requestAnimationFrame(()=>{document.body.innerHTML='<h1>다음 화면</h1>'}))">조회</button>`),
};
const serve = (tag) => async (q, r) => {
  let b = ""; for await (const c of q) b += c;
  const f = Object.fromEntries(new URLSearchParams(b)), path = q.url.split("?")[0];
  if (q.method === "POST") got.push({ tag, path, ...f });
  r.setHeader("content-type", "text/html; charset=utf-8");
  const right = f.em === USER && f.pw === good;
  if (path === "/in") { if (right) { r.writeHead(303, { location: "/home" }); return r.end(); } return r.end(form("/in", `<p role=alert>비밀번호가 맞지 않습니다</p>`)); }
  if (path === "/in-otp" && right) return r.end(page(`<form method=post action="/in2"><label for=c>인증번호</label><input id=c name=c autocomplete=one-time-code maxlength=6><button>확인</button></form>`));
  if (path === "/in-cap" && right) return r.end(page(`<div class=captcha style="width:300px;height:200px;background:#ccd">captcha 보안문자</div>`));
  if (path === "/in2") return r.end(OK);
  if (path === "/in-mail") { if (f.em + "@example.com" === USER && f.pw === good) { r.writeHead(303, { location: "/home" }); return r.end(); } return r.end(GET["/mail"].replace("<form", `<p role=alert>비밀번호가 맞지 않습니다</p><form`)); }
  if (/^\/in-(ways|late|six)$/.test(path)) {
    if (path === "/in-late") await sleep(2600);
    if (f.em + "@example.com" !== USER || f.pw !== good) return r.end(mail(path, { say: "비밀번호가 맞지 않습니다" }));
    if (path === "/in-six") return r.end(page(`<h1>Authenticator</h1><form><p>${"<input maxlength=1 style='width:30px'>".repeat(6)}</p><button>OK</button></form>`)); // says nowhere what it wants
    r.writeHead(303, { location: "/home" }); return r.end();
  }
  if (path === "/pw2") return r.end(page(`<h1>로그인</h1><p>${f.em || ""}</p><form method=post action="/in4"><p><select><option>국내<option>해외</select></p><label for=pw>비밀번호</label><input id=pw name=pw type=password><button>로그인</button></form>`));
  if (path === "/in4") return r.end(f.pw === good ? page(`<h1>비밀번호 변경 안내</h1><p>90일이 지났어요.</p><a href=/home>로그아웃</a><form><label for=a>새 비밀번호</label><input id=a type=password><label for=b>새 비밀번호 확인</label><input id=b type=password><button>변경하기</button></form>`) : "no");
  if (path === "/pw") return r.end(page(`<p>${USER}</p><form method=post action="/in3"><label for=pw>비밀번호</label><input id=pw name=pw type=password><button>로그인</button></form>`));
  if (path === "/in3") return r.end(f.pw === good ? OK : "no");
  r.end(GET[path] || page("없음"));
};
const up = async (tag) => { const s = createServer(serve(tag)); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return [s, `http://127.0.0.1:${s.address().port}`]; };
const [s1, A] = await up("A"), [s2, B] = await up("B"), [s3, C] = await up("C");

const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_HEADLESS: "1", NOD_STALE_MS: "4000", NOD_PORT: String(43000 + Math.floor(Math.random() * 900)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
let daemon;
const start = () => { daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" }); };
start();
let said = ""; // everything the agent ever got to read
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => { said += out; res({ code, out }); });
});
await until(async () => { const r = await cli("status"); return r.code === 0 && !r.out.includes("starting"); }, 90000);
const browser = await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
const results = [];
const check = (name, ok, extra = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && extra ? " · " + String(extra).slice(0, 400) : ""}`); };
const ask = async (url, ...more) => { const r = await cli("ask", "--why", "시험", "--open", url, "--no-wait", ...more); return { ...r, link: (r.out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id: (r.out.match(/nod wait (\S+)/) || [])[1] }; };
const phone = async (link) => { const ctx = await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined }); await ctx.addInitScript(() => { const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.line = this; } }; }); const p = await ctx.newPage(); await p.goto(link); return p; };
const card = (p) => p.waitForSelector("#s-card:not([hidden])", { timeout: 15000 });
const fill = async (p, vals) => { const i = p.locator("#card-fields input"); for (let n = 0; n < vals.length; n++) await i.nth(n).fill(vals[n]); };
const wait = (id) => cli("wait", id, "--timeout", "40");
// On the site's own page, as a finger does it: a tap on the picture, then the phone's keyboard.
let pages = null;
const attach = async () => { const c = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8")); pages = await chromium.connectOverCDP(`http://127.0.0.1:${(await (await fetch(`http://127.0.0.1:${c.port}/api/cdp`, { headers: { authorization: "Bearer " + c.token } })).json()).port}`); };
const live = async (p) => { await p.waitForSelector("#s-screen:not([hidden])", { timeout: 15000 }); await p.waitForSelector("#shot-wait", { state: "hidden", timeout: 15000 }); };
const tap = async (p, sel) => {
  const at = await until(async () => { for (const x of pages.contexts()[0].pages().reverse()) { const r = x.url().includes("127.0.0.1") && (await x.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]; }).catch(() => null)); if (r) return r; } });
  await sleep(300); const i = await p.locator("#shot-img").boundingBox(); await p.touchscreen.tap(i.x + at[0] * i.width, i.y + at[1] * i.height); await sleep(350);
};
const write = async (p, sel, text) => { await tap(p, sel); await p.keyboard.type(text); await sleep(150); };
const saved = async () => JSON.parse((await cli("saved", "--json")).out);

async function onTheCard() {
  let a = await ask(A + "/login"), p = await phone(a.link); await card(p);
  check("저장 칸은 처음에 꺼져 있음", await p.isVisible("#keep") && !(await p.isChecked("#keep")));
  await fill(p, [USER, PASS]); await p.click("#card-go");
  check("체크하지 않으면 로그인은 되고 저장은 안 됨", (await wait(a.id)).code === 0 && (await saved()).length === 0);

  // The phone still shows the finished link: the next one, tapped in the same tab, must show its own page.
  await p.waitForSelector("#s-done:not([hidden])");
  check("끝난 화면에 어느 사이트의 언제 일인지 보임", (await p.textContent("#done-what")).includes(new URL(A).host));
  a = await ask(B + "/otp-login"); await p.goto(a.link).catch(() => {});
  check("끝난 화면이 떠 있는 탭에서 새 링크를 열면 새 일이 나옴", await card(p).then(async () => (await p.textContent("#s-card .host")).replace(/\u200b/g, "") === new URL(B).host, () => false)); await cli("cancel", a.id);
  const old = (x) => x.replace(/\/[\w-]+#/, "/#"); // links given by an older version share one address
  a = await ask(A + "/login"); await p.goto(old(a.link)); await card(p); await fill(p, [USER, PASS]); await p.click("#card-go"); await p.waitForSelector("#s-done:not([hidden])", { timeout: 15000 });
  a = await ask(B + "/login"); await p.evaluate((h) => { location.hash = h; }, new URL(a.link).hash);
  check("주소가 같은 옛 링크에서도 새 일이 나옴", await card(p).then(async () => (await p.textContent("#s-card .host")).replace(/\u200b/g, "") === new URL(B).host, () => false)); await cli("cancel", a.id);

  good = NEW; a = await ask(A + "/login"); p = await phone(a.link); await card(p);
  await fill(p, [USER, PASS]); await p.check("#keep"); await p.click("#card-go");
  await until(async () => (await p.textContent("#card-alert")).includes("맞지 않"));
  check("틀린 비밀번호는 체크해도 저장되지 않음", (await saved()).length === 0);
  good = PASS;
  check("다시 넣을 때 체크가 그대로 남아 있음", await p.isChecked("#keep"));
  await fill(p, [USER, PASS]); await p.click("#card-go");
  await p.waitForSelector("#s-done:not([hidden])", { timeout: 15000 });
  check("끝나면 다음부터 자동이라고 알려 줌", (await p.textContent("#s-done")).includes("자동으로 로그인"));
  await wait(a.id);
  let l = await saved();
  check("로그인이 되면 저장되고 아이디는 가려서 보임", l.length === 1 && l[0].site === A && l[0].user === "so***@example.com", JSON.stringify(l));

  let n = got.length, t = Date.now(); a = await ask(A + "/login");
  check("다음에는 링크 없이 로그인됨", a.code === 0 && !a.link && /no link is needed/.test(a.out) && got.length === n + 1 && got[n].pw === PASS, a.out);
  console.log(`     자동 로그인 ${Date.now() - t} ms`);
  a = await ask(A + "/login", "--json"); check("--json도 done", JSON.parse(a.out).status === "done", a.out);

  n = got.length; t = Date.now();
  const many = await Promise.all([1, 2, 3, 4, 5].map((i) => ask(A + "/login?s=" + i)));
  const typed = got.slice(n);
  check("다섯 세션이 같은 순간에 부탁해도 모두 자동 로그인", many.every((x) => x.code === 0 && !x.link) && typed.length === 5 && typed.every((x) => x.em === USER && x.pw === PASS), many.map((x) => x.out.slice(0, 60)).join(" | ") + typed.map((x) => ` ${x.em?.length}/${x.pw?.length}`).join());
  console.log(`     다섯 개 ${Date.now() - t} ms`);

  daemon.kill(); await sleep(1500); killProfile(join(DIR, "browser-profile")); start();
  await until(async () => { const r = await cli("status"); return r.code === 0 && !r.out.includes("starting"); }, 60000);
  a = await ask(A + "/login"); check("프로그램을 다시 켜도 됨", !a.link && a.code === 0, a.out);
  await attach(); // now: while a person has a tab nobody else gets hold of the browser

  a = await ask(A + "/otp-login"); check("인증번호가 나오면 그것만 링크로", a.link && /typed in already/.test(a.out), a.out);
  await sleep(4500); n = got.length; p = await phone(a.link); await live(p);
  check("링크를 늦게 열면 다시 로그인해 새 인증번호 화면이 나옴", got.length === n + 1 && got[n].pw === PASS);
  check("인증번호 화면에는 저장 칸이 없음", !(await p.isVisible("#keep")));
  await write(p, "#c", "123456"); await tap(p, "button");
  check("인증번호를 넣으면 끝남", (await wait(a.id)).code === 0);
  a = await ask(A + "/cap-login"); p = await phone(a.link);
  check("캡차가 나오면 화면을 보여 줌", await p.waitForSelector("#s-screen:not([hidden])", { timeout: 15000 }).catch(() => null)); await cli("cancel", a.id);

  n = got.length;
  a = await ask(B + "/login"); check("다른 주소에는 넣지 않음", a.link && got.length === n); await cli("cancel", a.id);
  a = await ask(A + "/change"); check("비밀번호를 바꾸는 화면에는 넣지 않음", a.link && got.length === n); await cli("cancel", a.id);
  a = await ask(A + "/news"); check("소식 받기 칸에 아이디를 넣지 않음", a.link && got.length === n); await cli("cancel", a.id);
  a = await ask(A + "/login", "--no-saved"); check("--no-saved면 링크를 줌", a.link && got.length === n); await cli("cancel", a.id);

  a = await ask(C + "/id"); p = await phone(a.link); await card(p); await fill(p, [USER]); await p.click("#card-go");
  await p.waitForSelector("#card-fields input[type=password]", { timeout: 15000 });
  await fill(p, [PASS]); await p.check("#keep"); await p.click("#card-go"); await wait(a.id);
  n = got.length; a = await ask(C + "/id");
  check("아이디와 비밀번호가 따로인 사이트도 자동", !a.link && got[n]?.em === USER && got[n + 1]?.pw === PASS, a.out);

  good = NEW; n = got.length; a = await ask(A + "/login");
  check("비밀번호가 바뀌었으면 한 번만 해 보고 링크를 줌", a.link && /did not take the saved login/.test(a.out) && got.length === n + 1, a.out);
  p = await phone(a.link); await card(p);
  check("휴대폰에도 이유가 보임", (await p.textContent("#card-alert")).includes("저장된 비밀번호"));
  await cli("cancel", a.id); n = got.length; a = await ask(A + "/login");
  check("틀린 것은 다시 시도하지 않음", a.link && got.length === n);
  p = await phone(a.link); await card(p); await fill(p, [USER, NEW]); await p.click("#card-go"); await wait(a.id);
  a = await ask(A + "/login"); check("새 비밀번호를 넣으면 다시 자동", !a.link && a.code === 0, a.out);

  a = await ask(A + "/login", "--no-saved"); p = await phone(a.link); await card(p); await fill(p, [USER, NEW]); await p.uncheck("#keep"); await p.click("#card-go"); await wait(a.id);
  check("체크를 끄면 저장된 것이 지워짐", !(await saved()).some((x) => x.site === A));
  check("forget으로 지움", /deleted 1/.test((await cli("forget", new URL(C).host)).out) && (await saved()).length === 0);

  await cli("open", A + "/drawn"); await cli("open", B + "/home"); await sleep(500);
  await cli("run", "document.querySelector('button').click()", "--match", "/drawn"); await sleep(800);
  check("다른 탭 뒤에 있던 페이지도 앞으로 꺼내 다음 화면으로 넘어감", /다음 화면/.test((await cli("run", "document.body.innerText+' '+document.visibilityState", "--match", "/drawn")).out));
}

async function onThePage() {
  let a, p, l, n; await attach();
  a = await ask(A + "/mail"); p = await phone(a.link); await live(p);
  check("사이트 화면에 직접 칠 때도 저장 칸이 꺼진 채로 있음", await p.isVisible("#keep") && !(await p.isChecked("#keep")));
  await write(p, "#em", "someone"); await write(p, "#pw", PASS); await tap(p, "button");
  check("직접 쳐도 체크하지 않으면 저장 안 됨", (await wait(a.id)).code === 0 && (await saved()).length === 0);
  a = await ask(A + "/mail"); p = await phone(a.link); await live(p); await write(p, "#em", "someone"); await write(p, "#pw", "Pw-nod-bad!"); await p.check("#keep"); await tap(p, "button");
  await until(async () => (await p.textContent("#screen-alert")).includes("맞지 않"));
  check("직접 친 비밀번호가 틀리면 저장 안 되고 체크는 남음", (await saved()).length === 0 && (await p.isChecked("#keep")));
  await write(p, "#em", "someone"); await write(p, "#pw", PASS); await p.keyboard.press("Enter");
  await p.waitForSelector("#s-done:not([hidden])", { timeout: 15000 });
  check("직접 치고 끝나도 다음부터 자동이라고 알려 줌", (await p.textContent("#s-done")).includes("자동으로 로그인")); await wait(a.id);
  l = await saved(); n = got.length; a = await ask(A + "/mail");
  check("직접 친 로그인도 저장되어 다음에는 링크 없이 됨", l.length === 1 && l[0].site === A && !a.link && a.code === 0 && got[n]?.em === "someone" && got[n].pw === PASS, a.out + JSON.stringify(l));
  a = await ask(A + "/mail", "--no-saved"); p = await phone(a.link); await live(p); await p.uncheck("#keep"); await write(p, "#em", "someone"); await write(p, "#pw", PASS); await tap(p, "button"); await wait(a.id);
  check("직접 칠 때 체크를 끄면 저장된 것이 지워짐", (await saved()).length === 0);
  a = await ask(A + "/login"); p = await phone(a.link); await card(p); await p.check("#keep"); await p.click("#card-screen"); await live(p);
  check("카드에서 켠 체크가 사이트 화면으로 옮겨도 켜져 있음", await p.isChecked("#keep")); await cli("cancel", a.id);
  a = await ask(C + "/id2"); p = await phone(a.link); await live(p);
  check("아이디만 묻는 화면에는 저장 칸이 없음", !(await p.isVisible("#keep")));
  await write(p, "#em", USER); await tap(p, "button"); await p.waitForSelector("#keep", { timeout: 15000 }); await p.check("#keep"); await write(p, "#pw", PASS); await tap(p, "button");
  await until(async () => got.at(-1).path === "/in4"); await sleep(3000);
  check("새 비밀번호를 정하라는 화면에서는 끝내지 않고 저장 칸도 없음", (await p.isVisible("#s-screen")) && !(await p.isVisible("#keep")));
  await p.click("#screen-done"); await wait(a.id); n = got.length; a = await ask(C + "/id2");
  check("아이디와 비밀번호를 따로 직접 친 사이트도 자동으로 넣고, 남은 일만 링크로", got[n]?.em === USER && got[n + 1]?.pw === PASS && a.link && /typed in already/.test(a.out), a.out);
  check("새 비밀번호를 정하라고 해도 저장된 것은 그대로", (await saved()).some((x) => x.site === C && !x.bad)); await cli("cancel", a.id); await cli("forget", new URL(C).host);
  a = await ask(A + "/pay"); p = await phone(a.link); await live(p); check("카드 비밀번호 화면에는 저장 칸이 없음", !(await p.isVisible("#keep"))); await cli("cancel", a.id);
}

let a, p, n; // the link, the phone, what the sites had received before
const at = async (path, ...more) => { a = await ask(A + path, ...more); p = await phone(a.link); await live(p); };
const type = async (pw) => { await write(p, "#em", "someone"); await write(p, "#pw", pw); }, over = async () => (await wait(a.id)).code === 0;
// What nod types by itself the next time, and whether that was all it took.
const next = async () => { n = got.length; const r = await ask(A + "/ways"); if (r.id) await cli("cancel", r.id); return got.slice(n).map((x) => x.pw).join() + (r.link ? " 링크" : ""); };

// Only what the person got in with is kept, and only what is a login; what was kept before stays as it is.
async function onlyWhatWorked() {
  await attach(); const BAD = "Pw-nod-bad!", refused = () => until(async () => (await p.textContent("#screen-alert")).includes("맞지 않"));
  await at("/ways"); await p.check("#keep"); await type(BAD); await tap(p, "#sso");
  check("치기만 하고 다른 방법으로 들어가면 저장하지 않음", (await over()) && !(await saved()).length);
  await at("/ways"); await p.check("#keep"); await type(BAD); await tap(p, "#go"); await refused(); await sleep(600); await tap(p, "#sso");
  check("틀린 뒤 다른 방법으로 들어가면 저장하지 않음", (await over()) && !(await saved()).length);
  await at("/ways"); await p.check("#keep"); await type(PASS); await p.click("#screen-done"); await p.waitForSelector("#s-done:not([hidden])");
  check("보내지 않고 '다 했어요'를 누르면 저장하지 않고, 자동이라고도 하지 않음", (await over()) && !(await saved()).length && !(await p.textContent("#s-done")).includes("자동으로"));

  await at("/eye"); await p.check("#keep"); await write(p, "#em", "someone"); await write(p, "#pw", "Pw-nod-973x"); await tap(p, "#eye"); await sleep(1200); const seen = await p.isVisible("#keep");
  await tap(p, "#pw"); await p.keyboard.press("Backspace"); await p.keyboard.type("1!"); await sleep(200); await p.keyboard.press("Enter"); await over(); let typed = await next();
  check("사이트의 '보기' 단추로 보면서 고친 비밀번호가 저장됨", seen && typed === PASS, `${seen} ${typed.length}`);

  await at("/ways", "--no-saved"); await p.uncheck("#keep"); await type(BAD); await tap(p, "#sso"); await over(); let l = await saved();
  check("치다 말고 다른 방법으로 들어가면 저장되어 있던 것은 그대로", l.length === 1 && !l[0].bad, JSON.stringify(l));
  a = await ask(A + "/six"); l = await saved();
  check("저장된 로그인 뒤에 무엇인지 안 적힌 여섯 칸이 나와도 링크를 줌", a.link && /typed in already/.test(a.out) && !l[0].bad, a.out); await cli("cancel", a.id);
  n = got.length; await at("/order");
  check("주문하는 화면의 비밀번호 칸에는 저장된 것을 넣지 않고 저장 칸도 없음", got.length === n && !(await p.isVisible("#keep"))); await cli("cancel", a.id);
  await at("/kind"); check("먼저 골라야 하는 것이 있으면 저장된 것을 보내지 않고 저장 칸도 없음", got.length === n && !(await p.isVisible("#keep")) && !(await saved())[0].bad); await cli("cancel", a.id);
}

// The tick counts as it stands in the end: on a slow site the login is on its way already, or the line was cut.
async function theTickAtTheEnd() {
  await attach(); let typed;
  await at("/late"); await type(PASS); await tap(p, "#go"); await p.check("#keep"); await over(); typed = await next();
  check("보낸 뒤에 체크해도 저장됨", typed === PASS, typed.length);
  await at("/late", "--no-saved"); await type(PASS); await tap(p, "#go"); await p.uncheck("#keep"); await over();
  check("보낸 뒤에 체크를 꺼도 지워짐", !(await saved()).length);
  await at("/scrambled"); await p.check("#keep"); await type(PASS); await tap(p, "#go"); await sleep(400); await tap(p, "#go"); await over(); typed = await next();
  check("사이트가 칸의 글자를 바꿔 놓은 뒤에 한 번 더 눌러도 친 그대로 저장됨", typed === PASS, typed.length); await cli("forget", "--all");

  await at("/ways"); await p.evaluate(() => { line.close(); document.getElementById("keep").click(); }); await sleep(3500);
  check("연결이 끊긴 사이에 켠 체크도 켜진 채로 있음", await p.isChecked("#keep")); await type(PASS); await tap(p, "#go"); await over();
  check("그대로 저장됨", (await next()) === PASS);
  await at("/ways", "--no-saved"); await p.evaluate(() => { line.close(); document.getElementById("keep").click(); }); await sleep(3500); const off = !(await p.isChecked("#keep")); await type(PASS); await tap(p, "#go"); await over();
  check("연결이 끊긴 사이에 끈 체크도 그대로", off && !(await saved()).length);
}

try {
  const part = process.argv[2];
  if (!part || part === "card") await onTheCard();
  good = PASS;
  if (!part || part === "page") await onThePage();
  if (!part || part === "only") await onlyWhatWorked();
  if (!part) await cli("forget", "--all");
  if (!part || part === "late") await theTickAtTheEnd();
  const files = readdirSync(DIR).filter((f) => statSync(join(DIR, f)).isFile());
  const leak = files.filter((f) => new RegExp("Pw-nod|someone@").test(readFileSync(join(DIR, f), "utf8")));
  check("기록·파일·Claude가 받은 글 어디에도 비밀번호가 없음", !leak.length && !/Pw-nod/.test(said), leak.join());
} catch (e) { check("끝까지 진행", false, e.stack); }
await cli("forget", "--all");
await pages?.close().catch(() => {});
await browser.close(); daemon.kill(); killProfile(join(DIR, "browser-profile"));
for (const s of [s1, s2, s3]) { s.closeAllConnections(); s.close(); }
await sleep(1000); try { rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
