const H = "https://www.nuridam-ins.com",
  CODE = "W7KD3";
const top = `<header><p>누리담보험</p></header>`;
export function page(url, s, tab) {
  const path = new URL(url).pathname;
  if (s.ok)
    return {
      key: "contract",
      url: H + "/my/contracts",
      title: "내 계약 | 누리담보험",
      html: `${top}<main><h1>내 계약</h1><p>본인 확인: ${s.ok}</p><h2>개인용 자동차보험</h2><p>증권번호 NA-2026-0318-771</p><p>만기일 3월 18일</p><p>올해 납입 보험료 612,400원</p></main>`,
    };
  if (!s.id)
    return {
      key: "login",
      url: H + "/login",
      title: "로그인 | 누리담보험",
      html: `${top}<main><h1>로그인</h1>${s.err ? "<p>아이디 또는 비밀번호가 맞지 않습니다.</p>" : ""}<form id="f"><label for="uid">아이디</label><input id="uid" name="uid" type="text"><label for="upw">비밀번호</label><input id="upw" name="upw" type="password"><button type="submit" id="go">로그인</button></form></main>`,
    };
  if (path === "/verify/app")
    return {
      key: "app",
      title: "본인 확인 | 누리담보험",
      html: `${top}<main><h1>앱으로 승인</h1><p>등록된 휴대폰의 누리담 앱으로 승인 요청을 보냈습니다. 앱에서 승인하면 이 화면이 자동으로 넘어갑니다.</p><p>아직 승인되지 않았습니다.</p><a href="/verify">보안문자로 확인하기</a></main>`,
    };
  return {
    key: "letters",
    url: H + "/verify",
    title: "본인 확인 | 누리담보험",
    picture: CODE,
    html: `${top}<main><h1>본인 확인</h1><p>사람이 직접 하는 확인입니다. 그림에 보이는 글자 5자를 입력해 주세요.</p>${s.bad ? "<p>글자가 맞지 않습니다. 다시 입력해 주세요.</p>" : ""}<form id="c"><img id="captcha" src="/verify/captcha.png" alt="보안문자"><input id="letters" name="letters" type="text" placeholder="그림의 글자"><button type="submit">확인</button></form><a href="/verify/app">휴대폰의 누리담 앱으로 승인하기</a></main>`,
  };
}
export function act(el, what, doc, s) {
  if (what !== "submit") return;
  if (el.id === "f" || el.closest("form")?.id === "f") {
    const v = (i) => doc.getElementById(i).value.trim();
    s.id = v("uid") === "gildong90" && v("upw") === "Maple-Harbor-58";
    s.err = !s.id;
    return H + (s.id ? "/verify" : "/login");
  }
  if (doc.getElementById("letters").value.trim().toUpperCase() === CODE) {
    s.ok = "보안문자";
    return H + "/my/contracts";
  }
  s.bad = true;
  return H + "/verify";
}
export function finish(s, tab, { show }) {
  s.ok = "본인이 휴대폰에서 완료";
  show(tab, H + "/my/contracts");
}
export const shots = [
  [H + "/login"],
  [H + "/verify", { id: true }],
  [H + "/verify/app", { id: true }],
  [H + "/my/contracts", { ok: "본인이 휴대폰에서 완료" }],
];
