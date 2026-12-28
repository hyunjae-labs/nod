// A login window that another page opened (window.open) is handed over: it can close by itself at any time, because the
// login worked or because the site closes it after a while. `nod wait` has to end then, and say where to look.
// Runs in nod's own browser; E2E_AT=chrome takes the user's Chrome (--chrome) instead.
import { devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cftExe, fetchBrowser } from "../src/fetchbrowser.mjs";
import { killProfile } from "../src/browser.mjs";
import { launchChrome } from "./launch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), CHROME = process.env.E2E_AT === "chrome", AT = CHROME ? ["--chrome"] : [];
const DIR = mkdtempSync(join(tmpdir(), "nod-popup-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await f().catch(() => false)) return true; return false; };
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && extra ? " · " + String(extra).replace(/\n/g, " ").slice(0, 400) : ""}`); };

// Where the boxes and the button of the login page stand, as parts of its window, told by the page itself: nobody can
// look into the user's own Chrome.
let spots = [];
const SPOTS = `<script>(onresize = () => fetch("/spots?v=" + JSON.stringify([...document.querySelectorAll("input, button")].map((e) => { const r = e.getBoundingClientRect(); return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]; }))))()</script>`;
const site = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), n = u.searchParams.get("n");
  r.setHeader("content-type", "text/html; charset=utf-8");
  const html = (title, body) => r.end(`<!doctype html><meta charset=utf-8><title>${title}</title><body style="font:18px sans-serif">${body}`);
  if (u.pathname === "/spots") { spots = JSON.parse(u.searchParams.get("v")); return r.end(); }
  if (u.pathname === "/home") return html("home " + n, `<h1 id=h>손님</h1><button id=go>로그인</button><script>
    const real = setTimeout; window.setTimeout = (f, d, ...a) => { if (d > 2000) window.asked = d; return real(f, d, ...a); };
    go.onclick = () => { window.w = open("/login?n=${n}", "p${n}", "width=420,height=600"); setTimeout(() => w.close(), ${+u.searchParams.get("ms") || 60000}); };
  </script>`);
  if (u.pathname === "/login") return html("login " + n, `<form onsubmit="event.preventDefault();opener.h.textContent='환영합니다';window.close()"><label for=e>이메일</label><input id=e type=email><label for=p>비밀번호</label><input id=p type=password><button>로그인</button></form>${SPOTS}`);
  if (u.pathname === "/direct") return html("direct", `<form onsubmit="event.preventDefault();document.body.innerHTML='<h1>환영합니다</h1><a href=#>로그아웃</a>'"><label for=e>이메일</label><input id=e type=email><label for=p>비밀번호</label><input id=p type=password><button>로그인</button></form>${SPOTS}`);
  html("plain " + n, `<label for=c>인증번호</label><input id=c autocomplete=one-time-code>`);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;
const cft = process.env.NOD_CFT || (existsSync(cftExe(join(homedir(), ".nod")) || "") ? cftExe(join(homedir(), ".nod")) : await fetchBrowser(DIR));
const env = { ...process.env, NOD_DIR: DIR, NOD_CFT: cft, NOD_HEADLESS: "1", NOD_NO_TUNNEL: "1", NOD_PORT: String(46000 + Math.floor(Math.random() * 900)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const ask = async (...how) => { const { code, out } = await cli("ask", ...how, ...AT, "--no-wait"); return { code, out, link: out.match(/https?:\/\/\S+#k=\S+/)?.[0], id: out.match(/nod wait (\S+)/)?.[1] }; };
// Ends by itself, or is cut off: the old program waited on for an hour.
const waited = async (id, s = 12) => { const t = Date.now(), w = await cli("wait", id, "--timeout", String(s)); return { ...w, s: (Date.now() - t) / 1000 }; };
let n = 0, users, phones;
async function popup(ms) { // the page, its login window open, and the link for that window
  const at = `home?n=${++n}`;
  await cli("open", `${SITE}/${at}${ms ? "&ms=" + ms : ""}`, ...AT);
  await cli("run", "go.click()", "--match", at, ...AT);
  await until(async () => (await cli("read", "--match", `login?n=${n}`, ...AT)).code === 0);
  return { home: at, ...(await ask("--match", `login?n=${n}`)) };
}
async function phone(link) {
  const p = await (await phones.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  await p.goto(link);
  return p;
}
// On the site's own page, as a finger does it: a tap on the picture, then the phone's keyboard.
const live = async (p) => { await p.waitForSelector("#s-screen:not([hidden])", { timeout: 20000 }); await p.waitForSelector("#shot-wait", { state: "hidden", timeout: 15000 }); };
const tap = async (p, i) => { await sleep(300); const b = await p.locator("#shot-img").boundingBox(); await p.touchscreen.tap(b.x + spots[i][0] * b.width, b.y + spots[i][1] * b.height); await sleep(400); };
const login = async (p) => { for (const [i, text] of ["me@example.com", "good"].entries()) { await tap(p, i); await p.keyboard.type(text); await sleep(200); } await tap(p, 2); };
try {
  await until(async () => (await cli("status")).code === 0, 40000);
  if (CHROME) {
    await cli("chrome");
    users = spawn(cft, [`--user-data-dir=${join(DIR, "users")}`, "--no-first-run", "--no-default-browser-check", "--headless=new", ...(process.platform === "darwin" ? ["--use-mock-keychain"] : ["--password-store=basic"]), ...(process.platform === "linux" ? ["--no-sandbox"] : []), `--load-extension=${join(DIR, "chrome-extension")}`, "about:blank"], { stdio: "ignore" });
    check("크롬이 연결됨", await until(async () => (await cli("chrome")).code === 0, 40000));
  }
  phones = await launchChrome({ otherwise: cft });

  { // closed by the site before the phone came
    const a = await popup(6000);
    check("다른 페이지가 띄운 창이면 스스로 닫힐 수 있다고 알림", a.link && /close/.test(a.out) && a.out.includes("/home"), a.out);
    const st = await cli("status");
    check("상태에 사이트 이름이 나옴", /open links: 127\.0\.0\.1/.test(st.out), st.out);
    const w = await waited(a.id);
    check("휴대폰이 오기 전에 창이 닫혀도 wait가 바로 끝남", w.code === 8 && w.s < 11, `${w.code} ${w.s}s ${w.out}`);
    check("원래 페이지를 먼저 보라고 함", w.out.includes("/home") && /before the user/.test(w.out), w.out);
    check("열린 링크로 남지 않음", /open links: none/.test((await cli("status")).out));
  }
  for (const ms of [300, 1500]) { // the phone comes at about the moment the window goes
    const a = await popup();
    await cli("run", `setTimeout(() => w.close(), ${ms})`, "--match", a.home, ...AT); // nod itself touches nothing once a phone is there
    const p = await phone(a.link), w = await waited(a.id);
    check(`창이 닫힐 무렵(${ms}ms) 휴대폰이 들어와도 wait가 끝남`, w.code === 8, `${w.code} ${w.s}s ${w.out}`);
    check("그때 휴대폰도 끝난 화면을 봄", await until(() => p.isVisible("#s-end"), 5000));
  }
  { // the login works and the window closes itself
    const a = await popup(), p = await phone(a.link);
    await live(p); await login(p);
    const w = await waited(a.id);
    check("로그인이 돼서 창이 닫히면 실패라고 하지 않음", w.code === 8 && !/failed/.test(w.out) && /after the user/.test(w.out), `${w.code} ${w.out}`);
    const tab = w.out.match(/--tab (\S+)/)?.[1], home = await cli("read", "--tab", tab || "?", ...AT);
    check("알려 준 탭이 원래 페이지이고 로그인돼 있음", /환영합니다/.test(home.out), home.out);
    check("휴대폰에 새 링크를 달라고 하지 않음", await until(async () => /확인할게요/.test(await p.textContent("#s-end")) && (await p.isVisible("#s-end")), 5000), await p.evaluate(() => [...document.querySelectorAll(".screen")].filter((e) => !e.hidden).map((e) => e.id + ": " + e.innerText).join(" / ")).catch(String));
  }
  { // an ordinary page
    await cli("open", `${SITE}/plain?n=${++n}`, ...AT);
    const a = await ask("--match", `plain?n=${n}`);
    check("보통 탭에는 그 말을 붙이지 않음", a.link && !/close/.test(a.out), a.out);
    await cli("close", "--match", `plain?n=${n}`, ...AT);
    const w = await waited(a.id);
    check("보통 탭이 닫히면 실패로 바로 끝남", w.code === 6 && w.s < 11 && /closed/.test(w.out), `${w.code} ${w.s}s ${w.out}`);
  }
  { // nod signs in with the kept login, and the window closes itself: no link for a window that is gone
    const a = await ask("--open", SITE + "/direct"), p = await phone(a.link);
    await live(p);
    if (!(await p.isChecked("#keep"))) await p.click("label:has(#keep)");
    await login(p);
    const kept = (await waited(a.id, 25)).code === 0 && /127/.test((await cli("saved")).out), b = await popup();
    check("저장된 로그인으로 창이 닫히면 링크 없이 원래 페이지를 알려 줌", kept && b.code === 8 && !b.link && b.out.includes("/home"), `${kept} ${b.code} ${b.out}`);
    check("그 페이지는 로그인돼 있음", /환영합니다/.test((await cli("read", "--match", b.home, ...AT)).out));
  }
  { // the way the skill gives for a window with a time limit, exactly as it stands there
    const js = readFileSync(join(ROOT, "skills/nod/references/login-window.md"), "utf8").match(/nod run "(\(\(\) => \{[^\n]*setTimeout[^\n]*)" --chrome/)?.[1], at = `home?n=${++n}`;
    await cli("open", `${SITE}/${at}`, ...AT);
    const r = js && (await cli("run", js, "--match", at, ...AT));
    await cli("run", "go.click()", "--match", at, ...AT);
    const got = await cli("run", "window.asked", "--match", at, ...AT);
    check("스킬의 방법대로 하면 60초가 30분이 됨", r?.code === 0 && got.out.trim() === "1800000", (r?.out || "글에 없음") + got.out);
  }
} catch (e) { check("끝까지 돎", false, e.stack); }
await phones?.close();
if (bad) try { console.log(readFileSync(join(DIR, "daemon.log"), "utf8")); } catch {}
for (const p of [users, daemon]) p?.kill();
for (const d of ["users", "browser-profile"]) killProfile(join(DIR, d));
site.close();
await sleep(1200);
rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
