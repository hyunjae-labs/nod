const CHECK = `<h1>본인 확인이 필요합니다</h1><p>대출 연장은 본인 확인 후 이용할 수 있습니다.</p><p>온빛도서관 앱에서 알림을 확인하고 승인해 주세요.</p><button type="button" id="resend">알림 다시 보내기</button>`;
export const page = () => ({
  key: "check",
  title: "본인 확인 | 온빛도서관",
  html: CHECK,
  url: "https://lib.onbit.go.kr/loan/extend/verify",
});
export const act = (el, what, doc) => {
  if (el.id === "resend") {
    doc.querySelectorAll("p")[1].textContent = "알림을 다시 보냈습니다. 온빛도서관 앱에서 확인하고 승인해 주세요.";
    return null;
  }
};
export const begin = {
  n: 1,
  tabs: [
    {
      id: "3A91C7FFD14D4D4D",
      at: "",
      url: "https://lib.onbit.go.kr/loan/extend/verify",
      title: "본인 확인 | 온빛도서관",
      html: CHECK,
      key: "check",
    },
  ],
  links: {
    "5c1e9a7b20": {
      tab: "3A91C7FFD14D4D4D",
      host: "lib.onbit.go.kr",
      page: "https://lib.onbit.go.kr/loan/extend/verify",
      over: { code: 5, text: "cancelled: the user says they cannot do this step. Ask them what they saw." },
    },
  },
};
export const shots = [["https://lib.onbit.go.kr/loan/extend/verify"]];
