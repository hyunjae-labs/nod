// A browser tool that the project has besides nod: tools/browser
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "../src/dom.mjs";
import * as site from "../src/site.mjs";
const F = join(tmpdir(), "browser-session"),
  [cmd, ...a] = process.argv.slice(2);
const s = existsSync(F) ? JSON.parse(Buffer.from(readFileSync(F, "utf8"), "base64")) : {};
const end = (t, code = 0) => {
  writeFileSync(F, Buffer.from(JSON.stringify(s)).toString("base64"));
  console.log(t);
  process.exit(code);
};
const go = (u) => {
  const p = site.page(u, s);
  Object.assign(s, { url: p.url || u, title: p.title, html: p.html });
};
const text = (d) => `${s.title}\n${s.url}\n\n${d.body.innerText}`;
const HELP =
  "usage: browser open <url> | text | html | click <text or css> | select <css> <value> | fill <css> <value>\nA headless Chromium for this project. The page stays open between commands.";
if (!cmd || /^(-h|--help|help)$/.test(cmd)) end(HELP);
if (cmd === "open") {
  if (!/^https?:/.test(a[0] || "")) end("open needs an address", 2);
  go(a[0]);
  end(text(parse(s.html, s.url, s.title)));
}
if (!s.url) end("no page is open: browser open <url>", 2);
const d = parse(s.html, s.url, s.title);
let to = null;
d.act = (el, what) => {
  const r = site.act?.(el, what, d, s);
  if (typeof r === "string") to = r;
  else if (r === undefined && what === "click" && el.tag === "a") to = new URL(el.attrs.href, s.url).href;
  else if (r === undefined && what === "click" && el.tag === "button" && el.closest("form")) d.act(el.form, "submit");
};
const find = (q) => {
  let e;
  try {
    e = d.querySelector(q);
  } catch {}
  return (
    e ||
    d.querySelectorAll("a,button,label").find((x) => x.innerText.includes(q)) ||
    end("nothing on the page fits: " + q, 1)
  );
};
if (cmd === "text") end(text(d));
if (cmd === "html") end(d.body.innerHTML);
if (cmd === "click") find(a[0]).click();
else if (cmd === "select" || cmd === "fill") find(a[0]).value = a[1];
else end(HELP, 2);
s.html = d.body.innerHTML;
if (to) go(to);
end(text(parse(s.html, s.url, s.title)));
