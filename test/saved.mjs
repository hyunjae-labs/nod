// Logins the user keeps: saved only when ticked and only after the login went through, then used without the phone;
// what only the person can do still comes as a link; a wrong one is tried once; no other address ever gets it.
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
const GET = {
  "/login": form("/in"), "/otp-login": form("/in-otp"), "/cap-login": form("/in-cap"),
  "/id": page(`<form method=post action="/pw"><label for=em>이메일</label><input id=em name=em type=email><button>다음</button></form>`),
  "/news": page(`<p>${"소식 ".repeat(50)}</p><form method=post action="/newsletter"><label for=em>이메일</label><input id=em name=em type=email><button>다음</button></form>`),
  "/change": page(`<form method=post action="/changed"><label for=a>현재 비밀번호</label><input id=a name=a type=password><label for=b>새 비밀번호</label><input id=b name=b type=password><button>확인</button></form>`),
  "/home": OK,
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
const phone = async (link) => { const ctx = await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined }); const p = await ctx.newPage(); await p.goto(link); return p; };
const card = (p) => p.waitForSelector("#s-card:not([hidden])", { timeout: 15000 });
const fill = async (p, vals) => { const i = p.locator("#card-fields input"); for (let n = 0; n < vals.length; n++) await i.nth(n).fill(vals[n]); };
const wait = (id) => cli("wait", id, "--timeout", "40");
const saved = async () => JSON.parse((await cli("saved", "--json")).out);

try {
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

  a = await ask(A + "/otp-login"); check("인증번호가 나오면 그것만 링크로", a.link && /typed in already/.test(a.out), a.out);
  await sleep(4500); n = got.length; p = await phone(a.link); await card(p);
  check("링크를 늦게 열면 다시 로그인해 새 인증번호 화면이 나옴", (await p.textContent("#card-h")).includes("인증번호") && got.length === n + 1 && got[n].pw === PASS);
  await p.fill("#card-fields input", "123456");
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

  const files = readdirSync(DIR).filter((f) => statSync(join(DIR, f)).isFile());
  const leak = files.filter((f) => new RegExp("Pw-nod|someone@").test(readFileSync(join(DIR, f), "utf8")));
  check("기록·파일·Claude가 받은 글 어디에도 비밀번호가 없음", !leak.length && !/Pw-nod/.test(said), leak.join());
} catch (e) { check("끝까지 진행", false, e.stack); }
await cli("forget", "--all");
await browser.close(); daemon.kill(); killProfile(join(DIR, "browser-profile"));
for (const s of [s1, s2, s3]) { s.closeAllConnections(); s.close(); }
await sleep(1000); try { rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
