// Every kind of step a person may be needed for, one small page each, done from a phone-sized browser. Prints one
// line per kind; the README table is this list.
import { chromium, webkit, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { killProfile } from "../src/browser.mjs";
import { launchChrome } from "./launch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = mkdtempSync(join(tmpdir(), "nod-cov-"));
const only = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await sleep(120); } return false; };
const need = async (what, f, ms) => { if (!(await until(f, ms))) throw new Error(what); };

const OK = `document.body.innerHTML='<h1>환영합니다</h1>'`;
const P = {
  "/two": `<div id=a><label for=id>아이디</label><input id=id><button onclick="document.getElementById('a').innerHTML='<label for=pw>비밀번호</label><input id=pw type=password><button onclick=&quot;${OK.replace(/'/g, "\\'")}&quot;>로그인</button>'">다음</button></div>`,
  "/otp6": `<p>문자로 받은 번호</p><div id=b>${"<input maxlength=1 inputmode=numeric style='width:40px'>".repeat(6)}</div><script>const i=[...document.querySelectorAll('input')];i.forEach((e,n)=>e.oninput=()=>{if(e.value&&i[n+1])i[n+1].focus();const v=i.map(x=>x.value).join('');if(v.length===6){window.code=v;setTimeout(()=>{${OK}},400)}})</script>`,
  "/approve": `<form onsubmit="event.preventDefault();document.body.innerHTML='<h2>카카오톡 앱에서 로그인 요청을 승인해 주세요</h2><b>37</b>';setTimeout(()=>{${OK}},6000)"><label for=pw>비밀번호</label><input id=pw type=password><button>로그인</button></form>`,
  "/screen": `<div class=captcha style="width:200px;height:60px">그림</div><button id=ok style="display:block;width:200px;height:60px" onclick="${OK.replace(/"/g, "&quot;")}">확인</button>`,
  "/wide": `<div class=captcha style="width:940px;height:300px;background:#eee"><button id=ok style="margin-left:760px;width:150px;height:60px" onclick="${OK.replace(/"/g, "&quot;")}">확인</button></div>`,
  "/notice": `<h1>Welcome to the lookup service</h1><p>Security notice: this is an official system for travelers. Read it, then go on to the form.</p><div class=captcha id=box style="width:200px;height:60px">check</div><button id=agree style="width:200px;height:60px" onclick="this.remove();document.getElementById('box').remove();setTimeout(()=>{document.body.innerHTML='<h1>Lookup</h1><form><label>Passport number <input name=num></label><button>Search</button></form>';document.querySelector('form').onsubmit=(e)=>{e.preventDefault();${OK.replace(/"/g, "&quot;")}}},6000)">Continue</button>`,
  "/tiles": `<h3>신호등이 있는 칸을 모두 고르세요</h3><div class=captcha id=g style="display:grid;grid-template-columns:repeat(3,90px);gap:4px">${[...Array(9)].map((_, n) => `<div class=t id=t${n} style="height:90px;background:hsl(${n * 40} 60% 70%)" onclick="this.classList.toggle('on')"></div>`).join("")}</div><button id=ok onclick="window.picked=[...document.querySelectorAll('.on')].map(e=>e.id).join();${OK}">확인</button>`,
  "/slide": `<p>밀어서 퍼즐을 맞추세요</p><div class=captcha style="position:relative;width:300px;height:50px;background:#eee"><div id=k style="position:absolute;left:0;top:0;width:50px;height:50px;background:#36f"></div></div><script>let d=null;const k=document.getElementById('k');k.onmousedown=e=>{d=e.clientX;window.steps=0};onmousemove=e=>{if(d!==null){k.style.left=Math.max(0,Math.min(250,e.clientX-d))+'px';window.steps++}};onmouseup=()=>{if(d===null)return;d=null;window.left=parseInt(k.style.left);if(Math.abs(window.left-180)<12){${OK}}else k.style.left=0}</script>`,
  "/keypad": `<label for=pw>비밀번호</label><input id=pw type=password readonly><div id=secure_keypad style="display:grid;grid-template-columns:repeat(4,70px);gap:6px;margin-top:20px"></div><button id=ok onclick="window.pin=document.getElementById('pw').value;${OK}">확인</button><script>const n=[..."0123456789"].sort(()=>Math.random()-.5);document.getElementById('secure_keypad').innerHTML=n.map(c=>'<canvas width=70 height=60 data-n='+c+'></canvas>').join('');document.querySelectorAll('canvas').forEach(c=>{const g=c.getContext('2d');g.font='28px sans-serif';g.fillText(c.dataset.n,26,40);c.onclick=()=>{document.getElementById('pw').value+=c.dataset.n}})</script>`,
  // A password manager with its list open: it takes every key that writes nothing, before the page hears of it.
  "/eaten": `<script>for(const n of ["keydown","keypress","keyup"])addEventListener(n,(e)=>{if(e.isTrusted&&e.key.length>1){e.preventDefault();e.stopImmediatePropagation();window.eaten=(window.eaten||0)+1}},true)</script><form onsubmit="event.preventDefault();window.sent=u.value+'/'+m.value;${OK.replace(/"/g, "&quot;")}"><input id=u name=userId placeholder=아이디 autofocus style="width:300px;height:40px"><br><br><input id=m type=email placeholder=이메일 style="width:300px;height:40px"><br><br><input type=password id=w><button>로그인</button></form>`,
  "/keys": `<form onsubmit="event.preventDefault();window.sent=u.value+'/'+m.value;${OK.replace(/"/g, "&quot;")}"><input id=u name=userId placeholder=아이디 autofocus style="width:300px;height:40px"><br><br><input id=m type=email placeholder=이메일 style="width:300px;height:40px"><br><br><input type=password id=w><button>로그인</button></form>`,
  // TransKey on phone pages: the box is locked the moment it has the cursor, and only the keypad on the page fills it.
  "/transkey": `<form onsubmit="event.preventDefault();window.sent=u.value+'/'+w.value;${OK.replace(/"/g, "&quot;")}"><input id=u name=userId placeholder=아이디><br><br><input id=w type=password placeholder=비밀번호 data-tk-kbdtype=qwerty onfocus="mtk.onKeyboard(this)"><br><br><button id=ok>로그인</button></form><div id=pad class=transkey_div style="display:none;width:480px;height:330px;background:#eee;position:absolute;left:16px;top:190px">${"abc⌫".split("").map((c) => `<span data-k="${c}" onclick="w.value='${c}'==='⌫'?w.value.slice(0,-1):w.value+'${c}'" style="position:absolute;width:70px;height:60px;background:#ddd;${c === "⌫" ? "right:10px;bottom:10px" : "top:20px;left:" + (10 + 90 * "abc".indexOf(c)) + "px"}">${c}</span>`).join("")}<b data-k=end onclick="pad.style.display='none'" style="position:absolute;left:10px;bottom:10px;width:120px;height:60px;background:#48f">입력완료</b></div><script>window.mtk={onKeyboard(e){e.blur();e.disabled=true;pad.style.display="block"}}</script>`,
  "/paylink": `<p>결제하기</p><a id=go target=_blank href="/paypop">결제창 열기</a>`,
  "/paypop": `<label for=c>카드번호</label><input id=c inputmode=numeric><button id=ok onclick="window.close()">결제</button>`,
  "/frame-same": `<h3>결제</h3><iframe id=pay src="/card" style="width:330px;height:330px;border:0"></iframe>`,
  "/frame-cross": `<h3>결제</h3><iframe id=pay src="CROSS/card" style="width:330px;height:330px;border:0"></iframe>`,
  "/card": `<label for=no>카드번호</label><br><input id=no inputmode=numeric><br><br><select id=bank aria-label=카드사><option>고르세요<option>국민<option>신한</select><br><br><input type=password id=cvc size=4><button id=ok onclick="document.title=[no.value,bank.value,cvc.value].join('/')">결제</button>`,
  "/rich": `<label for=s>국가</label><select id=s><option value="">고르세요<option value=kr>대한민국<option value=us>미국</select><br><br><label for=d>생년월일</label><input type=date id=d><br><br><label><input type=checkbox id=c> 동의합니다</label><br><br><label><input type=radio name=r id=r1>하나</label> <label><input type=radio name=r id=r2>둘</label><script>s.onchange=()=>window.ch=(window.ch||0)+1;d.onchange=()=>window.dch=1</script>`,
  "/text": `<select><option>1</select><br><br><input id=t placeholder=이름 style="width:300px"><br><br><textarea id=u></textarea>`,
  // iCloud Passwords as it is: a window of the extension, open below the box with the cursor, over the next one. (srcdoc: the address is only written there. Chrome lets go of a tab that really has the frame of another extension in it.)
  "/autofill": `<style>input{display:block;width:300px;height:44px;margin:0 0 14px;box-sizing:border-box}</style><form onsubmit="event.preventDefault();window.sent=u.value+'/'+w.value;${OK.replace(/"/g, "&quot;")}"><input id=u name=userId placeholder=아이디 value="oldname"><input id=w type=password placeholder=비밀번호><button>로그인</button></form><script>addEventListener("focusin",(e)=>{document.querySelector("[data-ext]")?.remove();if(!e.target.matches("input"))return;const r=e.target.getBoundingClientRect(),d=document.createElement("div");d.dataset.ext=1;d.style.cssText="position:fixed;z-index:2147483647;width:260px;height:72px;background:#ddd;left:"+r.left+"px;top:"+(r.bottom+2)+"px";d.attachShadow({mode:"open"}).innerHTML='<iframe srcdoc="autofill" src="chrome-extension://pejdijmoenmkgeppbflobdenhhabjlaj/completion_list.html" style="width:100%;height:100%;border:0"></iframe>';d.addEventListener("click",()=>window.hitExt=1);setTimeout(()=>document.body.append(d),80)})</script>`,
  "/gesture": `<select><option>1</select><div id=h style="width:200px;height:80px;background:#fc9;margin:20px 0">길게 누르기</div><div style="height:1800px;background:linear-gradient(#fff,#99f)"></div><button id=b onclick="window.hit=1">맨 아래</button><script>let t;h.onmousedown=()=>t=Date.now();h.onmouseup=()=>window.held=Date.now()-t</script>`,
  "/qr": `<h3>QR 코드를 찍어 로그인하세요</h3><svg width=200 height=200>${[...Array(100)].map((_, n) => (n * 7919) % 3 ? "" : `<rect x=${(n % 10) * 20} y=${Math.floor(n / 10) * 20} width=20 height=20 />`).join("")}</svg>`,
  "/file": `<label>사진 <input type=file id=f></label><button id=x onclick="document.getElementById('m').click()">여러 장</button><input type=file multiple id=m style="display:none"><script>const r=(e,k)=>e.onchange=async()=>{window[k]=await Promise.all([...e.files].map(async f=>f.name+':'+f.size+':'+new Uint8Array(await crypto.subtle.digest('SHA-1',await f.arrayBuffer())).join('')))};r(f,'one');r(m,'many')</script>`,
  "/no-browser": `<h1>로그인할 수 없음</h1><p>이 브라우저 또는 앱은 안전하지 않을 수 있습니다.</p><a href="#">비밀번호 찾기</a> <button>QR코드 로그인</button>`,
  "/no-program": `<h1>안내</h1><p>보안 프로그램 설치가 필요합니다.</p><button>설치</button><button>간편 로그인</button>`,
  "/no-passkey": `<h1>패스키를 사용하여 로그인</h1><button>다른 방법 시도</button>`,
  "/no-camera": `<h1>셀카 촬영</h1><p>카메라 접근 권한을 허용해 주세요.</p>`,
};
let CROSS = "";
const site = createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(`<!doctype html><meta charset=utf-8>${q.url === "/wide" ? "" : '<meta name=viewport content="width=device-width">'}<title>시험</title><body style="margin:16px;font:16px sans-serif">${(P[q.url] || "").replace("CROSS", CROSS)}`); });
await new Promise((r) => site.listen(0, "0.0.0.0", r));
const SITE = `http://127.0.0.1:${site.address().port}`;
CROSS = `http://localhost:${site.address().port}`; // another site for the browser: its frame runs in its own process

const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_PORT: String(43000 + Math.floor(Math.random() * 900)) };
if (!process.env.E2E_HEADED) env.NOD_HEADLESS = "1";
if (process.env.E2E_NO_SYSTEM_BROWSER) env.NOD_IGNORE_SYSTEM_BROWSER = "1";
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const kit = process.env.PHONE_ENGINE === "webkit";
const browser = kit ? await webkit.launch() : await launchChrome();
await need("daemon", async () => (await cli("status")).code === 0, 60000);
const control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
const pb = await chromium.connectOverCDP(`http://127.0.0.1:${(await (await fetch(`http://127.0.0.1:${control.port}/api/cdp`, { headers: { authorization: "Bearer " + control.token } })).json()).port}`);
const pages = () => pb.contexts()[0].pages();

const results = [];
// One kind of step: opens the page, hands it to a new phone, runs f with helpers bound to both.
async function kind(name, path, f) {
  if (only && !path.includes(only)) return;
  let p, site;
  try {
    const r = await cli("ask", "--why", "시험", "--open", SITE + path, "--no-wait");
    const id = (r.out.match(/nod wait (\S+)/) || [])[1];
    await need("사이트 탭", () => (site = pages().filter((x) => x.url() === SITE + path).at(-1)));
    p = await (await browser.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
    await p.goto(r.out.match(/https?:\/\/\S+#k=\S+/)[0]);
    const h = {
      p, site, id,
      live: () => need("화면이 안 뜸", async () => (await p.isVisible("#s-screen")) && (await p.isHidden("#shot-wait"))),
      done: (ms) => need("완료로 안 넘어감", () => p.isVisible("#s-done"), ms || 9000),
      // the spot on the phone's picture where an element of the site is
      async spot(sel, pg = site, frame) {
        // Measured in the page itself: Playwright's own boundingBox sometimes never returns for another site's frame.
        const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
        let b = await pg.$eval(frame || sel, rect);
        if (frame) { const o = b; b = await (await (await pg.$(frame)).contentFrame()).$eval(sel, rect); b.x += o.x; b.y += o.y; }
        const [w, hh] = await pg.evaluate(() => [innerWidth, innerHeight]);
        const i = await p.locator("#shot-img").boundingBox();
        return [i.x + ((b.x + b.width / 2) / w) * i.width, i.y + ((b.y + b.height / 2) / hh) * i.height];
      },
      async tap(sel, pg, frame) { await sleep(250); const [x, y] = await h.spot(sel, pg, frame); await p.touchscreen.tap(x, y); await sleep(350); },
      async drag(sel, dx, dy) {
        await sleep(300);
        const [x, y] = await h.spot(sel);
        await p.mouse.move(x, y); await p.mouse.down();
        for (let n = 1; n <= 12; n++) { await p.mouse.move(x + (dx * n) / 12, y + (dy * n) / 12); await sleep(35); }
        await p.mouse.up();
      },
    };
    const note = await f(h);
    results.push(true);
    console.log(`PASS ${name}${note ? " · " + note : ""}`);
  } catch (e) {
    results.push(false);
    let see = "";
    try { see = await p.evaluate(() => [...document.querySelectorAll("section")].filter((x) => !x.hidden).map((x) => x.id + ": " + x.innerText.replace(/\s+/g, " ").slice(0, 140)).join()); } catch {}
    console.log(`FAIL ${name} · ${String(e.message).split("\n")[0]} · [${see}]`);
    try { console.log("   frames:", site.frames().map((x) => x.url()).join(" | "), "· inside:", await Promise.race([Promise.all(site.frames().slice(1).map((x) => x.evaluate(() => document.body.innerHTML.length + " " + document.readyState))), sleep(3000).then(() => "no answer")])); const j = await (await fetch(`http://127.0.0.1:${readFileSync(join(DIR, "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0]}/json/list`)).json(); console.log("   targets:", j.map((x) => x.type + " " + x.url).join(" | ")); } catch (x) { console.log("   ", x.message); }
    try { await p.screenshot({ path: join(tmpdir(), "nod-cov-fail" + path.replace("/", "-") + ".png") }); } catch {}
  }
  await p?.context().close().catch(() => {});
  await site?.close().catch(() => {});
}

await kind("아이디 먼저, 비밀번호는 다음 화면", "/two", async ({ p, site, live, tap, done }) => {
  await live(); await tap("#id"); await p.keyboard.type("me", { delay: 30 }); await tap("button");
  await need("비밀번호 칸", () => site.isVisible("#pw")); await sleep(900);
  await tap("#pw"); await p.keyboard.type("pw", { delay: 30 }); await need("비밀번호", async () => (await site.inputValue("#pw")) === "pw"); await tap("button"); await done();
});
await kind("인증번호 6칸으로 나뉜 화면", "/otp6", async ({ p, site, live, tap, done }) => {
  await live(); await sleep(400); await tap("#b input"); await p.keyboard.type("492817", { delay: 40 });
  await need("번호가 그대로 안 들어감", async () => (await site.evaluate(() => window.code)) === "492817"); await done();
});
await kind("휴대폰 앱 승인 기다리기", "/approve", async ({ p, live, tap, done }) => {
  await live(); await tap("#pw"); await p.keyboard.type("pw", { delay: 30 }); await tap("button");
  await need("안내", async () => (await p.textContent("#hint-text")).includes("앱에서 승인")); await sleep(2500);
  if (await p.isVisible("#s-done")) throw new Error("승인 전에 끝났다고 함");
  await done(12000);
});
await kind("창도 화면도 원래 크기 그대로 보여 줌", "/screen", async ({ site, live, tap, done }) => {
  const now = () => site.evaluate(() => [innerWidth, innerHeight, screen.width, devicePixelRatio].join()), real = await now(); await live(); await sleep(600);
  const w = await now();
  if (w !== real) throw new Error(`${real} 이던 것이 ${w} 로 바뀜`);
  await tap("#ok"); await done(); return w;
});
await kind("휴대폰용이 아닌 넓은 사이트", "/wide", async ({ live, tap, done }) => {
  await live();
  await tap("#ok"); await done();
});
await kind("처음부터 있던 Welcome 은 끝난 증거가 아님", "/notice", async ({ p, site, live, tap, done }) => {
  await live(); await tap("#agree"); await sleep(5500);
  if (await p.isVisible("#s-done")) throw new Error("동의만 했는데 끝났다고 함");
  // A number nod knows nothing about: asked for on the site's own page.
  await need("여권번호 칸", () => site.$("input[name=num]")); await sleep(1500); await live();
  await tap("input[name=num]"); await p.keyboard.type("M1234"); await need("값이 안 들어감", async () => (await site.inputValue("input[name=num]")) === "M1234");
  await tap("form button"); await done();
});
await kind("보안문자: 그림 고르기", "/tiles", async ({ site, live, tap, done }) => {
  await live(); await tap("#t1"); await tap("#t5"); await tap("#ok");
  await need("고른 칸이 다름", async () => (await site.evaluate(() => window.picked)) === "t1,t5"); await done();
});
await kind("보안문자: 밀어서 맞추기(끌기)", "/slide", async ({ p, site, live, drag, done }) => {
  await live(); const w = (await p.locator("#shot-img").boundingBox()).width, sw = await site.evaluate(() => innerWidth);
  await drag("#k", (180 * w) / sw, 3); await done(); return `${await site.evaluate(() => window.left)}px (목표 180)`;
});
await kind("순서가 섞인 보안 키패드", "/keypad", async ({ site, live, tap, done }) => {
  await live(); for (const c of "2580") await tap(`canvas[data-n="${c}"]`);
  await tap("#ok"); await need("눌린 숫자가 다름", async () => (await site.evaluate(() => window.pin)) === "2580"); await done();
});
await kind("새 창 결제", "/paylink", async ({ p, site, live, tap, done }) => {
  await live(); await tap("#go"); let pop; await need("새 창", () => (pop = pages().find((x) => x.url().endsWith("/paypop"))));
  await pop.evaluate(() => { window.close = ((c) => () => { localStorage.setItem("paid", document.getElementById("c").value); c.call(window); })(window.close); });
  await sleep(1500); await live(); await tap("#c", pop); await p.keyboard.type("4111"); await need("값이 안 들어감", async () => (await pop.inputValue("#c")) === "4111");
  await tap("#ok", pop); await done(); if ((await site.evaluate(() => localStorage.getItem("paid"))) !== "4111") throw new Error("결제창에 값이 안 들어감");
});
for (const [n, path] of [["같은 사이트", "/frame-same"], ["다른 사이트(카드사)", "/frame-cross"]])
  await kind(`iframe 안의 칸 · ${n}`, path, async ({ p, site, live, tap }) => {
    await live(); await tap("#no", site, "#pay");
    await need("키보드가 안 뜸", async () => p.evaluate(() => document.activeElement.id === "typer")); await sleep(500);
    await p.keyboard.type("41112222"); await sleep(400);
    await tap("#bank", site, "#pay"); await need("목록이 안 뜸", () => p.isVisible("#s-pick")); await p.click("#pick-body button >> text=신한");
    await live(); await tap("#cvc", site, "#pay"); await sleep(400); await p.keyboard.type("123"); await sleep(400);
    const v = await (await (await site.$("#pay")).contentFrame()).evaluate(() => [no.value, bank.value, cvc.value].join("/"));
    if (v !== "41112222/신한/123") throw new Error("들어간 값: " + v);
  });
await kind("드롭다운·날짜·체크박스·라디오", "/rich", async ({ p, site, live, tap }) => {
  await live(); await tap("#s"); await need("목록", () => p.isVisible("#s-pick")); await p.click("#pick-body button >> text=대한민국");
  await need("드롭다운 값", async () => (await site.inputValue("#s")) === "kr" && (await site.evaluate(() => window.ch)) === 1);
  await live(); await tap("#d"); await need("날짜", () => p.isVisible("#pick-body input[type=date]")); await p.fill("#pick-body input", "2000-01-02"); await p.click("#pick-go");
  await need("날짜 값", async () => (await site.inputValue("#d")) === "2000-01-02" && (await site.evaluate(() => window.dch)) === 1);
  await live(); await tap("#c"); await tap("#r2");
  await need("체크", async () => (await site.isChecked("#c")) && (await site.isChecked("#r2")));
});
await kind("한글 입력", "/text", async ({ p, site, live, tap }) => {
  await live(); await tap("#t"); await need("키보드", () => p.evaluate(() => document.activeElement.id === "typer"));
  // the way iPhone's Korean keyboard does it: the last syllable is taken away and typed again as it grows
  const steps = ["ㅎ", "하", "한", "한ㄱ", "한그", "한글", "한글ㄹ"];
  for (const s of steps) await p.evaluate((v) => { const t = document.getElementById("typer"); t.value = "\u200b" + v; t.dispatchEvent(new Event("input")); }, s);
  await need("아이폰 방식: " + (await site.inputValue("#t")), async () => (await site.inputValue("#t")) === "한글ㄹ");
  await p.keyboard.press("Backspace"); await need("지우기", async () => (await site.inputValue("#t")) === "한글");
  if (!kit) {
    await tap("#u"); const c = await p.context().newCDPSession(p);
    for (const s of ["ㅇ", "아", "안"]) await c.send("Input.imeSetComposition", { text: s, selectionStart: 1, selectionEnd: 1 });
    await c.send("Input.insertText", { text: "안" }); await p.keyboard.type("녕"); await sleep(500);
    if ((await site.inputValue("#u")) !== "안녕") throw new Error("조합 방식: " + (await site.inputValue("#u")));
  }
});
await kind("지우기: 이미 쓰던 칸의 글자를 다시 눌러도 지워짐", "/text", async ({ p, site, live, tap }) => {
  await live(); await tap("#t"); await p.keyboard.type("me ab1234", { delay: 30 }); await need("입력", async () => (await site.inputValue("#t")) === "me ab1234"); await sleep(300);
  // right on the letters: a finger there would put the cursor in front of what is to be taken out
  const on = async (px) => { const b = await site.$eval("#t", (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top + r.height / 2, innerWidth, innerHeight]; }), i = await p.locator("#shot-img").boundingBox(); await p.touchscreen.tap(i.x + (b[0] + px) / b[2] * i.width, i.y + b[1] / b[3] * i.height); await sleep(450); };
  await on(38); await p.keyboard.press("Backspace"); await p.keyboard.press("Backspace"); await need("낱말 끝에서 안 지워짐", async () => (await site.inputValue("#t")) === "me ab12");
  await on(5); await p.keyboard.press("Backspace"); await need("앞 낱말에서 안 지워짐", async () => (await site.inputValue("#t")) === "m ab12");
});
await kind("확장 프로그램의 자동 완성 창이 다음 칸을 덮어도 치고 지워짐", "/autofill", async ({ p, site, live, tap, done }) => {
  await live(); await tap("#u"); await sleep(400);
  for (let i = 0; i < 7; i++) await p.keyboard.press("Backspace"); await p.keyboard.type("kim", { delay: 30 });
  await tap("#w"); await need("비밀번호 칸에 자판이 안 뜸", () => p.evaluate(() => document.activeElement.id === "typer"));
  await p.keyboard.type("pw12", { delay: 30 }); await p.keyboard.press("Backspace"); await need("값", async () => (await site.inputValue("#u")) + "/" + (await site.inputValue("#w")) === "kim/pw1");
  if (await site.evaluate(() => window.hitExt)) throw new Error("확장 프로그램의 창을 누름");
  await tap("button"); await done();
});
await kind("사이트의 키패드로만 들어가는 비밀번호: 지우는 법까지 안내", "/transkey", async ({ p, site, live, tap, spot, done }) => {
  await live(); const hint = () => p.textContent("#hint-text");
  await need("안내가 없음", async () => (await hint()).includes("키패드"));
  await tap("#u"); await p.keyboard.type("kimm", { delay: 30 }); await p.keyboard.press("Backspace");
  await tap("#w"); await need("키패드", () => site.isVisible("#pad")); await p.keyboard.press("Backspace"); await sleep(300);
  if (!(await p.isVisible("#hint-text")) || !(await hint()).includes("지우기")) throw new Error("백스페이스를 눌렀는데 안내가 없음: " + (await hint()));
  const inSight = async () => { const [x, y] = await spot('[data-k="⌫"]'), b = await p.locator("#shot").boundingBox(); return x > b.x + 8 && x < b.x + b.width - 8 && y > b.y + 8 && y < b.y + b.height - 8; };
  await live(); await need("키패드의 지우기가 화면 밖에 있음", inSight, 5000); await sleep(400);
  for (const k of ["a", "b", "c", "⌫"]) await tap(`[data-k="${k}"]`);
  await need("키패드 값: " + (await site.inputValue("#w")), async () => (await site.inputValue("#u")) + "/" + (await site.inputValue("#w")) === "kim/ab"); await tap("[data-k=end]"); await sleep(900); await tap("#ok"); await done();
});
for (const [name, path] of [["", "/keys"], [" (암호 관리 프로그램이 그 키를 가져가도)", "/eaten"]]) await kind("컴퓨터 자판: 지우기·방향키·Home·End·전체 선택·Enter" + name, path, async ({ p, site, live, tap, done }) => {
  const v = async (want, what) => need(what + ": " + (await site.inputValue("#u")), async () => (await site.inputValue("#u")) === want, 4000), keys = async (...l) => { for (const k of l) { await p.keyboard.press(k); await sleep(60); } };
  await live(); await sleep(500);
  // The page has put the cursor into the box by itself: typed without a tap.
  await p.keyboard.type("abcdef", { delay: 50 }); await v("abcdef", "누르지 않고 침");
  await keys("Backspace", "Backspace"); await v("abcd", "지우기");
  await keys("ArrowLeft", "ArrowLeft", "Backspace"); await v("acd", "왼쪽 두 번 뒤 지우기"); await p.keyboard.type("X"); await v("aXcd", "그 자리에 침");
  await keys("Home", "Delete"); await v("Xcd", "Home, Delete"); await keys("End", "Backspace", "ArrowLeft", "ArrowRight", "Backspace"); await v("X", "End, 오른쪽");
  await p.keyboard.type("한글"); await keys("Backspace"); await v("X한", "한글 지우기");
  await keys("Meta+a", "Backspace"); await v("", "전체 선택 뒤 지우기"); await p.keyboard.type("kim", { delay: 30 });
  await tap("#m"); await p.keyboard.type("a@bcd", { delay: 30 }); await keys("Backspace", "Backspace"); await need("이메일 칸: " + (await site.inputValue("#m")), async () => (await site.inputValue("#m")) === "a@b", 4000);
  if (path === "/eaten" && !((await site.evaluate(() => window.eaten)) > 5)) throw new Error("시험 페이지가 키를 가져가지 않음");
  await keys("Enter"); await done(); if ((await site.evaluate(() => window.sent)) !== "kim/a@b") throw new Error("보낸 값 " + (await site.evaluate(() => window.sent)));
});
await kind("길게 누르기·스크롤", "/gesture", async ({ p, site, live, drag, tap, spot }) => {
  await live(); await sleep(300); const [x, y] = await spot("#h"); await p.mouse.move(x, y); await p.mouse.down(); await sleep(1300); await p.mouse.up();
  await need("길게 누르기", async () => (await site.evaluate(() => window.held)) > 400);
  for (let i = 0; i < 9 && (await site.evaluate(() => scrollY + innerHeight < document.documentElement.scrollHeight - 2)); i++) { const b = await p.locator("#shot-img").boundingBox(); await p.mouse.move(b.x + 100, b.y + b.height - 20); await p.mouse.down(); for (let n = 1; n <= 10; n++) { await p.mouse.move(b.x + 100, b.y + b.height - 20 - n * 30); await sleep(33); } await p.mouse.up(); await sleep(250); }
  // Chrome glides to the end of a scroll: a spot measured before it rests is gone when the tap arrives.
  let y0 = -1; await need("스크롤이 안 멈춤", async () => { const y1 = await site.evaluate(() => scrollY), still = y1 === y0; y0 = y1; return still && y1 > 0; }); await sleep(300);
  await need("안내", async () => p.isVisible("#screen-alert")); await sleep(300); // it comes above the picture, and must not push the button out of sight
  await tap("#b"); await need("맨 아래 버튼", async () => (await site.evaluate(() => window.hit)) === 1);
});
const pinchBy = (p, x, y, out) => p.evaluate(([x, y, out]) => {
  const i = document.getElementById("shot-img"), r = document.getElementById("shot").getBoundingClientRect(), f = (t, id, dx) => i.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: r.left + x + dx, clientY: r.top + y, bubbles: true, pointerType: "touch" }));
  const d = (n) => 10 + (out ? 10 - n : n) * (out ? 12 : 3);
  f("pointerdown", 11, -d(0)); f("pointerdown", 12, d(0)); for (let n = 1; n <= 10; n++) { f("pointermove", 11, -d(n)); f("pointermove", 12, d(n)); } f("pointerup", 11, -d(10)); f("pointerup", 12, d(10));
}, [x, y, out]);
const seen = (p) => p.evaluate(() => { const r = document.getElementById("shot-img").getBoundingClientRect(), b = document.getElementById("shot").getBoundingClientRect(); return { k: r.width / b.width, x: r.left - b.left, y: r.top - b.top, over: r.bottom - b.bottom, tall: r.height, box: b.height }; });
await kind("두 손가락 확대 후 누르기", "/tiles", async ({ p, site, live, spot }) => {
  await live(); await sleep(300);
  const w = await seen(p); await pinchBy(p, 15, w.y + 25);
  const k = await p.evaluate(() => document.getElementById("shot-img").getBoundingClientRect().width / document.getElementById("shot").offsetWidth);
  if (k < 1.5) throw new Error("확대가 안 됨 " + k);
  const [x, y] = await spot("#t0"); await p.touchscreen.tap(x, y);
  await need("확대한 곳에서 누른 칸이 다름", async () => (await site.evaluate(() => [...document.querySelectorAll(".on")].map((e) => e.id).join())) === "t0"); return `${k.toFixed(1)}배`;
});
// Real touches, so that the browser may take them for itself: a wide page is a narrow strip, and fingers land beside it.
await kind("두 손가락이 그림 밖이나 단추 위에 있어도 확대되고, 단추는 안 눌림", "/tiles", async ({ p, live }) => {
  await live(); await sleep(300); const c = await p.context().newCDPSession(p), touch = (type, l) => c.send("Input.dispatchTouchEvent", { type, touchPoints: l.map(([x, y], id) => ({ x, y, id })) });
  const go = async (a, b, da, db) => { await touch("touchStart", [a]); await touch("touchStart", [a, b]); for (let n = 1; n <= 10; n++) { await touch("touchMove", [[a[0], a[1] + (da * n) / 10], [b[0], b[1] + (db * n) / 10]]); await sleep(16); } await touch("touchEnd", []); await sleep(500); };
  const mid = (s) => p.locator(s).boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2]), site = await mid("#s-screen .site"), done = await mid("#screen-done"), box = await p.locator("#shot").boundingBox(), out = [];
  for (const [name, a, b] of [["빈 자리", [195, box.y + 6], [195, box.y + 90]], ["주소 줄과 그림", site, [195, box.y + box.height / 2]], ["그림과 단추", [done[0], box.y + box.height / 2], done]]) {
    const from = await seen(p); await go(a, b, -Math.min(40, a[1] - 5), 60); const big = await seen(p);
    if (big.k < from.k * 1.2) throw new Error(`${name}: 확대가 안 됨 ${from.k} → ${big.k}`);
    if (!(await p.isVisible("#s-screen")) || (await p.evaluate(() => visualViewport.scale)) !== 1) throw new Error(name + ": 단추가 눌렸거나 페이지가 커짐");
    await go([195, box.y + 5], [195, box.y + box.height + 60], 200, -200); const small = await seen(p); if (small.k > 1.02) throw new Error(`${name}: 축소가 안 됨 ${small.k}`); out.push(big.k.toFixed(1));
  }
  return out.join(" · ") + "배";
});
await kind("할 일이 있는 곳이 크게 나오고, 두 손가락으로 전체를 보고, 확대하면 옮기고, 끝에 닿으면 페이지가 넘어감", "/gesture", async ({ p, site, live, spot }) => {
  await live(); await sleep(300); const first = await seen(p); if (first.k < 1.5) throw new Error("처음에 크게 안 보임 " + JSON.stringify(first));
  await pinchBy(p, 180, 200, true); await sleep(200); const whole = await seen(p);
  if (Math.abs(whole.k - 1) > 0.02) throw new Error("두 손가락으로 줄여도 전체가 안 보임 " + JSON.stringify(whole));
  await pinchBy(p, 60, whole.y + 30); const z = await seen(p); if (z.k < 3) throw new Error("확대가 안 됨 " + z.k);
  const b = await p.locator("#shot").boundingBox(), up = async (d) => { await p.mouse.move(b.x + 200, b.y + b.height - 30); await p.mouse.down(); for (let n = 1; n <= 10; n++) { await p.mouse.move(b.x + 200, b.y + b.height - 30 - (n * d) / 10); await sleep(33); } await p.mouse.up(); await sleep(400); };
  await up(60); const moved = await seen(p);
  if (moved.y > z.y - 40 || (await site.evaluate(() => scrollY))) throw new Error("그림이 안 옮겨짐 " + [z.y, moved.y, await site.evaluate(() => scrollY)]);
  for (let i = 0; i < 6 && !(await site.evaluate(() => scrollY)); i++) await up(250);
  await need("끝에서 페이지가 안 넘어감", () => site.evaluate(() => scrollY > 0));
  await site.evaluate(() => { location.href = "/text"; });
  await need("새 페이지의 칸이 안 보임", async () => { const [x, y] = await spot("textarea, input"), q = await p.locator("#shot").boundingBox(); return x > q.x && x < q.x + q.width && y > q.y && y < q.y + q.height && (await site.evaluate(() => location.pathname)) === "/text"; }, 10000);
  return `${z.k.toFixed(1)}배`;
});
await kind("QR 화면 보여 주기", "/qr", async ({ p, live, done }) => {
  await live();
  const dark = await p.evaluate(() => { const i = document.getElementById("shot-img"), c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let j = 0; j < d.length; j += 4) if (d[j] < 60) n++; return n; });
  if (dark < 5000) throw new Error("그림이 비어 있음"); await p.click("#screen-done"); await done();
});
await kind("휴대폰의 사진·파일 올리기", "/file", async ({ p, site, live, tap }) => {
  const a = Buffer.alloc(3_000_000, 7), b = Buffer.from("둘째");
  const sum = async (x) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", x))].join("");
  await live(); await tap("#f"); await need("고르기 화면", () => p.isVisible("#pick-body input[type=file]"));
  await p.setInputFiles("#pick-body input", { name: "고양이 사진.jpg", mimeType: "image/jpeg", buffer: a });
  await need("올린 파일", async () => (await site.evaluate(() => window.one))?.[0] === `고양이 사진.jpg:3000000:${await sum(a)}`, 20000);
  await live(); await tap("#x"); await need("여러 장", () => p.isVisible("#pick-body input[multiple]"));
  await p.setInputFiles("#pick-body input", [{ name: "1.txt", mimeType: "text/plain", buffer: b }, { name: "2.jpg", mimeType: "image/jpeg", buffer: a }]);
  await need("여러 장의 내용", async () => { const m = await site.evaluate(() => window.many); return m?.length === 2 && m[0] === `1.txt:${b.length}:${await sum(b)}`; }, 20000);
});
for (const [n, path, text] of [["이 브라우저 로그인을 막는 사이트", "/no-browser", "'QR코드 로그인'"], ["보안 프로그램·공동인증서", "/no-program", "'간편 로그인'"], ["패스키·지문", "/no-passkey", "'다른 방법 시도'"], ["카메라", "/no-camera", "휴대폰 앱"]])
  await kind(`안 되는 것 안내 · ${n}`, path, async ({ p, live }) => { await live(); await need("안내가 없음", async () => (await p.isVisible("#screen-alert")) && (await p.textContent("#screen-alert")).includes(text)); });

await pb.close().catch(() => {});
await browser.close().catch(() => {});
daemon.kill();
killProfile(join(DIR, "browser-profile"));
site.close(); site.closeAllConnections?.();
await sleep(800);
if (results.includes(false)) console.log(readFileSync(join(DIR, "daemon.log"), "utf8").split("\n").slice(-25).join("\n"));
try { rmSync(DIR, { recursive: true, force: true }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.includes(false) ? 1 : 0);
