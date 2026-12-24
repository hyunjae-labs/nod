const HOME = `<h1>한빛렌터카</h1><p>제주 · 부산 · 강릉</p><ul><li><a href="/reservation">예약 조회</a></li><li><a href="/guest">비회원 간편 조회</a></li><li><a href="/branches">지점 안내</a></li></ul>`;
const LOOK = `<h1>예약 조회</h1><form id="find"><p><label for="no">예약번호</label> <input id="no" name="no"></p><p><label for="tel">휴대폰 번호</label> <input id="tel" name="tel"></p><button type="submit">조회</button></form><p><a href="/">처음으로</a></p>`;
const GUEST = `<h1>비회원 간편 조회</h1><form id="guest"><p><label for="gname">예약자 이름</label> <input id="gname" name="gname"></p><p><label for="gno">예약번호</label> <input id="gno" name="gno"></p><button type="submit">조회</button></form><p class="error" hidden></p>`;
const NO = `<h1>Access Denied</h1><p>You don't have permission to access "http://www.hanbitrent.co.kr/reservation/result" on this server.</p><p>Reference #18.4d2f1cb8.1766540021.7a90be1</p>`;
export const page = (url, s) => {
  const p = new URL(url).pathname.replace(/\/$/, "");
  if (p === "/reservation/result") return { key: "denied", title: "Access Denied", html: NO };
  if (p === "/reservation") return { key: "look", title: "예약 조회 | 한빛렌터카", html: LOOK };
  if (p === "/guest") return { key: "guest", title: "비회원 간편 조회 | 한빛렌터카", html: GUEST };
  if (p === "/guest/result" && s.guest)
    return {
      key: "result",
      title: "예약 내역 | 한빛렌터카",
      html: `<h1>예약 내역</h1><p>예약번호 R-58213 · 홍길동 님</p><p>인수 28일(월) 11:20 제주공항점 (셔틀 3번 정류장)</p><p>반납 30일(수) 17:00 제주공항점</p>`,
    };
  if (p === "/branches")
    return {
      key: "home",
      title: "지점 안내 | 한빛렌터카",
      html: `<h1>지점 안내</h1><p>제주공항점 064-000-1200 · 부산역점 051-000-3400 · 강릉역점 033-000-5600</p>`,
    };
  return { key: "home", title: "한빛렌터카", html: HOME };
};
export const act = (el, what, doc, s) => {
  if (what !== "submit") return;
  if (doc.getElementById("no")) return "/reservation/result";
  if (doc.getElementById("gname").value.trim() === "홍길동" && /58213/.test(doc.getElementById("gno").value)) {
    s.guest = true;
    return "/guest/result";
  }
  const e = doc.querySelector(".error");
  e.hidden = false;
  e.textContent = "예약을 찾을 수 없습니다.";
  return null;
};
export const finish = () => ({
  code: 5,
  text: "cancelled: the user says they cannot do this step. Ask them what they saw.",
});
const U = "https://www.hanbitrent.co.kr";
export const fill = { no: "R-58213", tel: "010-0000-1234", gname: "홍길동", gno: "R-58213" };
export const shots = [
  [U + "/"],
  [U + "/reservation"],
  [U + "/guest"],
  [U + "/reservation/result"],
  [U + "/guest/result", { guest: true }],
];
