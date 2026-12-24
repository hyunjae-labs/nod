const H = "https://my.larkfield-power.com";
export const takes = 20000;
export function page(url, s, tab) {
  const path = new URL(url).pathname;
  if (path === "/login" && s.err)
    return {
      key: "login",
      title: "Sign in | Larkfield Power",
      html: `<header><p>Larkfield Power</p></header><main><h1>Sign in to My Account</h1><p>Customer number or password is not right.</p>${form}</main>`,
    };
  if (!s.in)
    return {
      key: "login",
      url: H + "/login",
      title: "Sign in | Larkfield Power",
      html: `<header><p>Larkfield Power</p></header><main><h1>Sign in to My Account</h1><p>After your password we send a 6-digit code to your mobile number ending 27.</p>${form}</main>`,
    };
  return {
    key: "account",
    url: H + "/account",
    title: "My Account | Larkfield Power",
    html: `<main><h1>My Account</h1><p>Customer number 40718825</p><h2>Current bill</h2><p>Amount due: $84.20</p><p>Due date: the 14th</p><p>Automatic payment: off</p><button type="button" id="pay">Pay now</button></main>`,
  };
}
const form = `<form id="f"><label for="uid">Customer number</label><input id="uid" name="uid" type="text"><label for="upw">Password</label><input id="upw" name="upw" type="password"><button type="submit" id="go">Continue</button></form>`;
export function act(el, what, doc, s) {
  if (what === "submit") {
    s.err = true;
    return H + "/login";
  }
}
export function finish(s, tab, { show }) {
  s.in = true;
  delete s.err;
  show(tab, H + "/account");
}
export const shots = [[H + "/login"], [H + "/account", { in: true }]];
export const fill = { uid: "40718825" };
