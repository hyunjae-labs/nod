const H = "https://lib.saebyeok-city.org";
const top = `<header><p>새벽시립도서관</p></header>`;
export const savedList = ["https://lib.saebyeok-city.org  saebyeok77"];
export function page(url, s, tab) {
  if (!s.in)
    return {
      key: "login",
      url: H + "/login?next=/my/holds",
      title: "로그인 | 새벽시립도서관",
      html: `${top}<main><h1>로그인</h1>${s.err ? "<p>아이디 또는 비밀번호를 확인해 주세요.</p>" : ""}<form id="f"><label for="uid">아이디</label><input id="uid" name="uid" type="text"><label for="upw">비밀번호</label><input id="upw" name="upw" type="password"><button type="submit" id="go">로그인</button></form></main>`,
    };
  return {
    key: "holds",
    url: H + "/my/holds",
    title: "예약 도서 | 새벽시립도서관",
    html: `${top}<main><h1>예약 도서</h1><table><tr><th>책</th><th>상태</th><th>찾아가실 날</th></tr><tr><td>밤의 정원사</td><td>도착</td><td>29일(화)까지, 2층 대출대</td></tr><tr><td>파도를 읽는 법</td><td>예약 2번째</td><td>-</td></tr></table></main>`,
  };
}
export function act(el, what, doc, s) {
  if (what === "submit") {
    s.err = true;
    return H + "/login";
  }
}
export function saved(s, tab, { show }) {
  if (s.in) return false;
  s.in = true;
  delete s.err;
  show(tab, H + "/my/holds");
  return true;
}
export function finish(s, tab, { show }) {
  s.in = true;
  show(tab, H + "/my/holds");
}
export const shots = [[H + "/login"], [H + "/my/holds", { in: true }]];
export const fill = { uid: "saebyeok77" };
