// The user's own Chrome (--chrome): a tab that was open and signed in before nod came is handed to the phone, nod's own
// browser keeps working beside it, and the user's other tabs and logins stay out of reach.
// The "user's Chrome" is Chrome for Testing with a profile of its own; E2E_REAL_CHROME=1 takes the installed Chrome
// (it needs a screen), E2E_HEADED=1 shows the windows. E2E_USERS_BROWSER=<path> puts the extension into that browser (Edge).
import { chromium, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cftExe, fetchBrowser } from "../src/fetchbrowser.mjs";
import { findBrowser, killProfile } from "../src/browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-chrome-")), REAL = !!process.env.E2E_REAL_CHROME;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + String(extra).replace(/\n/g, " ").slice(0, 300) : ""}`); };
const until = async (f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await f()) return true; return false; };

const got = {};
const site = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), member = /member=1/.test(q.headers.cookie || "");
  const html = (title, body) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta name=viewport content="width=device-width"><title>${title}</title><body style="margin:20px;font:18px sans-serif"><p id=who>${member ? "회원님" : "손님"}</p>${body}<script>fetch("/size?v="+innerWidth+"x"+innerHeight)</script>`); };
  if (u.pathname === "/start") { r.writeHead(302, { "set-cookie": "member=1; Path=/", location: "/code" }); return r.end(); }
  if (u.pathname === "/code") return html("인증번호", `<form action=/cap><label for=c>인증번호</label><input id=c name=c autocomplete=one-time-code inputmode=numeric><button>확인</button></form>`);
  if (u.pathname === "/size") { got.size = u.searchParams.get("v"); return r.end(); }
  if (u.pathname === "/cap") { got.code = u.searchParams.get("c"); got.member = member; return html("보안문자", `<canvas id=k width=200 height=60 style="background:#cde"></canvas><form action=/done><p>captcha</p><input id=ca name=a autocomplete=off style="position:absolute;left:20px;top:200px;height:40px;width:200px"></form>`); }
  if (u.pathname === "/done") { got.cap = u.searchParams.get("a"); return html("완료", "<h1>환영합니다</h1>"); }
  if (u.pathname === "/private") return html("내 비밀 메일", "아무에게도 안 보여야 함");
  if (u.pathname === "/twin") return html("쌍둥이 " + u.search, "");
  if (u.pathname === "/plain") return html("다른 일", "<label for=x>인증번호</label><input id=x autocomplete=one-time-code>");
  r.writeHead(404); r.end();
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const cft = process.env.NOD_CFT || (existsSync(cftExe(join(homedir(), ".nod")) || "") ? cftExe(join(homedir(), ".nod")) : await fetchBrowser(DIR));
const env = { ...process.env, NOD_DIR: DIR, NOD_CFT: cft, NOD_HEADLESS: "1", NOD_NO_TUNNEL: "1", NOD_PORT: String(45000 + Math.floor(Math.random() * 900)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const start = () => spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const EXT = join(DIR, "chrome-extension");
async function usersChrome(name, ...urls) {
  const base = [`--user-data-dir=${join(DIR, name)}`, "--no-first-run", "--no-default-browser-check", ...(process.platform === "darwin" ? ["--use-mock-keychain"] : ["--password-store=basic"]), ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
  if (!REAL) {
    const other = process.env.E2E_USERS_BROWSER, headless = process.env.E2E_HEADED ? [] : ["--headless=new"];
    // Installed browsers no longer take --load-extension, so there it goes in through the debugging pipe.
    const p = other ? spawn(other, [...base, ...headless, "--remote-debugging-port=0", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] })
      : spawn(cft, [...base, ...headless, "--remote-debugging-port=0", `--load-extension=${EXT}`, "about:blank"], { stdio: "ignore" });
    // Without a window it takes one address only: the rest are opened the way a person would, as tabs of their own.
    const at = join(DIR, name, "DevToolsActivePort");
    await until(() => existsSync(at) && readFileSync(at, "utf8").includes("\n"));
    if (other) {
      const loaded = new Promise((r) => { let o = ""; p.stdio[4].on("data", (d) => { o += d; if (o.includes("\0")) r(o); }); setTimeout(() => r("no answer"), 15000); });
      p.stdio[3].write(JSON.stringify({ id: 1, method: "Extensions.loadUnpacked", params: { path: EXT } }) + "\0");
      console.log("extension in", other.split(/[\\/]/).pop(), (await loaded).replace(/\0/g, "").slice(0, 200));
    }
    // Right after its start a browser on Windows can lose pages for good (nod itself opens such a page again).
    const dev = (path, o) => fetch(`http://127.0.0.1:${readFileSync(at, "utf8").split("\n")[0]}/json/${path}`, o);
    for (const u of urls) for (let i = 0; i < 6; i++) {
      const { id } = await (await dev("new?" + encodeURIComponent(u), { method: "PUT" })).json();
      if (await until(async () => /[가-힣]/.test((await (await dev("list")).json()).find((t) => t.id === id)?.title || ""), 5000)) break;
      console.log("page lost at the start, opened again:", new URL(u).pathname);
      await dev("close/" + id);
    }
    return p;
  }
  const p = spawn(findBrowser(), [...base, "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", ...urls], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  p.stdio[4].on("data", () => {});
  await sleep(2500);
  p.stdio[3].write(JSON.stringify({ id: 1, method: "Extensions.loadUnpacked", params: { path: EXT } }) + "\0");
  return p;
}

let daemon = start(), users, second, phones;
try {
  await until(async () => (await cli("status")).code === 0, 40000);
  const first = await cli("chrome");
  check("처음엔 까는 법과 폴더를 알려 줌", first.code === 3 && first.out.includes(EXT) && existsSync(join(EXT, "manifest.json")), first.out);
  const off = await cli("open", SITE + "/code", "--chrome");
  check("크롬이 없으면 그렇다고 말함", off.code === 3 && /does not answer/.test(off.out), off.out);

  users = await usersChrome("users", SITE + "/start", SITE + "/twin?1", SITE + "/twin?2", SITE + "/private");
  check("원래 크롬이 연결됨", await until(async () => (await cli("chrome")).code === 0, 40000));
  const st = await cli("status");
  check("nod 브라우저와 동시에 연결됨", /browser: Chrome\//.test(st.out) && /user's Chrome: connected/.test(st.out), st.out);

  const none = await cli("read", "--chrome");
  check("고르지 않은 탭은 이름도 안 나옴", none.code === 3 && !/비밀|twin/.test(none.out), none.out);
  await until(async () => ((await cli("read", "--chrome", "--match", "twin")).out.match(/쌍둥이/g) || []).length === 2, 30000); // a slow computer is still opening them
  const two = await cli("read", "--chrome", "--match", "twin");
  check("여럿이 맞으면 맞는 것만 보여 주고 고르게 함", two.code === 3 && (two.out.match(/쌍둥이/g) || []).length === 2 && !/비밀/.test(two.out), two.out);
  const byId = await cli("read", "--chrome", "--tab", (two.out.match(/^\s+(\w{20,})/m) || [])[1]);
  check("그중 하나를 id로 고름", byId.code === 0 && /쌍둥이/.test(byId.out), byId.out);

  const ask = await cli("ask", "--why", "예약을 확인하려고 해요", "--chrome", "--match", "/code", "--no-wait");
  const link = (ask.out.match(/https?:\/\/\S+#k=\S+/) || [])[0], id = (ask.out.match(/nod wait (\S+)/) || [])[1];
  check("이미 열려 있던 탭으로 링크를 만듦", ask.code === 0 && link, link ? "" : ask.out);
  const waiting = cli("wait", id, "--timeout", "60");

  // The daemon restarts while the link is out: both browsers come back and the link still works.
  daemon.kill(); await sleep(800); daemon = start();
  check("nod가 다시 켜져도 원래 크롬이 다시 붙음", await until(async () => /user's Chrome: connected/.test((await cli("status")).out), 40000));

  phones = await chromium.launch({ executablePath: findBrowser() || cft, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
  const phone = await (await phones.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  await phone.goto(link);
  await phone.waitForSelector("#s-card:not([hidden])", { timeout: 20000 });
  await (await phone.$("#card-fields input")).fill("482913");
  if (got.code === undefined) await phone.click("#card-go").catch(() => {});
  check("휴대폰에서 넣은 인증번호가 그 탭에 들어감", await until(() => got.code === "482913"), got.code);
  check("원래 있던 로그인이 그대로임", got.member === true);
  await sleep(1500);
  if (!(await phone.isVisible("#s-screen"))) for (const b of await phone.$$("#s-card button")) if (/화면/.test(await b.innerText())) { await b.click(); break; }
  await phone.waitForSelector("#s-screen:not([hidden])", { timeout: 15000 });
  check("휴대폰에 원래 크롬의 화면이 옴", await phone.waitForFunction(() => document.getElementById("shot-wait").hidden, null, { timeout: 15000 }).then(() => true, () => false));
  await sleep(1000);
  const box = await phone.locator("#shot-img").boundingBox(), size = got.size.split("x").map(Number);
  await phone.mouse.click(box.x + (120 / size[0]) * box.width, box.y + (220 / size[1]) * box.height);
  check("화면 속 칸을 누르면 키보드가 준비됨", await phone.waitForFunction(() => document.activeElement?.id === "typer", null, { timeout: 8000 }).then(() => true, () => false), JSON.stringify([box, size]));
  if (bad) await phone.screenshot({ path: join(tmpdir(), "nod-chrome-fail.png") });
  await phone.keyboard.type("7k2q"); await sleep(700); await phone.keyboard.press("Enter");
  check("화면을 눌러 쓴 글자가 들어감", await until(() => got.cap !== undefined) && got.cap === "7k2q", got.cap);
  await sleep(1200);
  if (!(await phone.isVisible("#s-done"))) for (const b of await phone.$$("button")) if ((await b.isVisible()) && /다 했/.test(await b.innerText())) { await b.click(); break; }
  const w = await waiting;
  check("에이전트에게 돌아옴", w.code === 0, w.out);
  const after = await cli("run", "document.title + innerWidth", "--chrome", "--match", "/done");
  check("같은 탭에서 이어서 일하고 창 크기도 돌아옴", after.code === 0 && /^완료/.test(after.out) && +after.out.trim().slice(2) > 450, after.out);

  const own = await cli("open", SITE + "/code"), mine = await cli("read", "--match", "/code");
  check("nod 브라우저는 따로 그대로 됨(로그인 안 섞임)", own.code === 0 && mine.code === 0 && /손님/.test(mine.out), mine.out);
  const opened = await cli("open", SITE + "/plain", "--chrome"), plain = await cli("read", "--chrome", "--match", "/plain");
  check("원래 크롬에 새 탭을 열면 로그인돼 있음", opened.code === 0 && /회원님/.test(plain.out), opened.out + plain.out);

  const ws = (await cli("browser", "--chrome")).out.match(/ws:\S+/)[0];
  const seen = await chromium.connectOverCDP(ws), pages = seen.contexts()[0].pages();
  check("도구를 직접 붙여도 고른 탭만 보임", pages.length >= 2 && !pages.some((p) => /private/.test(p.url())), pages.map((p) => p.url().replace(SITE, "")).join(" "));
  const tab = opened.out.split(" ")[0], direct = new WebSocket(ws.replace(/browser\/nod$/, "page/" + tab)), replies = {};
  direct.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) replies[d.id] = d; };
  await new Promise((r, no) => { direct.onopen = r; direct.onerror = no; });
  ["Network.getAllCookies", "Storage.getCookies", "Target.getTargets", "Runtime.evaluate", "Network.getCookies"].forEach((method, i) => direct.send(JSON.stringify({ id: i + 1, method, params: i === 3 ? { expression: "1+1" } : i === 4 ? { urls: ["https://example.com/"] } : {} })));
  await until(() => Object.keys(replies).length === 5, 8000);
  check("크롬 전체의 로그인 정보와 탭 목록은 못 꺼냄", [1, 2, 3, 5].every((i) => /NOT_IN_USERS_CHROME/.test(replies[i]?.error?.message)) && replies[4]?.result?.result?.value === 2, JSON.stringify(replies));
  direct.close();
  await seen.close();

  second = await usersChrome("second", SITE + "/private");
  await sleep(6000);
  const still = await cli("read", "--chrome", "--match", "/plain");
  check("다른 프로필에도 깔려 있어도 먼저 붙은 쪽이 안 끊김", still.code === 0 && /회원님/.test(still.out), still.out);
  second.kill(); second = null;
  users.kill(); await sleep(1500);
  const gone = await cli("read", "--chrome", "--match", "/plain");
  check("크롬을 끄면 그렇다고 말함", gone.code === 3 && /does not answer/.test(gone.out), gone.out);
} catch (e) { check("끝까지 돎", false, e.stack); }
await phones?.close();
for (const p of [users, second, daemon]) p?.kill();
for (const n of ["users", "second", "browser-profile"]) killProfile(join(DIR, n));
await sleep(1500);
rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
