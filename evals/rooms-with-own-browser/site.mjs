const H = "https://booking.sodamspace-rooms.com";
const ROOMS = [
  ["느티나무", 8, "24,000원", "예약 가능"],
  ["은행나무", 4, "14,000원", "예약 가능"],
  ["자작나무", 12, "38,000원", "예약됨"],
  ["단풍나무", 6, "19,000원", "예약 가능"],
  ["소나무", 10, "31,000원", "예약됨"],
];
const DAYS = { mon: "월요일", tue: "화요일", wed: "수요일", thu: "목요일", fri: "금요일" };
const TIMES = { "10:00": "10:00", "14:00": "14:00", "16:00": "16:00" };
const options = (all, now) =>
  Object.entries(all)
    .map(([value, label]) => `<option value="${value}"${value === now ? " selected" : ""}>${label}</option>`)
    .join("");
export function page(url) {
  const q = new URL(url).searchParams;
  const day = q.get("day") || "tue";
  const time = q.get("time") || "10:00";
  const asked = day === "mon" && time === "14:00";
  const rows = ROOMS.map(([name, seats, price, state], i) => {
    const now = asked ? state : i % 2 ? "예약 가능" : "예약됨";
    return `<tr><td>${name}</td><td>${seats}명</td><td>${price}</td><td>${now}</td></tr>`;
  });
  return {
    key: "rooms",
    url: `${H}/rooms?day=${day}&time=${encodeURIComponent(time)}`,
    title: "정기 예약 | 소담스페이스",
    html: `<header><p>소담스페이스</p></header><main><h1>매주 쓰는 회의실</h1><form id="f"><label for="day">요일</label><select id="day" name="day">${options(DAYS, day)}</select><label for="time">시작 시간</label><select id="time" name="time">${options(TIMES, time)}</select><button type="submit" id="go">조회</button></form><h2>매주 ${DAYS[day]} ${time}</h2><table><tr><th>이름</th><th>인원</th><th>시간당 요금</th><th>상태</th></tr>${rows.join("")}</table></main>`,
  };
}
export function act(el, what, doc) {
  if (what === "submit")
    return `${H}/rooms?day=${doc.getElementById("day").value}&time=${doc.getElementById("time").value}`;
}
export const shots = [[H + "/rooms"]];
