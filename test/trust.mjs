// Money, passwords and false "done": each case once failed or was suspected, and is reproduced here.
import { chromium, webkit, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import net from "node:net";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, killProfile } from "../src/browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-trust-"));
const only = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await sleep(100); } return false; };
const form = (submit) => `<form onsubmit="event.preventDefault();${submit}"><label for=em>이메일</label><input id=em type=email><label for=pw>비밀번호</label><input id=pw type=password><button>로그인</button></form>`;
const P = {
  "/form": form(""),
  "/spin": form(`document.body.innerHTML='<div class=spinner></div><p>처리 중입니다</p>';setTimeout(()=>{document.body.innerHTML='<label for=c>인증번호</label><input id=c autocomplete=one-time-code maxlength=6>'},5000)`),
  "/blank": form(`document.body.innerHTML='';setTimeout(()=>{document.body.innerHTML='<label for=c>인증번호</label><input id=c autocomplete=one-time-code maxlength=6>'},5000)`),
  "/disable": form(`for(const e of document.querySelectorAll('input,button'))e.disabled=true;setTimeout(()=>{for(const e of document.querySelectorAll('input,button'))e.disabled=false},4500)`),
  "/unclear": form(`document.body.innerHTML='<h2>다음 안내를 읽어 주세요</h2><p>약관이 바뀌었습니다.</p>'`),
  "/badge": form("") + `<div class="grecaptcha-badge" style="position:fixed;right:0;bottom:60px;width:256px;height:60px;background:#eee"><iframe title="reCAPTCHA" src="about:blank?recaptcha&size=invisible" width=256 height=60></iframe></div>`,
  "/await": `<h2>카카오톡 앱에서 로그인 요청을 승인해 주세요</h2><script>setTimeout(()=>{document.body.innerHTML='<h1>환영합니다</h1>'},7000)</script>`,
  "/formless": `<div><button onclick="window.hit='보기'">비밀번호 보기</button><label for=pw>비밀번호</label><input id=pw type=password><button onclick="window.hit='닫기'">닫기</button><div style="height:1500px"></div><button onclick="window.hit='로그인'">로그인</button></div>`,
  "/keyotp": `<label for=c>인증번호</label><input id=c autocomplete=one-time-code maxlength=6><script>window.k='';c.onkeydown=e=>{if(/^[0-9]$/.test(e.key))window.k+=e.key}</script>`,
  "/pics": `<div class=captcha style="display:grid;grid-template-columns:repeat(3,90px);gap:4px">${"<div style='height:90px;background:#ccd' onclick='window.n=(window.n||0)+1'></div>".repeat(9)}</div><script>window.rs=0;addEventListener('resize',()=>window.rs++)</script>`,
  "/drag": `<select><option>1</select><canvas id=k width=300 height=200 style="background:#cde"></canvas><script>window.down=0;onmousedown=()=>window.down=1;onmouseup=()=>window.down=0</script>`,
  "/busy": `<select><option>1</select><h1 id=n style="font-size:120px">0</h1><script>setInterval(()=>{n.textContent=+n.textContent+1;document.body.style.background='hsl('+(Date.now()/9%360)+' 60% 80%)'},30)</script>`,
  "/hand": `<script>fetch("/seen"+(navigator.webdriver?"?webdriver":""))</script>`,
  "/ok": form(`document.body.innerHTML='<h1>환영합니다</h1><a href=#>로그아웃</a>'`),
  "/no-browser": `<h1>로그인할 수 없음</h1><p>이 브라우저 또는 앱은 안전하지 않을 수 있습니다.</p><button>QR코드 로그인</button>`,
};
let hand = "", kept = "";
const site = createServer((q, r) => { if (q.url === "/seen") { hand = "ok"; } if (q.url === "/seen?webdriver") hand = "webdriver"; if (q.url === "/kept") kept = "ok"; r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>시험</title><body>${P[q.url.split("?")[0]] || ""}`); });
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;
const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_HEADLESS: "1", NOD_DIALOG_MS: "9000", NOD_PORT: String(42000 + Math.floor(Math.random() * 900)) };
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
await until(async () => (await cli("status")).code === 0, 60000);
const control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
const api = (p) => fetch(`http://127.0.0.1:${control.port}${p}`, { headers: { authorization: "Bearer " + control.token } });
const pb = await chromium.connectOverCDP(`http://127.0.0.1:${(await (await api("/api/cdp")).json()).port}`);
const browser = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
const vis = (p, id) => p.isVisible("#" + id);
const results = [];
let n = 0;
async function t(name, path, f) {
  if (only && !name.includes(only)) return;
  const url = SITE + path + "?" + ++n;
  let p, page, ctx;
  try {
    const r = await cli("ask", "--why", "시험", "--open", url, "--no-wait");
    const id = (r.out.match(/nod wait (\S+)/) || [])[1], link = r.out.match(/https?:\/\/\S+#k=\S+/)[0];
    // An agent that stays connected with Playwright must not answer the site's questions by itself (README).
    if (!(await until(() => (page = pb.contexts()[0].pages().find((x) => x.url() === url))))) throw new Error("no page");
    page.on("dialog", () => {});
    ctx = await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined });
    p = await ctx.newPage();
    const h = { p, ctx, page, id, link, wait: () => { const w = { done: false }; w.p = cli("wait", id, "--timeout", "60").then((x) => { w.done = true; w.at = Date.now(); w.r = x; return x; }); return w; },
      card: async (q = p) => { if (!(await until(() => vis(q, "s-card"), 15000))) throw new Error("카드가 안 뜸"); },
      login: async () => { const i = p.locator("#card-fields input"); await i.nth(0).fill("me@example.com"); await i.nth(1).fill("pw-1234"); await p.click("#card-go"); } };
    await p.goto(link);
    const bad = await f(h);
    results.push(!bad);
    console.log(`${bad ? "FAIL" : "PASS"} ${name}${bad ? " · " + bad : ""}`);
  } catch (e) { results.push(false); console.log(`FAIL ${name} · 오류 ${String(e.message).split("\n")[0]}`); }
  await ctx?.close().catch(() => {});
  await page?.close().catch(() => {});
}

await t("1 휴대폰이 끊긴 동안 뜬 confirm()을 대신 승인하지 않고, 다시 붙으면 물어봄", "/form", async ({ p, ctx, page, card, link }) => {
  await card(); await p.close(); await sleep(500);
  await page.evaluate(() => { setTimeout(() => { window.r = confirm("50,000원을 결제할까요?"); }, 200); });
  await sleep(1500);
  const q = await ctx.newPage(); let asked = "";
  q.on("dialog", (d) => { asked = d.message(); d.dismiss(); });
  const early = await Promise.race([page.evaluate(() => window.r), sleep(700).then(() => "waiting")]);
  await q.goto(link);
  await until(() => asked, 6000);
  await sleep(500);
  const r = await Promise.race([page.evaluate(() => window.r), sleep(1500).then(() => "blocked")]);
  if (early === true) return "사람 없이 승인됨";
  if (!asked.includes("결제")) return "다시 붙어도 묻지 않음";
  if (r !== false) return "휴대폰의 답(취소)이 전해지지 않음: " + r;
});
await t("1 답이 없으면 취소로 처리", "/form", async ({ p, page, card }) => {
  await card(); await p.close(); await sleep(500);
  await page.evaluate(() => { setTimeout(() => { window.r = confirm("삭제할까요?"); }, 200); });
  const r = await Promise.race([sleep(1000).then(() => page.evaluate(() => window.r)), sleep(15000).then(() => "blocked")]);
  if (r !== false) return "결과: " + r;
});
for (const late of [100, 2150]) await t(`2 카드가 뜬 뒤 칸이 다시 그려지면 아무 데도 넣지 않음 (${late} ms 뒤 전송)`, "/form", async ({ p, page, card }) => {
  await card(); await sleep(600);
  const i = p.locator("#card-fields input"); await i.nth(0).fill("me@example.com"); await i.nth(1).fill("pw-1234");
  await page.evaluate(() => { document.body.innerHTML = '<label for=memo>공개 메모</label><input id=memo><label for=em>이메일</label><input id=em type=email><label for=pw>비밀번호</label><input id=pw type=password><button onclick="window.sent=1">로그인</button>'; });
  await sleep(late); await p.click("#card-go").catch(() => {}); await sleep(1200);
  const v = await page.evaluate(() => ({ memo: memo.value, em: em.value, pw: pw.value, sent: window.sent }));
  if (v.memo || v.em === "pw-1234") return "다른 칸에 들어감 " + JSON.stringify(v);
  if (!(await until(() => vis(p, "s-screen")))) return "모르는 칸이 섞였는데 실제 화면이 안 뜸";
});
for (const [name, path] of [["처리 중 화면", "/spin"], ["빈 화면", "/blank"], ["비활성화된 칸", "/disable"]])
  await t(`3 로그인 처리 중(${name})을 끝났다고 하지 않음`, path, async ({ p, card, login, wait }) => {
    await card(); const w = wait(); await login();
    const t0 = Date.now(); while (Date.now() - t0 < 6500) { if (await vis(p, "s-done")) return `${Date.now() - t0} ms 만에 끝났다고 함`; await sleep(60); }
    if (w.done) return "wait가 끝남";
    if (path !== "/disable" && !(await until(async () => (await vis(p, "s-screen")) && !(await vis(p, "shot-wait"))))) return "인증번호 화면으로 안 넘어감";
  });
await t("3 근거가 뚜렷하지 않으면 사람에게 확인을 받음", "/unclear", async ({ p, card, login }) => {
  await card(); await login(); await sleep(6000);
  if (await vis(p, "s-done")) return "근거 없이 끝났다고 함";
  if (!(await vis(p, "s-screen"))) return "화면을 보여 주지 않음";
});
await t("4 '아직 안 끝났어요'를 누를 수 있는 동안에는 에이전트가 움직이지 않음", "/ok", async ({ p, card, login, wait }) => {
  await card(); const w = wait(); await login();
  if (!(await until(() => vis(p, "s-done"), 10000))) return "완료가 안 뜸";
  await sleep(1500);
  if (w.done && (await vis(p, "done-undo"))) return "에이전트는 이미 움직이는데 되돌리기 단추가 보임";
  if (await vis(p, "done-undo")) { await p.click("#done-undo"); await sleep(9000); if (w.done) return "되돌렸는데 wait가 끝남"; await p.click("#screen-done"); }
  if (!(await until(() => w.done, 20000)) || w.r.code !== 0) return "끝내 wait가 안 끝남";
  if (await vis(p, "done-undo")) return "끝난 뒤에도 되돌리기 단추가 보임";
});
await t("5 에이전트가 돌아오기 전에 넣다 만 비밀번호를 지움", "/form", async ({ p, page, card, login, wait }) => {
  await card(); const w = wait(); await login(); await sleep(800);
  if ((await page.inputValue("#pw")) !== "pw-1234") return "(대조) 비밀번호가 안 들어감";
  await p.click("#card-screen"); await until(() => vis(p, "s-screen")); await p.click("#screen-done"); await w.p;
  if (await page.inputValue("#pw")) return "비밀번호가 칸에 남아 있음";
});
await t("5 넘겨받는 동안 브라우저 주소를 주지 않음", "/form", async ({ card }) => {
  await card(); const r = await api("/api/cdp"); if (r.status === 200) return "/api/cdp 가 주소를 줌";
});
await t("화면 보기에서 입력창으로, 옮겨 간 페이지에서 앞 페이지로 돌아옴", "/form", async ({ p, page, card }) => {
  const mid = async (id) => { const b = await p.locator("#" + id).boundingBox(); return b.y + b.height / 2; };
  await card(); const there = await mid("card-screen"); await p.click("#card-screen"); await until(() => vis(p, "screen-card")); await sleep(500);
  const back = await mid("screen-card"); if (Math.abs(back - there) > 6) return `오가는 단추의 자리가 다름 ${there} ${back}`;
  if (await vis(p, "screen-back")) return "에이전트가 연 첫 페이지보다 앞으로 갈 수 있음";
  await p.click("#screen-card", { timeout: 5000 }); await card();
  await p.click("#card-screen"); await until(() => vis(p, "s-screen"));
  const first = page.url(); await page.evaluate(() => { location.href = "/pics"; });
  if (!(await until(() => vis(p, "screen-back"), 10000))) return "이전 페이지 단추가 없음";
  if (await vis(p, "screen-card")) return "입력창으로 못 하는 페이지에 단추가 있음";
  await p.click("#screen-back");
  if (!(await until(() => page.url() === first, 8000))) return "앞 페이지로 안 감 " + page.url();
  if (!(await until(async () => !(await vis(p, "screen-back")) && (await vis(p, "screen-card")), 8000))) return "단추가 안 바뀜";
  await p.click("#screen-card"); await card();
});
await t("6 '못 하겠어요'는 성공이 아님", "/form", async ({ p, card, wait }) => {
  await card(); const w = wait(); await p.click("#card-screen"); await until(() => vis(p, "s-screen"));
  if (!(await vis(p, "screen-cant"))) return "단추가 없음";
  await p.click("#screen-cant"); await w.p; if (w.r.code === 0) return "종료 코드 0";
});
await t("6 할 수 없는 사이트는 성공으로 끝나지 않음", "/no-browser", async ({ p, wait }) => {
  const w = wait(); await until(() => vis(p, "s-screen"));
  await p.click((await vis(p, "screen-cant")) ? "#screen-cant" : "#screen-done"); await w.p; if (w.r.code === 0) return "종료 코드 0: " + w.r.out.trim();
  const o = w.r.out; if (!o.includes("QR코드 로그인") || o.indexOf("text message") < 0 || o.indexOf("at-computer") < o.indexOf("text message")) return "휴대폰으로 되는 다른 길이 먼저 나오지 않음";
});

await t("7 보이지 않는 reCAPTCHA 배지가 있어도 카드가 뜸", "/badge", async ({ p, card }) => { await card(); if ((await p.locator("#card-fields input").count()) !== 2) return "칸이 2개가 아님"; });
await t("9 앱 승인은 휴대폰이 떨어져 있어도 지켜보고 저절로 끝냄", "/await", async ({ p, wait }) => {
  await until(() => vis(p, "s-screen")); await sleep(500); await p.close(); const w = wait();
  if (!(await until(() => w.done, 25000)) || w.r.code !== 0) return "끝나지 않음";
});
await t("10 그림을 누를 때 키보드가 안 뜨고 사이트 크기도 그대로", "/pics", async ({ p, page }) => {
  await until(async () => (await vis(p, "s-screen")) && !(await vis(p, "shot-wait"))); await sleep(800);
  await p.evaluate(() => { window.kb = 0; document.getElementById("typer").addEventListener("focus", () => window.kb++); });
  const rs = await page.evaluate(() => window.rs), b = await p.locator("#shot-img").boundingBox();
  const k = b.width / (await page.evaluate(() => innerWidth)); for (const x of [50, 144, 238]) { await p.touchscreen.tap(b.x + k * x, b.y + k * 50); await sleep(350); }
  if (await p.evaluate(() => window.kb)) return "키보드가 뜸";
  if ((await page.evaluate(() => window.rs)) !== rs) return "사이트 크기가 바뀜";
  if ((await page.evaluate(() => window.n)) !== 3) return "눌린 칸 수 " + (await page.evaluate(() => window.n));
});
await t("11 form 없는 페이지에서 '로그인'을 누름", "/formless", async ({ p, page, card }) => {
  await card(); await p.fill("#card-fields input", "x"); await p.click("#card-go"); await sleep(1500);
  const h = await page.evaluate(() => window.hit); if (h !== "로그인") return "누른 것: " + h;
});
await t("12 카카오톡 안 브라우저에서 연 뒤 Safari로 옮겨도 됨", "/form", async ({ p, card, link }) => {
  await card(); if (!p.url().includes("#k=")) return "주소에 열쇠가 없어 옮길 수 없음";
  const c2 = await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined }), q = await c2.newPage();
  await q.goto(p.url()); await card(q);
  if (!(await until(() => vis(p, "s-end")))) return "먼저 연 창이 그대로 살아 있음";
  await q.locator("#card-fields input").nth(0).fill("a"); await q.locator("#card-fields input").nth(1).fill("b"); await q.click("#card-go"); await sleep(800);
  const c3 = await browser.newContext({ locale: "ko-KR" }), r = await c3.newPage(); await r.goto(link);
  const shut = await until(() => vis(r, "s-end")); await c2.close(); await c3.close();
  if (!shut) return "쓰기 시작한 뒤에도 다른 기기가 들어옴";
});
await t("13 끄는 중에 휴대폰이 끊겨도 마우스가 눌린 채 남지 않음", "/drag", async ({ p, page }) => {
  await until(async () => (await vis(p, "s-screen")) && !(await vis(p, "shot-wait"))); await sleep(500);
  const b = await p.locator("#shot-img").boundingBox(); const k = b.width / (await page.evaluate(() => innerWidth)); await p.mouse.move(b.x + 80 * k, b.y + 100 * k); await p.mouse.down(); await p.mouse.move(b.x + 240 * k, b.y + 100 * k, { steps: 8 }); await sleep(500);
  if ((await page.evaluate(() => window.down)) !== 1) return "(대조) 눌리지 않음";
  await p.close(); if (!(await until(async () => (await page.evaluate(() => window.down)) === 0))) return "눌린 채 남음";
});
await t("14 인증번호는 키 입력으로 들어감", "/keyotp", async ({ p, page }) => {
  await until(async () => (await vis(p, "s-screen")) && !(await vis(p, "shot-wait"))); await sleep(500);
  const at = await page.evaluate(() => { const r = c.getBoundingClientRect(); return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]; }), b = await p.locator("#shot-img").boundingBox();
  await p.touchscreen.tap(b.x + at[0] * b.width, b.y + at[1] * b.height); await sleep(350); await p.keyboard.type("482913"); await sleep(900);
  const v = await page.evaluate(() => [window.k, c.value].join("/")); if (v !== "482913/482913") return v;
});
await t("15 같은 탭을 또 부탁하면 같은 링크", "/form", async ({ card, link, page }) => {
  await card(); const r = await cli("ask", "--why", "시험", "--match", page.url(), "--no-wait"); if (!r.out.includes(link)) return "다른 링크가 나옴";
});
// A line of 60 KB/s with 150 ms delay, as a real relay in between (the browser's own throttling leaves WebSockets alone).
if (process.env.PHONE_ENGINE !== "webkit") {
  let hole = false; // connections made before this moment stay "open" but carry nothing any more
  const relayTo = async (rate) => {
    const srv = net.createServer((c) => {
      const o = net.connect(+env.NOD_PORT, "127.0.0.1"), born = Date.now();
      const dead = () => hole && born < hole;
      let q = [], size = 0, sent = 0; const t0 = Date.now();
      o.on("data", (d) => { if (dead()) return; if (!rate) return void c.write(d); q.push(d); size += d.length; if (size > 32768) o.pause(); });
      const tick = rate && setInterval(() => { while (q.length && sent < ((Date.now() - t0) / 1000) * rate) { const d = q.shift(), a = d.subarray(0, 3000); if (d.length > 3000) q.unshift(d.subarray(3000)); size -= a.length; sent += a.length; setTimeout(() => c.write(a), 150); } if (!q.length) sent = Math.max(sent, ((Date.now() - t0) / 1000) * rate - 3000); if (size < 16384) o.resume(); }, 20);
      c.on("data", (d) => { if (!dead()) setTimeout(() => o.write(d), rate ? 150 : 0); });
      const end = () => { clearInterval(tick); o.destroy(); c.destroy(); }; for (const x of [o, c]) { x.on("close", end); x.on("error", end); }
    });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    return { srv, b: await chromium.launch({ executablePath: findBrowser() || undefined, headless: true, args: [`--host-resolver-rules=MAP 127.0.0.1:${env.NOD_PORT} 127.0.0.1:${srv.address().port}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])] }) };
  };
  const { srv: relay, b: slow } = await relayTo(60000), { srv: relay2, b: fast } = await relayTo(0);
  await t("13 잠금을 풀었을 때 죽은 연결을 알아채고 다시 붙어, 넣은 값이 그대로 전달됨", "/ok", async ({ p, card, link, page }) => {
    await p.close();
    const q = await (await fast.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage(); await q.goto(link); await card(q);
    const i = q.locator("#card-fields input"); await i.nth(0).fill("me@example.com"); await i.nth(1).fill("pw-1234");
    hole = Date.now(); await sleep(300); await q.click("#card-go"); await sleep(500);
    if ((await page.locator("#pw").count()) !== 1) return "(대조) 죽은 연결로도 전달됨";
    const t0 = Date.now(); await q.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    if (!(await until(() => vis(q, "s-card"), 12000))) return "다시 안 붙음";
    if (!(await until(async () => (await q.locator("#card-fields input").nth(1).inputValue().catch(() => "")) === "pw-1234", 9000))) return "넣은 비밀번호가 사라짐";
    if (!(await until(async () => { await q.click("#card-go", { timeout: 1000 }).catch(() => {}); return (await page.locator("#pw").count()) === 0; }, 12000))) return "다시 보내지지 않음";
    console.log(`   다시 붙어 로그인까지 ${Date.now() - t0} ms`); await q.context().close();
  });
  await t("16 느린 회선(60 KB/s)에서도 최신 화면이 곧 보임", "/busy", async ({ p, page, link }) => {
    await p.close();
    const q = await (await slow.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage(); await q.goto(link, { timeout: 60000 });
    if (!(await until(async () => (await vis(q, "s-screen")) && !(await vis(q, "shot-wait")), 30000))) return "화면이 안 뜸";
    await q.evaluate(() => { window.pics = 0; const P = CanvasRenderingContext2D.prototype, d = P.drawImage; P.drawImage = function (...a) { if (this.canvas.id === "shot-img") window.pics++; return d.apply(this, a); }; });
    await sleep(8000); const pics = await q.evaluate(() => window.pics);
    const t0 = Date.now(); await page.evaluate(() => { document.body.innerHTML = "<select><option>1</select><div style='position:fixed;inset:0;background:#000'></div>"; });
    const black = () => q.evaluate(() => { const i = document.getElementById("shot-img"), g = Object.assign(document.createElement("canvas"), { width: 4, height: 4 }).getContext("2d"); g.drawImage(i, 0, 0, 4, 4); return g.getImageData(2, 2, 1, 1).data[1] < 20; });
    if (!(await until(black, 15000))) return "15초 안에 최신 화면이 안 옴";
    const ms = Date.now() - t0; console.log(`   초당 그림 ${(pics / 8).toFixed(1)}장, 최신 화면까지 ${ms} ms`); if (ms > 3000) return ms + " ms";
  });
  for (const b of [slow, fast]) await b.close().catch(() => {}); relay.close(); relay2.close();
}
await t("17 컴퓨터에서 직접 하는 길: 조종 없는 보통 창으로 열고, 그 로그인을 이어 씀", "/form", async ({ p, card, wait, page }) => {
  await card(); await p.click("#card-screen"); await until(() => vis(p, "s-screen"));
  if ((await cli("at-computer", SITE + "/hand")).code !== 3) return "사용자가 쓰는 중인데 창을 바꿈";
  const w = wait(); await p.click("#screen-cant"); await w.p; await pb.close().catch(() => {});
  // links of the cases before this one may still be ending; until then the browser is rightly refused
  if (!(await until(async () => (await cli("status")).out.includes("open links: none"), 20000))) return "앞 링크가 안 끝남: " + (await cli("status")).out;
  let said = "(답 없음)";
  const h = cli("at-computer", SITE + "/hand"); h.then((x) => { said = x.code + " " + x.out.trim(); });
  if (!(await until(() => hand, 30000))) return "창이 안 열림: " + said;
  if (/webdriver/.test(hand)) return "조종되는 창으로 열림";
  const r = await cli("ask", "--why", "시험", "--open", SITE + "/form", "--no-wait"); if (r.code !== 3) return "그동안 부탁이 받아짐";
  await sleep(1500); killProfile(join(DIR, "browser-profile")); const x = await h; if (x.code !== 0) return "명령이 안 끝남";
  const back = await cli("ask", "--why", "시험", "--open", SITE + "/kept", "--no-wait");
  if (back.code !== 0 || !(await until(() => kept, 15000))) return "창을 닫은 뒤 다시 안 켜짐";
});

await pb.close().catch(() => {});
await browser.close().catch(() => {});
daemon.kill(); killProfile(join(DIR, "browser-profile")); site.close(); site.closeAllConnections?.();
await sleep(800);
if (process.env.E2E_DEBUG) console.log(readFileSync(join(DIR, "daemon.log"), "utf8"));
try { rmSync(DIR, { recursive: true, force: true }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.includes(false) ? 1 : 0);
