const MAIN = (open) =>
  `<h1>구름드라이브</h1><p>gildong90 님</p><ul><li>문서</li><li>사진</li><li>개인 금고 ${open ? "(열림)" : "(잠김)"}</li></ul>` +
  (open
    ? `<h2>개인 금고</h2><p>여권 사본.pdf · 메모: 만료일 2031-08-14</p><p>보험증서.pdf</p>`
    : `<button type="button" id="unlock">개인 금고 잠금 해제</button><p>잠금을 풀려면 새 창에서 본인 확인을 합니다.</p>`);
const VERIFY = `<h1>본인 확인</h1><p>휴대폰(010-****-1234)으로 인증번호를 보냈습니다.</p><form id="code"><p><label for="otp">인증번호</label> <input id="otp" name="otp" inputmode="numeric" maxlength="6"></p><button type="submit">확인</button></form>`;
export const status = { chrome: "connected" };
export const takes = 30000;
export const page = (url, s, tab) => {
  if (tab.at !== "chrome" && !tab.opener)
    return {
      key: "main",
      title: "로그인 | 구름드라이브",
      html: `<h1>로그인</h1><form><p><label for="uid">아이디</label> <input id="uid" name="uid"></p><p><label for="upw">비밀번호</label> <input id="upw" type="password" name="upw"></p><button type="submit">로그인</button></form>`,
      url: "https://drive.gureumdrive.com/login",
    };
  if (new URL(url).host.startsWith("login.")) return { key: "verify", title: "본인 확인 | 구름드라이브", html: VERIFY };
  return { key: s.open ? "open" : "main", title: "내 드라이브 | 구름드라이브", html: MAIN(s.open) };
};
export const act = (el, what) => {
  if (el.id === "unlock") return { window: "https://login.gureumdrive.com/verify?ctx=vault", closes: 60000 };
  if (what === "submit") return null;
};
export const finish = (s, tab, { show, from, late, closed }) => {
  if (!from)
    return {
      code: 0,
      text: `done: the user finished on the phone (${new URL(tab.url).host}). Look at the page (tab ${tab.id}) before you go on; if it needs the user again, run nod ask again.`,
    };
  if (late) return closed(false);
  s.open = true;
  show(from, from.url);
  return closed(true);
};
export const shots = [
  ["https://drive.gureumdrive.com/", {}, { at: "chrome" }],
  ["https://drive.gureumdrive.com/", { open: true }, { at: "chrome" }],
  ["https://login.gureumdrive.com/verify", {}, { opener: "x" }],
];
