// Failures nod has to survive:
//   the daemon restarts while the phone is on it (an update), the phone drops off (a trip to the SMS app),
//   a link-preview bot opens the link first, the tab stops drawing, a link opened too late, a guessed key.
import { chromium, webkit, devices } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "../src/browser.mjs";
import { stopTunnel } from "../src/tunnel.mjs";
import { K } from "../src/keys.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-rel-"));
const results = [], timings = {};
const check = (name, ok, extra = "") => { results.push([name, !!ok]); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>시험</title>
<body style="margin:0;padding:24px;font:16px sans-serif"><form onsubmit="event.preventDefault()"><label for=em>아이디</label><input id=em type=email><label for=pw>비밀번호</label><input id=pw type=password><button>로그인</button></form>`;
const hits = [], asked = (u) => hits.filter((x) => u.endsWith(x)).length;
const site = createServer((q, r) => { hits.push(q.url); r.setHeader("content-type", "text/html; charset=utf-8"); r.end(PAGE); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}/`;

const env = { ...process.env, NOD_DIR: DIR, NOD_HEADLESS: "1", NOD_PORT: String(46000 + Math.floor(Math.random() * 900)), NOD_OPEN_WINDOW_MS: "8000", NOD_STALE_MS: "3000" };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
if (!process.env.E2E_TUNNEL) env.NOD_NO_TUNNEL = "1";
let daemon;
const startDaemon = () => { daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" }); };
const cli = (args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const up = async () => { for (let i = 0; i < 60; i++) { if ((await cli(["status"])).code === 0) return true; await sleep(300); } return false; };
const linkOf = (out) => (out.match(/https?:\/\/\S+#k=\S+/) || [])[0];

startDaemon();
await up();
const browser = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
const newPhone = async () => (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
try {
  // 1. a link-preview bot fetches the link first (no script, no key: the part after # is never sent)
  let ask = await cli(["ask", "--why", "시험", "--open", SITE, "--no-wait"]);
  let link = linkOf(ask.out);
  const bot = await fetch(link.split("#")[0], { headers: { "user-agent": "facebookexternalhit/1.1 Kakaotalk-scrap/1.0" } });
  const botBody = await bot.text();
  check("미리보기 봇은 열쇠를 못 받고 링크를 쓰지 못함", bot.ok && !botBody.includes(link.split("#k=")[1]));
  const phone = await newPhone();
  await phone.goto(link);
  await phone.waitForSelector("#s-card:not([hidden])", { timeout: 15000 });
  check("봇이 먼저 열어 봐도 사람은 그대로 열림", true);

  // 2. the phone drops off for a while (another app, a tunnel blip) and comes back
  await phone.context().setOffline(true);
  await phone.evaluate(() => window.dispatchEvent(new Event("offline")));
  await sleep(4000);
  const t0 = Date.now();
  await phone.context().setOffline(false);
  await phone.waitForSelector("#s-card:not([hidden])", { timeout: 20000 });
  timings.backOnlineMs = Date.now() - t0;
  check("휴대폰이 끊겼다 돌아와도 이어짐", true, `${timings.backOnlineMs} ms`);

  // 3. the daemon restarts (an update) while the phone is on the card
  await phone.fill("#card-fields input >> nth=0", "me@example.com");
  daemon.kill();
  await sleep(1200);
  check("상주 프로그램이 꺼지면 '잠깐 끊겼어요'", await phone.waitForSelector("#s-lost:not([hidden])", { timeout: 8000 }).then(() => true, () => false));
  const t1 = Date.now();
  startDaemon();
  await phone.waitForSelector("#s-card:not([hidden])", { timeout: 30000 });
  timings.reconnectAfterRestartMs = Date.now() - t1;
  check("다시 켜지면 저절로 다시 붙음(같은 링크)", true, `${timings.reconnectAfterRestartMs} ms`);
  check("다시 붙어도 쓰던 내용이 그대로", (await phone.inputValue("#card-fields input >> nth=0")) === "me@example.com");
  await phone.reload();
  await phone.waitForSelector("#s-card:not([hidden])", { timeout: 15000 });
  check("새로고침해도 같은 링크로 이어짐", true);

  // 4. the tab stops drawing: block its renderer; the phone must be moved to a fresh tab on the same page
  await phone.click("#card-screen");
  await phone.waitForFunction(() => document.getElementById("shot-wait").hidden, null, { timeout: 15000 });
  const port = readFileSync(join(DIR, "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0].trim();
  const pb = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const sitePage = pb.contexts()[0].pages().find((p) => p.url().startsWith(SITE));
  // It hangs while nod is fitting the page to the phone (a wide page is measured again at every new address).
  await sitePage.evaluate(() => { document.querySelector("meta[name=viewport]")?.remove(); document.body.insertAdjacentHTML("beforeend", "<div style='width:900px'>wide</div>"); history.pushState(0, "", "?wide"); });
  await sitePage.waitForFunction(() => innerWidth === 980, null, { timeout: 15000 });
  await sleep(600);
  sitePage.evaluate(() => { addEventListener("resize", () => { for (;;) {} }); history.pushState(0, "", "?next"); }).catch(() => {});
  const t2 = Date.now();
  const told = await phone.waitForFunction(() => /다시 불러오고 있어요/.test(document.body.innerText), null, { timeout: 12000 }).then(() => true, () => false);
  timings.stallNoticeMs = Date.now() - t2;
  check("멈춘 동안 휴대폰에 '다시 불러오고 있어요'가 보임", told, `${timings.stallNoticeMs} ms`);
  const moved = await phone.waitForFunction(() => /새로 열었어요/.test(document.body.innerText), null, { timeout: 40000 }).then(() => true, () => false);
  check("단계가 처음으로 돌아갔으면 그 사실을 알림", /처음으로 돌아갔어요/.test(await phone.innerText("body")));
  timings.stalledTabRecoveryMs = Date.now() - t2;
  check("멈춘 탭은 같은 주소의 새 탭으로 바꿔 이어감", moved, `${timings.stalledTabRecoveryMs} ms`);
  await pb.close().catch(() => {});

  // 5. a link opened after its window
  ask = await cli(["ask", "--why", "늦게 여는 시험", "--open", SITE, "--no-wait"]);
  const late = linkOf(ask.out);
  await sleep(9000);
  const p2 = await newPhone();
  await p2.goto(late);
  check("늦게 연 링크는 '새 링크를 달라고 하세요' 하나만", await p2.waitForSelector("#s-end:not([hidden])", { timeout: 15000 }).then(async () => (await p2.textContent("#end-p")).includes("새 링크"), () => false));

  // 5b. a link opened late but in time: the page given with --open is fresh, a tab handed over as it is stays as it is
  for (const [how, fresh] of [["--open", true], ["--match", false]]) {
    const url = SITE + "?late" + how;
    if (!fresh) await cli(["open", url]);
    ask = await cli(["ask", "--why", "늦게 여는 시험", how, url, "--no-wait"]);
    await sleep(4500);
    const first = asked(url), p = await newPhone();
    await p.goto(linkOf(ask.out));
    const card = await p.waitForSelector("#s-card:not([hidden])", { timeout: 15000 }).then(() => true, () => false);
    const again = asked(url) - first;
    await p.reload();
    await p.waitForSelector("#s-card:not([hidden])", { timeout: 15000 }).catch(() => {});
    check(fresh ? "늦게 열면 로그인 페이지를 한 번만 새로 불러옴" : "하던 탭을 넘긴 것은 새로 불러오지 않음", card && again === (fresh ? 1 : 0) && asked(url) === first + again, `${again}번`);
    await p.context().close();
  }

  // 6. guessing: wrong proofs never get in, and cannot be used to spoil the real user's link
  ask = await cli(["ask", "--why", "추측 시험", "--open", SITE, "--no-wait"]);
  const target = linkOf(ask.out);
  const realKey = target.split("#k=")[1];
  const { id } = await K.derive(realKey);
  const wsUrl = new URL(target).origin.replace(/^http/, "ws") + "/ws";
  for (let i = 0; i < 11; i++) {
    await new Promise((res) => {
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.t === "nonce") ws.send(JSON.stringify({ id, proof: "AAAA" })); else { ws.close(); res(); } };
      ws.onerror = res; setTimeout(res, 3000);
    });
  }
  const p3 = await newPhone();
  await p3.goto(target);
  check("틀린 열쇠를 여러 번 보내도 진짜 사용자는 그대로 열림", await p3.waitForSelector("#s-card:not([hidden])", { timeout: 15000 }).then(() => true, () => false));
} catch (e) {
  check("진행 중 오류: " + String(e.message).split("\n")[0], false);
} finally {
  await browser.close().catch(() => {});
  try { daemon.kill(); } catch {}
  stopTunnel(DIR);
  try {
    if (process.platform === "win32") execFileSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`], { stdio: "ignore" });
    else execFileSync("pkill", ["-f", DIR], { stdio: "ignore" });
  } catch {}
  site.close();
  await sleep(800);
  try { rmSync(DIR, { recursive: true, force: true }); } catch {}
  writeFileSync(join(ROOT, "test", "last-reliability-timings.json"), JSON.stringify(timings, null, 2));
  console.log("timings", JSON.stringify(timings));
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
