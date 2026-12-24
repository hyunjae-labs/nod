// Code that runs inside the page being taken over (through CDP Runtime.evaluate). It finds the fields a person
// would fill and says what kind of step this is. A sensitive value never leaves the page through these functions.

export const SENSITIVE_SRC = "(pass|pwd|\\bpin\\b|otp|one.?time|verif|인증|비밀|암호|card|카드|cvc|cvv|security.?code|ssn|주민|여권|passport|계좌|account.?n)";
export const CAPTCHA_SRC = "(captcha|recaptcha|hcaptcha|turnstile|challenge|보안\\s*문자|자동\\s*입력\\s*방지)";
// Security keypads (numbers in shuffled places, drawn as pictures): only a person looking at the screen can use them.
export const KEYPAD_SRC = "(transkey|keypad|key-pad|nppfs|virtual.?key|vkey|가상\\s*키|보안\\s*키패드)";
// A frame that holds the step itself: card payment, 3-D Secure, an embedded login.
export const FRAME_SRC = "(pay|card|3ds|secure|checkout|login|signin|auth|cert|verify|결제|인증|로그인)";
// "Approve it in the app on your phone": nothing to fill, but not finished either.
export const APPROVE_SRC = "(앱|휴대폰|휴대전화|기기|알림|카카오톡|패스)[^.\\n]{0,40}(승인|확인해|인증을? ?(완료|진행)|눌러|수락)|(승인|인증)[^.\\n]{0,12}(기다리|대기)|(approve|confirm|check)[^.\\n]{0,40}(phone|device|app)|waiting for (your )?(approval|confirmation)";
// Steps a phone cannot do; the phone says why and what to do instead.
export const BLOCKED = {
  browser: "(이 브라우저 또는 앱은 안전하지 않을 수|browser or app may not be secure|자동화된 (브라우저|소프트웨어))",
  program: "(보안\\s*(프로그램|모듈)[^.\\n]{0,30}(설치|실행)|공동\\s*인증서[^.\\n]{0,20}(선택|필요|로그인)|veraport|touchen|nprotect|anysign)",
  passkey: "(패스키|passkey|touch id|face id|windows hello|지문|보안 키|security key)[^.\\n]{0,40}(사용|확인|인증|스캔|로그인|use|verify|confirm|sign in|insert)",
  camera: "(카메라[^.\\n]{0,20}(허용|권한|접근|필요)|(allow|enable|need)[^.\\n]{0,20}camera|camera (access|permission))",
};
export const OTP_SRC = "(인증\\s*번호|인증\\s*코드|otp|verification|one.?time|보안\\s*코드|확인\\s*코드|sms)";

// Words that say a login or payment went through. Without such evidence the person is asked, never "done" by guess.
// Words the page showed before the person did anything are no evidence ("Welcome to ..." on a front page).
export const PROOF_SRC = "(로그아웃|환영합니다|마이\\s*페이지|내 정보|내 계정|반갑습니다|로그인(이|에)?\\s*(완료|성공|되었)|결제(가|를)?\\s*(완료|성공|되었)|log ?out|sign ?out|my account|welcome|signed in|payment (complete|successful))";
export const BUSY_SRC = "(처리\\s*중|로딩|불러오는 중|잠시만|기다려|이동\\s*중|확인하고 있|loading|please wait|processing|redirecting)";

// Every field gets a number of its own for as long as its element lives, kept in our isolated world. So a number the
// phone was given can never come to mean another field, however the page is redrawn.
const BASE = `
  const H = window.__h ||= { ids: new WeakMap(), els: new Map(), next: 1 };
  const all = (sel, root = document) => { const out = [...root.querySelectorAll(sel)]; for (const e of root.querySelectorAll("*")) if (e.shadowRoot) out.push(...all(sel, e.shadowRoot)); return out; };
  const shown = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(e); return s.visibility !== "hidden" && s.display !== "none" && +s.opacity !== 0; };
  const onTop = (e) => { const r = e.getBoundingClientRect(); const x = r.left + Math.min(r.width / 2, 20), y = r.top + r.height / 2; if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return true; const t = e.getRootNode().elementFromPoint(x, y); return !t || t === e || e.contains(t) || t.contains(e) || (e.labels && [...e.labels].some((l) => l.contains(t))); };
  const textOf = (e) => (e && (e.innerText || e.textContent) || "").replace(/\\s+/g, " ").trim();
  const C = new RegExp(${JSON.stringify(CAPTCHA_SRC)}, "i");
  const skip = /^(hidden|submit|button|reset|image|checkbox|radio|file|range|color|date|time|month|week|datetime-local)$/;
`;

export const STATE_JS = `(() => {${BASE}
  const S = new RegExp(${JSON.stringify(SENSITIVE_SRC)}, "i"), O = new RegExp(${JSON.stringify(OTP_SRC)}, "i"), P = new RegExp(${JSON.stringify(KEYPAD_SRC)}, "i"), F = new RegExp(${JSON.stringify(FRAME_SRC)}, "i"), A = new RegExp(${JSON.stringify(APPROVE_SRC)}, "i"), B = ${JSON.stringify(BLOCKED)};
  const labelOf = (e) => {
    const by = e.getAttribute("aria-labelledby");
    const t = e.getAttribute("aria-label") || (e.labels && e.labels[0] && textOf(e.labels[0])) || (by && textOf(document.getElementById(by))) || e.placeholder || e.title || "";
    return (t || (e.name || e.id || "").replace(/[_-]+/g, " ")).slice(0, 60);
  };
  const cls = (e) => typeof e.className === "string" ? e.className : "";
  const inputs = all("input, textarea").filter((e) => !skip.test(e.type) && shown(e));
  const fields = inputs.filter((e) => !e.disabled && !e.readOnly && onTop(e));
  // Fields that are there but switched off or covered: the site is working on what was sent.
  const covered = inputs.some((e) => e.disabled || (!e.readOnly && !onTop(e)));
  const frames = all("iframe").filter((e) => shown(e));
  // A CAPTCHA a person has to do: visible, big enough, not solved. Not the badge of the invisible kind.
  const solved = all("[name=g-recaptcha-response], [name=h-captcha-response], [name=cf-turnstile-response]").some((e) => e.value);
  const hidden = (e) => e.closest(".grecaptcha-badge, [data-size=invisible]") || /size=invisible/.test(e.src || "");
  const caps = all("img, canvas, iframe, div[class], div[id]").filter((e) => {
    if (!C.test([e.src, e.alt, e.id, cls(e), e.title].join(" ")) || !shown(e) || hidden(e)) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 40 || r.height < 20) return false;
    if (e.tagName === "DIV" && (e.children.length > 50 || e.querySelector(".grecaptcha-badge") || (!textOf(e) && !e.querySelector("img, canvas, iframe, input, div")))) return false;
    return !(solved && /recaptcha|hcaptcha|turnstile/i.test([e.src, cls(e), e.id].join(" ")));
  });
  const captcha = caps.length > 0 || fields.some((e) => C.test(labelOf(e) + " " + e.name + " " + e.id));
  const keypad = inputs.some((e) => e.type === "password" && e.readOnly && onTop(e)) || all("div[id], div[class], iframe, table[id]").some((e) => P.test(e.id + " " + cls(e)) && shown(e) && e.getBoundingClientRect().height > 80);
  const frame = frames.some((e) => { const r = e.getBoundingClientRect(); return r.width >= 240 && r.height >= 120 && onTop(e) && F.test([e.src, e.name, e.id, e.title].join(" ")); });
  // Lists, dates, choices and files need the page itself, not a card of text boxes.
  const rich = all("select, input[type=date], input[type=time], input[type=month], input[type=week], input[type=datetime-local], input[type=file], input[type=radio], input[type=checkbox], [contenteditable=true]").some((e) => !e.disabled && shown(e) && onTop(e));
  const idOf = (e) => { let n = H.ids.get(e); if (!n) { n = H.next++; H.ids.set(e, n); } H.els.set(n, [e]); return n; };
  for (const [n, g] of H.els) if (!g[0].isConnected) H.els.delete(n);
  const out = fields.map((e) => {
    const label = labelOf(e), hint = [label, e.name, e.id, e.autocomplete].join(" ");
    const otp = e.autocomplete === "one-time-code" || (O.test(hint) && !C.test(hint));
    const kind = e.type === "password" ? "password" : otp ? "otp" : C.test(hint) ? "captcha" : e.type === "email" || /(e-?mail|이메일|아이디|\\bid\\b|user|login|계정|phone|휴대폰|전화)/i.test(hint) ? "username" : "text";
    const secret = kind === "password" || kind === "otp" || (!C.test(hint) && S.test(hint));
    return { fid: idOf(e), label, kind, secret, max: e.maxLength > 0 ? e.maxLength : 0, numeric: e.inputMode === "numeric" || e.type === "tel" || e.type === "number" || otp, value: secret ? "" : String(e.value || "").slice(0, 80) };
  });
  // A code split into boxes of one character: one field on the phone.
  const one = (i) => fields[i] && (fields[i].maxLength === 1 || (fields[i].getBoundingClientRect().width < 72 && fields[i].type !== "password" && !labelOf(fields[i]).trim()));
  for (let i = 0; i < out.length; i++) {
    let n = 0;
    while (one(i + n)) n++;
    if (n < 4 || n > 8) { i += n; continue; }
    H.els.set(out[i].fid, fields.slice(i, i + n));
    const f = { fid: out[i].fid, label: "인증번호", kind: "otp", secret: true, max: n, split: n, numeric: fields[i].inputMode !== "text" || fields[i].type === "tel", value: "" };
    return finish([...out.slice(0, i), f, ...out.slice(i + n)]);
  }
  return finish(out);
  function finish(out) {
    const text = (document.body ? document.body.innerText : "").slice(0, 6000), few = !out.length;
    const blocked = few && Object.keys(B).find((k) => new RegExp(B[k], "i").test(text)) || "";
    // Other ways in that this very page offers: named to the person and to the agent before anything else.
    const others = blocked ? [...new Set(all("a, button, [role=button], [role=tab], [role=link], input[type=submit], input[type=button]").filter((e) => shown(e) && !e.disabled).map((e) => (textOf(e) || e.value || e.getAttribute("aria-label") || "").slice(0, 40)).filter((t) => t && /(다른 (방법|로그인)|비밀번호(로|를)|아이디 ?로그인|QR|큐알|문자|SMS|앱(으로|에서)|간편|카카오|네이버|토스|PASS|휴대폰|try another|another way|use (your )?password|text (me|message)|phone|email)/i.test(t) && !/(설치|install|찾기|forgot)/i.test(t)))].slice(0, 5) : [];
    const approve = few && !blocked && text.length < 3000 && A.test(text);
    const step = captcha || keypad || frame ? "screen" : out.some((f) => f.kind === "otp") ? "otp" : out.some((f) => f.kind === "password") ? "login" : rich ? "screen" : out.length ? "form" : approve || blocked ? "screen" : "none";
    const spinner = all('[aria-busy=true], progress, [class*=spinner i], [class*=loading i], [class*=loader i]').some((e) => shown(e) && onTop(e));
    // What the site says went wrong ("wrong password"), so the card can say it too.
    const bad = all('[role=alert], [aria-live=assertive], [class*=error i], [class*=invalid i], [class*=warning i], [id*=error i], [id^=err i]')
      // Not what only a screen reader gets: Google repeats each page's heading there in transparent letters (2026-12-22).
      .filter((e) => shown(e) && !e.querySelector("input") && !/^rgba\\(.*, 0\\)$/.test(getComputedStyle(e).color)).map(textOf)
      .find((t) => t.length > 3 && t.length < 160 && t !== document.title.trim() && !all("h1, h2").some((h) => textOf(h) === t)) || "";
    return { url: location.href, host: location.host, secure: location.protocol === "https:", ready: document.readyState === "complete", title: document.title.slice(0, 80), step, hard: captcha || keypad || frame, fields: out, alert: bad, approve, blocked, others,
      auto: caps.length > 0 && caps.every((e) => /turnstile/i.test([e.src, cls(e), e.id].join(" "))),
      since: performance.timeOrigin, pending: covered || spinner || (few && (text.trim().length < 2 || (text.length < 400 && new RegExp(${JSON.stringify(BUSY_SRC)}, "i").test(text)))),
      few, words: [...new Set([...(text + " " + document.title).matchAll(new RegExp(${JSON.stringify(PROOF_SRC)}, "gi"))].map((m) => m[0].replace(/\\s+/g, "").toLowerCase()))], size: text.length };
  }
})()`;

// Focus box i of field fid and select what it holds, so the text typed next replaces it. Returns its centre for a
// click, or why not: the tab shows another site, the field is gone, or it is no longer the kind the phone was shown.
export const FOCUS_JS = (fid, i, host, kind) => `(() => {${BASE}
  if (location.host !== ${JSON.stringify(String(host))}) return { no: "moved" };
  const e = (H.els.get(${+fid}) || [])[${+i}];
  if (!e || !e.isConnected || e.disabled || e.readOnly || !shown(e)) return { no: "gone" };
  if ((e.type === "password") !== ${kind === "password"} && ${JSON.stringify(kind)} !== "otp") return { no: "changed" };
  e.scrollIntoView({ block: "center" });
  if (!onTop(e)) return { no: "covered" };
  e.focus();
  try { e.select(); } catch {}
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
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
export const SUBMIT_JS = (fid) => `(() => {${BASE}
  const e = (H.els.get(${+fid}) || [])[0];
  if (!e || !e.isConnected) return null;
  const yes = /^(로그인( ?하기)?|확인|다음|계속( ?하기)?|제출|인증( ?하기| ?확인)?|결제( ?하기)?|보내기|완료|log ?in|sign ?in|continue|next|submit|verify|confirm|ok|pay)$/i;
  const no = /(보기|숨기|표시|닫기|취소|찾기|가입|재발송|재전송|다시|지우|검색|show|hide|close|cancel|forgot|sign ?up|register|resend|clear|search|with |으로 로그인|로 로그인|로 시작)/i;
  const say = (b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim();
  const ok = (b) => shown(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true";
  const pick = (root) => all("button, input[type=submit], input[type=button], input[type=image], [role=button], a", root).filter(ok);
  const after = (b) => e.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  let b = null;
  if (e.form) {
    const own = pick(e.form), send = own.filter((x) => x.type === "submit" && x.form === e.form && !no.test(say(x)));
    b = send.find((x) => yes.test(say(x))) || own.find((x) => yes.test(say(x))) || (send.length === 1 ? send[0] : null);
  }
  for (let r = e.parentElement; !b && r; r = r.parentElement) { const w = pick(r).filter((x) => yes.test(say(x))); b = w.find(after) || w[0] || null; }
  if (!b) return null;
  const r0 = b.getBoundingClientRect();
  if (r0.top < 0 || r0.bottom > innerHeight) b.scrollIntoView({ block: "center" });
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`;

// Where the keyboard is needed, as parts of the visible page: the phone may open its keyboard only during the tap
// itself, so it has to know beforehand. Other frames cannot be looked into from here: "maybe".
export const PLACES_JS = `(() => {${BASE}
  const out = [];
  for (const e of all("input, textarea, [contenteditable=true], iframe")) {
    const f = e.tagName === "IFRAME";
    if (!shown(e) || (!f && (skip.test(e.type) || e.disabled || e.readOnly)) || (f && C.test([e.src, e.id, e.title].join(" ")))) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    out.push([r.left / innerWidth, r.top / innerHeight, r.right / innerWidth, r.bottom / innerHeight].map((v) => +v.toFixed(3)).concat(f ? 1 : 0, e.inputMode === "numeric" || e.type === "tel" || e.type === "number" ? 1 : 0));
    if (out.length >= 60) break;
  }
  return out;
})()`;

// What is under a point (in this frame): a frame to look into, a list / date / file box that needs the phone's own
// picker, something that is dragged, or anything else. The element is kept for PICK_JS.
export const HIT_JS = (x, y) => `(() => {
  let e = document.elementFromPoint(${+x}, ${+y});
  while (e && e.shadowRoot) { const d = e.shadowRoot.elementFromPoint(${+x}, ${+y}); if (!d || d === e) break; e = d; }
  if (!e) return { kind: "none" };
  if (e.tagName === "LABEL" && e.control && /^(SELECT)$/.test(e.control.tagName)) e = e.control;
  if (e.tagName === "OPTION") e = e.closest("select") || e;
  window.__pick = e;
  const label = ((e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute("aria-label") || e.name || "").replace(/\\s+/g, " ").trim().slice(0, 60);
  if (e.tagName === "IFRAME") { const r = e.getBoundingClientRect(); return { kind: "frame", x: r.left + e.clientLeft, y: r.top + e.clientTop }; }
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
  return { kind: "other", text: !e.readOnly && (e.tagName === "TEXTAREA" || e.tagName === "INPUT" && !/^(button|submit|checkbox|radio|range|file|color|image|reset|hidden)$/.test(e.type)) };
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
  const S = new RegExp(${JSON.stringify(SENSITIVE_SRC)}, "i"), C = new RegExp(${JSON.stringify(CAPTCHA_SRC)}, "i");
  let e = document.activeElement;
  while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  const field = !!e && ((/^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(button|submit|checkbox|radio|range|file|color|image|reset|hidden)$/.test(e.type)) || e.isContentEditable);
  if (!field || e.readOnly) return { field: false };
  // The phone's keyboard covers the lower part: keep the field in the part that stays visible.
  const r = e.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: "center" });
  const hint = [e.getAttribute("aria-label"), e.placeholder, e.name, e.id, e.autocomplete].join(" ");
  return { field: true, secret: e.type === "password" || (!C.test(hint) && S.test(hint)), numeric: e.inputMode === "numeric" || e.type === "tel" || e.type === "number" };
})()`;
