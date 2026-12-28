// End to end, the way it is used: an agent asks, the phone opens the link, logs in on the card, the site raises a
// CAPTCHA, the phone switches to the live screen, the user types it, the login finishes and `nod ask` returns.
// Runs the real daemon and CLI; the "phone" is a phone-sized browser. No tunnel (NOD_NO_TUNNEL) unless
// E2E_TUNNEL=1. Works on macOS, Windows and Linux.
import { chromium, webkit, devices } from "playwright-core";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stopTunnel } from "../src/tunnel.mjs";
import { launchChrome } from "./launch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-e2e-"));
const results = [];
const check = (name, ok, extra = "") => { results.push([name, !!ok]); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timings = {};

// ---- the site: email + password, then a CAPTCHA popup, then signed in ----------------------------------------
const LOGIN = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>시험 로그인</title>
<body style="font:16px sans-serif;margin:0;padding:24px"><h2>로그인</h2>
<form id=f><label for=em>아이디 (이메일)</label><br><input id=em name=loginId type=email style="width:90%;font-size:18px"><br><br>
<label for=pw>비밀번호</label><br><input id=pw name=password type=password style="width:90%;font-size:18px"><br><br>
<button type=submit>로그인</button></form>
<script>
f.onsubmit=(e)=>{e.preventDefault();
  if(em.value!=="me@example.com"||pw.value!=="pw-1234!"){document.title="틀림";return}
  const d=document.createElement("div");d.id="cap";
  d.style.cssText="position:fixed;left:20px;right:20px;top:60px;background:#fff;border:2px solid #333;padding:16px;z-index:9";
  d.innerHTML='<b>보안문자 입력</b><br><img alt="captcha 보안문자" width=200 height=60 src="data:image/svg+xml;utf8,<svg xmlns=%27http://www.w3.org/2000/svg%27 width=%27200%27 height=%2760%27><text x=%2720%27 y=%2742%27 font-size=%2736%27>7K2Q</text></svg>"><br><input id=ca aria-label="보안문자" style="font-size:18px;width:80%"><br><button id=ok>확인</button>';
  document.body.appendChild(d);
  const fin=()=>{ if(ca.value.toUpperCase()==="7K2Q"){document.body.innerHTML="<h2>로그인되었습니다</h2>";document.title="완료"} };
  ok.onclick=fin; ca.addEventListener("keydown",e=>{if(e.key==="Enter")fin()});
};
</script>`;
const site = createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(LOGIN); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}/login`;

// ---- the daemon (as installed, but in a temp folder) --------------------------------------------------------
const env = { ...process.env, NOD_DIR: DIR, NOD_HEADLESS: "1", NOD_PORT: String(47000 + Math.floor(Math.random() * 900)), NOD_LOG_STDOUT: "", NOD_DEBUG: "1" };
if (!process.env.E2E_TUNNEL) env.NOD_NO_TUNNEL = "1";
// E2E_NO_SYSTEM_BROWSER=1: act as a computer with no Chrome/Edge/Chromium, so nod fetches its own.
if (process.env.E2E_NO_SYSTEM_BROWSER) env.NOD_IGNORE_SYSTEM_BROWSER = "1";
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
let daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (args, opts = {}) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env, ...opts });
  let out = "";
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
for (let i = 0; i < 300; i++) { const r = await cli(["status"]); if (r.code === 0 && !r.out.includes("browser: starting")) break; await sleep(500); }

let phone, browser, waiter;
try {
  const st = await cli(["status"]);
  check("상주 프로그램이 뜸", st.code === 0, st.out.split("\n")[0]);

  // agent: ask (opens the site in the nod browser), no wait; then wait in the background like an agent would
  const t0 = Date.now();
  const ask = await cli(["ask", "--why", "예약을 확인하려고 해요", "--open", SITE, "--no-wait"]);
  const link = (ask.out.match(/https?:\/\/\S+#k=\S+/) || [])[0];
  timings.askMs = Date.now() - t0;
  check("nod ask가 링크를 줌", ask.code === 0 && link, link ? link.replace(/#k=.*/, "#k=…") : ask.out);
  check("안 연 링크는 60분 동안 열 수 있다고 알림", /within 60 minutes/.test(ask.out));
  const id = (ask.out.match(/nod wait (\S+)/) || [])[1];
  waiter = cli(["wait", id, "--timeout", "120"]);

  // phone
  browser = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : await launchChrome();
  const ctx = await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined });
  phone = await ctx.newPage();
  const t1 = Date.now();
  await phone.goto(link);
  const drawn = () => phone.waitForSelector("#s-screen:not([hidden])", { timeout: 20000 }).then(() => phone.waitForFunction(() => document.getElementById("shot-wait").hidden, null, { timeout: 15000 }));
  await drawn();
  timings.firstScreenMs = Date.now() - t1;
  check("링크를 열면 사이트의 로그인 화면이 바로 보임", true, `${timings.firstScreenMs} ms`);
  check("실제 사이트 주소가 보임", (await phone.textContent("#s-screen .host")).replace(/\u200b/g, "").startsWith("127.0.0.1"));
  const inside = await chromium.connectOverCDP(`http://127.0.0.1:${readFileSync(join(DIR, "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0].trim()}`); // the test looks inside; agents are refused while the user works
  const site0 = inside.contexts()[0].pages().find((p) => p.url().startsWith(SITE));
  const tapOn = async (sel) => { await sleep(300); const b = await site0.locator(sel).boundingBox(), w = await site0.evaluate(() => [innerWidth, innerHeight]), i = await phone.locator("#shot-img").boundingBox(); await phone.mouse.click(i.x + ((b.x + b.width / 2) / w[0]) * i.width, i.y + ((b.y + b.height / 2) / w[1]) * i.height); await sleep(400); };
  await tapOn("#em"); await phone.keyboard.type("me@example.com");
  await tapOn("#pw"); await phone.keyboard.type("pw-1234!"); await sleep(400);
  check("아이디와 비밀번호가 그 칸에 들어감", (await site0.inputValue("#em")) + (await site0.inputValue("#pw")) === "me@example.compw-1234!");
  const t2 = Date.now();
  await tapOn("button"); await site0.waitForSelector("#cap", { timeout: 15000 }); await sleep(1200);
  check("쓰기 시작하면 주소창에서 열쇠가 지워짐", !phone.url().includes("#k="));
  await phone.waitForFunction(() => document.getElementById("shot-wait").hidden, null, { timeout: 15000 });
  timings.captchaMs = Date.now() - t2;
  check("휴대폰에 실제 화면이 옴", true, `${timings.captchaMs} ms`);
  const ratio = await phone.$eval("#shot-img", (i) => { const r = i.getBoundingClientRect(); return { natural: i.width / i.height, shown: r.width / r.height }; });
  check("휴대폰 화면 사진의 가로세로 비율이 그대로", Math.abs(ratio.natural - ratio.shown) < 0.01, `원본 ${ratio.natural.toFixed(3)} / 보이는 ${ratio.shown.toFixed(3)}`);

  // A still page for longer than the four seconds after which nod asks for a new picture: same size, never an empty one.
  await phone.evaluate(() => { const c = document.getElementById("shot-img"), g = c.getContext("2d"), d = g.drawImage; window.sizes = []; g.drawImage = function (...a) { d.apply(this, a); window.sizes.push(c.width + "x" + c.height); }; });
  await sleep(5500);
  const sizes = await phone.evaluate(() => window.sizes);
  check("가만히 있는 화면이 깜빡이지 않음(그림 크기가 그대로)", new Set(sizes).size <= 1, `${sizes.length}장 ${[...new Set(sizes)]}`);

  // where is the CAPTCHA input on the real page ? tap that spot on the phone's picture
  const port = readFileSync(join(DIR, "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0].trim(); // the test looks inside; agents are refused while the user works
  const pb = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const sitePage = pb.contexts()[0].pages().find((p) => p.url().startsWith(SITE));
  const box = await sitePage.locator("#ca").boundingBox();
  const vw = await sitePage.evaluate(() => [innerWidth, innerHeight]);
  const img = await phone.locator("#shot-img").boundingBox();
  await phone.mouse.click(img.x + ((box.x + box.width / 2) / vw[0]) * img.width, img.y + ((box.y + box.height / 2) / vw[1]) * img.height);
  await sleep(600);
  if (process.env.E2E_DEBUG) console.log("debug", JSON.stringify({ box, vw, img, active: await sitePage.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)), phoneActive: await phone.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)) }));
  check("화면 속 칸을 누르면 휴대폰 키보드 입력이 준비됨", await phone.evaluate(() => document.activeElement?.id === "typer"));
  const t3 = Date.now();
  await phone.keyboard.type("7k2q");
  for (let i = 0; i < 40; i++) { if ((await sitePage.inputValue("#ca")) === "7k2q") break; await sleep(100); }
  timings.typeMs = Date.now() - t3;
  check("치는 대로 그 칸에 들어감", (await sitePage.inputValue("#ca")) === "7k2q", `${timings.typeMs} ms`);
  await phone.keyboard.type("x");
  await phone.keyboard.press("Backspace");
  await sleep(600);
  check("지우기 키도 그 칸에서 한 글자를 지움", (await sitePage.inputValue("#ca")) === "7k2q", await sitePage.inputValue("#ca"));
  await phone.keyboard.press("Enter");
  await phone.waitForSelector("#s-done:not([hidden])", { timeout: 20000 });
  check("로그인이 끝나면 '다 했어요' 없이 완료 화면", true);
  const w = await waiter;
  check("에이전트의 nod wait가 끝남(0)", w.code === 0, w.out.trim().split("\n")[0]);
  const host = "127.0.0.1:" + site.address().port;
  const rd = await cli(["read", "--match", host]), rn = await cli(["run", "document.title", "--match", host]), wrong = await cli(["run", "nope.nope", "--match", host]);
  const pic = join(DIR, "그림 1.jpg"), sh = await cli(["shot", pic, "--match", host]);
  check("브라우저 도구가 없어도 이어서 읽고·실행하고·찍음", rd.code === 0 && rd.out.includes(host) && rn.out.trim() === "완료" && wrong.code === 1 && sh.code === 0 && readFileSync(pic).subarray(0, 2).toString("hex") === "ffd8", [rn.out.trim(), wrong.out.trim().split("\n")[0], sh.out.trim()].join(" / "));
  const cloud = spawnSync(process.execPath, [join(ROOT, "cli/nod.mjs"), "ask", "--open", "http://127.0.0.1:9/"], { env: { ...env, CLAUDE_CODE_REMOTE: "true" }, encoding: "utf8" });
  check("클라우드에서는 어디서 해야 하는지 말하고 멈춤", cloud.status === 3 && /runs in the cloud/.test(cloud.stdout), String(cloud.status));
  check("사이트가 실제로 로그인됨", (await sitePage.title()) === "완료");
  await pb.close();

  // the link cannot be used again
  const again = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"] })).newPage();
  await again.goto(link);
  await again.waitForSelector("#s-end:not([hidden])", { timeout: 15000 });
  check("끝난 링크를 다시 열면 '새 링크를 달라고 하세요'", (await again.textContent("#end-p")).includes("새 링크"));

  // a wrong key
  const bad = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"] })).newPage();
  await bad.goto(link.replace(/#k=.*/, "#k=" + "A".repeat(43)));
  await bad.waitForSelector("#s-end:not([hidden])", { timeout: 15000 });
  check("틀린 열쇠는 들어오지 못함", true);

  // nothing secret in the daemon's log
  const logText = readFileSync(join(DIR, "daemon.log"), "utf8");
  check("비밀번호·열쇠가 기록에 없음", !logText.includes("pw-1234!") && !logText.includes(link.split("#k=")[1]));
  if (process.env.E2E_TUNNEL) {
    // the tunnel program dies: the agent gets the new address by itself, and the new link works
    const again = await cli(["ask", "--why", "주소가 바뀌는 시험", "--open", SITE, "--no-wait"]);
    const w = cli(["wait", (again.out.match(/nod wait (\S+)/) || [])[1], "--timeout", "150"]);
    const pid = JSON.parse(readFileSync(join(DIR, "tunnel.json"), "utf8")).pid;
    process.kill(pid);
    const t4 = Date.now(), r = await w, fresh = (r.out.match(/https?:\/\/\S+#k=\S+/) || [])[0];
    timings.newAddressMs = Date.now() - t4;
    check("터널이 죽으면 에이전트가 새 링크를 받음", r.code === 7 && fresh && !again.out.includes(fresh), `${timings.newAddressMs} ms`);
    const p2 = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
    await p2.goto(fresh);
    check("새 링크가 실제로 열림", await p2.waitForSelector("#s-screen:not([hidden])", { timeout: 20000 }).then(() => true, () => false));
  }
} catch (e) {
  try { const c = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8")); const pr = await (await fetch(`http://127.0.0.1:${c.port}/api/cdp`, { headers: { authorization: "Bearer " + c.token } })).json(); console.log("tabs:", (await (await fetch(`http://127.0.0.1:${pr.port}/json/list`)).json()).map((t) => t.type + " " + t.url + " " + t.title)); } catch (x) { console.log("tabs?", x.message); }
  try { console.log("phone shows:", await phone.evaluate(() => [...document.querySelectorAll("section")].filter((x) => !x.hidden).map((x) => x.id + ": " + x.innerText.replace(/\s+/g, " ").slice(0, 160)))); } catch {}
  try { console.log(readFileSync(join(DIR, "daemon.log"), "utf8").split("\n").join("\n")); } catch {}
  check("진행 중 오류: " + String(e.message).split("\n")[0], false);
} finally {
  await browser?.close().catch(() => {});
  try { daemon.kill(); } catch {}
  stopTunnel(DIR);
  try {
    if (process.platform === "win32") execFileSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`], { stdio: "ignore" });
    else execFileSync("pkill", ["-f", DIR], { stdio: "ignore" });
  } catch {}
  site.close();
  await sleep(800);
  try { rmSync(DIR, { recursive: true, force: true }); } catch {}
  writeFileSync(join(ROOT, "test", "last-timings.json"), JSON.stringify(timings, null, 2));
  console.log("timings", JSON.stringify(timings));
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
