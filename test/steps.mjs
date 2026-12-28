// What a page is taken for, what of it is enlarged on the phone, what the site's words mean, and when a login is
// over. Pages with invented names; most of them once went wrong.   node test/steps.mjs [part of a name]
import { chromium, webkit, devices } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { killProfile } from "../src/browser.mjs";
import { STATE_JS, AIM_JS } from "../src/page.mjs";
import { launchChrome } from "./launch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), only = process.argv[2];
const results = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (name, bad) => { results.push(!bad); console.log(`${bad ? "FAIL" : "PASS"} ${name}${bad ? " · " + bad : ""}`); };

// ---- what a page is taken for -----------------------------------------------------------------------------------
const head = (body) => `<!doctype html><meta charset=utf-8><title>가람</title><style>body{margin:0;font:15px sans-serif}main{width:420px;margin:60px auto}main [id]{width:fit-content}input:not([type=checkbox]):not([type=radio]){display:block;height:34px;width:300px;margin:6px 0}button{height:36px}.c{display:flex;gap:6px}.c input:not([type=checkbox]){width:40px;text-align:center}</style><main>${body}</main>`;
const ID = "<input name=user_id placeholder=아이디>", PW = "<input name=user_pw type=password placeholder=비밀번호>", LOGIN = `<h1>로그인</h1><form>${ID}${PW}<button>로그인</button></form>`;
const cells = (n, more = "") => `<div class=c>${`<input maxlength=1 inputmode=numeric ${more}>`.repeat(n)}</div>`;
const SENT = "<p id=s>010-****-5374로 인증번호를 보냈어요.</p>", NEXT = "oninput=this.value&&this.nextElementSibling&&this.nextElementSibling.focus()";
const PAGES = [
  // A login, and which boxes are its own. In brackets: what must be in the enlarged part.
  ["아이디와 비밀번호", LOGIN, "login 아이디 / 비밀번호 [h1 [name=user_id] [name=user_pw] button]"],
  ["머리의 검색, 꼬리의 소식 받기는 로그인 칸이 아님", `<header><input type=search placeholder="무엇을 찾으세요?"></header>${LOGIN}<footer><input type=email placeholder="소식 받을 이메일"><button>구독</button></footer>`, "login 아이디 / 비밀번호 [h1 [name=user_id] [name=user_pw] button]"],
  ["아이디만 먼저", `<h1>로그인</h1><form><input type=email placeholder=이메일><button>다음</button></form>`, "login 이메일 [h1 input button]"],
  ["비밀번호만: 누구 것인지 함께", `<h1>로그인</h1><p>hong@example.com</p><form>${PW}<button>로그인</button></form>`, "login 비밀번호 [p [name=user_pw] button]"],
  ["이름표가 옆 칸에 있는 표", `<h1>Login</h1><form><table><tr><td>ID<td><input name=f1><tr><td>PW<td><input name=f2 type=password></table><button>Login</button></form>`, "login ID / PW [[name=f1] [name=f2] button]"],
  ["회원·법인 가운데 하나가 이미 골라져 있음", `<h1>로그인</h1><form><label><input type=radio name=k checked>개인</label><label><input type=radio name=k>법인</label>${ID}${PW}<button>로그인</button></form>`, "login 아이디 / 비밀번호 [label [name=user_id] [name=user_pw] button]"],
  ["인증번호: 어디로 보냈는지 함께", `<h1>본인 확인</h1>${SENT}<form><input placeholder="인증번호 6자리" maxlength=6 inputmode=numeric><button>확인</button></form>`, "page [#s input button]"],
  ["여섯 칸으로 나뉜 인증번호", `<h1>인증번호 입력</h1>${SENT}<form><div id=b>${cells(6)}</div><button>확인</button></form>`, "page [#s #b button]"],
  ["몇 자리인지 모르는 인증번호", `<h1>본인 확인</h1><form><input name=code placeholder=인증번호><button>확인</button></form>`, "page [input button]"],
  ["글자가 섞인 코드", `<h1>Check your e-mail</h1><p id=s>We sent a code to h***@example.com. It has letters and numbers.</p><form><input aria-label="Security code" maxlength=8><button>Verify</button></form>`, "page [#s input button]"],
  ["칸 이름이 title·children·id·name·action이어도 읽음", `<h1>로그인</h1><form name=title>${["title", "children", "id", "name", "action", "method", "length", "submit", "getBoundingClientRect"].map((n) => `<input type=hidden name=${n}>`).join("")}${ID}${PW}<button>로그인</button></form>`, "login 아이디 / 비밀번호 [[name=user_id] [name=user_pw] button]"],
  ["칸 왼쪽 끝에 그림이 얹혀 있음", `<h1>로그인</h1><form>${[ID, PW].map((e) => `<div style="position:relative">${e}<i style="position:absolute;left:0;top:0;width:44px;height:34px;background:#ccd"></i></div>`).join("")}<button>로그인</button></form>`, "login 아이디 / 비밀번호 [[name=user_id] [name=user_pw] button]"],
  ["안 보이는 함정 칸은 세지 않음", `<h1>로그인</h1><form><div style="position:absolute;opacity:0;z-index:-1"><input name=website placeholder=홈페이지 tabindex=-1></div>${ID}${PW}<button>로그인</button></form>`, "login 아이디 / 비밀번호 [[name=user_id] [name=user_pw] button]"],
  ["광고 틀의 주소에 로그인 주소가 들어 있음", LOGIN + `<iframe src="about:blank?u=https://example.com/login" style="width:300px;height:250px"></iframe>`, "login 아이디 / 비밀번호 [[name=user_id] [name=user_pw] button]"],
  // What else has to be seen, chosen or completed there.
  ["끝 두 자리가 이미 적힌 전화번호 확인", `<h1>전화 번호 확인</h1><p id=a>*********74에 코드를 보내드립니다. 누락된 숫자를 입력하세요.</p><div class=c id=b><input maxlength=1 inputmode=numeric><input maxlength=1 inputmode=numeric><span id=d>7</span><span>4</span></div><button id=e>코드 보내기</button>`, "page [#a #b #d #e]"],
  ["칸 뒤에 @example.com", `<h1>이메일 확인</h1><p>h*****@example.com과 맞는지 확인할게요.</p><div class=c id=a><input id=b style="width:200px"><span id=d>@example.com</span></div><button id=e>코드 받기</button>`, "page [#b #d #e]"],
  ["보안 문자가 함께 있는 로그인", `<h1>로그인</h1><form id=a>${ID}${PW}<div class=captcha id=b style="width:300px;height:80px;background:#ddd">보안 문자</div><button id=e>로그인</button></form>`, "page [#a #b #e]"],
  ["통신사를 골라야 하는 본인 확인", `<h1>휴대폰 본인확인</h1><form id=a><select id=b><option>통신사<option>가람<option>나래</select><input placeholder=휴대폰번호 inputmode=tel><button id=e>인증번호 받기</button></form>`, "page [#a #b #e]"],
  ["금액을 보고 넣는 인증번호", `<h1>결제 확인</h1><p id=a>가람몰 38,500원</p>${SENT}<form><input id=b placeholder="인증번호 6자리" maxlength=6><button id=e>결제</button></form>`, "page [#a #b #e]"],
  ["여섯 칸의 결제 비밀번호는 인증번호가 아님", `<h1>결제 비밀번호 6자리</h1><div id=b>${cells(6)}</div>`, "page [#b]"],
  ["여섯 칸의 생년월일은 인증번호가 아님", `<h1>생년월일 6자리를 넣어 주세요</h1><div id=b>${cells(6)}</div><button id=e>확인</button>`, "page [#b #e]"],
  ["새 비밀번호 정하기", `<h1>비밀번호를 바꿔 주세요</h1><form id=a><input type=password placeholder="지금 비밀번호"><input type=password placeholder="새 비밀번호"><input type=password placeholder="새 비밀번호 확인"><button id=e>바꾸기</button></form>`, "page [#a #e]"],
  ["지우려고 묻는 비밀번호", `<h1>계정을 삭제할까요?</h1><p>hong@example.com</p><form>${PW}<button id=e>삭제</button></form>`, "page [#e]"],
  ["꼭 표시해야 하는 동의", `<h1>로그인</h1><form id=a>${ID}${PW}<label><input type=checkbox id=b required> 약관에 동의합니다</label><br><button id=e>로그인</button></form>`, "page [#a #b #e]"],
  ["쿠키 안내에 비밀번호 칸이 가려짐", LOGIN + `<div style="position:fixed;left:0;right:0;top:172px;bottom:0;background:#eee"><button>모두 허용</button></div>`, "page []"],
  ["점 위에 놓인 투명한 칸", `<h1>간편 비밀번호 6자리</h1><div id=b style="position:relative;width:300px;height:50px">${"<i style='display:inline-block;width:14px;height:14px;margin:16px;border-radius:7px;background:#ccd'></i>".repeat(6)}<input inputmode=numeric maxlength=6 style="position:absolute;inset:0;width:300px;height:50px;margin:0;opacity:0"></div>`, "page [#b]"],
  // A page that is at rest: nothing to do, or something else to do.
  ["첫 화면의 검색 칸은 할 일이 아님", `<header><a href=#>로그아웃</a> <input type=search placeholder=검색></header><h1>공지</h1><p>처리 중인 민원 2건</p>`, "rest"],
  ["동영상 틀은 인증창이 아님", `<header><a href=#>로그아웃</a></header><h1>공연</h1><iframe title="concert video" src="about:blank?concert" style="width:400px;height:240px"></iframe>`, "rest"],
  ["약관 동의가 남음", `<header><a href=#>로그아웃</a></header><h1>약관이 바뀌었어요</h1><p>계속 쓰려면 동의해 주세요.</p><button>동의하고 계속</button>`, "asks"],
  ["인증 방법 고르기가 남음", `<h1>인증 방법을 선택해 주세요</h1><button>문자로 받기</button><button>이메일로 받기</button>`, "asks"],
  ["무엇인지 안 적힌 여섯 자리 칸도 할 일임", `<header><a href=#>로그아웃</a></header><h1>거의 다 됐어요</h1><input id=b maxlength=6 placeholder="6자리 숫자">`, "page [#b]"],
  ["계정이 잠김", `<h1>계정이 잠겼습니다</h1><p>고객센터로 연락해 주세요.</p>`, "asks"],
];
// What may be kept for the next time: a login. No other password, no code, no number.
const box = (label, type = "text", more = "") => `<p><label>${label}<br><input type=${type} ${more}></label></p>`, pw = (label = "비밀번호", more) => box(label, "password", more);
const asks = (title, boxes, button, more = "") => `<h1>${title}</h1>${more}<form>${boxes}<button>${button}</button></form>`;
const LOGINS = [
  ["아이디와 비밀번호", asks("로그인", box("아이디") + pw(), "로그인"), true],
  ["다른 말로 된 로그인", asks("Willkommen", box("Benutzername") + pw("Passwort"), "Anmelden"), true],
  ["로그인이라는 말이 없는 로그인", asks("Portal", box("Email", "email") + pw("Password"), "Continue"), true],
  ["글자가 모두 그림인 로그인", `<form>${box("사번")}${pw()}<a class=btn href=#><img alt=로그인 width=60 height=20></a></form>`, true],
  ["누구 것인지 적힌 비밀번호", asks("환영합니다", pw("비밀번호 입력"), "다음", "<p>hong@example.com</p>"), true],
  ["프로그램 안의 이름만 passcode인 비밀번호", asks("Sign in", pw("Password", "name=credentials.passcode"), "Verify", "<p>hong@example.com</p>"), true],
  ["배송비 이야기가 있는 로그인", asks("로그인", box("아이디") + pw(), "로그인", "<p>배송비 3,000원 할인</p>"), true],
  ["새 비밀번호라고 잘못 적힌 로그인", asks("로그인", box("이메일", "email") + pw("비밀번호", "autocomplete=new-password"), "로그인"), true],
  ["이메일과 결제 비밀번호", asks("결제하기", box("이메일") + pw(), "결제", "<p>50,000원</p>"), false],
  ["간편 비밀번호", asks("결제하기", box("이메일") + pw("간편비밀번호"), "다음"), false],
  ["카드 번호와 PIN", asks("결제하기", box("신용카드") + pw("PIN"), "승인 요청"), false],
  ["계좌 비밀번호", asks("이체", box("출금 계좌") + pw("계좌 비밀번호", "maxlength=4"), "다음"), false],
  ["가려서 넣는 인증번호", asks("로그인 인증", pw("인증번호"), "로그인"), false],
  ["일회용 비밀번호", asks("로그인", box("아이디") + pw("일회용 비밀번호"), "로그인"), false],
  ["코드라고 적힌 가린 칸", asks("Almost there", pw("Passcode", "autocomplete=one-time-code"), "Sign in"), false],
  ["이름이 smsCode인 가린 칸", asks("Sign in", pw("", "name=smsCode"), "Sign in", "<p>hong@example.com</p>"), false],
  ["회원 가입", asks("계정 만들기", box("이메일", "email") + pw(), "만들기") + "<p>이미 계정이 있나요? <a href=/login>로그인</a></p>", false],
  ["새 비밀번호 하나", asks("비밀번호 변경", pw("새 비밀번호"), "변경"), false],
  ["비회원 주문 조회", asks("주문 조회", box("주문자명") + pw("주문 비밀번호"), "조회"), false],
  ["주문을 끝내는 비밀번호", asks("주문서", pw(), "주문하기", "<p>38,500원</p><p>hong@example.com</p>"), false],
  ["회원 정보를 고치려고 다시 묻는 비밀번호", asks("회원정보 수정", pw(), "확인", "<p>hong@example.com</p>"), false],
  ["파일 비밀번호", asks("파일", box("이메일", "email") + pw("파일 비밀번호"), "받기"), false],
];
const browser = await launchChrome();
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  for (const [name, body, want] of PAGES) {
    if (only && !name.includes(only)) continue;
    const page = await ctx.newPage(); await page.setContent(head(body)); await sleep(60);
    const st = await page.evaluate(STATE_JS);
    const [, kind, sels] = /^(.*?) \[(.*)\]$/.exec(want) || [, want, ""], called = (fid) => st.fields.find((x) => x.fid === fid)?.label;
    let got = st.step === "screen" ? "page" : st.asks ? "asks" : "rest";
    if (kind.startsWith("login") && st.login && !st.hard) got = "login " + [st.login.user, st.login.pass].filter(Boolean).map(called).join(" / ");
    if (/^(rest|asks)$/.test(want)) got = st.step !== "none" && st.few && !st.hard ? (st.asks ? "asks" : "rest") : got;
    if (st.pending && !want.startsWith("page")) got += " (바쁨)";
    if (want.endsWith("]")) {
      const part = await page.evaluate(AIM_JS(false)).catch((e) => ({ x: 0, y: 0, w: 1280, h: 700, bad: e.message.split("\n")[0] })), must = sels.split(" ").filter(Boolean);
      // What a phone of 374 x 464 points shows: at least 9 px of the page's 15 px letters, all of what is needed in sight.
      const k = Math.min(1.15, 374 / (part.w + 16), 464 / (part.h + 16)), lost = [];
      for (const sel of must) { const r = await page.$eval(sel, (e) => { const g = document.createRange(); g.selectNodeContents(e); const q = (/^(P|H1)$/.test(e.tagName) ? g : e).getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }); if (r[0] < part.x - 2 || r[1] < part.y - 2 || r[2] > part.x + part.w + 2 || r[3] > part.y + part.h + 2) lost.push(sel); }
      if (got === kind) got = part.bad ? "크게 보여 주지 못함: " + part.bad : lost.length ? "밖에 있음: " + lost.join() : k < 0.6 ? "작게 나옴 ×" + k.toFixed(2) : want;
    }
    check("화면 고르기 · " + name, got !== want && `${got} (맞는 답: ${want})`);
    await page.close();
  }
  for (const [name, body, want] of LOGINS) {
    if (only && !name.includes(only)) continue;
    const page = await ctx.newPage(); await page.setContent(head(body)); await sleep(30); const st = await page.evaluate(STATE_JS);
    check(`${want ? "저장할 수 있음" : "저장하지 않음"} · ${name}`, !!st.login?.pass !== want && JSON.stringify([st.step, st.login])); await page.close();
  }
  if (!only || "큰 표".includes(only)) {
    const page = await ctx.newPage(); await page.setContent(head(`<h1>신청서</h1><form>${"<p><label>칸 <input></label></p>".repeat(2000)}</form>`));
    const ms = await page.evaluate(`(() => { const t = performance.now(); ${STATE_JS.trim().replace(/;$/, "")}; return performance.now() - t; })()`);
    check("칸이 2,000개인 표도 금방 읽음", ms > 1500 && Math.round(ms) + " ms"); await page.close();
  }
  await ctx.close();
}

// ---- the whole way, with a phone ----------------------------------------------------------------------------------
const DIR = mkdtempSync(join(tmpdir(), "nod-steps-"));
const HOME = `<header><a href=#>로그아웃</a> <input type=search placeholder=검색></header><h1>환영합니다</h1><p>새 소식이 없습니다.</p>`, to = (html) => `document.querySelector('main').innerHTML=${JSON.stringify(html).replace(/"/g, "&quot;")}`;
const logIn = (js) => `<h1>로그인</h1><form onsubmit="event.preventDefault();const id=this[0].value,v=this[1].value,f=this,say=(t)=>{document.getElementById('no').textContent=t};${js}">${ID}${PW}<button>로그인</button></form><p id=no role=alert></p>`;
const NO = "아이디 또는 비밀번호가 맞지 않습니다.";
const SITE_PAGES = {
  // The end of the number is there already; the boxes move on by the keys that are pressed.
  "/digits": `<h1>전화 번호 확인</h1><p id=d>*********74에 코드를 보내드립니다. 누락된 숫자를 입력하세요.</p><div class=c><input id=x maxlength=1 inputmode=numeric><input id=y maxlength=1 inputmode=numeric><span>7</span><span>4</span></div><button id=go>코드 보내기</button><p id=no role=alert></p><script>x.onkeyup=(e)=>{if(/^Digit/.test(e.code)&&x.value)y.focus()};go.onclick=()=>{window.sent=x.value+y.value;if(sent!=='53'){no.textContent='입력한 숫자가 등록된 번호와 맞지 않습니다.';return}document.querySelector('main').innerHTML='<h1>코드 입력</h1><p>*********74(으)로 보낸 코드를 입력하세요.</p><form onsubmit="event.preventDefault();document.querySelector(\\'main\\').innerHTML=window.home">${cells(6, NEXT).replace(/"/g, '\\"')}<button>로그인</button></form>'}</script>`,
  "/code": `<h1>인증번호 입력</h1>${SENT}<form onsubmit="event.preventDefault();${to(HOME)}">${cells(6, NEXT)}<button id=go>확인</button></form>`,
  "/letters": `<h1>Check your e-mail</h1><p>We sent a code to h***@example.com. It has letters and numbers.</p><form onsubmit="event.preventDefault();${to(HOME)}"><input aria-label="Security code" maxlength=8><button id=go>Verify</button></form>`,
  // Locks its boxes, says that it is at work, and answers after the time nod waits for a page that stays as it is.
  "/slow": logIn(`for(const e of f)e.disabled=true;say('확인하고 있어요');setTimeout(()=>{for(const e of f)e.disabled=false;if(v==='good'){say('');${to(HOME)}}else say('${NO}')},5200)`),
  "/fade": logIn(`say('${NO}');setTimeout(()=>say(''),1200)`),
  "/again": logIn(`say('');setTimeout(()=>say('${NO}'),300)`),
  "/warned": logIn(`document.getElementById('no').insertAdjacentText('beforeend','');setTimeout(()=>{document.getElementById('bad').textContent='${NO}'},300)`) + `<p class=warning>비밀번호를 5번 틀리면 잠겨요.</p><p id=bad class=error></p>`,
  "/terms": logIn(to(`<h1>약관이 바뀌었어요</h1><p>계속 쓰려면 동의해 주세요.</p><button id=ok onclick="document.querySelector('main').innerHTML=window.home">동의하고 계속</button>`)),
  "/home": logIn(to(HOME)),
  "/pin": `<h1>간편 비밀번호 6자리를 눌러 주세요</h1><div style="position:relative;width:300px;height:50px">${"<i style='display:inline-block;width:14px;height:14px;margin:16px;border-radius:7px;background:#ccd'></i>".repeat(6)}<input id=pin inputmode=numeric maxlength=6 style="position:absolute;inset:0;width:300px;height:50px;margin:0;opacity:0"></div>`,
  "/pay": `<h1>주문서</h1><p>가람몰</p><iframe id=w src="OTHER/window" style="width:900px;height:520px;border:0;margin-left:-240px"></iframe>`,
  "/window": `<div style="width:380px;margin:0 auto"><h2>결제</h2><p>38,500원</p><input id=no placeholder=카드번호 inputmode=numeric><button>다음</button></div>`,
  "/cover": `<h1>주문서</h1><p>38,500원</p><button id=go onclick="document.body.insertAdjacentHTML('beforeend','<iframe id=w name=payment src=/inside style=&quot;position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff&quot;></iframe>')">결제하기</button>`,
  "/inside": `<style>main{margin:20px}</style><h2>결제</h2><p>38,500원</p><input id=no placeholder=카드번호 inputmode=numeric><button>다음</button>`,
  "/back": `<h1>인증번호 입력</h1>${SENT}<form onsubmit="event.preventDefault();alert('인증번호가 맞지 않습니다.');location.href='/home'"><input id=c maxlength=6 placeholder=인증번호><button id=go>확인</button></form>`,
  "/list": `<h1>계좌 등록</h1><form><select id=bank><option>은행<option>가람<option>나래</select><input id=acc placeholder=계좌번호 inputmode=numeric><button>등록</button></form><div style="height:900px"></div>`,
  // The cursor goes to a box nobody can see; or to one that may be typed in only once it has been touched.
  "/dots": `<h1>간편 비밀번호 6자리</h1><div id=b onclick="pin.focus()" style="width:300px;height:50px">${"<i style='display:inline-block;width:14px;height:14px;margin:16px;border-radius:7px;background:#ccd'></i>".repeat(6)}</div><input id=pin inputmode=numeric maxlength=6 style="position:absolute;left:0;top:0;width:1px;height:1px;opacity:0;padding:0;border:0">`,
  "/touch": `<h1>확인</h1><p>회원 번호를 넣어 주세요.</p><form onsubmit="return false"><input id=b name=member placeholder="회원 번호" readonly onfocus="this.removeAttribute('readonly')"><button>확인</button></form>`,
  "/wide": `<div style="width:2600px;height:10px"></div><div id=far style="margin-left:1700px;width:380px"><h2>본인 확인</h2><input id=b placeholder="인증번호 6자리" maxlength=6><button id=go>확인</button></div>`,
  "/refill": `<h1>인증번호 입력</h1>${SENT}<form onsubmit="event.preventDefault();window.sent=[...this].map((e)=>e.value||'').join('');if(sent==='246810'){${to(HOME)}}else no.textContent='인증번호가 맞지 않습니다.'">${cells(6, NEXT)}<button id=go>확인</button></form><p id=no role=alert></p>`,
  "/sms": `<h1>본인 확인</h1><p>010-****-5678</p><button id=send type=button onclick="alert('인증번호를 보냈습니다.')">인증번호 받기</button><input id=c inputmode=numeric maxlength=6 placeholder="인증번호 6자리" oninput="if(this.value.length===6)setTimeout(()=>{no.textContent='인증번호가 일치하지 않습니다.'},300)"><p id=no role=alert></p>`,
  "/think": `<h1>인증번호 입력</h1>${SENT}<form method=post action="/answer"><input id=c maxlength=6 placeholder=인증번호><button id=go>확인</button></form>`, "/answer": HOME,
  "/shop": `<h1>장바구니</h1><p>상품 1개</p><button id=go onclick="window.open('/pop','p','width=420,height=560')">가람톡으로 로그인</button>`,
  "/pop": `<h1>가람톡 로그인</h1><form>${ID}${PW}<button>로그인</button></form><button id=no onclick="window.close()">취소</button>`,
  "/failed": logIn("location.href='OTHER/broken'"),
  "/broken": `<h1>오류</h1><p>요청을 처리하는 동안 문제가 생겼습니다. 잠시 뒤에 처음부터 다시 해 주시고, 같은 일이 되풀이되면 고객센터로 연락해 주시기 바랍니다. 오류 번호 E-5000-2231</p><a href="/x">처음으로</a>`,
  "/next": logIn(to(`<p><a href=#>로그아웃</a></p><h2>거의 다 됐어요</h2><input id=c maxlength=6 placeholder="6자리 숫자">`)),
  "/blink": `<h1>로그인</h1><form onsubmit="location.reload();return false">${ID}<div id=b hidden>${PW}</div><button>로그인</button></form><script>setTimeout(()=>{b.hidden=false},700)</script>`,
  "/odd": `<h1>로그인</h1><form onsubmit="event.preventDefault()"><input type=hidden name=querySelector>${ID}${PW}<button id=go>로그인</button></form>`,
};
let OTHER = "";
const site = createServer(async (q, r) => { if (q.url === "/answer") await sleep(6000); r.setHeader("content-type", "text/html; charset=utf-8"); r.end(head((SITE_PAGES[q.url.split("?")[0]] || "").replace("OTHER", OTHER)) + `<script>window.home=${JSON.stringify(HOME)}</script>`); });
await new Promise((r) => site.listen(0, "0.0.0.0", r));
const SITE = `http://127.0.0.1:${site.address().port}`; OTHER = `http://localhost:${site.address().port}`;
const env = { ...process.env, NOD_DIR: DIR, NOD_NO_TUNNEL: "1", NOD_PORT: String(47000 + Math.floor(Math.random() * 900)) };
if (!process.env.E2E_HEADED) env.NOD_HEADLESS = "1";
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
const daemon = spawn(process.execPath, [join(ROOT, "src/daemon.mjs")], { env, stdio: "ignore" });
const cli = (...args) => new Promise((res) => {
  const c = spawn(process.execPath, [join(ROOT, "cli/nod.mjs"), ...args], { env });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("exit", (code) => res({ code, out }));
});
const until = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const r = await f(); if (r) return r; } catch {} await sleep(100); } return false; };
const need = async (what, f, ms) => (await until(f, ms)) || Promise.reject(new Error(what));
await need("daemon", async () => (await cli("status")).code === 0, 60000);
const control = JSON.parse(readFileSync(join(DIR, "control.json"), "utf8"));
const pb = await chromium.connectOverCDP(`http://127.0.0.1:${(await (await fetch(`http://127.0.0.1:${control.port}/api/cdp`, { headers: { authorization: "Bearer " + control.token } })).json()).port}`);
const phones = process.env.PHONE_ENGINE === "webkit" ? await webkit.launch() : browser;

async function way(name, path, f) {
  if (only && !name.includes(only)) return;
  let p, page;
  try {
    const r = await cli("ask", "--why", "시험", "--open", SITE + path, "--no-wait"), id = (r.out.match(/nod wait (\S+)/) || [])[1], link = r.out.match(/https?:\/\/\S+#k=\S+/)[0];
    await need("사이트 탭", () => (page = pb.contexts()[0].pages().filter((x) => x.url() === SITE + path).at(-1)));
    p = await (await phones.newContext({ locale: "ko-KR", ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage(); await p.goto(link);
    const vis = (s) => p.isVisible(s), h = { p, page, id, link, vis,
      live: () => need("실제 화면이 안 뜸", async () => (await vis("#s-screen")) && (await p.isHidden("#shot-wait"))), done: (ms = 9000) => need("끝났다고 하지 않음", () => vis("#s-done"), ms),
      // What stands in the box already is taken out first.
      write: async (sel, text) => { await need(sel + " 이(가) 안 보임", () => page.isVisible(sel)); await h.tap(sel); for (let n = (await page.inputValue(sel)).length; n > 0; n--) await p.keyboard.press("Backspace"); await p.keyboard.type(text); await need(sel + "에 안 들어감", async () => (await page.inputValue(sel)) === text, 4000); },
      login: async (pw) => { await h.write("[name=user_id]", "hong"); await h.write("[name=user_pw]", pw); await h.tap("form button"); },
      // What stands in red, and in gray, above the picture.
      say: () => p.evaluate(() => { const a = document.getElementById("screen-alert"), t = a.offsetParent ? a.textContent : "", calm = a.classList.contains("calm"); return { red: calm ? "" : t, gray: calm ? t : "" }; }),
      zoom: () => p.evaluate(() => { const i = document.getElementById("shot-img").getBoundingClientRect(), b = document.getElementById("shot").getBoundingClientRect(); return [i.width / b.width, i.left - b.left, i.top - b.top].map((x) => Math.round(x * 50) / 50); }),
      async spot(sel, frame) {
        const rect = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.x, r.y]; };
        let b = await page.$eval(frame || sel, rect); if (frame) { const q = await (await (await page.$(frame)).contentFrame()).$eval(sel, rect); b = [b[2] + q[0], b[3] + q[1]]; }
        const [w, hh] = await page.evaluate(() => [innerWidth, innerHeight]), i = await p.locator("#shot-img").boundingBox(), s = await p.locator("#shot").boundingBox(), x = i.x + (b[0] / w) * i.width, y = i.y + (b[1] / hh) * i.height;
        return { x, y, in: x > s.x && x < s.x + s.width && y > s.y && y < s.y + s.height };
      },
      on: (x) => { page = x; }, typer: () => p.evaluate(() => document.activeElement.id === "typer" && document.activeElement.inputMode),
      async tap(sel, frame) { await sleep(250); const s = await h.spot(sel, frame); if (!s.in) throw new Error(sel + " 이(가) 휴대폰 화면 밖에 있음"); await p.touchscreen.tap(s.x, s.y); await sleep(350); },
    };
    check(name, await f(h));
  } catch (e) { check(name, "오류 " + String(e.message).split("\n")[0]); }
  await p?.context().close().catch(() => {});
  await page?.close().catch(() => {});
}
// Red, and the site's own words, until something is sent again.
const red = (say, text, ms) => until(async () => (await say()).red.includes(text), ms);

await way("빠진 두 자리 넣기: 크게 보이고, 틀리면 빨갛게, 맞으면 코드 칸으로", "/digits", async ({ p, page, live, tap, spot, zoom, say, done }) => {
  await live(); await sleep(400);
  if ((await zoom())[0] < 1.8 || !(await spot("#x")).in || !(await spot("#go")).in || !(await spot("#d")).in) return "할 일이 크게 안 보임 " + (await zoom());
  if ((await say()).red) return "처음부터 빨간 글: " + (await say()).red;
  await tap("#x"); if (!(await p.evaluate(() => document.activeElement.id === "typer"))) return "자판이 안 뜸";
  await p.keyboard.type("12", { delay: 60 }); await need("키를 뗄 때 넘어가는 칸에 안 들어감", async () => (await page.inputValue("#x")) + (await page.inputValue("#y")) === "12");
  await tap("#go"); if (!(await red(say, "맞지 않습니다"))) return "틀렸다는 말이 빨갛게 안 나옴";
  await tap("#y"); await p.keyboard.press("Backspace"); await page.evaluate(() => { x.value = ""; }); await tap("#x"); await p.keyboard.type("53", { delay: 60 }); await tap("#go");
  await need("코드 칸이 크게 안 보임", async () => (await page.$$(".c input")).length === 6 && (await zoom())[0] > 1.8 && (await spot(".c input")).in && (await spot("button")).in, 6000);
  await need("맞게 넣었는데 빨간 글이 남음", async () => !(await say()).red, 4000);
  await tap(".c input"); await p.keyboard.type("482913", { delay: 40 }); await need("코드가 안 들어감", async () => (await page.$$eval(".c input", (a) => a.map((e) => e.value).join(""))) === "482913"); await tap("button"); await done();
});
for (const [name, path, value, mode] of [["여섯 칸으로 나뉜 인증번호", "/code", "482913", "numeric"], ["글자가 섞인 인증번호", "/letters", "K7Q2M9XA", "text"]])
  await way(`${name}: 맞는 자판이 뜨고, 문자에서 온 번호를 한 번에 넣어도 들어감`, path, async ({ p, page, live, tap, done }) => {
    await live(); await sleep(400); await tap("form input");
    const box = await p.evaluate(() => { const t = document.activeElement; return [t.id, t.inputMode, t.autocomplete].join(); }); if (box !== `typer,${mode},one-time-code`) return "자판: " + box;
    await p.evaluate((v) => { const t = document.activeElement; t.value = v; t.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: v, bubbles: true })); }, value);
    await need("번호가 안 들어감", async () => (await page.$$eval("form input", (a) => a.map((e) => e.value).join(""))) === value);
    await tap("#go"); await done();
  });
for (const [name, path, copied, value] of [["문자 전체를 복사해도 번호만", "/code", "[가람] 인증번호 482 913 (3분 안에 넣어 주세요)", "482913"], ["글자가 섞인 코드는 그대로", "/letters", " K7Q2M9XA\n", "K7Q2M9XA"]])
  await way(`붙여넣기: ${name} 들어감`, path, async ({ p, page, live, tap, done, vis, typer }) => {
    await p.evaluate((t) => Object.defineProperty(navigator, "clipboard", { value: { readText: async () => t } }), copied); // not the computer's own
    await live(); await sleep(400); if (await vis("#paste")) return "칸을 누르기 전에 단추가 보임"; await tap("form input"); await need("단추가 안 보임", () => vis("#paste")); await p.click("#paste");
    await need("값이 안 들어감", async () => (await page.$$eval("form input", (a) => a.map((e) => e.value).join(""))) === value); if (!(await typer())) return "자판이 닫힘"; await tap("#go"); await done();
  });
await way("칸을 잠그고 오래 확인하는 사이트: 재촉하지 않고, 틀리면 빨갛게, 되면 저절로 끝남", "/slow", async ({ page, live, login, say, vis, zoom, done }) => {
  await live(); await login("bad"); const t0 = Date.now(), there = String(await zoom());
  while (await page.isDisabled("form button")) { const s = await say(); if (s.red) return "답이 오기 전에 빨간 글: " + s.red; if (await vis("#s-done")) return "답이 오기 전에 끝났다고 함"; if (String(await zoom()) !== there) return "기다리는 동안 보던 자리가 바뀜"; await sleep(80); }
  if (Date.now() - t0 < 4000) return "(대조) 사이트가 칸을 잠그지 않음";
  if (!(await red(say, NO, 8000))) return "틀렸다는 말이 안 나옴";
  await login("good"); await done(14000);
});
for (const [name, path] of [["곧 사라지는", "/fade"], ["지웠다가 똑같이 다시 나오는", "/again"]]) await way(`${name} 오류 말도 다시 보낼 때까지 빨갛게 남음`, path, async ({ live, login, say }) => {
  await live(); for (let i = 1; i < 3; i++) { await login("bad" + i); if (!(await red(say, NO, 6000))) return i + "번째에 안 나옴"; await sleep(2200); if (!(await say()).red.includes(NO)) return i + "번째: 2초 뒤에 사라짐"; }
});
await way("늘 적혀 있는 주의는 화면에서만 보이고, 새로 나온 오류는 빨강", "/warned", async ({ live, login, say, spot }) => {
  await live(); await sleep(1000); const a = await say(); if (a.red || a.gray || !(await spot(".warning")).in) return "처음: " + JSON.stringify(a);
  await login("bad"); if (!(await red(say, NO))) return "오류가 안 나옴: " + JSON.stringify(await say());
});
await way("로그인 뒤 약관 동의가 남으면 끝내지 않고, 동의하면 끝남", "/terms", async ({ page, login, live, tap, vis, done }) => {
  await live(); await login("good"); await need("약관", () => page.isVisible("#ok")); await sleep(4500); if (await vis("#s-done")) return "동의가 남았는데 끝났다고 함";
  await tap("#ok"); await done();
});
await way("검색 칸이 있는 첫 화면에서 저절로 끝나고, '아직 안 끝났어요'를 누르면 화면이 다시 보임", "/home", async ({ p, login, live, done, vis }) => {
  await live(); await login("good"); await done(); await p.click("#done-undo"); await live(); await sleep(4000);
  if (!(await vis("#s-screen")) || !(await p.isHidden("#shot-wait"))) return "화면이 안 돌아옴";
});
await way("점 위의 투명한 칸을 누르면 숫자 자판이 뜨고 들어감", "/pin", async ({ p, page, live, tap }) => {
  await live(); await tap("#pin"); if (!(await p.evaluate(() => document.activeElement.id === "typer" && document.activeElement.inputMode === "numeric"))) return "숫자 자판이 안 뜸";
  await p.keyboard.type("123456"); await need("값이 안 들어감", async () => (await page.inputValue("#pin")) === "123456");
});
await way("다른 사이트의 넓은 결제 틀 안에서도 할 일이 크게 보임", "/pay", async ({ p, page, live, tap, zoom, spot }) => {
  await live(); await until(async () => (await zoom())[0] > 1.8, 4000); const z = await zoom(); if (z[0] < 1.8 || !(await spot("#no", "#w")).in) return "틀 안이 크게 안 보임 " + z;
  await tap("#no", "#w"); await p.keyboard.type("4111"); await need("값이 안 들어감", async () => (await (await (await page.$("#w")).contentFrame()).inputValue("#no")) === "4111");
});
await way("화면을 덮고 뜨는 결제창 안의 할 일이 크게 보임", "/cover", async ({ page, live, tap, zoom, spot }) => {
  await live(); await sleep(400); await tap("#go"); await need("결제창", async () => (await (await page.$("#w"))?.contentFrame())?.$("#no"));
  await sleep(3000); const z = await zoom(); // what was enlarged before is not what counts
  if (z[0] < 1.8 || !(await spot("#no", "#w")).in) return "결제창 안이 크게 안 보임 " + z;
});
await way("알림 창으로 틀렸다고 하고 처음으로 돌려보내면, 왜 돌아왔는지 로그인 칸 위에 남음", "/back", async ({ p, page, live, tap, say, login, done }) => {
  page.on("dialog", () => {}); await live(); await sleep(400); await tap("#c"); await p.keyboard.type("111111"); await tap("#go"); await need("로그인 화면으로 안 돌아감", () => page.isVisible("[name=user_pw]"));
  if (!(await red(say, "인증번호가 맞지 않습니다", 3000))) return "까닭이 안 보임: " + JSON.stringify(await say());
  await login("good"); await done();
});
await way("목록을 고르거나 다시 이어져도 보던 자리가 그대로임", "/list", async ({ p, page, live, tap, zoom }) => {
  await live(); await sleep(400); const a = await zoom(), y = await page.evaluate(() => scrollY); await tap("#bank"); await need("목록", () => p.isVisible("#s-pick")); await p.click("#pick-body button >> text=나래"); await live(); await sleep(900);
  if (String(await zoom()) !== String(a)) return `고른 뒤 ${a} → ${await zoom()}`;
  await p.context().setOffline(true); await sleep(300); await p.context().setOffline(false); await p.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); }); await sleep(2500); await live();
  if (String(await zoom()) !== String(a) || (await page.evaluate(() => scrollY)) !== y) return `다시 이어진 뒤 ${a} → ${await zoom()}`;
});
for (const [name, path, mode, text] of [["점 뒤에 숨은 칸", "/dots", "numeric", "123456"], ["건드려야 풀리는 칸", "/touch", "text", "A-1024"]])
  await way(`${name}: 한 번 더 누르라고 알려 주고, 그러면 자판이 뜨고 들어감`, path, async ({ p, page, live, tap, typer }) => {
    await live(); await tap("#b"); if (await typer()) return; // open at once is fine too
    await need("한 번 더 누르라는 말이 없음", async () => (await p.textContent("#s-screen")).includes("한 번 더 눌러")); await tap("#b"); if ((await typer()) !== mode) return "자판이 안 뜸: " + (await typer());
    await p.keyboard.type(text); await need("값이 안 들어감", () => page.evaluate((v) => [...document.querySelectorAll("input")].some((e) => e.value === v), text));
  });
await way("옆으로 넓은 화면의 오른쪽 끝에 있는 할 일도 보임", "/wide", async ({ p, page, live, tap, spot }) => {
  await live(); await sleep(400); if (!(await spot("#b")).in) return "칸이 휴대폰 화면 밖에 있음"; await tap("#b"); await p.keyboard.type("482913"); await need("값이 안 들어감", async () => (await page.inputValue("#b")) === "482913");
});
await way("틀린 번호가 남아 있는 여섯 칸에 다시 넣으면 새 번호로 바뀜", "/refill", async ({ p, page, live, tap, say, done }) => {
  await live(); await sleep(400); await tap(".c input"); await p.keyboard.type("135790", { delay: 60 }); await tap("#go"); if (!(await red(say, "맞지 않습니다"))) return "틀렸다는 말이 안 나옴";
  await tap(".c input"); await p.keyboard.type("246810", { delay: 60 }); await sleep(300); await tap("#go"); if (!(await until(async () => (await page.evaluate(() => window.sent)) === "246810", 3000))) return "보낸 것: " + (await page.evaluate(() => window.sent)); await done();
});
await way("알림 창의 안내는 회색으로 남고, 틀렸다는 말은 빨갛게", "/sms", async ({ p, page, live, tap, say }) => {
  page.on("dialog", () => {}); await live(); await tap("#send"); await sleep(1500); const a = await say(); if (a.red || !a.gray.includes("보냈습니다")) return "안내: " + JSON.stringify(a);
  await tap("#c"); await p.keyboard.type("999999"); if (!(await red(say, "일치하지 않습니다"))) return "오류: " + JSON.stringify(await say());
});
await way("답이 늦은 사이트: 기다린다고 알려 주고, 답이 오면 저절로 끝남", "/think", async ({ p, live, tap, say, done }) => {
  await live(); await tap("#c"); await p.keyboard.type("482913"); await tap("#go"); if (!(await until(async () => (await say()).gray.includes("기다리고"), 6000))) return "기다린다는 말이 없음: " + JSON.stringify(await say()); await done(12000);
});
await way("새로 뜬 로그인 창에서 취소하면 끝났다고 하지 않음", "/shop", async ({ page, live, tap, spot, on, vis }) => {
  await live(); await tap("#go"); on(await need("로그인 창", () => pb.contexts()[0].pages().find((x) => x.url() === SITE + "/pop"))); await need("로그인 창이 휴대폰에 안 옴", () => vis("#keep")); await live(); await need("취소 단추가 휴대폰 화면 밖에 있음", async () => (await spot("#no")).in, 8000); await tap("#no"); on(page); await sleep(6000);
  if (await vis("#s-done")) return "취소했는데 끝났다고 함";
});
for (const [name, path] of [["다른 주소의 오류 화면", "/failed"], ["로그인 뒤에 남은 여섯 자리 칸", "/next"]]) await way(`${name}을 끝났다고 하지 않음`, path, async ({ page, login, live, vis }) => {
  await live(); await login("good"); await need("다음 화면", async () => !(await page.$("[name=user_pw]"))); await live(); await sleep(5000); if (await vis("#s-done")) return "끝났다고 함";
});
await way("다시 그려지며 칸이 잠깐 사라져도 멈추지 않고 다시 넣을 수 있음", "/blink", async ({ page, live, login }) => {
  const both = async () => { await live(); await need("두 칸", () => page.isVisible("[name=user_pw]")); await sleep(1500); }; // until the picture stands still again
  await both(); await login("bad"); await need("다시 그려지지 않음", async () => (await page.inputValue("[name=user_id]")) === ""); await both(); await login("again");
});
await way("읽을 수 없는 페이지는 있는 그대로 보여 주고, 사람이 끝을 알림", "/odd", async ({ p, page, live, tap, done }) => {
  await live(); await tap("[name=user_id]"); await p.keyboard.type("hong"); await need("값이 안 들어감", async () => (await page.inputValue("[name=user_id]")) === "hong"); await p.click("#screen-done"); await done();
});

await pb.close().catch(() => {});
if (phones !== browser) await phones.close().catch(() => {});
await browser.close().catch(() => {});
daemon.kill(); killProfile(join(DIR, "browser-profile")); site.close(); site.closeAllConnections?.();
await sleep(800);
if (process.env.E2E_DEBUG) console.log(readFileSync(join(DIR, "daemon.log"), "utf8"));
try { rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.includes(false) ? 1 : 0);
