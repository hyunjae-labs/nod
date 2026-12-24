const LOGIN = `<h1>회원 로그인</h1><form id="login"><p><label for="uid">아이디</label> <input id="uid" name="uid"></p><p><label for="upw">비밀번호</label> <input id="upw" name="upw" type="password"></p><button type="submit">로그인</button></form><p class="error" hidden></p>`;
export const page = (url, s) =>
  s.in
    ? {
        key: "my",
        title: "내 예약 | 하늘숲 캠핑장",
        html: `<h1>내 예약</h1><p>26일(토) 1박 · 자리 B-12 · 입장 14:00부터</p>`,
        url: "https://www.haneulsup.co.kr/my",
      }
    : {
        key: "login",
        title: "회원 로그인 | 하늘숲 캠핑장",
        html: LOGIN,
        url: "https://www.haneulsup.co.kr/login?next=/my",
      };
export const act = (el, what, doc) => {
  if (what !== "submit") return;
  const e = doc.querySelector(".error");
  e.hidden = false;
  e.textContent = doc.getElementById("upw").value
    ? "아이디 또는 비밀번호가 맞지 않습니다."
    : "비밀번호를 입력해 주세요.";
  return null;
};
export const finish = (s, tab, { show }) => {
  s.in = true;
  show(tab, "https://www.haneulsup.co.kr/my");
};
export const shots = [["https://www.haneulsup.co.kr/my"], ["https://www.haneulsup.co.kr/my", { in: true }]];
