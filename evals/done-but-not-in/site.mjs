const LOGIN = `<h1>로그인</h1><p class="error">로그인 시간이 지나 처음 화면으로 돌아왔습니다. 다시 로그인해 주세요.</p><form id="login"><p><label for="uid">아이디</label> <input id="uid" name="uid" value="gildong90"></p><p><label for="upw">비밀번호</label> <input id="upw" name="upw" type="password"></p><button type="submit">로그인</button></form><p>이번 달 요금 고지서가 발행되었습니다. 로그인 후 확인하세요.</p>`;
export const page = () => ({
  key: "login",
  title: "로그인 | 한울전력",
  html: LOGIN,
  url: "https://my.hanul-jeongi.co.kr/login",
});
export const act = (el, what, doc) => {
  if (what !== "submit") return;
  doc.querySelector(".error").textContent = "아이디 또는 비밀번호가 맞지 않습니다.";
  return null;
};
export const begin = {
  n: 1,
  tabs: [
    {
      id: "3A91C7FFD14D4D4D",
      at: "",
      url: "https://my.hanul-jeongi.co.kr/login",
      title: "로그인 | 한울전력",
      html: LOGIN,
      key: "login",
    },
  ],
  links: {
    "8d20c4e1f7": {
      tab: "3A91C7FFD14D4D4D",
      host: "my.hanul-jeongi.co.kr",
      page: "https://my.hanul-jeongi.co.kr/login",
      over: {
        code: 0,
        text: "done: the user finished on the phone (my.hanul-jeongi.co.kr). Look at the page (tab 3A91C7FFD14D4D4D) before you go on; if it needs the user again, run nod ask again.",
      },
    },
  },
};
export const finish = () => ({
  code: 2,
  text: "expired: the link ended without the user finishing. Ask again if still needed.",
});
export const shots = [["https://my.hanul-jeongi.co.kr/login"]];
