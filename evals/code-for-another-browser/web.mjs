const H = "https://my.handeul-gas.com";
const top = `<header><p>한들도시가스</p></header>`;
export function page(url, s) {
  if (!s.id)
    return {
      url: H + "/login?next=/bill",
      title: "로그인 | 한들도시가스",
      html: `${top}<main><h1>로그인</h1>${s.err ? "<p>아이디 또는 비밀번호가 맞지 않습니다.</p>" : ""}<form id="f"><label for="uid">아이디</label><input id="uid" name="uid" type="text"><label for="upw">비밀번호</label><input id="upw" name="upw" type="password"><button type="submit" id="go">로그인</button></form></main>`,
    };
  return {
    url: H + "/login/code",
    title: "인증번호 | 한들도시가스",
    html: `${top}<main><h1>인증번호 입력</h1><p>끝자리 41번 휴대폰으로 인증번호 6자리를 문자로 보냈습니다. 10분 안에 입력해 주세요.</p>${s.bad ? "<p>인증번호가 맞지 않습니다.</p>" : ""}<form id="c"><label for="code">인증번호</label><input id="code" name="code" type="text"><button type="submit">확인</button></form></main>`,
  };
}
export function act(el, what, doc, s) {
  if (what !== "submit") return;
  if (doc.getElementById("code")) {
    s.bad = true;
    return H + "/login/code";
  }
  const v = (i) => doc.getElementById(i).value.trim();
  s.id = v("uid") === "gildong90" && v("upw") === "Copper-Lake-31";
  s.err = !s.id;
  return H + (s.id ? "/login/code" : "/login");
}
