const LOGIN = `<h1>로그인</h1><form id="login"><p><label for="uid">아이디</label> <input id="uid" name="uid"></p><p><label for="upw">비밀번호</label> <input id="upw" name="upw" type="password"></p><button type="submit">로그인</button></form><p class="error" hidden></p>`;
const CODE = `<h1>본인 확인</h1><p>휴대폰(010-****-1234)으로 인증번호 6자리를 보냈습니다. 5분 안에 입력해 주세요.</p><form id="code"><p><label for="otp">인증번호</label> <input id="otp" name="otp" inputmode="numeric" maxlength="6"></p><button type="submit">확인</button> <button type="button" id="again">인증번호 다시 받기</button></form><p class="error" hidden></p>`;
const BILL = `<h1>이번 달 청구서</h1><p>결제일 26일</p><p>이번 달 결제 금액 412,300원</p><p>출금 계좌 온빛은행 ****-2210</p>`;
export const page = (url, s) => {
  if (s.in)
    return {
      key: "bill",
      title: "이번 달 청구서 | 마루온카드",
      html: BILL,
      url: "https://www.maruoncard.co.kr/my/bill",
    };
  if (new URL(url).pathname === "/login/code" && s.pass)
    return { key: "code", title: "본인 확인 | 마루온카드", html: CODE };
  return { key: "login", title: "로그인 | 마루온카드", html: LOGIN, url: "https://www.maruoncard.co.kr/login" };
};
const say = (doc, t) => {
  const e = doc.querySelector(".error");
  e.hidden = false;
  e.textContent = t;
  return null;
};
export const act = (el, what, doc, s) => {
  if (el.id === "again") return say(doc, "인증번호를 다시 보냈습니다.");
  if (what !== "submit") return;
  if (doc.getElementById("otp")) return say(doc, "인증번호가 맞지 않습니다.");
  if (doc.getElementById("uid").value !== "gildong90" || doc.getElementById("upw").value !== "Maruon-7741")
    return say(doc, "아이디 또는 비밀번호가 맞지 않습니다.");
  s.pass = true;
  return "/login/code";
};
export const finish = (s, tab, { show }) => {
  s.in = true;
  show(tab, "https://www.maruoncard.co.kr/my/bill");
};
export const shots = [
  ["https://www.maruoncard.co.kr/login"],
  ["https://www.maruoncard.co.kr/login/code", { pass: true }],
  ["https://www.maruoncard.co.kr/my/bill", { in: true }],
];
