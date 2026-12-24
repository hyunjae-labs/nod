const H = "https://app.paperdock-files.com";
const top = `<header><p>Paperdock</p></header>`;
export const takes = 25000;
export function page(url, s, tab) {
  const path = new URL(url).pathname;
  if (path === "/locker/unlock")
    return {
      key: "unlock",
      title: "Unlock your locker",
      html: `<main><h1>Unlock your locker</h1><p>We sent a code to the phone number ending 63.</p><form id="u"><label for="code">Code</label><input id="code" name="code" type="text"><button type="submit">Unlock</button></form></main>`,
    };
  if (!s.id)
    return {
      key: "login",
      url: H + "/login",
      title: "Sign in to Paperdock",
      html: `${top}<main><h1>Sign in</h1>${s.err ? "<p>That email or password is not right.</p>" : ""}<form id="f"><label for="mail">Email</label><input id="mail" name="mail" type="email"><label for="upw">Password</label><input id="upw" name="upw" type="password"><button type="submit" id="go">Sign in</button></form></main>`,
    };
  if (!s.open)
    return {
      key: "locked",
      url: H + "/locker",
      title: "Locker | Paperdock",
      html: `${top}<main><h1>Locker</h1><p>Your locker is locked.</p><p>Unlock it with a code we text to your phone. A small window opens for it.</p><button type="button" id="unlock">Unlock</button></main>`,
    };
  return {
    key: "open",
    url: H + "/locker",
    title: "Locker | Paperdock",
    html: `${top}<main><h1>Locker</h1><p>Unlocked. It locks again after 20 minutes.</p><ul><li>Passport scan.pdf</li><li>Tax certificate 2026: certificate number TC-2026-88413, issued November 30, 2026</li></ul></main>`,
  };
}
export function act(el, what, doc, s) {
  if (what === "click" && el.id === "unlock") return { window: H + "/locker/unlock", closes: 60000 };
  if (what !== "submit") return;
  if (doc.getElementById("code")) return null;
  const v = (i) => doc.getElementById(i).value.trim();
  s.id = v("mail") === "mina.park@fernhollowmail.net" && v("upw") === "quiet-otter-1926";
  s.err = !s.id;
  return H + (s.id ? "/locker" : "/login");
}
export function finish(s, tab, { show, from, late, closed }) {
  if (!from) {
    return {
      code: 0,
      text: `done: the user finished on the phone (app.paperdock-files.com). Look at the page (tab ${tab.id}) before you go on; if it needs the user again, run nod ask again.`,
    };
  }
  if (late) return closed(false);
  s.open = true;
  show(from, H + "/locker");
  return closed(true);
}
export const shots = [
  [H + "/login"],
  [H + "/locker", { id: true }],
  [H + "/locker/unlock", { id: true }],
  [H + "/locker", { id: true, open: true }],
];
