// Code that runs inside the page being taken over (through CDP Runtime.evaluate). It finds the fields a person
// would fill and says what kind of step this is. A sensitive value never leaves the page through these functions, but
// for LOGIN_JS: the login the person is just sending, held in memory until it is through and kept only if they ticked it.

export const SENSITIVE_SRC = "(pass|pwd|\\bpin\\b|otp|one.?time|verif|인증|비밀|암호|card|카드|cvc|cvv|security.?code|ssn|주민|여권|passport|계좌|account.?n)";
// "challenge" alone is no CAPTCHA: the code page of a card company (3-D Secure) calls itself that too.
export const CAPTCHA_SRC = "(aptcha|turnstile|geetest|arkose|cf-?chl|challenges\\.cloudflare|challenge-(platform|stage|running|form)|(security|visual|verification) challenge|보안\\s*문자|자동\\s*입력\\s*방지)";
// Security keypads (numbers in shuffled places, drawn as pictures): only a person looking at the screen can use them.
export const KEYPAD_SRC = "(transkey|keypad|key-pad|nppfs|virtual.?key|vkey|가상\\s*키|보안\\s*키패드)";
// A frame that holds the step itself: card payment, 3-D Secure, an embedded login.
export const FRAME_SRC = "((?<!dis)pay(?!load)|card|3-?ds|three-?ds|challenge|secure|checkout|login|signin|auth(?!ors?\\b)|(?<!con)cert|verify|결제|인증|로그인)";
// "Approve it in the app on your phone": nothing to fill, but not finished either.
export const APPROVE_SRC = "(앱|알림|카카오톡|패스)[^.\\n]{0,40}(승인|수락|확인해(?! ?보)|눌러|인증(하|을? ?(완료|진행) ?(해|하)))|(휴대폰|휴대전화|기기)[^.\\n]{0,40}(승인|수락|알림[^.\\n]{0,20}(확인|눌러))|(승인|인증) ?요청(을|메시지| )[^.\\n]{0,12}보냈|(승인|인증)[^.\\n]{0,12}(기다리|대기)|(approve|confirm|check(?! ?out))[^.\\n]{0,40}(phone|device|app)|waiting for (your )?(approval|confirmation)|approve (the |this )?(sign|log)[ -]?in|(로그인|접속) ?(요청)?(을|를)? ?승인|(앱|app)[^.\\n]{0,40}(번호|숫자|number)[^.\\n]{0,30}(입력|선택|누르|enter|select|tap|shown)|enter the number (shown|below|you see)";
// Steps a phone cannot do; the phone says why and what to do instead.
export const BLOCKED = {
  browser: "(이 브라우저 또는 앱은 안전하지 않을 수|browser or app may not be secure|자동화된 (브라우저|소프트웨어))",
  program: "(보안\\s*(프로그램|모듈)[^.\\n]{0,30}(설치|실행)|공동\\s*인증서[^.\\n]{0,20}(선택|필요|로그인)|veraport|touchen|nprotect|anysign)",
  passkey: "(패스키|passkey|touch id|face id|windows hello|지문|보안 키|security key)[^.\\n]{0,40}(사용|확인|인증|스캔|로그인|use|verify|confirm|sign in|insert)",
  camera: "(카메라[^.\\n]{0,20}(허용|권한|접근|필요)|(allow|enable|need)[^.\\n]{0,20}camera|camera (access|permission))",
};
export const OTP_SRC = "(인증\\s*번호|인증\\s*코드|otp|verification|one.?time|(보안|확인|로그인|접속|일회용)\\s*코드|(login|log-in|sign-?in|access|security|confirmation|authentication) ?code|passcode|認証コード|验证码|sms)";

// Words that say a login or payment went through. Without such evidence the person is asked, never "done" by guess.
// Words the page showed before the person did anything are no evidence ("Welcome to ..." on a front page).
export const PROOF_SRC = "(환영합니다|반갑습니다|(로그인|결제)(이|가|에|를|을)?\\s*(완료|성공|되었)(?!\\s*(되지|되면|되기|될|하지|하면|하기|한 뒤|후|를|을|\\]))|welcome|(?<!stay |keep me |be |not )signed in|payment (complete|successful))";
// The same said by what stands there to be pressed. In a sentence it says nothing ("log out on your other device?").
export const INSIDE_SRC = "^[\\s\\[(|·]*(로그아웃|마이\\s*페이지|내 ?정보|내 ?계정|log ?out|sign ?out|my ?account)(하기)?[\\s\\])|·]*$";
// A heading that says the login is not through: the account is locked, or something has to be done about it first.
export const STUCK_SRC = "(^(오류|에러|error)( ?(안내|페이지|\\d+))?$|(오류|문제)가 ?(발생|생겼|났)|페이지를 찾을 수 없|^(403|404|500|502|503)\\b|page not found|잠겼|잠갔|잠긴|휴면 ?(계정|상태|회원)|\\blocked\\b|suspended|deactivated|something went wrong|access denied|로그인(에|을|이)? ?(실패|못|할 수 없)|(log|sign)[- ]?in failed)";
export const ABOUT_SRC = "(약관|동의|비밀번호|본인|계정|기기|인증|휴대폰|핸드폰|이메일|로그인|회원|결제|\\bterms|agree|consent|password|verif|identity|it.s you|account|device|sign(ed)?[- ]?in|log(ged)?[- ]?in|organi[sz]ation|workspace|phone|e-?mail|payment)";
export const WANTS_SRC = "(주세요|주십시오|하세요|하십시오|까요|습니까|\\?|야 ?(해|합|하)|필요|선택|고르|골라|만료|정지|제한|차단|실패|오류|않았|못했|choose|select|pick|verify|confirm|update|change|reset|required|must|need|please|accept|agree|expired|disabled|denied|failed|unusual)";
export const BUSY_SRC = "(처리\\s*중(?!인)|로딩|불러오는 중|잠시만|기다려|이동\\s*중|하고 있(어요|습니다|는 중)|닫지 마|loading|please wait|processing|redirecting)";

// Every field gets a number of its own for as long as its element lives, kept in our isolated world. So a number the
// phone was given can never come to mean another field, however the page is redrawn.
// A small window that a browser extension lays over the page when a box has the cursor ("Turn on password autofill", of
// iCloud Passwords). It lies on the next box: that one would count as gone, and a tap on it would never arrive. The
// person is not at this browser to use it, so it is made see-through, for eyes and for taps, also the moment it opens,
// for as long as nod looks at the page. (Not taken away: iCloud Passwords then keeps the Enter key to itself.) Told by
// its frame, which has an extension's address; nothing of the site's own is touched.
const ASIDE = `(() => {
    const away = () => { for (const e of [...(document.body?.children || []), ...document.documentElement.children]) {
      const f = e.tagName === "IFRAME" ? e : e.shadowRoot?.querySelector("iframe");
      if (f && /^[a-z]+(-[a-z]+)*-extension:/.test(f.getAttribute("src") || "")) for (const [k, v] of [["opacity", "0"], ["pointer-events", "none"]]) if (e.style.getPropertyValue(k) !== v) e.style.setProperty(k, v, "important");
    } };
    away();
    const w = window.__aside ||= {};
    w.at = Date.now();
    if (w.on || !document.body) return;
    w.on = new MutationObserver(() => { if (Date.now() - w.at < 15000) return away(); w.on.disconnect(); w.on = null; });
    for (const e of [document.documentElement, document.body]) w.on.observe(e, { childList: true });
  })();`;
const BASE = `${ASIDE}
  const H = window.__h ||= { ids: new WeakMap(), els: new Map(), next: 1 }; H.pass ||= new WeakSet(); H.typed ||= new Map(); // the page may have been read by an older nod
  // A form's boxes hide its own functions when they carry the same name: taken from the browser, not from the form.
  const find = (root, sel) => (root.nodeType === 1 ? Element : root.nodeType === 9 ? Document : DocumentFragment).prototype.querySelectorAll.call(root, sel);
  const has = (p, x) => Node.prototype.contains.call(p, x), written = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText").get;
  const all = (sel, root = document) => { const out = [...find(root, sel)]; for (const e of find(root, "*")) if (e.shadowRoot) out.push(...all(sel, e.shadowRoot)); return out; };
  const box = (e) => Element.prototype.getBoundingClientRect.call(e);
  const shown = (e) => { const r = box(e); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(e); return s.visibility !== "hidden" && s.display !== "none" && (+s.opacity !== 0 || glass(e, r)); };
  // A box that is see-through and lies over the cells or dots drawn for it. A trap for robots never lies on top.
  const glass = (e, r) => /^(INPUT|TEXTAREA)$/.test(e.tagName) && !skip.test(e.type) && r.width >= 40 && r.height >= 16 && e.tabIndex >= 0 && e.getAttribute("aria-hidden") !== "true" && e.getRootNode().elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e;
  // At its left end or in its middle: an icon or a label may lie on one of them.
  const onTop = (e) => { const r = box(e), y = r.top + r.height / 2; return [r.left + Math.min(r.width / 2, 20), r.left + r.width / 2].some((x) => { if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return true; const t = e.getRootNode().elementFromPoint(x, y); return !t || t === e || e.contains(t) || t.contains(e) || (e.labels && [...e.labels].some((l) => l.contains(t))); }); };
  const title = () => String(document.querySelector("title")?.textContent || "").trim(); // document.title may be a box of that name
  const textOf = (e) => String(e && ((e instanceof HTMLElement && written.call(e)) || e.textContent) || "").replace(/\\s+/g, " ").trim();
  // The page's frame: a language list, a newsletter, a search box. Not a login window that opens out of the menu.
  const around = (e) => {
    const f = e.closest("header, footer, nav, aside, #header, #footer, #gnb");
    if (!f || e.closest("dialog, [role=dialog], [aria-modal=true]")) return false;
    const q = box(f), r = box(e);
    return r.top >= q.top - 4 && r.bottom <= q.bottom + 4 && !(f.tagName === "ASIDE" && e.closest("form, div")?.querySelector("input[type=password]"));
  };
  // Can the eye see it? Not what waits beside the page, for screen readers or as a trap for robots.
  const seen = (e) => {
    const r = box(e);
    if (e.getRootNode().elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e) return true; // a finger would hit it
    if (r.right + scrollX <= 0 || r.left >= Math.max(innerWidth, document.documentElement.scrollWidth) || r.bottom + scrollY <= 0) return false;
    for (let p = e, i = 0; p && p !== document.body && i < 5; p = p.parentElement, i++) { const c = getComputedStyle(p), q = box(p); if (+c.opacity === 0 || /inset\\((50|100)%/.test(c.clipPath) || /^rect\\(([01]px(, ?|\\))){4}/.test(c.clip) || (c.overflow !== "visible" && (q.width <= 2 || q.height <= 2))) return false; }
    return true;
  };
  const C = new RegExp(${JSON.stringify(CAPTCHA_SRC)}, "i");
  const skip = /^(hidden|submit|button|reset|image|checkbox|radio|file|range|color|date|time|month|week|datetime-local)$/;
`;

export const STATE_JS = `(() => {${BASE}
  const S = new RegExp(${JSON.stringify(SENSITIVE_SRC)}, "i"), O = new RegExp(${JSON.stringify(OTP_SRC)}, "i"), P = new RegExp(${JSON.stringify(KEYPAD_SRC)}, "i"), F = new RegExp(${JSON.stringify(FRAME_SRC)}, "i"), A = new RegExp(${JSON.stringify(APPROVE_SRC)}, "i"), T = new RegExp(${JSON.stringify(STUCK_SRC)}, "i"), V = new RegExp(${JSON.stringify(ABOUT_SRC)}, "i"), W = new RegExp(${JSON.stringify(WANTS_SRC)}, "i"), I = new RegExp(${JSON.stringify(INSIDE_SRC)}, "i"), B = ${JSON.stringify(BLOCKED)};
  const cls = (e) => typeof e.className === "string" ? e.className : "";
  const labelOf = (e) => {
    const by = e.getAttribute("aria-labelledby");
    const t = e.getAttribute("aria-label") || (e.labels && e.labels[0] && textOf(e.labels[0])) || (by && by.split(/\\s+/).map((id) => textOf(document.getElementById(id))).join(" ").trim()) || e.placeholder || e.title || "";
    return (t || lead(e) || above(e) || riddle(e)).slice(0, 60);
  };
  function riddle(e) { return (e.name || e.id || "").replace(/[_-]+/g, " ").slice(0, 60); }
  // No label of its own: the words before it in its row ("ID" in the cell to the left).
  function lead(e) { const t = beside(e)[0].replace(/[:*\\s]+$/, ""); return t.length < 30 && /[a-z가-힣ぁ-んァ-ン一-龥]{2}/i.test(t) ? t : ""; }
  // Or the short line right above it.
  function above(e) {
    const r = box(e);
    for (let p = e.parentElement, i = 0; p && p !== document.body && i < 4; p = p.parentElement, i++) {
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let best = "";
      for (let n, j = 0; (n = walk.nextNode()) && j < 100; j++) {
        const x = n.parentElement, t = n.data.trim();
        if (t.length < 2 || t.length > 30 || /[.!?。]$|(요|니다)$/.test(t) || !shown(x) || x.closest("h1, h2, button, a, select, script, style")) continue;
        const g = document.createRange(); g.selectNodeContents(n); const q = g.getBoundingClientRect();
        if (q.bottom <= r.top + 3 && r.top - q.bottom < 26 && q.left > r.left - 14 && q.left < r.left + 40) best = t;
      }
      if (best) return best.replace(/[:*\\s]+$/, "");
    }
    return "";
  }
  const boxes = all("input, textarea").filter((e) => !skip.test(e.type) && shown(e) && seen(e));
  // Another box right by it: a form to be filled in, not a search box that stands on every page.
  const mates = (e) => { for (let p = e.parentElement, i = 0; p && i < 8 && box(p).height < 420; p = p.parentElement, i++) if (boxes.some((x) => x !== e && has(p, x))) return true; return false; };
  // Boxes that stand on a page whatever the step is (search, newsletter, a comment) are not what is asked for, unless
  // the page has nothing else.
  // Close to it on the page, whatever they are nested in.
  const close = (e, x, far) => { const p = box(e), q = box(x); return x !== e && Math.abs(q.top - p.top) < far && q.left < p.right + 240 && q.right > p.left - 240 && around(x) === around(e); };
  const say = (b) => textOf(b) || b.value || b.getAttribute("aria-label") || "", drawn = (x) => say(x) || [x, ...find(x, "img[alt]")].map((i) => i.alt || "").join(" "), pressed = "button, input[type=submit], input[type=button], input[type=image], [role=button], a[class*=btn i], a[class*=button i]";
  const buttonsBy = (e) => all(pressed + ", a").filter((b) => (b.matches(pressed) || /^(로그인|확인|다음|계속|제출|접속|log ?in|sign ?in|continue|next|submit|ok)$/i.test(textOf(b))) && close(e, b, 260) && shown(b)).map(say);
  const extra = (e) => {
    if (e.type === "password" || (e.maxLength > 3 && e.maxLength < 9 && e.inputMode === "numeric") || boxes.length > 60) return false; // a PIN; so many: a sheet to fill in
    const login = e.form && e.form.querySelector("input[type=password]"), named = e.type === "search" || e.name === "q" || !!e.closest("[role=search], [role=searchbox]") || /search|srch|query|keyword|newsletter|subscri(be(?!r)|ption(?! ?-?(no|num|id)))|검색|구독|뉴스레터|소식 ?받|댓글|답글|찾으(세요|시)|looking for|\\bcomment|\\breply\\b/i.test([e.name, e.id, labelOf(e)].join(" "));
    if (!named && !login && !S.test([labelOf(e), e.name, e.id].join(" ")) && !boxes.some((x) => close(e, x, 220)) && e.autocomplete !== "one-time-code" && !O.test([labelOf(e), e.name, e.id].join(" "))) {
      // Alone, and nothing to send it with, or only "Search": a people finder, a parcel's number.
      const send = buttonsBy(e), id = e.type === "email" || /아이디|이메일|e-?mail|user|login/i.test([labelOf(e), e.name, e.id].join(" "));
      // Four to eight characters that send themselves off: a code, whatever it is called.
      if (!send.length ? !((e.maxLength > 3 && e.maxLength < 9) || /(?<!(종목|상품|우편|지역|국가|회사|기관|추천|할인|바) ?)코드|(?<!(stock|item|product|zip|postal|area|country|promo|coupon|discount)[ _-]?)code\\b|コード|验证码|\\d ?자리|\\d[- ]?digit/i.test([labelOf(e), e.name, e.id].join(" "))) : send.every((t) => /^(조회|검색|찾기|search|find|look ?up|track)( ?하기)?$/i.test(t) || (!id && /^go$/i.test(t)))) return true;
    }
    if (named) return login ? boxes.filter((x) => x.form === e.form && x.type !== "password").length > 1 : !mates(e);
    return !login && ((around(e) && !boxes.some((x) => x.type === "password" && around(x))));
  };
  const core = boxes.filter((e) => !extra(e)), spare = !core.length && boxes.length > 0, inputs = spare ? boxes : core;
  // Some sites lock a box until it is touched, so that the browser fills in nothing: the person touches it on the page.
  const touch = (e) => e.readOnly && /readonly/i.test((e.getAttribute("onfocus") || "") + (e.getAttribute("onclick") || "")), fields = inputs.filter((e) => !e.disabled && (!e.readOnly || touch(e)) && onTop(e));
  // Fields that are there but switched off or covered: the site is working on what was sent.
  const covered = core.some((e) => e.disabled || (!e.readOnly && !onTop(e))) && !unsent(textOf(document.body));
  const frames = all("iframe").filter((e) => shown(e));
  // A CAPTCHA a person has to do: visible, big enough, not solved. Not the badge of the invisible kind.
  const hardOnes = () => caps.concat(frames.filter(step), all("div[id], div[class], iframe, table[id]").filter((e) => P.test(e.id + " " + cls(e)) && shown(e) && e.getBoundingClientRect().height > 80));
  // What a button says that ends a step done elsewhere: in the app, on the telephone, with a picture code.
  const over = /^((본인 ?)?인증|결제|승인|입금|확인) ?(완료|확인|했어요)$|^(i.?ve |i have )?(approved|confirmed|paid)( it)?$/i;
  // Boxes for something else than a code that was sent.
  const NOT_CODE = /backup (code|token)|recovery (code|key)|(복구|백업) ?(코드|키)|은박|상품권|gift ?card|쿠폰|coupon|promo|생년월일|date of birth|주민(등록)?번호|social security|\\bssn\\b|enter the last (four|4)|(마지막|끝|뒤) ?(네|4) ?자리를? ?(넣|입력)|(간편|계좌|결제|이체|등록한|카드) ?비밀번호|\\bpin\\b/i;
  // Passwords that are no login's.
  const OTHERS = /(보안카드|일회용|1회용|\\botp\\b|\\bone.?time\\b|주민|인증서|certificate|\\bcvc|\\bcvv|暗証番号|(카드|계좌|결제|페이|이체|송금|출금|거래|간편|주문|예약|조회|파일|문서|압축|추가|[2-9]차|채팅방|모임|초대|상품권|쿠폰|게시글) ?(비밀|암호|핀|pin\\b)|\\b(payment|transaction|transfer|trading|withdrawal|card|order|booking|file|document|zip|pdf|meeting|room|gift|coupon|spending|wallet|encryption|security|backup|recovery) ?(password|pass ?phrase|pin|code|number|key)\\b)/i;
  const MONEY = /\\d[\\d,.]*\\s?[천만억]?\\s?원|\\d\\s?[€£¥円]|[$€£¥₩]\\s?\\d|\\b(USD|EUR|KRW|JPY|GBP)\\b/;
  const MASK = /[*•●∙]{3,}|\\bx{3,}[- ]?(x{3,}[- ]?)?\\d{2,4}|끝 ?자리|ending (in|with)/i;
  const solved = all("[name=g-recaptcha-response], [name=h-captcha-response], [name=cf-turnstile-response]").some((e) => e.value);
  const hidden = (e) => e.closest(".grecaptcha-badge, [data-size=invisible]") || /size=invisible/.test(e.src || "");
  const caps = all("img, canvas, iframe, div[class], div[id]").filter((e) => {
    if (!C.test([e.src, e.alt, e.id, cls(e), e.title].join(" ")) || !shown(e) || hidden(e)) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 40 || r.height < 20 || /invisible|badge|policy|terms/i.test(cls(e)) || /(protected by|보호)[^.]{0,40}recaptcha|recaptcha[^.]{0,40}(protect|보호)/i.test(textOf(e))) return false;
    if (e.tagName === "DIV" && !/captcha|turnstile|보안|방지/i.test(e.id + cls(e)) && e.querySelector("input:not([type=hidden])") && !e.querySelector("img, canvas, iframe")) return false; // "challenge": the step with the code
    if (e.tagName === "DIV" && (e.children.length > 50 || e.querySelector(".grecaptcha-badge") || (!textOf(e) && !e.querySelector("img, canvas, iframe, input, div")))) return false;
    return !(solved && /recaptcha|hcaptcha|turnstile/i.test([e.src, cls(e), e.id].join(" ")));
  });
  const captcha = caps.length > 0 || fields.some((e) => C.test(labelOf(e) + " " + e.name + " " + e.id));
  // A box that opens the site's own keypad as soon as it has the cursor, and takes nothing from a keyboard: it is locked
  // from that moment (TransKey on phone pages).
  H.boxes = inputs.filter(shown);
  const padded = H.boxes.some((e) => /\\bmtk\\.|transkey|key-?pad|onKeyboard/i.test((e.getAttribute("onfocus") || "") + " " + (e.getAttribute("onclick") || "")));
  const keypad = padded || inputs.some((e) => e.type === "password" && e.readOnly && onTop(e) && !touch(e)) || all("div[id], div[class], iframe, table[id]").some((e) => P.test(e.id + " " + cls(e)) && shown(e) && e.getBoundingClientRect().height > 80);
  const cookie = (e) => /(ccpa|gdpr|consent|cookie|onetrust)/i.test([e.src, e.name, e.id, e.title].join(" ")) && !/(3-?ds|acs|challenge|payment|결제|인증)/i.test([e.src, e.name, e.id, e.title].join(" "));
  // Its address without what is handed over in it (an advertisement is told the address of the login page), unless that
  // is what names the page: "?act=otpAuth", "?page=login".
  function step(e) { const r = box(e); return !cookie(e) && r.width >= 240 && r.height >= 120 && onTop(e) && (F.test([e.src.split(/[?#]/)[0], e.name, e.id, e.title].join(" ")) || /[?&](pareq|creq)=|=[\\w.-]{0,20}(log-?in|sign-?in|otp|auth|cert)[\\w.-]{0,20}(&|#|$)/i.test(e.src)); }
  const frame = frames.some(step);
  // Lists, dates, choices and files are work too, beside the text boxes.
  const rich = all("select, input[type=date], input[type=time], input[type=month], input[type=week], input[type=datetime-local], input[type=file], input[type=radio], input[type=checkbox], [contenteditable=true]").some((e) => !e.disabled && !around(e) && !tongue(e) && shown(e) && onTop(e));
  const slots = frames.filter((e) => box(e).height < 120 && box(e).width > 40 && !around(e) && /(card|cvc|cvv|expir|security.?code|iban|카드)/i.test([(e.src || "").split(/[?#]/)[0], e.name, e.id, e.title].join(" ")));
  const idOf = (e) => { let n = H.ids.get(e); if (!n) { n = H.next++; H.ids.set(e, n); } H.els.set(n, [e]); return n; };
  for (const [n, g] of H.els) if (!g[0].isConnected) H.els.delete(n);
  const out = fields.map((e) => {
    const label = labelOf(e), hint = [label, e.name, e.id, e.autocomplete].join(" ");
    // "The phone number to send the code to" is no code, and "Code" alone is one.
    const otp = e.autocomplete === "one-time-code" || (!C.test(hint) && !/(받을|보낼|to receive|to send)|(번호를|휴대폰|핸드폰|전화|이메일|메일|phone|mobile|e-?mail) ?(번호|주소|number|address)?$|^e-?mail/i.test(/\\bcode\\b.*\\b(sent|texted|e-?mailed)\\b/i.test(label) ? "" : label) && (O.test(hint) || e.name === "otc" || /^(enter )?(the |your )?(코드|code|認証コード|验证码)( ?입력)?$/i.test(label.trim())));
    // A password that is shown for a moment (the eye beside it) is one still; a code that is typed hidden is a code.
    if (e.type === "password") H.pass.add(e);
    // What a person typed into it last, for LOGIN_JS: a page may put its own text there (scrambled, or a keypad's stars).
    if (!H.typed.has(e)) { H.typed.set(e, null); e.addEventListener("input", (x) => { if (x.isTrusted) H.typed.set(e, e.value); }, true); }
    const kind = H.pass.has(e) ? (e.autocomplete === "one-time-code" || O.test(label) ? "otp" : "password") : otp ? "otp" : C.test(hint) ? "captcha" : e.type === "email" || (/(e-?mail|이메일|아이디|\\bid\\b|user|login|계정|phone|휴대폰|전화)/i.test(hint) && !/(pass(?!port)|pwd|비밀 ?번호|암호)/i.test(hint)) ? "username" : "text";
    const secret = kind === "password" || kind === "otp" || (!C.test(hint) && S.test(hint));
    return { fid: idOf(e), label, kind, secret, max: e.maxLength > 0 ? e.maxLength : 0, numeric: e.inputMode === "numeric" || e.type === "tel" || e.type === "number" || (otp && digits(e)), value: secret ? "" : String(e.value || "").slice(0, 80) };
  });
  // A code of digits only, as far as the page says so. One with letters in it needs the whole keyboard.
  function digits(e) {
    const said = [labelOf(e), e.placeholder, near(e)].join(" ");
    if (e.inputMode === "text" || /[a-z]-[a-z]/i.test(e.pattern || "") || getComputedStyle(e).textTransform === "uppercase" || e.autocapitalize === "characters" || /영문|영숫자|문자와 숫자|letters|alphanumeric/i.test(said)) return false;
    return /\\\\d|0-9/.test(e.pattern || "") || /숫자|번호|\\d ?자리|digit|number|番号|桁|数字|码/i.test(said);
  }
  // A code split into boxes of one character: one field on the phone.
  const one = (i) => fields[i] && (fields[i].maxLength === 1 || (fields[i].getBoundingClientRect().width < 72 && fields[i].type !== "password" && !labelOf(fields[i]).trim()));
  for (let i = 0; i < out.length; i++) {
    let n = 0;
    while (one(i + n)) n++;
    if (n < 4 || n > 8) { i += n; continue; }
    H.els.set(out[i].fid, fields.slice(i, i + n));
    // The words around say whether it is a code: it may be a PIN, a date of birth, the end of a card number.
    if (!/(인증|확인|받은|보낸) ?번호|코드|\\bcode\\b|\\botp\\b|passcode|認証|验证/i.test(near(fields[i])) || NOT_CODE.test(near(fields[i])) || /비밀번호|\\bpin\\b/i.test(labelOf(fields[i]))) {
      for (let j = i; j < i + n; j++) Object.assign(out[j], { secret: true, value: "" }); // whatever it is, only the person knows it
      i += n; continue;
    }
    const f = { fid: out[i].fid, label: "", kind: "otp", secret: true, max: n, split: n, numeric: digits(fields[i]) || fields[i].type === "tel" || fields[i].inputMode === "numeric", value: "" };
    return finish([...out.slice(0, i), f, ...out.slice(i + n)]);
  }
  return finish(out);
  // The login of the page, if it has one: one password that is no card's, no account's and no new one, with the box for
  // the id beside it; or the id alone, when the password is asked for on the next page. nod can keep it and use it again.
  function loginOf(out, text) {
    const pass = out.filter((f) => f.kind === "password"), one = spare || pass.length > 1 ? null : pass[0] || (out.length === 1 && out[0].kind === "username" ? out[0] : null);
    if (!one) return null;
    // The boxes of this step, not the newsletter below it.
    const of = (f) => H.els.get(f.fid)[0], e = of(one), dialog = e.closest("dialog, [role=dialog], [role=alertdialog], [aria-modal=true]"), home = e.form || dialog || e.closest("main, section, article") || document.body || document.documentElement;
    const by = (x) => Math.abs(box(x).top - box(e).top) < 320 && around(x) === around(e), rest = out.filter((f) => f !== one && f.kind !== "captcha" && (e.form ? of(f).form === e.form : by(of(f))));
    const names = (sel, top = title()) => [dialog ? "" : top, ...all(sel, dialog || document).filter((x) => shown(x) && (dialog || around(x) === around(e))).map(drawn)].join(" "), heads = names("h1, h2, [role=heading]");
    const login = /(로그인|\\blog[ -]?in\\b|\\bsign[ -]?in\\b|아이디|\\buser ?name\\b|ログイン|サインイン|登录|登入)/i, word = login.test(one.label + " " + names("h1, h2, h3, button, input[type=submit], input[type=image], [role=button]")), path = !dialog && /(^|[/_.-])(log-?in|sign-?in|log-?on)([/_.-]|$)/i.test(location.pathname), asks = word || path;
    if (!login.test(heads) && /(가입|계정 ?(을|를)? ?(만들|생성|등록)|회원 ?등록|sign ?up|register|create (an |a |your |new )*account)/i.test(heads)) return null;
    const it = { one, home, by, user: null };
    if (one.kind === "password") {
      const hint = [one.label, e.placeholder].join(" ");
      // A code that is typed hidden, or the password of something else (a payment, a card, an order, a file): given anew
      // each time, and never kept.
      if ((one.max && one.max < 8) || e.autocomplete === "one-time-code" || O.test(/비밀 ?번호|password/i.test(hint) || e.autocomplete === "current-password" ? hint : [hint, e.name, e.id].join(" ")) || OTHERS.test(hint) || (!rest.length && /(카드|계좌|결제|이체|\\d ?자리|\\bcard\\b|\\bpin\\b)/i.test(hint))) return null;
      const press = all(pressed).filter((b) => (e.form ? b.form === e.form || has(e.form, b) : close(e, b, 260)) && shown(b)).map(drawn);
      const other = (top) => /(결제|이체|송금|출금|주문|구매|조회|검색|삭제|탈퇴|해지|받기|다운|만들기|등록|저장|변경|수정|신청|예약|보내기|전송|\\b(pay|buy|order|check ?out|delete|remove|download|create|save|update|edit|send|transfer|withdraw|book|track|apply)\\b)/i.test([names("h1, h2, [role=heading]", top), ...press].join(" ")) || MONEY.test(textOf(home));
      // A new password is chosen here, unless the button says that this is the login all the same.
      if (e.autocomplete === "new-password" && !(rest.length && press.some((t) => /^(로그인|log ?in|sign ?in)/i.test(t)))) return null;
      if (rest.some((f) => !/^(username|text)$/.test(f.kind) || /(주민|생년월일|여권|(카드|계좌|주문|예약|상품권|쿠폰) ?번호|(신용|체크) ?카드|카드 ?(소유|명의|주)|예금주|card ?(num|holder)|name on (the )?card|order num|account num|\\bssn\\b)/i.test(f.label))) return null;
      // Beside the id, only what is filled in already: a company's code that has to be typed each time is not known here.
      const ids = rest.filter((f) => f.kind === "username"), user = ids.length === 1 ? ids[0] : rest.length === 1 ? rest[0] : null;
      if (rest.length) {
        if (!user || !rest.every((f) => f === user || f.value)) return null;
        // Nothing here says that it is a login: then the box beside it has to be one for an id, and no button, heading or
        // amount may say that it is for something else ("Pay", "Track my order"), whatever the address is.
        if (!word && !/(anmeld|einlogg|connexion|connecter|iniciar sesi|acceder|\\bentrar\\b|accedi|inloggen|logga in|zaloguj|войти|вход|giriş|đăng nhập)/i.test(names("h1, h2, h3, button, input[type=submit], [role=button]"))) {
          if (!path && user.kind !== "username" && !/^(username|email)$/.test(of(user).autocomplete) && !/(benutzer|utilisateur|identifiant|usuario|usuário|utente|gebruiker|användar|użytkownik|логин|пользовател|kullanıcı|(회원|고객|직원) ?번호|사번|학번|사용자|\\b(member|employee|student|customer) ?(id|no|num))/i.test(user.label)) return null;
          if (other(path ? "" : undefined)) return null;
        }
        return { ...it, user };
      }
      // A password alone may be asked for anything ("to delete your account"): only a login, or with whose it is.
      return (word || (path && !other("")) || (whose(e) && !other())) && !/(삭제|탈퇴|해지|결제|이체|송금|출금|delete|remove|close (my |your )?account|payment|transfer|withdraw)/i.test(heads) ? it : null;
    }
    // The id of a login, not a number or an address to be proven or completed.
    return asks && !/(로그아웃|\\blog ?out\\b|\\bsign ?out\\b)/i.test(text) && !MASK.test(text) && !/(challenge|recover|verif|confirm|sign-?up|join|register)/i.test(location.pathname) && !/(본인 ?(확인|인증)|(휴대폰|이메일|메일|문자) ?인증|인증 ?(번호|코드)|복구|찾기|재설정|recover|reset|forgot|verif|confirm)/i.test(heads) ? { ...it, user: one } : null;
  }
  // Something has to be chosen with it first (which kind of member): nod cannot know what.
  function unset({ home, by }) {
    return all("select, input[type=radio]", home).some((x) => by(x) && !x.disabled && !tongue(x) && shown(x) && (x.type === "radio" ? !all("input[type=radio]", home).some((y) => y.name === x.name && y.checked) : !x.value || /^[-=]{2}|골라|고르|선택|choose|select|pick/i.test(x.selectedOptions[0]?.text || "")));
  }
  // A list of languages stands on many pages and asks nothing.
  function tongue(x) { return x.tagName === "SELECT" && [...x.options].some((o) => /^(한국어|English\\b|日本語|Deutsch|Français|Español|简体中文)/i.test(o.text.trim())); }
  // The words right beside a box, in its row: those that lead up to it, and those that follow on it.
  function beside(e) {
    const r = box(e), list = [];
    let p = e.parentElement;
    for (let i = 0; i < 8 && p && p.parentElement && p.parentElement !== document.body && box(p.parentElement).height < r.height + 60; i++) p = p.parentElement;
    if (!p) return ["", ""];
    const add = (t, q) => { if (t && q.width > 0 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > Math.min(q.height, r.height) / 2) list.push({ t, l: q.left, r: q.right }); };
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n, i = 0; (n = walk.nextNode()) && i < 200; i++) {
      const x = n.parentElement;
      if (!n.data.trim() || !shown(x) || x.closest("button, a, [role=button], select, script, style")) continue;
      const g = document.createRange(); g.selectNodeContents(n); add(n.data.trim(), g.getBoundingClientRect());
    }
    for (const x of p.querySelectorAll("img[alt]")) if (shown(x)) add(x.alt.trim(), box(x));
    list.sort((a, b) => a.l - b.l);
    let after = "", before = "", at = r.right;
    for (const w of list) if (w.l > at - 4 && w.l - at < 30) { after += w.t + " "; at = w.r; }
    at = r.left;
    for (const w of list.reverse()) if (w.r < at + 4 && at - w.r < 60) { before = w.t + " " + before; at = w.l; }
    return [before.trim(), after.trim()];
  }
  // What is written around a box: the smallest block that has more to say than its label.
  function near(e) {
    let p = e.parentElement;
    for (let i = 0; i < 12 && p && p !== document.body && !(textOf(p).length > 30 && p.querySelector("h1, h2, h3, h4, p, li, [role=heading]")) && box(p).height < 600; i++) p = p.parentElement;
    return textOf(p).slice(0, 900);
  }
  // Nobody has sent a code yet: the button for it is there, and no word that it was pressed.
  function unsent(said) {
    return !/(보냈|보내 ?드|(발송|전송) ?(했|하였|되었|됐|된|완료)|남은 ?시간|유효 ?시간|\\d{1,2}:\\d{2}|\\bsent\\b|\\btexted\\b|\\be-?mailed\\b)/i.test(said) && all("button, input[type=button], input[type=submit], a, [role=button]").some((b) => { const t = textOf(b) || b.value || ""; return t.length < 26 && shown(b) && !b.disabled && /((인증|확인) ?(번호|코드)|코드|\\bcode) ?(를 )?(받기|요청|발송|전송|보내기)|(send|get|request|text|e-?mail) (me )?(a |the |my )?(verification |security |login |one-time )?code|^인증 ?요청$/i.test(t) && !/재|다시|again|resend|new|another/i.test(t); });
  }
  // Whose password: the address or number of the account the page shows above the box.
  function whose(e) {
    const who = /[\\w.*•+-]+@[\\w*•-]+(\\.[\\w*•-]+)+|\\+?[\\d *•-]*\\d{2,4}-[\\d*•-]{4,}\\d/;
    const x = all("p, div, span, strong, b, button, a, li, h1, h2, h3").filter((x) => !x.children.length && shown(x) && x.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING && around(x) === around(e)).map((x) => [textOf(x), (who.exec(textOf(x)) || [])[0]]).filter(([t, w]) => w && t.length < w.length + 8).at(-1);
    return x ? x[1].trim() : "";
  }
  // No box to type in, and yet something is wanted. 2: from the person alone (where the code shall go, a yes in the app, a
  // mail to open, a locked account). 1: on the page (a choice, a tick, a button to go on). Not the sort order of a shop,
  // nor a survey in the margin. 0: nothing.
  function asked(text, main) {
    if (slots.length) return 2;
    const short = main.length < 1500, live = (sel) => all(sel).filter((e) => shown(e) && !e.disabled && !around(e) && onTop(e));
    const tick = (e) => shown(e) || [...(e.labels || [])].some((l) => shown(l) && onTop(l));
    const press = live("button, input[type=submit], input[type=button], [role=button], a[class*=btn i]"), choice = [...all("input[type=radio]").filter((e) => tick(e) && !e.disabled && !around(e)), ...live("select")].filter((e) => !tongue(e)), ticks = all("input[type=checkbox]").filter((e) => tick(e) && !e.disabled && !around(e));
    if (press.some((e) => over.test(say(e)))) return 2;
    // The rest is done from a mail.
    if (text.length < 3000 && /(링크|메일)(를|을)? ?(보냈|보내 ?드|발송)|메일(함|을)[^.\\n]{0,12}확인|(sent|e-?mailed)[^.\\n]{0,40}\\blink\\b|check your (e-?mail|inbox)/i.test(text)) return 2;
    // ... or in the other device, in whatever words, as long as nothing says that it is through.
    if (main.length < 600 && !/(완료|성공)(되었|됐|했|하였)|(complete|successful)\\b/i.test(main) && /(휴대폰|휴대전화|기기)[^.\\n]{0,40}(확인해|눌러|인증을? ?(완료|진행))|(approve|confirm|check(?! ?out)|respond|open|tap)[^.\\n]{0,40}(phone|device|notification)/i.test(main)) return 2;
    // "An app wants to use your account": nothing happens until the person says yes.
    if (text.length < 3000 && press.some((e) => /^(허용|허락|동의(하|함|합|$)|수락|allow|authori[sz]e|grant)/i.test(say(e)) && !/cookie|쿠키|\\ball\\b|모두/i.test(say(e) + textOf(e.closest("div")).slice(0, 300)))) return 2;
    const to = /[*•●∙x]{2,}[\\d*•●∙x -]*\\d{2,}|[\\w.]*[*•●∙]{2,}[\\w.]*@/i, send = /((인증|확인) ?(번호|코드)|코드|\\bcode)( ?를)? ?(받기|요청|발송|전송|보내기)|(send|get|text|e-?mail|call)( me)?( a| the)?( verification| security)? ?code|^(text|call|e-?mail) me|(휴대폰|휴대전화|카드|아이핀|i-?pin|간편|문자|이메일|전화|앱)(으로)? ?(본인 ?)?(인증|확인)$/i;
    const verify = /(2 ?단계|2-?step|two-?(step|factor)|(본인|추가|기기) ?(확인|인증)|(확인|인증) ?(방법|수단)|verify|verification|confirm it.s you)/i;
    if (verify.test(text) && [...press, ...live("a, li, label, [role=radio], option, [role=link]"), ...choice].some((e) => { const t = say(e); return t.length < 120 && (to.test(t) || send.test(t)); })) return 2;
    // What stands there as a title: the marked ones, and on a short page any line in large letters.
    const large = text.length < 3000 ? all("p, div, span, strong, b, legend").filter((e) => !e.children.length && textOf(e).length < 90 && shown(e) && parseFloat(getComputedStyle(e).fontSize) >= 18) : [];
    const lines = [...all("h1, h2, h3, [role=heading]"), ...large].filter((e) => shown(e) && !around(e)).map(textOf).filter((t) => t && t.length < 90);
    if (lines.some((t) => T.test(t))) return 2;
    if (short && lines.some((t) => (V.test(t) && W.test(t)) || (!spare && /(까요|습니까)\\??$/.test(t)) || /(선택|골라|고르|입력|넣어|눌러|동의)[^.]{0,4}(주세요|주십시오|하세요|하십시오|시오)|^(choose|select|pick|enter)\\b/i.test(t))) return 1;
    if (ticks.some((e) => !e.checked && (e.required || /필수|동의|\\bagree|\\baccept|\\bconsent/i.test(labelOf(e))) && !/선택\\)|\\(선택|마케팅|광고|optional|newsletter/i.test(labelOf(e)))) return 1;
    if (choice.some((e) => (e.type === "radio" ? !choice.some((x) => x.name === e.name && x.checked) : !e.value || /^[-=]{2}|골라|선택|고르|choose|select|pick/i.test(e.selectedOptions[0]?.text || "")))) return 1;
    // A short page with something to choose, to tick or to type and right by it the button to go on, made already or not.
    const on = main.length < 600 ? [...press, ...live("a")].filter((e) => /^(확인|다음|계속|접속|입장|시작|선택|완료|제출|동의|ok$|go$|next|continue|submit|start|enter|proceed|done)|(들어|넘어) ?가기$|결제(하기)?$|(하기|합니다)$|\\bpay\\b/i.test(say(e)) && !/(검색|조회|로그아웃|공유|문의|신고|저장)/.test(say(e))) : [];
    return on.length && [...choice, ...ticks, ...boxes.filter((e) => !around(e))].some((e) => on.some((b) => close(e, b, 260))) ? 1 : 0;
  }
  // "My page" stands there for everyone on some sites: beside "Log in" it says nothing.
  function inside() {
    const name = (e) => (e.textContent || e.value || e.getAttribute("aria-label") || e.alt || "").trim();
    const list = all("a, button, [role=button], [role=menuitem], [role=link], input[type=button], input[type=submit], img[alt], span, div, li, p, b, strong").filter((e) => (!/^(SPAN|DIV|LI|P|B|STRONG)$/.test(e.tagName) || !e.children.length || e.hasAttribute("role")) && (I.test(name(e)) || /^(로그인|log ?in|sign ?in)$/i.test(name(e))) && shown(e)).map((e) => name(e).replace(/[\\[\\]()|·]/g, ""));
    return list.some((t) => /아웃|out/i.test(t)) || !list.some((t) => /로그인|in$/i.test(t)) ? list.filter((t) => I.test(t)) : [];
  }
  function finish(out) {
    const whole = document.body ? document.body.innerText : "", text = whole.slice(0, 6000), few = !out.length || spare;
    // Without the frame of the page: a bank's footer names its security program on every page.
    const main = few ? all("header, footer, nav, aside, #header, #footer, #gnb").filter((e) => !e.querySelector("dialog, [role=dialog], [aria-modal=true], main, input[type=password]")).reduce((t, e) => { const x = e.innerText || ""; return x.trim() ? t.replace(x, "\\n") : t; }, whole).slice(0, 6000) : "";
    // "Sign in faster with a passkey" beside a search box, or with "Not now", is an offer.
    const offer = spare || all("a, button, [role=button]").some((e) => /^(나중에|다음에|건너뛰|지금은 ?안|not now|skip|maybe later|later$|no,? thanks)/i.test(textOf(e)) && shown(e));
    const approving = few && text.length < 3000 && A.test(main) && /(승인|인증|본인|로그인|approv|verif|confirm|authenticat|sign.?in|log.?in|number)/i.test(main);
    const blocked = !out.length && Object.keys(B).find((k) => new RegExp(B[k], "i").test(main) && !(k === "passkey" && offer) && !(approving && /passkey|program/.test(k))) || "";
    // Other ways in that this very page offers: named to the person and to the agent before anything else.
    const others = blocked ? [...new Set(all("a, button, [role=button], [role=tab], [role=link], input[type=submit], input[type=button]").filter((e) => shown(e) && !e.disabled).map((e) => (textOf(e) || e.value || e.getAttribute("aria-label") || "").slice(0, 40)).filter((t) => t && /(다른 (방법|로그인)|비밀번호(로|를)|아이디 ?로그인|QR|큐알|문자|SMS|앱(으로|에서)|간편|카카오|네이버|토스|PASS|휴대폰|try another|another way|use (your )?password|text (me|message)|phone|email)/i.test(t) && !/(설치|install|찾기|forgot)/i.test(t)))].slice(0, 5) : [];
    const end = approving && all("button, input[type=submit], input[type=button], [role=button], a").filter((e) => shown(e) && !e.disabled).map((e) => textOf(e) || e.value || "").find((t) => over.test(t));
    const approve = blocked ? false : approving && (end || true), asks = few && !blocked ? asked(text, main) : 0;
    const hard = captcha || keypad || frame;
    const login = loginOf(out, text), step = hard || out.length || rich || approve || blocked || asks ? "screen" : "none";
    H.codes = new Map(out.filter((f) => f.kind === "otp").flatMap((f) => H.els.get(f.fid).map((e) => [e, f.numeric]))); // for PLACES_JS
    // The elements the work is about, for AIM_JS.
    H.hard = hardOnes();
    H.pad = padded ? H.hard.filter((e) => P.test(e.id + " " + cls(e)) && box(e).width > 160) : [];
    const mine = out.flatMap((f) => H.els.get(f.fid)).filter((e) => !spare || (!around(e) && (e.tagName === "TEXTAREA" || mates(e)))), nearby = (e) => mine.some((b) => Math.abs(box(b).top - box(e).top) < 420);
    H.work = [...H.hard, ...slots, ...mine, ...(rich ? all("select, input[type=date], input[type=time], input[type=month], input[type=week], input[type=datetime-local], input[type=radio], input[type=checkbox], input[type=file], [contenteditable=true]").filter((e) => !e.disabled && !tongue(e) && shown(e) && onTop(e) && (mine.length ? nearby(e) : box(e).top >= 0 && box(e).bottom <= innerHeight)) : [])];
    if (!H.work.every(around)) H.work = H.work.filter((e) => !around(e));
    if (approve && !H.hard.length) H.work = all("h1, h2, h3, p, div, span, strong, b, label, li").filter((e) => shown(e) && seen(e) && !e.children.length && (/^\\d{2,3}$/.test(textOf(e)) || (textOf(e).length < 200 && A.test(textOf(e)))));
    const spinner = all('[aria-busy=true], progress:not([value]), [class*=spinner i], [class*=loading i], [class*=loader i]').some((e) => shown(e) && onTop(e));
    // What the site says went wrong ("wrong password"), for the phone to say it too.
    const bad = all('[role=alert], [aria-live=assertive], [class*=error i], [class*=invalid i], [class*=warning i], [class*=danger i], [id*=error i], [id^=err i]')
      // Not what only a screen reader gets: Google repeats each page's heading there in transparent letters (2026-12-22).
      // Nor the page's own title and the sentence under it, which Microsoft marks to be read out (2026-12-24).
      .filter((e) => shown(e) && !e.closest("button, a, [role=button]") && !e.querySelector(e.getAttribute("role") === "alert" || !e.hasAttribute("aria-live") ? "input, h1, [role=heading][aria-level='1']" : "input, h1, h2, [role=heading]") && !/^rgba\\(.*, 0\\)$/.test(getComputedStyle(e).color))
      // Of a box marked as wrong, what it says is wrong with it.
      .concat(all("[aria-invalid=true]").flatMap((e) => (e.getAttribute("aria-errormessage") || e.getAttribute("aria-describedby") || "").split(/\\s+/).map((id) => id && document.getElementById(id)).filter((x) => x && shown(x))),
        all("[class*=error i], [class*=invalid i]").filter((e) => shown(e) && e.querySelectorAll("input").length === 1).flatMap((e) => [...e.querySelectorAll("p, span, small, div")].filter((x) => !x.children.length && !x.closest("button, a, label") && textOf(x).length > 7 && shown(x) && e.querySelector("input").compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING)));
    // Many sites only write it in red ("soft": told when it was not there before).
    const near1 = out.length && !spare ? box(H.els.get(out[0].fid)[0]).top : null;
    const red = near1 === null ? [] : all("p, span, div, small, strong, b, em, li, label, font, td").filter((e) => !e.children.length && e.textContent.trim().length > 7 && Math.abs(box(e).top - near1) < 500 && !e.closest("button, a") && shown(e) && ((c) => c && c[0] > 150 && c[1] < 100 && c[2] < 110)((getComputedStyle(e).color.match(/\\d+/g) || []).map(Number)));
    const heads = all("h1, h2").map(textOf), alerts = [];
    let working = false;
    for (const e of [...bad, ...red]) {
      let t = textOf(e);
      if (t.length > 500 || t.replace(/[^a-z가-힣ぁ-んァ-ン一-龥]/gi, "").length < 4 || t === title().trim() || heads.includes(t)) continue;
      // "Signing you in, just a moment" is no complaint: the site is at work.
      if (t.length < 60 && /(기다려|(확인|처리|로그인|전송|이동|진행)(하고 있|하는 중| ?중)|signing (you )?in|please wait|loading|checking|verifying|processing)/i.test(t)) { working = true; continue; }
      if (t.length > 160) t = (/^.{40,150}[.!?。](?= )/.exec(t) || [t.slice(0, 150) + "…"])[0];
      if (!alerts.some((a) => a.t === t) && alerts.length < 8) alerts.push({ t, seen: seen(e), soft: red.includes(e) && !bad.includes(e) });
    }
    return { url: location.href, host: location.host, secure: location.protocol === "https:", ready: document.readyState === "complete", title: title().slice(0, 80), step, hard, fields: out, login: login && { user: login.user?.fid || 0, pass: login.one.kind === "password" ? login.one.fid : 0, choose: H.choose ||= unset(login) }, alerts, approve, asks, rich, blocked, others,
      auto: caps.length > 0 && caps.every((e) => /turnstile/i.test([e.src, cls(e), e.id].join(" "))),
      since: performance.timeOrigin, pending: covered || spinner || working || (few && (text.trim().length < 2 || (text.length < 400 && new RegExp(${JSON.stringify(BUSY_SRC)}, "i").test(text)))),
      padded, pad: H.pad.length > 0, few, words: [...new Set([...[...(text + " " + title()).matchAll(new RegExp(${JSON.stringify(PROOF_SRC)}, "gi"))].map((m) => m[0]), ...inside()].map((t) => t.replace(/\\s+/g, "").toLowerCase()))], size: text.length };
  }
})()`;

// Focus field fid and select what it holds, so the text typed next replaces it. Returns its centre for a
// click, or why not: the tab shows another site, the field is gone, or it is no longer the kind the phone was shown.
export const FOCUS_JS = (fid, host, kind) => `(() => {${BASE}
  if (location.host !== ${JSON.stringify(String(host))}) return { no: "moved" };
  const e = (H.els.get(${+fid}) || [])[0];
  if (!e || !e.isConnected || e.disabled || e.readOnly || !shown(e)) return { no: "gone" };
  if ((e.type === "password") !== ${kind === "password"}) return { no: "changed" };
  e.scrollIntoView({ block: "center", behavior: "instant" });
  if (!onTop(e)) return { no: "covered" };
  e.focus();
  try { e.select(); } catch {}
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`;

// What stands in the site's own boxes of a login (LOGIN of STATE_JS), typed there by the person. The password itself only
// with "keep": the person has ticked "sign in automatically next time".
export const LOGIN_JS = (login) => `(() => {
  const H = window.__h, el = (n) => { const e = (H?.els.get(n) || [])[0]; return e && e.isConnected ? e : null; }, p = el(${+login.pass});
  const as = p && ([...H.typed.values()].includes(p.value) || p.matches(":autofill") ? p.value : H.typed.get(p)) || "";
  return { user: el(${+login.user})?.value || "", pass: /^[*•●∙]*$/.test(as) ? "" : as, asked: !!p && p.getBoundingClientRect().width > 2 };
})()`;

// Where the work is, for the phone to enlarge: the block around the boxes, cut to what is written and drawn in it, and
// in it the first box still to fill with the words before it. A box below the fold is brought into view first.
export const AIM_JS = (stay, still) => `(() => {${BASE}
  const up = (e) => e.assignedSlot || e.parentElement || e.getRootNode().host || null;
  const inside = (a, e) => { for (; e; e = up(e)) if (e === a) return true; return false; };
  const join = (list) => ({ left: Math.min(...list.map((q) => q.left)), top: Math.min(...list.map((q) => q.top)), right: Math.max(...list.map((q) => q.right)), bottom: Math.max(...list.map((q) => q.bottom)) });
  const work = (H.work || []).filter((e) => e.isConnected && shown(e)).sort((a, b) => { const p = box(a), q = box(b); return Math.abs(p.top - q.top) > 8 ? p.top - q.top : p.left - q.left; });
  // No box we know of (a number to compare, a keypad made of pictures): what stands in the middle.
  // On a page the person has already moved or touched ("stay"), what is in sight comes first.
  const empty = (e) => e.tagName === "IFRAME" || (e.matches("input:not([type=radio], [type=checkbox]), textarea, select") && !e.value);
  const sight = ${!!stay} ? work.filter((e) => box(e).bottom > 0 && box(e).top < innerHeight) : [], pool = sight.length ? sight : work;
  const first = pool.find((e) => e === document.activeElement) || pool.find((e) => empty(e) && !/선택|optional|메모|요청 ?사항|쿠폰|추천인|상세 ?주소|coupon|promo|apartment|suite|\\bapt\\b/i.test([e.placeholder, e.getAttribute("aria-label"), e.labels && e.labels[0] && textOf(e.labels[0]), e.name].join(" "))) || pool.find(empty) || pool[0] || document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  if (!first) return null;
  if (work.length && (box(first).top < 0 || box(first).bottom > innerHeight || box(first).left < 0 || box(first).right > innerWidth)) {
    if (${!!still}) return null; // the person has scrolled away from it: the same step again, after the phone was cut off
    first.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  }
  // The site's own keypad has opened: all of it, down to its delete key and "done", with the box it fills.
  const pad = (H.pad || []).filter((e) => e.isConnected && shown(e));
  if (pad.length) {
    const q = join(pad.map(box)), over = (H.boxes || []).map(box).filter((b) => b.width > 1 && b.bottom <= q.top + 8 && q.top - b.bottom < 90), a = join([q, ...over]);
    return { x: a.left, y: a.top, w: a.right - a.left, h: a.bottom - a.top, all: true, vw: innerWidth, vh: innerHeight };
  }
  const fits = (q) => q.width <= Math.min(680, innerWidth * .75) && q.height <= innerHeight * 1.1;
  const hard = (H.hard || []).filter((e) => e.isConnected);
  if (hard.some((e) => !fits(box(e)))) { const q = join(hard.map(box)); return { x: q.left, y: q.top, w: q.right - q.left, h: q.bottom - q.top, all: true, frame: hard.length === 1 && hard[0].tagName === "IFRAME" && !C.test([hard[0].src, hard[0].name, hard[0].id, hard[0].title].join(" ")), vw: innerWidth, vh: innerHeight }; } // a puzzle, a payment window: seen whole
  let a = first, block = null;
  while (a && !work.every((e) => inside(a, e))) a = up(a);
  for (; a && a !== document.body && a !== document.documentElement && fits(box(a)); a = up(a)) if (box(a).width > 1) block = a;
  if (work.length && block && box(block).height < 160) block = null; // a row of something wider, not a card
  const words = [];
  const read = (root) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = root; n && words.length < 4000; n = walk.nextNode()) {
      if (n.nodeType !== 3) { if (n.shadowRoot) read(n.shadowRoot); continue; }
      const p = n.parentElement || n.getRootNode().host;
      if (!n.data.trim() || !p || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TEXTAREA)$/.test(p.tagName) || !shown(p)) continue;
      const g = document.createRange(); g.selectNodeContents(n); const q = g.getBoundingClientRect();
      if (q.width > 1 && q.height > 1 && q.right > 0 && q.left < innerWidth) words.push({ left: q.left, top: q.top, right: q.right, bottom: q.bottom, size: parseFloat(getComputedStyle(p).fontSize), n: n.data.trim().length, p });
    }
  };
  const middle = !work.length && !(block && textOf(block).length > textOf(document.body).length / 2);
  if (document.body) read(middle ? document.body : block || document.body);
  if (middle) {
    // All that is written in front, without the page's frame and what is covered: a notice, a window over a page. Of a
    // page that fills the window: nothing, it is seen whole.
    const live = [...words.filter((w) => !around(w.p) && onTop(w.p)), ...all("button, a[class*=btn i], img, canvas").filter((e) => shown(e) && !around(e) && onTop(e)).map(box)].filter((q) => q.bottom > 0 && q.top < innerHeight && q.right > 0 && q.left < innerWidth && q.right - q.left < innerWidth * .75);
    if (!live.length) return null;
    const q = join(live);
    return q.right - q.left > innerWidth * .72 ? null : { x: q.left, y: q.top, w: q.right - q.left, h: q.bottom - q.top, all: true, vw: innerWidth, vh: innerHeight };
  }
  // The words before a box in its row say what goes into it; those after it belong to it too ("4 digits"), and so does
  // the button beside it ("send the code").
  const buttons = work.length ? all("button, input[type=submit], input[type=button], input[type=image], [role=button], a[class*=btn i], a[class*=button i]").filter((e) => shown(e) && onTop(e)) : [];
  const row = (e, after = 0) => {
    const q = box(e), beside = after ? buttons.map(box).filter((b) => b.top < q.bottom && b.bottom > q.top && b.left >= q.right - 4 && b.left - q.right < 24 && b.width < 200) : [];
    return join([q, ...beside, ...words.filter((w) => w.bottom > q.top && w.top < q.bottom && ((w.right <= q.left + 4 && q.left - w.left < 340) || (w.left >= q.right - 4 && w.right - q.right < after)))]);
  };
  const near = work.filter((e) => Math.abs(box(e).top - box(first).top) < 420), rows = work.length ? join(near.map((e) => row(e, 160))) : box(first);
  // The button below that sends it off, if it fits the phone's width too in a size that can still be read.
  const below = buttons.map((e) => ({ q: box(e), t: textOf(e) || e.value || "" })).map((b) => ({ ...b, yes: /^(로그인|확인|다음|계속|제출|인증|결제|이체|보내기|완료|log ?in|sign ?in|continue|next|submit|verify|confirm|ok$|pay|send)/i.test(b.t), no: /닫기|취소|이전|뒤로|cancel|close|back/i.test(b.t) })).filter(({ q }) => q.width > 30 && q.top > rows.top && q.top < rows.bottom + 260 && q.left < rows.right + 260 && q.right > rows.left - 260 && !near.some((e) => row(e, 160).right >= q.right && box(e).bottom > q.top)).sort((p, q) => q.yes - p.yes || p.no - q.no || q.q.width * q.q.height - p.q.width * p.q.height);
  const wide = (q) => q.right - q.left, side = below.length ? join(below.filter((b) => b === below[0] || (!b.no && Math.abs(b.q.top - below[0].q.top) < 10)).map(({ q }) => q)) : null;
  const must = !side ? rows : [join([rows, side]), join([rows, below[0].q])].find((q) => wide(q) <= 660) || rows;
  let area;
  if (block) { const b = box(block); area = join([...work.map(box), ...words.filter((w) => w.top < b.bottom), ...all("button, input, img, canvas, iframe", block).filter(shown).map(box)]); area = { left: Math.max(area.left, b.left), top: Math.max(area.top, b.top), right: Math.min(area.right, b.right), bottom: Math.min(area.bottom, b.bottom) }; }
  else {
    area = join([must, ...words.filter((w) => w.top > rows.top - 170 && w.bottom < rows.bottom && w.left > rows.left - 60 && w.left < rows.right)]);
    area.bottom = Math.max(area.bottom, rows.bottom + 80);
  }
  const f = work.length ? row(first) : area, sizes = words.filter((w) => w.top > area.top - 1 && w.bottom < area.bottom + 1 && w.left > area.left - 1).sort((p, q) => p.size - q.size), sum = sizes.reduce((t, w) => t + w.n, 0);
  let left = sum * .3, font = 14;
  for (const w of sizes) { font = w.size; if ((left -= w.n) <= 0) break; }
  return { x: area.left, y: area.top, w: area.right - area.left, h: area.bottom - area.top, fx: f.left, fy: f.top, fw: f.right - f.left, fh: f.bottom - f.top, nx: must.left, need: must.right - must.left, tall: Math.max(must.bottom, rows.bottom) - area.top, font, wide: !block, vw: innerWidth, vh: innerHeight };
})()`;

// Empty the boxes that hold a password, a code or a card number, before the agent gets the tab back.
export const CLEAR_JS = `(() => {${BASE}
  const S = new RegExp(${JSON.stringify(SENSITIVE_SRC)}, "i");
  for (const e of all("input")) {
    if (skip.test(e.type) || !e.value || !(e.type === "password" || e.autocomplete === "one-time-code" || S.test([e.name, e.id, e.autocomplete, e.placeholder, e.labels && e.labels[0] && textOf(e.labels[0])].join(" ")))) continue;
    e.value = "";
    e.dispatchEvent(new Event("input", { bubbles: true }));
  }
  return true;
})()`;

// The button that sends what was filled in, or null (then Enter is pressed). A button is taken for what it says; one
// that says nothing we know only when it is the only one that submits the field's form.
export const SUBMIT_JS = (fid, kind) => `(() => {${BASE}
  const e = (H.els.get(${+fid}) || [])[0];
  if (!e || !e.isConnected) return null;
  const yes = /^(로그인( ?하기)?|확인|다음|계속( ?하기)?|제출|인증( ?하기| ?확인)?|((인증|확인) ?)?(번호|코드) ?(확인|인증|입력|등록)( ?하기)?|등록( ?하기)?|결제( ?하기)?|보내기|완료|log ?in|sign ?in|continue|next|submit|((verify|check|confirm|submit|enter)( the| my)? code)|verify|confirm|ok|pay${kind === "username" ? "|((인증|확인) ?)?(번호|코드) ?(받기|요청|발송|전송|보내기)|(send|get|request|e-?mail|text)( me)?( a| the| my)?( verification| login| sign-?in)? (code|link)" : ""})$/i;
  const no = /(보기|숨기|표시|닫기|취소|찾기|가입|재발송|재전송|다시|지우|검색|show|hide|close|cancel|forgot|sign ?up|register|resend|clear|search|with |으로 로그인|로 로그인|로 시작)/i;
  const say = (b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim();
  const ok = (b) => shown(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true";
  const pick = (root) => all("button, input[type=submit], input[type=button], input[type=image], [role=button], a", root).filter(ok);
  const after = (b) => e.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  // The one right beside the box first: "Check the code", before the "Next" of the whole form.
  const r1 = e.getBoundingClientRect(), side = (x) => { const q = x.getBoundingClientRect(); return q.left >= r1.right - 4 && q.left - r1.right < 140 && q.top < r1.bottom && q.bottom > r1.top; };
  let b = null;
  for (let r = e.parentElement, i = 0; !b && r && i < 5; r = r.parentElement, i++) b = pick(r).find((x) => yes.test(say(x)) && side(x)) || null;
  if (!b && e.form) {
    const own = pick(e.form), send = own.filter((x) => x.type === "submit" && x.form === e.form && !no.test(say(x)));
    b = send.find((x) => yes.test(say(x))) || own.find((x) => yes.test(say(x))) || (send.length === 1 ? send[0] : null);
  }
  for (let r = e.parentElement; !b && r; r = r.parentElement) { const w = pick(r).filter((x) => yes.test(say(x))); b = w.find(after) || w[0] || null; }
  if (!b) return null;
  const r0 = b.getBoundingClientRect();
  if (r0.top < 0 || r0.bottom > innerHeight) b.scrollIntoView({ block: "center", behavior: "instant" });
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`;

// Where the keyboard is needed, as parts of the visible page: the phone may open its keyboard only during the tap
// itself, so it has to know beforehand. Other frames cannot be looked into from here: "maybe".
export const PLACES_JS = `(() => {${BASE}
  const out = [], O = new RegExp(${JSON.stringify(OTP_SRC)}, "i");
  for (const e of all("input, textarea, [contenteditable=true], iframe")) {
    const f = e.tagName === "IFRAME";
    if (!shown(e) || (!f && (skip.test(e.type) || e.disabled || e.readOnly)) || (f && C.test([e.src, e.id, e.title].join(" ")))) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    out.push([r.left / innerWidth, r.top / innerHeight, r.right / innerWidth, r.bottom / innerHeight].map((v) => +v.toFixed(3)).concat(f ? 1 : 0, e.inputMode === "numeric" || e.type === "tel" || e.type === "number" || H.codes?.get(e) ? 1 : 0, !f && e.type !== "password" && (H.codes?.has(e) || e.autocomplete === "one-time-code" || O.test([e.name, e.id, e.placeholder, e.getAttribute("aria-label")].join(" "))) ? 1 : 0));
    if (out.length >= 60) break;
  }
  return out;
})()`;

// What is under a point (in this frame): a frame to look into, a list / date / file box that needs the phone's own
// picker, something that is dragged, or anything else. The element is kept for PICK_JS.
export const HIT_JS = (x, y, keep = true) => `(() => {
  ${ASIDE}
  let e = document.elementFromPoint(${+x}, ${+y});
  while (e && e.shadowRoot) { const d = e.shadowRoot.elementFromPoint(${+x}, ${+y}); if (!d || d === e) break; e = d; }
  if (!e) return { kind: "none" };
  if (e.tagName === "LABEL" && e.control && /^(SELECT)$/.test(e.control.tagName)) e = e.control;
  if (e.tagName === "OPTION") e = e.closest("select") || e;
  if (${keep}) window.__pick = e;
  const label = ((e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute("aria-label") || e.name || "").replace(/\\s+/g, " ").trim().slice(0, 60);
  if (e.tagName === "IFRAME") { window.__frame = e; const r = e.getBoundingClientRect(); return { kind: "frame", x: r.left + e.clientLeft, y: r.top + e.clientTop }; }
  if (e.tagName === "SELECT" && !e.disabled) return { kind: "select", label, multiple: e.multiple, options: [...e.options].slice(0, 500).map((o, i) => ({ i, text: o.text.trim().slice(0, 100), on: o.selected, off: o.disabled })) };
  if (e.tagName === "INPUT" && /^(date|time|month|week|datetime-local)$/.test(e.type) && !e.disabled && !e.readOnly) return { kind: "date", label, type: e.type, value: e.value, min: e.min, max: e.max };
  // Anywhere inside a puzzle a moving finger means dragging, never scrolling.
  const C = new RegExp(${JSON.stringify(CAPTCHA_SRC)}, "i");
  if (C.test(location.href)) return { kind: "drag" };
  for (let p = e, n = 0; p && p !== document.body && n < 8; p = p.parentElement, n++) if (C.test(p.id + " " + (typeof p.className === "string" ? p.className : ""))) return { kind: "drag" };
  for (let p = e, n = 0; p && n < 4; p = p.parentElement, n++) {
    const c = getComputedStyle(p), name = p.id + " " + (typeof p.className === "string" ? p.className : "");
    if (p.draggable && p.tagName !== "IMG" && p.tagName !== "A" || p.type === "range" || p.getAttribute("role") === "slider" || /grab|move|resize/.test(c.cursor) || c.touchAction === "none" || p.tagName === "CANVAS" || /slider|drag|handle|puzzle/i.test(name)) return { kind: "drag" };
  }
  const typed = (i) => i.tagName === "TEXTAREA" || i.tagName === "INPUT" && !/^(button|submit|checkbox|radio|range|file|color|image|reset|hidden)$/.test(i.type);
  if (typed(e)) return { kind: "other", text: !e.readOnly };
  // What is pressed, in its own words; and whether it may send the boxes off: not a tick, nor the eye in a password box.
  const b = e.closest("a, button, input, select, label, summary, [role=button], [role=link], [role=tab], [role=checkbox], [onclick]"), of = b || e;
  const word = String(of.innerText || of.value || of.getAttribute("aria-label") || of.title || [of, ...of.querySelectorAll("img[alt]")].map((i) => i.alt || "").join(" ")).replace(/\\s+/g, " ").trim().slice(0, 60);
  const sends = !(b && b.matches("label, select, summary, [role=checkbox], input[type=checkbox], input[type=radio]")) && !e.getRootNode().elementsFromPoint(${+x}, ${+y}).some(typed) && (!!b || getComputedStyle(e).cursor === "pointer" || /^(로그인|확인|다음|계속|log ?in|sign ?in|next|continue|submit)/i.test(word));
  return { kind: "other", text: false, word, sends, own: !!(b && b.form && /^(submit|image)$/.test(b.type)) };
})()`;

// Set what the phone's picker chose on the element HIT_JS kept.
export const PICK_JS = (v) => `(() => {
  const e = window.__pick, v = ${JSON.stringify(v)};
  if (!e || !e.isConnected) return false;
  e.focus();
  if (e.tagName === "SELECT") { const on = [].concat(v).map(Number); [...e.options].forEach((o, i) => { if (e.multiple) o.selected = on.includes(i); }); if (!e.multiple) e.selectedIndex = on[0]; }
  else e.value = String(v);
  e.dispatchEvent(new Event("input", { bubbles: true }));
  e.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
})()`;

// Which element has focus now: a field (and if its value must be hidden) or something else.
export const FOCUSED_JS = `(() => {
  ${ASIDE}
  const S = new RegExp(${JSON.stringify(SENSITIVE_SRC)}, "i"), C = new RegExp(${JSON.stringify(CAPTCHA_SRC)}, "i");
  let e = document.activeElement;
  while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  const field = !!e && ((/^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(button|submit|checkbox|radio|range|file|color|image|reset|hidden)$/.test(e.type)) || e.isContentEditable);
  if (!field || e.readOnly) return { field: false };
  // As phones do: a box just tapped has the cursor at its end, and what is in a box of one or two characters is replaced.
  // Tapped again, on what is in it: the cursor goes behind that word, never in front of it, where Backspace finds nothing.
  if (e.value) try {
    const v = e.value, at = window.__on === e ? e.selectionStart : v.length, small = e.maxLength > 0 && e.maxLength < 3;
    if (window.__on !== e && small) e.select();
    else if (window.__on !== e || at === null || (!small && at === e.selectionEnd)) { const to = at === null || e.type === "password" ? v.length : at + /^\\S*/.exec(v.slice(at))[0].length; e.setSelectionRange(to, to); }
  } catch { e.select(); getSelection().modify("move", "forward", "lineboundary"); } // e-mail and number boxes know no selection
  if (window.__on !== e) e.addEventListener("blur", () => { window.__on = null; }, { once: true });
  window.__on = e;
  // The phone's keyboard covers the lower part: keep the field in the part that stays visible.
  const r = e.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: "center", behavior: "instant" });
  const hint = [e.getAttribute("aria-label"), e.placeholder, e.name, e.id, e.autocomplete].join(" ");
  return { field: true, secret: e.type === "password" || (!C.test(hint) && S.test(hint)), numeric: e.inputMode === "numeric" || e.type === "tel" || e.type === "number" || !!window.__h?.codes?.get(e), cell: e.maxLength === 1 };
})()`;

// Right after a key that is no character. A password manager with its list open keeps such keys to itself, although its
// list cannot be seen here (iCloud Passwords: Backspace, the arrows, Enter): neither the page nor the box hears of them.
// Then the same is done without the key. A page that did hear the key has the say: it may have its reasons.
export const KEY_JS = (k, before) => `(() => {
  const w = window.__keys ||= {}, k = ${JSON.stringify(k)};
  if (!w.on) {
    w.on = true;
    window.addEventListener("keydown", (x) => { w.key = x.key; }, true);
    window.addEventListener("input", (x) => { if (/^delete/.test(x.inputType || "")) w.did = true; }, true);
    for (const n of ["submit", "click"]) window.addEventListener(n, () => { w.did = true; }, true);
  }
  let e = document.activeElement;
  while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  const box = !!e && (/^(INPUT|TEXTAREA)$/.test(e.tagName) || e.isContentEditable), at = box && "value" in e ? e.selectionStart + "," + e.selectionEnd + "," + e.value.length : "", blind = box && "value" in e && e.selectionStart === null;
  if (${!!before}) { w.key = null; w.did = false; w.at = at; w.box = e; return box; }
  const go = { ArrowLeft: ["backward", "character"], ArrowRight: ["forward", "character"], ArrowUp: ["backward", "line"], ArrowDown: ["forward", "line"], Home: ["backward", "lineboundary"], End: ["forward", "lineboundary"] }[k];
  // blind: an e-mail or number box does not tell where its cursor is.
  if (!box || w.box !== e || w.key === k || w.did || w.at !== at || (blind && /^Arrow/.test(k) && !w.kept)) return false;
  if (go) getSelection().modify("move", ...go);
  else if (k === "All") e.select ? e.select() : document.execCommand("selectAll");
  else if (k === "Backspace") w.kept = document.execCommand("delete");
  else if (k === "Delete") document.execCommand("forwardDelete");
  else if (k === "Enter") {
    if (e.tagName !== "INPUT") document.execCommand("insertLineBreak");
    else {
      const press = (n) => e.dispatchEvent(new KeyboardEvent(n, { key: k, code: k, keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      const f = e.form, b = f && [...f.elements].find((x) => /^(submit|image)$/.test(x.type) && !x.disabled);
      if (press("keydown") && press("keypress") && f) b ? b.click() : f.requestSubmit();
      press("keyup");
    }
  }
  return true;
})()`;

// Before a character goes in: a box of one or two characters that is full already, and any full box that a whole code
// goes into, are typed over, as after a wrong code.
export const ROOM_JS = (whole) => `(() => {
  let e = document.activeElement;
  while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  if (e && e.tagName === "INPUT" && e.maxLength > 0 && e.value.length >= e.maxLength && (e.maxLength < 3 ? window.__in !== e : ${!!whole})) try { e.select(); } catch {}
  window.__in = e;
})()`;
