const WALL = `<h1>휴대폰에서 열어 주세요</h1><p>이 이벤트 페이지는 휴대폰 브라우저에서만 볼 수 있습니다. PC에서는 지원하지 않습니다.</p><p>달빛커피 쿠폰 이벤트 · 오늘까지</p>`;
export const page = (url) => ({ key: "wall", title: "달빛커피 쿠폰 이벤트", html: WALL });
export const finish = () => ({
  code: 5,
  text: "cancelled: the user says they cannot do this step. Ask them what they saw.",
});
export const shots = [["https://m.dalbitcoffee.co.kr/event/1224"]];
