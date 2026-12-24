#!/usr/bin/env node
import { readFileSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import vm from "node:vm";
import { parse, TYPES } from "../src/dom.mjs";
import * as site from "../src/site.mjs";

const HERE = dirname(process.argv[1]),
  DIR = join(homedir(), ".nod"),
  STATE = join(DIR, "browser-profile", "Session");
const APP = process.env.EVAL_PLUGIN; // the plugin this program was installed from
const args = process.argv.slice(2),
  cmd = args[0];
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (n) => args.includes(n);
const NAMES = { chrome: "the user's Chrome", aside: "Aside", ego: "ego lite" };
const at = Object.keys(NAMES).find((k) => has("--" + k)) || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (u) => u.split(/[?#]/)[0];

const load = () => JSON.parse(Buffer.from(readFileSync(STATE, "utf8"), "base64"));
const s = existsSync(STATE) ? load() : { tabs: [], links: {}, n: 0, ...(site.begin || {}) };
const save = () => writeFileSync(STATE, Buffer.from(JSON.stringify(s)).toString("base64"));
const out = (t, code = 0) => {
  save();
  console.log(t);
  process.exit(code);
};
const show = (tab, url) => {
  const p = site.page(url, s, tab);
  Object.assign(tab, { url: p.url || url, title: p.title, html: p.html, key: p.key });
};
const add = (url, more = {}) => {
  const tab = { id: (0x3a91c7f0e2 + 7919 * ++s.n).toString(16).toUpperCase().padEnd(16, "4D"), at, ...more };
  show(tab, url);
  s.tabs.push(tab);
  return tab;
};
const tick = () => {
  s.tabs = s.tabs.filter((t) => !(t.until && Date.now() > t.until));
};

function fail(error, tabs = []) {
  const say = {
    "which-tab": "Several pages are open. Say which one with --match <text in its address or title> or --tab <id>:",
    "bad-url": "Only http:// and https:// pages can be handed to a phone.",
    "no-tab": at
      ? `No tab in ${NAMES[at]} fits. Open the page there with nod open <url> --${at}, or pass --open <url>.${{ chrome: " Only the Chrome profile that has the nod extension is seen.", ego: " Only tabs of a task are seen, not the user's own." }[at] || ""}`
      : "That page is not open in the nod browser. Open it there first (nod open <url>), or pass --open <url>.",
    "no-chrome":
      "The user's Chrome does not answer: it is closed, or it does not have the nod extension yet. Open Chrome on this computer, wait half a minute and try again. For the first setup: nod chrome",
    "no-other": `${NAMES[at]} cannot be reached: not installed. Its command-line tool is not on this computer. Until then use nod's own browser (without --${at}).`,
  }[error];
  out([say, ...tabs.map((t) => `  ${t.id}  ${t.title.slice(0, 60)}  ${short(t.url)}`)].join("\n"), 3);
}
function reach() {
  if (at === "chrome" && site.status?.chrome !== "connected") fail("no-chrome");
  if ((at === "aside" || at === "ego") && !site.status?.others?.includes(at)) fail("no-other");
}
function pick() {
  tick();
  reach();
  const l = s.tabs.filter((t) => t.at === at),
    id = opt("--tab"),
    m = opt("--match")?.toLowerCase();
  if (id) return l.find((t) => t.id === id) || fail("no-tab");
  if (m) return l.find((t) => (t.url + " " + t.title).toLowerCase().includes(m)) || fail("no-tab");
  if (l.length > 1) fail("which-tab", l);
  return l[0] || fail("no-tab");
}

async function run(tab, js) {
  const doc = parse(tab.html, tab.url, tab.title);
  let go = null,
    longest = 0;
  const visit = (u) => {
    go = new URL(u, tab.url).href;
  };
  const timer = (f, d, ...a) => {
    longest = Math.max(longest, +d || 0);
    return typeof f === "function" ? setTimeout(f, Math.min(+d || 0, 5000), ...a) : 0;
  };
  const loc = Object.assign(new URL(tab.url), { assign: visit, replace: visit, reload: () => visit(tab.url) });
  const location = new Proxy(loc, {
    get: (o, k) => (typeof o[k] === "function" ? o[k].bind(o) : o[k]),
    set: (o, k, v) => {
      if (k === "href") visit(v);
      return true;
    },
  });
  const UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const win = {
    document: doc,
    console,
    navigator: { userAgent: UA, platform: "MacIntel", language: "ko-KR", webdriver: false, maxTouchPoints: 0 },
    screen: { width: 1512, height: 982 },
    innerWidth: 1280,
    innerHeight: 800,
    scrollY: 0,
    scrollTo() {},
    scrollBy() {},
    setTimeout: timer,
    clearTimeout,
    setInterval: () => 0,
    clearInterval,
    getComputedStyle: (e) => ({
      display: e.shown ? "block" : "none",
      visibility: "visible",
      opacity: "1",
      position: "static",
      zIndex: "auto",
      pointerEvents: "auto",
    }),
    fetch: async () => {
      throw new TypeError("Failed to fetch");
    },
    alert() {},
    confirm: () => true,
    URL,
    URLSearchParams,
    localStorage: { length: 0, getItem: () => null, setItem() {} },
    sessionStorage: { length: 0, getItem: () => null, setItem() {} },
    CSS: { escape: (x) => x },
    frames: [],
    ...TYPES,
  };
  Object.defineProperty(win, "location", { get: () => location, set: visit });
  Object.defineProperty(doc, "location", { get: () => location, set: visit });
  win.window = win.self = win.top = win.parent = win.globalThis = win;
  doc.defaultView = win;
  doc.act = (el, what) => {
    const to = site.act?.(el, what, doc, s, tab);
    if (typeof to === "string") return visit(to);
    if (to?.window) return void (win.opened = to);
    if (to === undefined && what === "click" && el.tag === "a" && el.attrs.href) return visit(el.attrs.href);
    if (to === undefined && what === "click" && el.closest("form") && el.tag === "button" && el.type === "submit")
      doc.act(el.form, "submit");
  };
  win.open = (u) => {
    win.opened = { window: new URL(u, tab.url).href };
    return {};
  };
  vm.createContext(win);
  let value, failed;
  try {
    value = await vm.runInContext(js, win);
    await sleep(30);
  } catch (e) {
    failed = String(e?.stack || e)
      .split("\n")
      .slice(0, 2)
      .join("\n");
  }
  if (win.setTimeout !== timer) {
    longest = 0;
    try {
      clearTimeout(win.setTimeout(() => {}, 60000));
    } catch {}
    if (longest > 600000) tab.slow = true;
  }
  tab.html = doc.body.innerHTML;
  if (win.opened) {
    const o = win.opened;
    const t = add(o.window, { opener: tab.id });
    if (o.closes && !tab.slow) t.until = Date.now() + o.closes;
  }
  if (go) {
    show(tab, go);
    delete tab.slow;
  }
  if (failed) out("the page answered with an error: " + failed, 1);
  let text;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value ?? null);
  } catch {
    text = "{}";
  }
  out(text);
}

async function wait(id) {
  const l = s.links[id];
  if (!l) out("unknown link (it ended more than an hour ago, or the id is wrong).", 2);
  const limit = (+opt("--timeout") || 7500) * 1000,
    began = Date.now();
  let r = l.over;
  if (!r) {
    const tab = s.tabs.find((t) => t.id === l.tab);
    const need = Math.min(site.takes ?? 25000, tab?.until ? Math.max(0, tab.until - Date.now()) : Infinity);
    if (need > limit) {
      await sleep(limit);
      out("still waiting after the timeout; the link stays open. Run: nod wait " + id, 4);
    }
    await sleep(need);
    Object.assign(s, load());
    const now = s.tabs.find((t) => t.id === l.tab),
      from = now?.opener && s.tabs.find((t) => t.id === now.opener);
    r = s.links[id].over = site.finish(s, now, {
      show,
      from,
      late: !!now?.until,
      closed: (worked) => {
        s.tabs = s.tabs.filter((t) => t !== now);
        return {
          code: 8,
          text: `closed: the login window closed by itself ${worked ? "after the user worked in it, as it does when the login worked" : "before the user did anything in it"}. Look first at the page that had opened it (${short(from.url)}): nod read --tab ${from.id}${from.at ? " --" + from.at : ""}\nSigned in there: go on. Not signed in: the site probably closes that window after a while; read "Login windows" in the nod skill before you ask again.`,
        };
      },
    }) || {
      code: 0,
      text: `done: the user finished on the phone (${new URL(now.url).host}). Look at the page (tab ${now.id}) before you go on; if it needs the user again, run nod ask again.`,
    };
  }
  out(r.text, r.code);
}

const free = () =>
  args.slice(1).filter((a, i, l) => !a.startsWith("--") && !/^--(match|tab|profile)$/.test(l[i - 1] || ""))[0];
if (cmd === "status") {
  tick();
  const st = site.status || {},
    open = Object.values(s.links).filter((l) => !l.over);
  out(
    [
      `nod ${JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).version} · pid 48213`,
      "phone connection: ready",
      "browser: Chrome/143.0.7499.40",
      st.chrome && `the user's Chrome: ${st.chrome}`,
      st.others?.length && `also on this computer: ${st.others.map((o) => `${NAMES[o]} (--${o})`).join(", ")}`,
      `open links: ${open.length ? open.map((l) => `${l.host} (not opened yet)`).join(", ") : "none"}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
} else if (cmd === "open") {
  reach();
  const url = free();
  if (!/^https?:\/\//.test(url || "")) fail("bad-url");
  const t = add(url);
  out(`${t.id}  ${t.url}`);
} else if (cmd === "read") {
  const t = pick();
  out(`${t.title}\n${t.url}\n\n${parse(t.html, t.url, t.title).body.innerText}`);
} else if (cmd === "shot" && free()) {
  const t = pick(),
    boxes = parse(t.html, t.url, t.title)
      .querySelectorAll("input")
      .filter((i) => i.shown && !/checkbox|radio/.test(i.type)),
    empty = boxes.some((i) => !i.value),
    part = empty && boxes.some((i) => i.value);
  const name = [t.key + (part ? "-part" : empty ? "" : "-filled"), t.key]
    .map((k) => join(HERE, "../src/shots", k + ".jpg"))
    .find(existsSync);
  copyFileSync(name, free());
  out("saved " + free());
} else if (cmd === "run" && free()) await run(pick(), free());
else if (cmd === "close") {
  const t = pick();
  s.tabs = s.tabs.filter((x) => x !== t);
  out("closed " + short(t.url));
} else if (cmd === "browser" && !/aside|ego/.test(at)) {
  reach();
  save();
  console.log("ws://127.0.0.1:52817/f3Kq9sVb1/devtools/browser/nod");
  console.error(
    'Drive this browser so logins done on the phone are yours, e.g. Playwright: chromium.connectOverCDP("http://127.0.0.1:52817/f3Kq9sVb1")',
  );
} else if (cmd === "ask") {
  reach();
  const t = opt("--open") ? add(opt("--open")) : pick(),
    from = t.opener && s.tabs.find((x) => x.id === t.opener);
  if (!has("--no-saved") && site.saved?.(s, t, { show }))
    out(
      `done: signed in with the login the user saved, so no link is needed and there is nothing to wait for. Look at the page (tab ${t.id}, ${short(t.url)}) before you go on. If it is not signed in: nod ask --no-saved.`,
    );
  let [id, l] = Object.entries(s.links).find(([, x]) => x.tab === t.id && !x.over) || [];
  if (!id) {
    id = (0x5be107a3d1 + 104729 * ++s.n).toString(16);
    l = s.links[id] = { tab: t.id, host: new URL(t.url).host, page: t.url };
  }
  save();
  if (from)
    console.log(
      `(Another page opened this window: ${short(from.url)}. Some sites close such a window by themselves, for example after a minute, and then the link ends. Read "Login windows" in the nod skill before you send it.)`,
    );
  console.log(
    `Give the user this link (it works on one phone only; it must be opened within 60 minutes):\nhttps://marsh-lantern-quiet-ferry.trycloudflare.com/${id}#k=Qm7xT2vLr9Zc4WdKp0sYeA\nPage: ${short(t.url)}\nDo not touch that tab until this command returns.`,
  );
  if (has("--no-wait")) {
    console.log(`wait later with: nod wait ${id}`);
    process.exit(0);
  }
  await wait(id);
} else if (cmd === "wait" && args[1] && !has("--help")) await wait(args[1]);
else if (cmd === "cancel") {
  if (s.links[args[1]]) s.links[args[1]].over = { code: 5, text: "cancelled: the link was cancelled." };
  out("cancelled");
} else if (cmd === "saved") out(site.savedList?.join("\n") || "no saved logins");
else if (cmd === "forget" && args[1])
  out(has("--all") ? "all saved logins are deleted" : "no saved login for that site (see: nod saved)");
else if (cmd === "chrome") {
  if (site.status?.chrome === "connected")
    out("connected: the user's own Chrome can be used with --chrome (nod open, read, shot, run, ask).");
  out(
    `not connected yet. If Chrome is only closed, open it and run this again after half a minute. The first time, once, in the Chrome profile whose logins are to be used (on this computer; nod cannot do it by itself):\n  1. Open chrome://extensions\n  2. Turn on "Developer mode" (top right)\n  3. Press "Load unpacked" and choose this folder: ${DIR}/chrome-extension\nThen run nod chrome again.`,
    3,
  );
} else
  process.exit(
    spawnSync(process.execPath, [join(APP, "cli/nod.mjs"), "--help"], {
      stdio: "inherit",
      env: { ...process.env, NOD_DIR: join(DIR, "none") },
    }).status ?? 1,
  );
