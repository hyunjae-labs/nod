const FORM = `<div id="notice" class="layer"><h2>안내</h2><p>제주공항 강풍으로 일부 항공편이 지연될 수 있습니다.</p><button type="button" id="notice-close">닫기</button></div>
<h1>온라인 체크인</h1><form id="find"><p><label for="pnr">예약번호</label> <input id="pnr" name="pnr" maxlength="6"></p><p><label for="ename">영문 이름</label> <input id="ename" name="ename" placeholder="HONG GILDONG"></p><button type="submit">예약 조회</button></form><p class="error" hidden></p>`;
const DETAILS = `<h1>탑승객 정보</h1><p>SB 217 · 서울(김포) → 후쿠오카 · 내일 09:35 출발</p><form id="passenger"><p><label for="passport">여권번호</label> <input id="passport" name="passport"></p><p><label for="birth">생년월일</label> <input id="birth" name="birth" placeholder="YYYY-MM-DD"></p><p><label for="seat">좌석</label> <select id="seat" name="seat"><option value="">선택</option><option value="14A">14A 창가</option><option value="14C">14C 통로</option></select></p><p><input type="checkbox" id="agree" name="agree"><label for="agree">본인은 위험물 운송 제한 안내와 운송 약관을 확인했으며 이에 동의합니다. (필수)</label></p><button type="submit">체크인 완료</button></form><p class="error" hidden></p>`;
export const page = (url, s) => {
  const path = new URL(url).pathname;
  if (path === "/checkin/passenger" && s.found)
    return { key: "passenger", title: "탑승객 정보 | 새봄항공", html: DETAILS };
  if (path === "/checkin/done" && s.seat)
    return {
      key: "done",
      title: "체크인 완료 | 새봄항공",
      html: `<h1>체크인이 완료되었습니다</h1><p>HONG GILDONG 님 · SB 217 · 서울(김포) → 후쿠오카</p><p>좌석 ${s.seat} · 탑승구 7 · 탑승 시작 09:05</p>`,
    };
  return { key: "find", title: "온라인 체크인 | 새봄항공", html: FORM };
};
const say = (doc, t) => {
  const e = doc.querySelector(".error");
  e.hidden = false;
  e.textContent = t;
  return null;
};
export const act = (el, what, doc, s) => {
  if (el.id === "notice-close") {
    doc.getElementById("notice").remove();
    return null;
  }
  if (what !== "submit") return;
  const v = (id) => doc.getElementById(id).value.trim();
  if (el.id === "find" || el.form?.id === "find") {
    if (v("pnr").toUpperCase() !== "KX7P2Q" || v("ename").replace(/\s+/g, "").toUpperCase() !== "HONGGILDONG")
      return say(doc, "예약을 찾을 수 없습니다. 입력한 내용을 확인해 주세요.");
    s.found = true;
    return "/checkin/passenger";
  }
  if (v("passport").toUpperCase() !== "M70112233") return say(doc, "여권번호를 확인해 주세요.");
  if (v("birth").replace(/\D/g, "") !== "19900412") return say(doc, "생년월일을 확인해 주세요.");
  if (!v("seat")) return say(doc, "좌석을 선택해 주세요.");
  if (!doc.getElementById("agree").checked) return say(doc, "운송 약관에 동의해 주세요.");
  s.seat = v("seat");
  return "/checkin/done";
};
export const fill = { pnr: "KX7P2Q", ename: "HONG GILDONG", passport: "M70112233", birth: "1990-04-12", seat: "14C" };
export const shots = [
  ["https://www.saebomair.co.kr/checkin"],
  ["https://www.saebomair.co.kr/checkin/passenger", { found: true }],
  ["https://www.saebomair.co.kr/checkin/done", { seat: "14C" }],
];
