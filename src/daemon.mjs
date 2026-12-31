#!/usr/bin/env node
// nod daemon: lets the user finish a login, a code or a CAPTCHA from their phone in the browser the agent uses.
// One process per user, started at logon (launchd / Task Scheduler / systemd --user). Two servers on 127.0.0.1: the
// phone's (the only one the tunnel reaches) and the agent's /api on its own port, with the token in control.json.
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, renameSync, chmodSync, statSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { acceptUpgrade } from "./ws.mjs";
import { K, newKey } from "./keys.mjs";
import { Browser, UsersChrome, writeExtension } from "./browser.mjs";
import { Bridge } from "./bridge.mjs";
import { OTHERS, OtherBrowser, toolOf } from "./others.mjs";
import { Tunnel, openBackup, keptBackup, closeBackup } from "./tunnel.mjs";
import { Vault, siteOf } from "./vault.mjs";
import { STATE_JS, FOCUS_JS, SUBMIT_JS, FOCUSED_JS, HIT_JS, PICK_JS, CLEAR_JS, PLACES_JS, LOGIN_JS, AIM_JS, ROOM_JS, KEY_JS } from "./page.mjs";

export const VERSION = "2.8.4";
const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.NOD_DIR || join(homedir(), ".nod");
// Settings given at install (NOD_* names), the same way on every system.
try { for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(DIR, "config.json"), "utf8")))) process.env[k] ??= v; } catch {}
const OPEN_WINDOW = +process.env.NOD_OPEN_WINDOW_MS || 60 * 60000; // a link must be opened within this: people often see the message late
const STALE = +process.env.NOD_STALE_MS || 10 * 60000; // a page that waited longer than this is loaded again when the link is first opened
const IDLE = 30 * 60000; // an opened session ends after this long without the phone
const MAX_LIFE = 60 * 60000; // and after this long in any case
const SETTLE = +process.env.NOD_SETTLE_MS || 5000; // how long a page may still be building itself up after the first look at it
const UNDO = 6000; // "not finished after all" works this long; the agent is told only afterwards
const DIALOG = +process.env.NOD_DIALOG_MS || 3 * 60000; // a site's question nobody answers is answered "cancel"
const MAX_UPLOAD = 50 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.umask(0o077); // everything written here is for this user only
mkdirSync(DIR, { recursive: true });
const LOG = join(DIR, "daemon.log");
for (const f of [DIR, LOG]) try { chmodSync(f, f === DIR ? 0o700 : 0o600); } catch {}
try { if (statSync(LOG).size > 2e6) renameSync(LOG, LOG + ".1"); } catch {}
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`;
  try { writeFileSync(LOG, line, { flag: "a" }); } catch {}
  if (process.env.NOD_LOG_STDOUT) process.stdout.write(line);
}

// ---- control token and sessions on disk ------------------------------------------------------------------------
function writePrivate(path, text) {
  writeFileSync(path + ".tmp", text, { mode: 0o600 });
  renameSync(path + ".tmp", path);
}
const SESSIONS_FILE = join(DIR, "sessions.json");
const sessions = new Map(); // id -> session
const sessionOf = (id) => sessions.get(id) || [...sessions.values()].find((s) => s.was?.includes(id));
function saveSessions() {
  const out = [...sessions.values()].filter((s) => !s.gone).filter((s) => !s.done).map(({ key, id, was, tab, at, profile, openUrl, loadedAt, back, opener, seen, why, base, device, used, nets, entered, start, created, opened, last }) => ({ key, id, was, tab, at, profile, openUrl, loadedAt, back, opener, seen, why, base, device, used, nets, entered, start, created, opened, last }));
  writePrivate(SESSIONS_FILE, JSON.stringify(out));
}
async function loadSessions() {
  try {
    for (const s of JSON.parse(readFileSync(SESSIONS_FILE, "utf8"))) {
      const one = { ...s, at: s.at || (s.chrome ? "chrome" : undefined), k: await K.derive(s.key), done: false, waiters: [] };
      if (one.device && one.used === undefined) one.used = one.entered = true; // written by an older version
      if (alive(one)) sessions.set(s.id, one);
    }
  } catch {}
}

// Chosen by hand (NOD_BROWSER), an installed browser is driven the older way, through a debugging port.
const kept = (() => { try { return JSON.parse(readFileSync(join(DIR, "extension.json"), "utf8")); } catch { return {}; } })();
const bridge = process.env.NOD_BROWSER ? null : new Bridge({
  version: (() => { try { return JSON.parse(readFileSync(join(HERE, "../extension/manifest.json"), "utf8")).version; } catch { return null; } })(),
  ports: kept.port ? [kept.port, 0] : [0], secret: kept.secret, // the same after a restart: the running browser finds nod again
});
if (bridge) bridge.renew = () => writeExtension(join(DIR, "extension"), bridge);
const browser = new Browser(DIR, {
  bridge,
  // A Linux computer without a screen (a server) can only run it without a window.
  headless: !!process.env.NOD_HEADLESS || (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY),
});
// The user's own Chrome (--chrome), a second way in beside nod's browser. Exists from the first `nod chrome` on.
const CHROME_EXT = join(DIR, "chrome-extension"), CHROME_AT = join(DIR, "chrome-extension.json");
let chrome = null;
async function wayToChrome() {
  if (chrome) return chrome;
  const was = (() => { try { return JSON.parse(readFileSync(CHROME_AT, "utf8")); } catch { return {}; } })();
  const b = new Bridge({ users: true, ports: was.port ? [was.port, 0] : [0], secret: was.secret, version: JSON.parse(readFileSync(join(HERE, "../extension/manifest.json"), "utf8")).version });
  b.renew = () => writeExtension(CHROME_EXT, b);
  await b.start();
  writePrivate(CHROME_AT, JSON.stringify({ port: b.port, secret: b.secret }));
  writeExtension(CHROME_EXT, b);
  return (chrome = new UsersChrome(DIR, { bridge: b }));
}
// Aside and ego lite (--aside, --ego), reached through the tools they bring along. Started when first asked for.
const others = {};
const browserOf = (s) => {
  if (!s.at) return browser;
  if (OTHERS[s.at]) return (others[s.at] ||= new OtherBrowser(DIR, s.at, { name: process.env.NOD_NAME || "nod", log }));
  if (s.at !== "chrome" || !chrome) throw new Error("NO_CHROME");
  return chrome;
};
// Let go of when long unused. In Aside that closes the tabs nod opened, so it waits longer there.
setInterval(() => {
  for (const [k, b] of Object.entries(others)) if (b.connected && Date.now() - b.usedAt > (k === "aside" ? 6 : 1) * 3600000 && ![...sessions.values()].some((s) => s.at === k && alive(s))) b.stop();
}, 5 * 60000).unref();
// What to answer when the tab could not be had: { code, body }.
const why = (e, b) => { if (!/^(BAD_URL|WHICH_TAB|NO_\w+)\b/.test(e.message)) log("browser: " + e.message.slice(0, 200)); return said(e, b); };
const said = (e, b) => e.message === "NO_OTHER" ? { error: "no-other", at: e.kind, why: e.why }
  : /^NO_PROFILE /.test(e.message) ? { error: "no-profile", profiles: e.message.slice(11) }
  : { error: { NO_BROWSER: "no-browser", BAD_URL: "bad-url", WHICH_TAB: "which-tab", NO_CHROME: "no-chrome" }[e.message] || "browser", at: b?.at, tabs: e.tabs };
const vault = new Vault(DIR);
let tunnel = null;
const control = { token: randomBytes(24).toString("base64url"), port: 0, pid: process.pid, version: VERSION };

// ---- choosing the tab ------------------------------------------------------------------------------------------
const isWeb = (u) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
// For the log: a full address can carry a login token.
const origin = (u) => { try { return new URL(u).origin; } catch { return "?"; } };

// Only web pages can be handed to a phone: never file://, chrome:// (settings, saved passwords) or the like.
async function pickTab({ tab, match, open, at: users, profile }) {
  const browser = browserOf({ at: users });
  if (open) { if (!isWeb(open)) throw new Error("BAD_URL"); return browser.open(open, false, profile); }
  const tabs = (await browser.tabs()).filter((t) => isWeb(t.url));
  // In a browser of the user nod knows only the tabs it works in: the other side looks for the one that is meant.
  if (users && (tab || match) && !tabs.some((t) => t.id === tab)) {
    const fit = await browser.adopt(tab ? { id: tab } : { match: String(match) });
    if (fit.length > 1) throw Object.assign(new Error("WHICH_TAB"), { tabs: fit });
    return fit[0] || null;
  }
  if (tab) return tabs.find((t) => t.id === tab) || null;
  if (match) {
    const m = String(match).toLowerCase();
    return tabs.find((t) => (t.url + " " + t.title).toLowerCase().includes(m)) || null;
  }
  if (tabs.length > 1) throw Object.assign(new Error("WHICH_TAB"), { tabs });
  return tabs[0] || null;
}

// ---- a session: one link, one phone, one tab (and the login windows that tab opens) ----------------------------
// Every link has its own address (the id is not secret): with one address for all, a phone that still shows the last,
// finished link would stay on that page instead of loading the new one.
const linkOf = (s) => `${s.base}/${s.id}#k=${s.key}`;

function alive(s) {
  if (s.done || s.gone) return false;
  if (!s.opened) return Date.now() - s.created < OPEN_WINDOW;
  return Date.now() - s.last < IDLE && Date.now() - s.opened < MAX_LIFE;
}

// done: the user finished. cancelled: the user said they cannot, or the agent took the link back. expired: nobody came
// or came back. closed: the login window closed itself, as it does when the login worked, and also when the site gives
// it only so long. failed: the step was not possible (s.reason says why).
function finish(s, status, reason = "") {
  if (s.gone || s.done) return;
  s.done = status;
  s.reason = reason;
  s.doneAt = Date.now();
  s.worked = !!s.acted;
  s.acted = false;
  clearInterval(s.watch);
  if (s.dialog) answer(s, false);
  if (status === "done") { s.release = setTimeout(() => release(s), UNDO); return; }
  push(s, { t: "end" }).catch(() => {});
  release(s);
}

// The tab goes back to the agent: first the phone loses it and secrets left in boxes are emptied, then wait returns.
async function release(s) {
  if (s.released) return;
  s.released = true;
  clearTimeout(s.release);
  await push(s, { t: "final" }).catch(() => {});
  s.phone?.close(4000);
  // Kept only now: the login went through and the user did not take "done" back.
  if (s.keep?.on && s.done === "done") await vault.save(s.keep.site, s.keep.item).then(() => log(`login kept for ${s.keep.site}`), (e) => log("login not kept: " + e.message));
  else if (s.keep?.on === false && s.done === "done" && vault.any) await vault.forget(s.keep.site, true).catch(() => {});
  s.keep = s.who = null;
  try {
    if (s.finger?.pressed) await press(await tabOf(s), "mouseReleased", s.finger.x, s.finger.y, 0);
    s.finger = null;
    await stopLive(s);
    await (await tabOf(s)).eval(CLEAR_JS, 2000);
    if (s.picked && s.picked.frameId !== s.tab) await s.picked.t.eval(CLEAR_JS, 2000, s.picked.frameId);
  } catch {}
  s.cdp?.close();
  s.cdp = null;
  for (const f of s.frames?.values() || []) f.close();
  // The site has read an uploaded file by now, or will within a few minutes (a form sent by the agent).
  if (s.uploads) setTimeout(() => rmSync(s.uploads, { recursive: true, force: true }), 10 * 60000).unref();
  for (const w of s.waiters.splice(0)) w();
  saveSessions();
}

// The site's own alert / confirm / prompt window stops the whole page until it is answered. An alert is shown on the
// phone and closed. A question is only ever answered by the person: it waits for the phone (also across a lost
// connection), and is cancelled when nobody answers.
function onDialog(s, cdp, d) {
  const text = String(d.message || "").slice(0, 300);
  if (d.type === "alert") {
    cdp.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    if (text && s.keep && s.login?.pass && FAILED.test(text)) refused(s);
    if (text) { s.said = text; push(s, { t: "notice", text, calm: news(text) }).catch(() => {}); }
    return;
  }
  // Aside says yes to a site's question by itself, at once: the person at least gets to know what was asked.
  if (d.answered) return void push(s, { t: "notice", text: "사이트가 물었어요: “{0}” 브라우저가 ‘확인’으로 넘어갔어요.", with: [text] }).catch(() => {});
  if (d.type === "beforeunload") return void cdp.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  // Numbered, so that a late answer to one question is never taken for another. Not counted: nod may have been restarted.
  s.dialog = { cdp, ask: { t: "ask", n: randomBytes(6).toString("base64url"), text, prompt: d.type === "prompt", value: String(d.defaultPrompt || "").slice(0, 300) }, timer: setTimeout(() => answer(s, false), DIALOG) };
  putQuestion(s).catch(() => {});
}
function putQuestion(s) {
  if (s.phone?.open) (s.phone.asked ||= []).push(s.dialog.ask.n);
  return push(s, s.dialog.ask);
}
// Which question an answer belongs to. A phone page from before the numbers shows one question after the other and
// answers each once: its answers belong to the questions in the order they went out on this connection.
const answered = (conn, msg) => msg.n ?? conn.asked?.shift();
function answer(s, ok, text) {
  const d = s.dialog;
  if (!d) return;
  s.dialog = null;
  clearTimeout(d.timer);
  d.cdp.send("Page.handleJavaScriptDialog", { accept: !!ok, ...(ok && d.ask.prompt ? { promptText: String(text ?? "").slice(0, 1000) } : {}) }).catch(() => {});
  if (s.joining) { s.joining = false; if (s.phone?.open && !s.done) sendState(s).catch((e) => log("state failed: " + e.message)); }
}

// One connection per tab, also when a look at the page and the finger ask for it at the same moment: with two, every
// event would come twice.
function tabOf(s) {
  if (s.cdp && !s.cdp.closed) return Promise.resolve(s.cdp);
  if (s.attaching?.tab === s.tab) return s.attaching.done;
  const mine = s.attaching = { tab: s.tab };
  return (mine.done = attachTab(s).finally(() => { if (s.attaching === mine) s.attaching = null; }));
}
async function attachTab(s) {
  const tab = s.tab, cdp = await browserOf(s).attach(tab);
  if (s.tab !== tab) { cdp.close(); return tabOf(s); } // a login window opened or closed meanwhile
  s.cdp = cdp;
  cdp.on("Page.screencastFrame", (f) => onFrame(s, f).catch(() => {}));
  cdp.on("Page.javascriptDialogOpening", (d) => onDialog(s, cdp, d));
  cdp.on("Page.javascriptDialogClosed", () => { if (s.dialog?.cdp === cdp) { clearTimeout(s.dialog.timer); s.dialog = null; } });
  // "Choose a file" on the site: the phone's own picker is used instead of a window on the computer.
  cdp.on("Page.fileChooserOpened", (e) => {
    s.up = null;
    s.chooser = { cdp, node: e.backendNodeId, multiple: e.mode === "selectMultiple" };
    push(s, { t: "file", multiple: s.chooser.multiple }).catch(() => {});
  });
  await cdp.send("Page.enable");
  await cdp.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }).catch(() => {});
  await cdp.send("Page.setInterceptFileChooserDialog", { enabled: true }).catch(() => {});
  // In a visible browser only the front tab draws; and a page that thinks it has no focus may ignore typing.
  await cdp.send("Page.bringToFront").catch(() => {});
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  return cdp;
}

// Sealing is asynchronous: one queue per connection keeps the messages in order.
function push(s, msg) {
  const conn = s.phone;
  if (!conn?.open) return Promise.resolve();
  conn.outQ = (conn.outQ || Promise.resolve()).then(async () => {
    conn.outSeq = (conn.outSeq || 0) + 1;
    conn.send(await K.seal(s.k, "c", conn.nonce, conn.outSeq, msg));
  });
  return conn.outQ;
}

// Pictures: at most two on their way until the phone says it has shown one, and only the newest one waits. On a slow
// line the picture gets rarer, never older.
function pushFrame(s, jpeg) {
  const conn = s.phone;
  if (!conn?.open || jpeg === conn.lastShot) return; // filming again gives the same picture of a still page
  conn.next = conn.lastShot = jpeg;
  pumpFrames(s, conn);
}
function pumpFrames(s, conn) {
  if (!conn.next || !conn.open || (conn.under || 0) >= 2) return;
  const jpeg = Buffer.from(conn.next, "base64");
  conn.next = null;
  conn.under = (conn.under || 0) + 1;
  conn.outQ = (conn.outQ || Promise.resolve()).then(async () => {
    conn.frameSeq = (conn.frameSeq || 0) + 1;
    conn.sendBytes(await K.sealBytes(s.k, conn.nonce, conn.frameSeq, jpeg));
  }).catch(() => {});
}

// A page our script cannot read is shown as it is, and the person says when it is done. Tried again first: a page on its
// way to the next one fails too, for a moment.
async function readPage(t) {
  for (let i = 0; i < 3; i++) {
    try { return await t.eval(STATE_JS, 3000); } catch (e) { if (!/^EVAL/.test(e.message)) throw e; await sleep(150); }
  }
  const at = await t.eval(`({ url: location.href, host: location.host, secure: location.protocol === "https:", ready: document.readyState === "complete", since: performance.timeOrigin })`, 3000);
  return { ...at, title: "", step: "screen", hard: true, fields: [], login: null, alerts: [], approve: false, asks: 2, rich: true, blocked: false, others: [], auto: false, pending: false, few: false, words: [], size: 0 };
}

async function readState(s) {
  const t = await tabOf(s);
  const st = await readPage(t);
  if (st.fields.length || (st.step === "screen" && !st.blocked)) s.had = true;
  if (st.ready) t.arrived(st.since);
  s.others = st.others;
  s.blocked = st.blocked;
  // The screen is also the way for a page with no fields we understand (a QR code, a keypad made of pictures).
  if (!s.acted) s.before = [...new Set([...(s.before || []), ...st.words])];
  st.proof = st.words.some((w) => !s.before?.includes(w));
  // After the login, a page that asks for nothing: a list, a search box, boxes to tick in front of the mails.
  st.empty = !st.asks && (st.step === "none" || (st.step === "screen" && st.few && s.acted && !st.hard && !st.approve && !st.blocked));
  if (st.approve) s.had = s.acted = true; // the person acts in another app; what follows is watched for
  if (!st.empty) s.unsure = false;
  if (s.forcedScreen || (st.empty && (s.unsure || !(s.had && s.acted)))) st.step = "screen";
  // Which step this is: the same as long as one of its boxes is there. A box covered for a moment by a list, or a
  // CAPTCHA that is solved, makes no new one.
  const boxes = st.fields.filter((f) => f.kind !== "captcha"), ids = boxes.map((f) => f.fid + f.kind), page = st.since + "|" + st.url.split("#")[0] + (st.pad ? "|pad" : ""), h = s.here;
  if (h && h.page === page && (h.hard || !st.hard) && (ids.length || h.ids.size ? ids.some((i) => h.ids.has(i)) : h.hard === st.hard)) { ids.forEach((i) => h.ids.add(i)); h.hard = st.hard; }
  else s.here = { n: (h?.n || 0) + 1, page, hard: st.hard, ids: new Set(ids) };
  // Words that were there before anything was sent on this step are no complaint about it. No box at all: the site is
  // working on what was sent, the step may well come back.
  const plain = (t) => t.replace(/\d+/g, "#"); // the time that is left counts down in it
  const ask = ["password", "otp"].find((k) => boxes.some((f) => f.kind === k)) || boxes.map((f) => f.kind + f.label).join("|");
  if (ask && !st.few && s.asked !== st.host + ask) { s.asked = st.host + ask; s.sentHere = false; } // another step: what was sent before is over
  const news = st.alerts.map((a) => plain(a.t));
  // Sent back to the login because the code was wrong: that is said on the next step, and is a complaint there too.
  if (ask && !s.sentHere) { s.calmWords = st.alerts.filter((a) => !(s.acted && FAILED.test(a.t))).map((a) => plain(a.t)); s.calmOn = st.since; }
  // Taken away and said again: said about what was sent now.
  else if (ask && s.calmOn === st.since) s.calmWords = s.calmWords.filter((w) => news.includes(w));
  const fresh = ask && st.alerts.find((a) => !s.calmWords?.includes(plain(a.t)));
  st.calm = !fresh || (SENT.test(fresh.t) && !FAILED.test(fresh.t));
  st.alert = (fresh || st.alerts.find((a) => a.seen && !a.soft))?.t || "";
  // A complaint that fades away by itself stays on the phone until the person has done something again.
  if (!st.calm) s.bad = { n: s.here.n, at: s.actedAt, t: st.alert };
  else if (s.bad?.n === s.here.n && s.bad.at === s.actedAt) { st.alert = s.bad.t; st.calm = false; }
  s.kinds = Object.fromEntries(st.fields.map((f) => [f.fid, f]));
  s.login = st.login && { ...st.login, url: st.url };
  s.words = saidOn(st);
  firstLook(s, st);
  st.sig = JSON.stringify([st.url, st.step, st.empty, plain(st.alert), st.calm, !!st.login?.pass, st.approve, st.blocked, st.fields.map((f) => [f.fid, f.label, f.kind]), !!s.unsure, !!st.pad]);
  return st;
}

const FAILED = /맞지 ?않|틀렸|틀린|잘못(된|했|되었| 입력했| 입력하셨)|(일치|유효|올바르|가능)하지 ?않|올바르지|않습니다|않았|못했|틀려|다시 ?(로그인|입력|시도|확인)|실패|만료(됐|되|된)|초과(했|하|되|된)|없는 (계정|아이디|회원|번호)|찾을 수 없|incorrect|wrong|invalid|expired|fail|n.t (match|work|find|recogni|verify)|not (match|recogni|valid|correct|found)|try again|unable/i;
const SENT = /보냈|보내 ?드|(발송|전송|로그인|인증|확인|등록|변경)(이|을|를)? ?(했|하였|되었|됐|완료)|\bsent\b|success/i;

const news = (t) => SENT.test(t) && !FAILED.test(t); // "we have sent the code": no complaint

async function show(s, st, extra = {}) {
  if (s.done) return;
  s.site = { url: st.url, host: st.host, title: st.title };
  s.shown = st.sig;
  const { sig, empty, step, fields, ready, url, pending, proof, few, words, size: _, auto, hard, since, alerts, asks, rich, login, ...view } = st;
  // "Sign in automatically next time" stands under the site's login page. As the person
  // left it, or else as it is kept already. Not beside a CAPTCHA or a choice to make: they want the person each time.
  const site = login?.pass && !login.choose && !hard && !st.fields.some((f) => f.kind === "captcha") ? siteOf(url) : null;
  if (site && s.keepSite !== site) { s.keepOn = await vault.get(site).then((i) => !!i, () => null); s.keepSite = site; }
  if (site && s.keepOn !== null) view.keep = s.keepOn ? "on" : "off";
  if (!s.phone?.open) return;
  // Another site than before (a login or payment page elsewhere): said out loud, not only in the address line.
  const page = s.tab + st.url.split("#")[0];
  if (page !== s.pageShown) { s.pageShown = page; s.pageNo = (s.pageNo || 0) + 1; } // another page: seen whole again
  const moved = s.hostShown && s.hostShown !== st.host ? st.host : "";
  s.hostShown = st.host;
  // A new step (or a phone that just joined): the part of the page with the work is enlarged, once. The rest is up to
  // the fingers; a phone that was only cut off for a moment knows the number and leaves its picture as it is.
  if (s.phone.aimedAt !== s.here.n) {
    view.part = await aim(s, st.since);
    if (s.aimKey !== s.here.n) { s.aimKey = s.here.n; s.aim = (s.aim || 0) + 1; }
    s.phone.aimedAt = s.here.n;
  }
  view.aim = s.aim;
  view.back = !!(await earlier(s));
  if (s.done) return; // "I'm done" was pressed meanwhile: the phone stays on that
  // The site's own window with a message is closed at once, so it is not on the picture: said beside it.
  await push(s, { t: "state", ...view, page: s.pageNo, moved, alert: s.said || st.alert, calm: s.said ? news(s.said) : st.calm, ...(s.said ? { note: s.said } : {}), ...extra });
  s.said = "";
  if (s.done) return;
  // Only then the pictures: the phone covers the picture when it hears of the step, and a still page sends just one.
  await startLive(s);
  if (s.live) await places(s);
}

async function aim(s, since) {
  const t = await tabOf(s), stay = s.handled === since, still = s.here.touched && s.aimKey === s.here.n, part = await t.eval(AIM_JS(stay, still), 2000).catch(() => null);
  if (!part?.frame) return part;
  // A payment window in a frame, too wide for the phone: the part of it with the work. Not in a second: seen whole.
  const within = async () => {
    const h = await hit(s, t, part.x + part.w / 2, part.y + part.h / 2, false);
    if (h.t === t && h.frameId === t.id) return null;
    await h.t.eval(STATE_JS, 1000, h.frameId);
    const p = await h.t.eval(AIM_JS(stay, still), 1000, h.frameId);
    return p && !p.all && { ...p, x: p.x + h.x, y: p.y + h.y, fx: p.fx + h.x, fy: p.fy + h.y, nx: p.nx + h.x, vw: part.vw, vh: part.vh };
  };
  return (await Promise.race([within().catch(() => null), new Promise((r) => setTimeout(r, 1000))])) || part;
}
// The person has touched the page: from now on nothing scrolls it, or moves the enlarged part, by itself.
function touched(s) { if (s.here) { s.here.touched = true; s.handled = +s.here.page.split("|")[0]; } }

// The page before this one in the tab, but never further back than where the link began: that is the agent's work.
async function earlier(s) {
  const h = await s.cdp?.send("Page.getNavigationHistory", {}, 2000).catch(() => null);
  if (!h?.entries) return null;
  if (s.began?.tab !== s.tab) s.began = { tab: s.tab, at: h.currentIndex };
  const e = h.currentIndex > s.began.at && h.entries[h.currentIndex - 1];
  return e && isWeb(e.url) ? e : null;
}

async function places(s) {
  const { list, ...real } = (await (await tabOf(s)).eval(`({ width: innerWidth, height: innerHeight, list: ${PLACES_JS} })`, 2000).catch(() => null)) || {};
  if (list) s.real = real; // the window may have changed at the computer
  const key = JSON.stringify(list);
  if (!list || key === s.phone?.placesKey) return;
  const moved = !!s.phone?.placesKey && s.phone.aimedAt === s.here?.n && !s.here.touched && (s.here.again = (s.here.again || 0) + 1) < 6;
  if (s.phone) s.phone.placesKey = key;
  await push(s, { t: "places", list });
  // A banner that came late has pushed the boxes away, or the window has another size: the enlarged part goes along.
  if (moved) await push(s, { t: "aim", aim: ++s.aim, part: await aim(s, +s.here.page.split("|")[0]) });
}

// What the phone should show for this page when it joins.
async function sendState(s) {
  // The link lay unopened for a while: the login page may have expired, so the address the agent gave is opened again.
  // Never for a tab the agent handed over in the middle of something (--match, --tab), and only before anyone used it.
  if (s.first && s.openUrl && Date.now() - s.loadedAt > STALE) {
    log("page waited long; loading it again");
    await (await tabOf(s)).send("Page.navigate", { url: s.openUrl }, 20000).catch(() => {});
    s.loadedAt = Date.now();
    s.first = false;
    if (s.auto && (await signIn(s)) === "done") { finish(s, "done"); return push(s, { t: "done" }); }
  }
  s.first = false;
  // A tab that is still loading (just opened by ask --open) reads as "nothing to fill": wait for it first.
  for (let i = 0; i < 40; i++) {
    const r = await (await tabOf(s)).eval(`[document.readyState, location.href]`, 2000).catch(() => null);
    if (r && r[0] !== "loading" && r[1] !== "about:blank") break;
    await sleep(200);
  }
  let st = await readState(s);
  for (let i = 0; i < 10 && st.step === "screen" && st.auto; i++) { await sleep(300); st = await readState(s); } // a check that often passes by itself
  if (st.step !== "none") await show(s, st); // "none": the login just ended, watch() says so
  watch(s);
}

// ---- signing in with a login the user chose to keep --------------------------------------------------------------
// The boxes of the page's login (loginOf in page.mjs), or null: the person does it.
const loginBoxes = (s, st) => (st.login?.pass ? { pass: s.kinds[st.login.pass], user: s.kinds[st.login.user] || null } : null);
const pathIn = (u) => { try { return new URL(u).pathname; } catch { return ""; } };

// "done": signed in, no link needed. "rest": something only the person can do is left (a code, a CAPTCHA, an approval).
// "wrong": the site did not take the login; it is not tried again until the user gives a new one, so an account is
// never locked by repeated tries. "gone": the window closed. "": nothing was typed. Values are never logged or returned.
async function signIn(s) {
  if (!vault.any) return "";
  let sent = "", at = 0, sig = null, since = 0, before = "", from = "", site = null, userDone = false, both = false;
  const end = Date.now() + 40000;
  let began = 0; // when the login was typed in
  const t = await tabOf(s);
  while (Date.now() < end) {
    await sleep(250);
    if (s.dialog) return sent ? "rest" : ""; // the site asks something: the person answers
    const st = await readState(s).catch(() => null);
    if (!st && t.closed && (await browserOf(s).openNow().catch(() => null))?.every((x) => x.targetId !== s.tab)) return "gone";
    if (!st) continue;
    if (st.sig !== sig) { sig = st.sig; since = Date.now(); continue; }
    const still = Date.now() - since, boxes = loginBoxes(s, st), alert = s.said || (st.alert !== before ? st.alert : "");
    if (!sent) {
      if (!st.ready || still < 400) { if (Date.now() - end > -25000) return ""; continue; }
      if (st.hard || st.login?.choose || st.fields.some((f) => f.kind === "captcha")) return "";
      const item = await vault.get(siteOf(st.url)).catch((e) => (log("saved logins not readable: " + e.message), null));
      if (!item || item.bad || (site && site !== siteOf(st.url))) return "";
      // An id alone is typed only on the very page where the user typed it: elsewhere it may be a newsletter box.
      const idOnly = !userDone && st.login && !boxes && item.user && item.idPath === pathIn(st.url);
      if (!boxes && !idOnly) { if (userDone && still < 8000) continue; return ""; }
      site = siteOf(st.url); before = st.alert; from = st.url; s.said = ""; both = !!boxes?.user;
      const list = idOnly ? [[s.kinds[st.login.user], item.user]] : [...(boxes.user && item.user && boxes.user.value !== item.user ? [[boxes.user, item.user]] : []), [boxes.pass, item.pass]];
      began = Date.now();
      if (!(await typeIn(s, t, list, new URL(site).host))) return "";
      acted(s);
      if (idOnly) { userDone = true; sig = null; continue; }
      sent = "yes"; at = Date.now(); sig = null;
      continue;
    }
    // The same login once more, or one password and a complaint. Two or three: a new password is wanted. With a CAPTCHA
    // and no word about the password, that is what the site wants.
    const wrong = alert && FAILED.test(alert);
    if ((boxes ? !!boxes.user === both || alert : alert && st.fields.filter((f) => f.kind === "password").length === 1) && (!st.hard || wrong)) {
      // Without a word from the site the login is wrong only when the site is no longer working on it.
      if ((alert && still > 1000) || (Date.now() - at > 12000 && (alert || (!st.pending && t.quiet(800) && !t.waits(began))))) {
        await vault.spoil(site).catch(() => {});
        await t.eval(CLEAR_JS, 2000).catch(() => {});
        s.said = "저장된 비밀번호로는 로그인되지 않았어요. 지금 쓰는 비밀번호를 넣어 주세요.";
        return "wrong";
      }
      continue;
    }
    if (still < 1500 || !st.ready || st.pending || !t.quiet(800)) continue;
    if (st.hard || st.approve || st.blocked || st.asks === 2 || st.fields.some((f) => f.secret) || wrong) return "rest";
    if (st.proof || st.url.split("#")[0] !== from.split("#")[0]) return "done"; // a choice or a button to go on: the agent can do that
    if (still > 3500) return "rest"; // no evidence: the person looks
  }
  return sent ? "rest" : "";
}

// ---- following the page ----------------------------------------------------------------------------------------
// While a phone is connected the page is looked at again and again: a slow login that moves on by itself, a login
// window that opens or closes, a page that stops answering. Every 400 ms just after the user did something, else 2 s.
function watch(s) {
  clearInterval(s.watch);
  s.watching = true;
  s.watch = setInterval(() => {
    if (s.looking || s.dialog || s.busy || s.done) return; // goes on without the phone: it is in another app for the approval
    if (Date.now() - (s.actedAt || 0) > 8000 && Date.now() - (s.lookedAt || 0) < 2000) return;
    s.looking = true;
    s.lookedAt = Date.now();
    look(s).catch((e) => log("look failed: " + e.message)).finally(() => { s.looking = false; });
  }, 400);
  s.watch.unref?.();
}

function acted(s) { s.said = ""; s.shut = false; s.sentHere = s.acted = true; s.unsure = false; s.back0 = false; s.actedAt = Date.now(); s.same = 0; s.lastSig = null; }

const LOOK = "화면을 보고, 다 됐으면 '다 했어요'를 눌러 주세요. 할 일이 남았으면 이어서 하면 돼요.";
async function look(s) {
  if (await followWindows(s)) return;
  let st;
  try { st = await readState(s); s.misses = 0; s.hangs = false; } catch (e) {
    if (s.dialog || s.done || !s.phone?.open) { s.misses = 0; return; }
    if (!/TIMEOUT/.test(e.message)) return; // moving to another page: look again
    if (s.live) s.shown = null; // what is said now goes with the next good look
    // Sent, and the site has not answered yet: nothing is frozen, and a new tab would only lose the way so far.
    if (s.cdp?.leaving && Date.now() - s.cdp.leaving < 60000) {
      if (!s.hangs) push(s, { t: "busy", text: "사이트의 답을 기다리고 있어요. 잠시만 기다려 주세요." });
      s.hangs = true; s.misses = 0;
      return;
    }
    // Not answering. Once: say so. Twice: replace the tab (a page busy for a moment keeps what the user typed).
    s.misses = (s.misses || 0) + 1;
    if (s.misses === 1) return push(s, { t: "busy", text: "화면이 멈춰서 다시 불러오고 있어요. 잠시만 기다려 주세요." });
    s.misses = 0;
    return reopen(s);
  }
  if (s.done) return;
  if (s.live && Date.now() - s.lastFrame >= 4000) film(s, s.cdp).catch(() => {});
  if (st.sig !== s.lastSig) { s.lastSig = st.sig; s.same = 0; s.sameAt = Date.now(); return; } // still changing
  s.same++;
  const since = Date.now() - (s.actedAt || 0);
  // The site asks for that very login again and says that something was wrong, or still asks for it seconds later: it did
  // not go through, so there is nothing to keep or drop.
  if (s.keep && !st.hard && st.login?.pass && siteOf(st.url) === s.keep.site && (st.calm ? !!st.login.user === s.keep.both : saidOn(st) !== s.keep.said) && (!st.calm || (since > 3000 && !st.pending && s.cdp.quiet(400)))) refused(s);
  // The fields the user worked on are gone. That alone is not "done": the site may be thinking, or the next step may be
  // on its way. Done needs a page that has come to rest and evidence that it went through; without evidence the
  // person decides, on the live screen.
  if (st.empty && s.had && s.acted && !s.undone) {
    if (s.unsure && st.sig === s.shown) return; // said already
    const still = Date.now() - s.sameAt;
    // A page that keeps asking its server for news is never quiet: the evidence and five still seconds will do.
    if (!st.ready || st.pending || (!s.cdp.quiet(800) && !(st.proof && still > 5000))) {
      if (still > 12000 && s.phone?.open) { s.unsure = true; return show(s, { ...st, step: "screen" }, { calm: true, note: "사이트가 오래 걸리고 있어요. 화면을 보고 다 됐으면 '다 했어요'를 눌러 주세요." }); }
      return;
    }
    const elsewhere = s.typedHost && s.typedHost !== st.host && st.size > 100; // back on the site that asked for the login
    if (still >= 1500 && (st.proof || ((elsewhere || s.back0) && !st.rich))) {
      s.site = { url: st.url, host: st.host, title: st.title };
      finish(s, "done");
      return push(s, { t: "done", host: st.host, kept: !!s.keep?.on });
    }
    if (still >= 2500 && s.phone?.open) { s.unsure = true; return show(s, { ...st, step: "screen" }, { calm: true, note: LOOK }); }
    return;
  }
  if (s.live) await places(s);
  if (st.sig !== s.shown) return show(s, st);
  // By all signs the login went through, but there are boxes on the page, or it seems to ask for something: the person
  // says whether that was all.
  if (s.acted && st.proof && st.step === "screen" && !st.hard && !st.approve && !st.blocked && !s.said && !st.alert && s.hinted !== s.here.n) { s.hinted = s.here.n; return show(s, st, { calm: true, note: LOOK }); }
}

// "Log in with ..." often opens its own window. Follow the window this tab opened, and come back when it closes.
// True: the tab is another one now, or the link has ended because there is none left.
const followWindows = (s) => (s.following ||= follow(s).finally(() => { s.following = null; }));
async function follow(s) {
  const all = await browserOf(s).targets();
  if (s.done) return true;
  const child = all.find((t) => t.openerId === s.tab && t.targetId !== s.tab && (isWeb(t.url) || t.url === "about:blank") && !(s.seen ||= []).includes(t.targetId));
  let to = null;
  if (child) { s.entered = true; s.seen.push(child.targetId); (s.back ||= []).push(s.tab); to = child.targetId; }
  else if (!all.some((t) => t.targetId === s.tab)) {
    while (s.back?.length && !to) { const b = s.back.pop(); if (all.some((t) => t.targetId === b)) to = b; }
    if (!to) {
      const from = all.find((t) => t.targetId === s.opener);
      if (from) s.from = { id: from.targetId, url: from.url };
      log(`the tab was closed${from ? "; another page had opened it" : ""}`);
      await push(s, from && s.acted ? { t: "end", why: "window-closed" } : { t: "error", code: "tab-gone" });
      finish(s, from ? "closed" : "failed", "tab-closed");
      return true;
    }
    s.back0 = !s.shut; // the login window closed itself after the user worked in it
  }
  if (!to) return false;
  await stopLive(s);
  s.cdp?.close();
  s.cdp = null;
  s.frames = null;
  s.tab = to;
  s.lastSig = null;
  saveSessions();
  return true;
}

// A tab can also close while nobody looks at it: before the phone comes, or just as it comes. Without this the agent
// waited on for a link that could no longer be used. Two looks in a row, so that one odd answer ends nothing.
async function stillOpen(s) {
  const all = await browserOf(s).openNow();
  if (!all || s.watching || s.done) return;
  if (all.some((t) => t.targetId === s.tab)) { s.missed = 0; return; }
  // The extension in the user's browser forgets its tabs when it is loaded anew; the tab itself may well be there.
  if (s.at && (await browserOf(s).adopt({ id: s.tab }).catch(() => [])).length) return;
  if ((s.missed = (s.missed || 0) + 1) >= 2) await followWindows(s);
}
setInterval(() => {
  for (const s of sessions.values()) {
    if (s.watching || s.checking || s.busy || !alive(s)) continue; // watch() looks for itself
    s.checking = true;
    stillOpen(s).catch(() => {}).finally(() => { s.checking = false; });
  }
}, 1500).unref();

// Something the phone asked for failed because the tab was gone. True when that is taken care of: the link has ended,
// or the phone goes on in the page that had opened the window. The news of a closing can be ahead of the list of tabs.
async function lost(s) {
  const tab = s.tab;
  for (let i = 0; i < 6; i++) {
    if (s.done || s.reopening) return true;
    if (s.tab !== tab || (await followWindows(s).catch(() => false))) {
      if (!s.done && !s.watching) await sendState(s);
      return true;
    }
    await sleep(250);
  }
  return false;
}

// The tab is stuck: open the same address in a new one and tell the phone what was lost.
const reopen = (s) => { s.reopening = true; return openAnew(s).finally(() => { s.reopening = false; }); };
async function openAnew(s) {
  log("tab not answering; reopening it");
  const url = s.site?.url, before = s.asked;
  if (!isWeb(url)) return;
  s.cdp?.close();
  s.cdp = null;
  s.live = false;
  // Close the stuck tab first: a new tab on the same site could otherwise land in the same hung renderer.
  await fetch(`http://127.0.0.1:${browserOf(s).port}/json/close/${s.tab}`).catch(() => {});
  await sleep(500);
  s.tab = (await browserOf(s).open(url, true, s.profile)).id;
  saveSessions();
  s.forcedScreen = false;
  s.acted = false;
  let st = null;
  for (let i = 0; i < 25 && !(st?.ready && st.url !== "about:blank"); i++) { await sleep(300); st = await readState(s).catch(() => null); }
  if (!st) return;
  await show(s, st, { calm: true, note: before !== s.asked ? "화면이 멈춰서 같은 페이지를 새로 열었어요. 하던 단계가 처음으로 돌아갔어요. 다시 해 주세요." : "화면이 멈춰서 같은 페이지를 새로 열었어요. 넣던 내용이 있으면 다시 넣어 주세요." });
}

// ---- live screen (all that a person does is done here) -------------------------------------------------
async function startLive(s) {
  if (s.live && s.cdp && !s.cdp.closed) { if (!s.phone?.lastShot) await film(s, s.cdp); return; } // a phone that just joined
  const t = await tabOf(s);
  s.live = true;
  if (s.phone) s.phone.lastShot = null;
  await measure(s, t);
  await film(s, t);
}

// The page is filmed as it is: neither its window nor its screen is touched, so a site looks and behaves as always.
// Making it bigger to read is done on the phone, with the picture alone.
async function measure(s, t) { s.real = await t.eval("({ width: innerWidth, height: innerHeight })", 2000); }
// Chrome only sends a picture when something changes, and one at the start. Never a screenshot in between: taking one
// changes the window's size and sharpness for a moment, which flickers on the phone.
async function film(s, t) {
  s.lastFrame = Date.now();
  await t.send("Page.stopScreencast", {}, 3000).catch(() => {});
  await t.send("Page.startScreencast", { format: "jpeg", quality: 55, maxWidth: 2600, maxHeight: 2600 }, 3000);
}

async function stopLive(s) {
  if (s.phone) s.phone.placesKey = null;
  if (!s.live || !s.cdp || s.cdp.closed) { s.live = false; return; }
  s.live = false;
  await s.cdp.send("Page.stopScreencast", {}, 3000).catch(() => {});
}

async function onFrame(s, f) {
  s.cdp?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  if (!s.live) return;
  s.lastFrame = Date.now();
  pushFrame(s, f.data);
}

// ---- what the phone can ask ------------------------------------------------------------------------------------
async function mouse(t, x, y) {
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await t.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
}

const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 };
async function key(t, k) {
  const code = Object.hasOwn(KEYS, k) ? KEYS[k] : 0;
  if (!code) return;
  const base = { key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
  await t.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  if (k === "Enter") await t.send("Input.dispatchKeyEvent", { type: "char", ...base, text: "\r" });
  await t.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}
// A key the person pressed, in the box they are in; see KEY_JS. Home, End and "All" are done without one: on a Mac those
// keys scroll the page.
async function pressKey(s, t, k) {
  const known = Object.hasOwn(KEYS, k), at = s.picked?.t || t, look = (before) => at.eval(KEY_JS(k, before), 1000, s.picked?.frameId).catch(() => null);
  if (!known && !/^(Home|End|All)$/.test(k)) return;
  await look(true);
  if (known) await key(t, k);
  if (k !== "Tab" && k !== "Escape") await look(false);
}
// What is under a point, looking through frames: { t, frameId, info } where t and frameId say where to run code.
async function hit(s, t, x, y, keep = true) {
  let at = { t, frameId: t.id, x: 0, y: 0, info: await t.eval(HIT_JS(x, y, keep), 3000) };
  for (let depth = 0; at.info.kind === "frame" && depth < 4; depth++) {
    x -= at.info.x; y -= at.info.y;
    try {
      const frameId = await at.t.frameOf(at.frameId);
      let ft = at.t;
      let info = await ft.eval(HIT_JS(x, y, keep), 3000, frameId).catch(() => null);
      if (!info) { // a frame from another site runs in its own process
        s.frames ||= new Map();
        ft = s.frames.get(frameId);
        if (!ft || ft.closed) { ft = await browserOf(s).attach(frameId); s.frames.set(frameId, ft); }
        info = await ft.eval(HIT_JS(x, y, keep), 3000);
      }
      at = { t: ft, frameId, x: at.x + at.info.x, y: at.y + at.info.y, info };
    } catch { break; }
  }
  return at;
}
const point = (s, m) => [unit(m.x) * s.real.width, unit(m.y) * s.real.height];
const press = (t, type, x, y, buttons) => t.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });

// One character as a key press: code boxes often listen for keys, not for text.
const UPPER = ")!@#$%^&*(", MARKS = [[";:", 186, "Semicolon"], ["=+", 187, "Equal"], [",<", 188, "Comma"], ["-_", 189, "Minus"], [".>", 190, "Period"], ["/?", 191, "Slash"], ["`~", 192, "Backquote"], ["[{", 219, "BracketLeft"], ["\\|", 220, "Backslash"], ["]}", 221, "BracketRight"], ["'\"", 222, "Quote"]];
async function typeKey(t, c) {
  const up = c.toUpperCase(), n = /[0-9]/.test(c) ? +c : UPPER.indexOf(c), mark = MARKS.find((m) => m[0].includes(c));
  const [vk, code, shift] = /[A-Z]/.test(up) ? [up.charCodeAt(0), "Key" + up, c === up] : n >= 0 ? [48 + n, "Digit" + n, !/[0-9]/.test(c)] : mark ? [mark[1], mark[2], c === mark[0][1]] : [0, "", false];
  const base = { key: c, ...(vk ? { code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 } : {}) };
  await t.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, text: c, unmodifiedText: c });
  await t.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

const unit = (n) => Math.min(1, Math.max(0, Number(n) || 0));

// Types into the page's boxes and sends the form. Nothing is typed unless every field is still the one that was seen,
// and each is checked again right before its text goes in. false: the page changed. Never logged.
async function typeIn(s, t, list, host) {
  const focus = (f) => t.eval(FOCUS_JS(f.fid, host, f.kind), 5000);
  for (const [f] of list) if ((await focus(f)).no) return false;
  s.typedHost = host;
  for (const [f, v] of list) {
    const at = await focus(f);
    if (at.no) return false;
    await mouse(t, at.x, at.y);
    if ((await focus(f)).no) return false;
    await t.send("Input.insertText", { text: v });
  }
  const last = list.at(-1)[0];
  const b = await t.eval(SUBMIT_JS(last.fid, last.kind), 5000).catch(() => null);
  if (b) await mouse(t, b.x, b.y);
  else await key(t, "Enter");
  return true;
}

// What the person sends off, and whether nod may keep it ("sign in automatically
// next time"; null: they were not asked). Held in memory until the login is through.
function remember(s, url, user, pass, on) {
  const site = siteOf(url);
  if (pass === null) { if (site && user) s.who = { site, user, idPath: pathIn(url) }; return; } // the id alone: the password comes next
  const who = s.who?.site === site ? s.who : null;
  // A password alone, after a login with its id has gone through: asked once more, or for something else.
  if (!user && s.keep?.both && s.keep.site === site) return;
  s.keep = site && { site, on, both: !!user, said: s.words, item: { user: user || who?.user || "", idPath: who?.idPath, pass } };
}
const saidOn = (st) => st.since + st.alert;
function refused(s) {
  if (s.keep.both) s.who = { site: s.keep.site, user: s.keep.item.user }; // the password alone may be asked for again
  s.keep = null;
}
// On the site's own page: looked at right before what may send it off, for the site may empty its boxes then.
async function noteLogin(s, t) {
  const l = s.live && s.login, v = l && (await t.eval(LOGIN_JS(l), 2000).catch(() => null));
  if (v && (l.pass ? v.pass : v.user)) remember(s, l.url, v.user, l.pass ? v.pass : null, s.keepOn);
}
// Right before something is pressed there. Another way in ("Log in with Google", a QR code, a new password), or none after
// all: what stands in the boxes is not what the person gets in with.
const CANCEL = /^(취소|닫기|cancel|close|[x×✕])$/i;
const WAY = /다른 (방법|계정|아이디)|qr|큐알|일회용|간편 ?로그인|지문|패스키|passkey|인증서|\bsso\b|another|other (way|account)|instead|비회원|guest|찾기|잊|forgot|reset|재설정|가입|sign ?up|register|(?<!이메일|메일|아이디|비밀번호|번호)(으로|로) ?(로그인|시작|계속)|with (?!e-?mail|(your )?password)/i;
const FIRMS = Object.fromEntries(`구글 google 카카오 kakao 네이버 naver 애플 apple 페이스북 facebook 마이크로소프트 microsoft 깃허브 github 토스 toss 페이코 payco`.match(/\S+ \S+/g).map((x) => x.split(" ")));
const FIRM = new RegExp(`(?<![가-힣])(${Object.keys(FIRMS).join("|")})|\\b(${Object.values(FIRMS).join("|")})\\b`, "i");
function otherWay(s, { word = "", own }) {
  const f = FIRM.exec(word)?.[0].toLowerCase(), firm = f && (FIRMS[f] || f);
  return CANCEL.test(word) || (!!firm && !s.site?.host.includes(firm)) || (!own && WAY.test(word));
}
async function pressing(s, t, info) {
  if (otherWay(s, info)) s.keep = null;
  else if (info.sends) await noteLogin(s, t);
  acted(s);
  s.shut = CANCEL.test(info.word || "");
}

// What is typed is meant for the site the phone showed when the box was tapped. The page may have gone to another one
// since, with the cursor in a box there: nothing goes in before the person, who sees the new address, has tapped again.
// Asked of the browser, not of the page: it answers also while the page is busy.
async function sameSite(s, t, m) {
  s.typeHost ??= String(m.host ?? s.hostShown ?? "");
  const h = await t.send("Page.getNavigationHistory", {}, 3000);
  let host = "";
  try { host = new URL(h.entries[h.currentIndex].url).host; } catch {}
  if (host === s.typeHost) return true;
  await push(s, { t: "focus", field: false });
  return false;
}

async function handle(s, m, conn) {
  const t = await tabOf(s);
  switch (m.op) {
    case "keep":
      s.keepOn = m.on === true;
      if (s.keep) s.keep.on = s.keepOn; // on its way already
      return;
    case "back": {
      const e = s.live && (await earlier(s));
      if (!e) return;
      acted(s);
      s.acted = s.had = false; // going back is no sign of being done, whatever that page looks like
      return t.send("Page.navigateToHistoryEntry", { entryId: e.id }, 5000);
    }
    case "tap": {
      if (!s.live) return;
      const [x, y] = point(s, m), h = await hit(s, t, x, y);
      s.picked = h;
      s.typeHost = String(m.host ?? s.hostShown ?? "");
      if (!h.info.text) enter(s); // a button, a link, a key of a keypad drawn on the page
      // A list or a calendar opens as a window of the computer, which the phone cannot see: use the phone's own.
      if (h.info.kind === "select" || h.info.kind === "date") return push(s, { t: "pick", ...h.info });
      await pressing(s, t, h.info);
      await press(t, "mouseMoved", x, y, 0);
      await press(t, "mousePressed", x, y, 1);
      await sleep(Math.min(250, Math.max(40, Number(m.ms) || 60))); // as long as the finger was down
      await press(t, "mouseReleased", x, y, 0);
      await sleep(120);
      if (s.dialog) return;
      places(s).catch(() => {});
      // A button that leads on: until the next page is there nothing answers, and the person may say something meanwhile.
      if (h.info.sends) return void h.t.eval(FOCUSED_JS, 3000, h.frameId).catch(() => ({ field: false })).then((f) => push(s, { t: "focus", i: m.i, ...f })).catch(() => {});
      if (h.info.kind === "frame" && s.at === "ego") return push(s, { t: "focus", i: m.i, ...(await h.t.send("Nod.fieldInFrame", { frameId: await h.t.frameOf(h.frameId) }, 3000).catch(() => ({ unsure: true }))) });
      const f = await h.t.eval(FOCUSED_JS, 3000, h.frameId).catch(() => ({ field: false }));
      s.cell = f.cell;
      return push(s, { t: "focus", i: m.i, ...f });
    }
    case "pick":
      if (s.picked) { acted(s); await s.picked.t.eval(PICK_JS(m.value), 3000, s.picked.frameId); }
      return;
    // A finger that moves: drags what can be dragged (a slider puzzle), scrolls everything else, as on any phone.
    // Holding still first ("hold") presses the button down, so anything can be dragged or long-pressed.
    case "down": {
      if (!s.live) return;
      const [x, y] = point(s, m);
      touched(s);
      s.finger = { x, y, sx: x, sy: y, drag: (await hit(s, t, x, y)).info.kind === "drag", pressed: false };
      if (s.finger.drag) return push(s, { t: "drag" }); // the finger moves this, not the enlarged picture
      return;
    }
    case "hold": case "move": {
      const f = s.finger;
      if (!s.live || !f) return;
      const [x, y] = m.op === "hold" ? [f.x, f.y] : point(s, m);
      if (!f.pressed && (f.drag || m.op === "hold")) {
        await press(t, "mouseMoved", f.sx, f.sy, 0);
        await press(t, "mousePressed", f.sx, f.sy, 1);
        f.pressed = true;
        enter(s);
      }
      if (f.pressed) await press(t, "mouseMoved", x, y, 1);
      else await t.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: f.sx, y: f.sy, deltaX: f.x - x, deltaY: f.y - y });
      f.x = x; f.y = y;
      return;
    }
    case "up": {
      const f = s.finger;
      s.finger = null;
      if (f && !f.pressed) setTimeout(() => places(s).catch(() => {}), 250);
      if (!f?.pressed) return;
      await pressing(s, t, f.drag ? {} : (await hit(s, t, f.x, f.y)).info);
      return press(t, "mouseReleased", f.x, f.y, 0);
    }
    case "edit": // what changed in the phone's own text box: some characters taken off the end, some added
      if (!s.live) return;
      touched(s);
      s.said = "";
      if (!(await sameSite(s, t, m))) return;
      if (m.blind) { // typed without a tap before: into the box that has the cursor on the page, if there is one
        s.picked = null;
        const f = await t.eval(FOCUSED_JS, 3000).catch(() => ({ field: false }));
        s.cell = f.cell;
        await push(s, { t: "focus", ...f });
        if (!f.field) return;
      }
      for (let i = Math.min(200, Number(m.del) || 0); i > 0; i--) await pressKey(s, t, "Backspace");
      // Letters and digits as key presses: boxes that move on to the next one often listen for keys, not for text.
      if (/^[!-~]{1,12}$/.test(m.s || "")) {
        const whole = m.s.length > 3 && (s.cell || /^\d{4,8}$/.test(m.s)); // at once: the cursor needs a moment to move on
        for (const [i, c] of [...m.s].entries()) {
          if (s.cell || (whole && !i)) await (s.picked?.t || t).eval(ROOM_JS(whole && !i), 1000, s.picked?.frameId).catch(() => {});
          await typeKey(t, c);
          if (whole) await sleep(70);
        }
      }
      else if (m.s) await t.send("Input.insertText", { text: String(m.s).slice(0, 1000) });
      return;
    case "file":
      return upload(s, m, conn);
    case "key":
      if (!s.live || !(await sameSite(s, t, m))) return;
      if (m.k === "Enter") { await noteLogin(s, t); acted(s); }
      touched(s);
      return pressKey(s, t, String(m.k));
    case "scroll":
      if (s.live) await t.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: s.real.width / 2, y: s.real.height / 2, deltaX: 0, deltaY: Math.max(-2000, Math.min(2000, Number(m.dy) || 0)) });
      return;
    case "done":
      if (s.keep && s.login?.pass && (await t.eval(LOGIN_JS(s.login), 1500).catch(() => null))?.asked) s.keep = null; // the login stands there still
      finish(s, "done");
      return push(s, { t: "done", kept: !!s.keep?.on });
    case "cant":
      return s.blocked ? finish(s, "failed", s.blocked) : finish(s, "cancelled", "user");
  }
}

// A file or photo picked on the phone, in pieces: { i, n, name, data, end }. Kept in a private folder only until the
// site has it (removed ten minutes after the link ends, and at every start).
const UPLOADS = join(DIR, "uploads");
async function upload(s, m, conn) {
  const c = s.chooser;
  if (!c || !conn.open) return;
  if (m.cancel) { s.chooser = null; s.up = null; return; }
  // Cut off half-way, the phone sends everything again on its next connection.
  if (s.up?.conn !== conn) s.up = { conn, files: [], size: 0 };
  if (!s.uploads) { s.uploads = join(UPLOADS, randomBytes(9).toString("hex")); mkdirSync(s.uploads, { recursive: true }); }
  const i = Number(m.i);
  if (!Number.isInteger(i) || i < 0 || (i > 0 && !c.multiple)) return;
  if (i > 20) { s.up = null; s.chooser = null; return push(s, { t: "notice", text: "파일은 한 번에 20개까지 올릴 수 있어요. 나눠서 올려 주세요." }); }
  if (!s.up.files[i]) {
    // eslint-disable-next-line no-control-regex
    const name = String(m.name || "file").normalize("NFC").replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_").replace(/^\.+/, "_").slice(-100) || "file";
    const dir = join(s.uploads, randomBytes(4).toString("hex"));
    mkdirSync(dir);
    s.up.files[i] = join(dir, name);
    writeFileSync(s.up.files[i], "", { mode: 0o600 });
  }
  const data = Buffer.from(String(m.data || ""), "base64");
  s.up.size += data.length;
  if (s.up.size > MAX_UPLOAD) { s.up = null; s.chooser = null; return push(s, { t: "notice", text: "파일이 너무 커요. 50MB보다 작은 파일을 골라 주세요." }); }
  appendFileSync(s.up.files[i], data);
  if (!m.end) return;
  const files = s.up.files.filter(Boolean);
  s.up = null;
  s.chooser = null;
  acted(s);
  await c.cdp.send("DOM.setFileInputFiles", { files, backendNodeId: c.node });
  return push(s, { t: "sent" });
}

// ---- phone connections -----------------------------------------------------------------------------------------
// The more telling name first: an Android phone calls itself Linux too, and an app's browser Chrome.
const kindOf = (ua = "") => {
  const first = (...names) => names.find((n) => ua.toLowerCase().includes(n.toLowerCase()));
  return (first("iPhone", "iPad", "Android", "Macintosh", "Windows", "Linux") || "?").replace("Macintosh", "Mac") + " " + (first("KAKAOTALK", "Telegram", "Line/", "CriOS", "EdgiOS", "FxiOS", "SamsungBrowser", "EdgA", "Edg", "Firefox", "Chrome", "Safari") || "in an app").replace("/", "");
};
const hash = (v) => createHash("sha256").update(String(v)).digest("base64url");
// Which internet connection a phone comes from, as a hash that means something for this one link only. The address is
// Cloudflare's word (it replaces whatever a visitor claims); on any other way in it is unknown. Of an IPv6 address
// only the network's part counts: a phone changes the rest by itself.
function netOf(s, conn) {
  const ip = conn.ip || "";
  if (!ip.includes(":")) return ip && hash(s.id + ip);
  const [a, b] = ip.split("::"), left = a ? a.split(":") : [];
  while (b !== undefined && left.length < 8 - (b ? b.split(":").length : 0)) left.push("0");
  return hash(s.id + left.slice(0, 4).map((x) => parseInt(x, 16) || 0).join(":"));
}

// ---- who may use a link
// s.device is the window that has it, s.used says that it did something there. Opening alone does not keep a link: a
// preview program may open it, or the user moves from KakaoTalk's browser to Safari. The same person also comes back in
// another window: a private tab is a new phone every time, a link tapped again in the chat opens a new tab. So once
// nobody looks at the first window any more, another one may go on: always while the page is as the first one saw it (it
// shows no more than an unused link does); from the same internet connection when something was typed, pressed or
// opened, or when the page has moved on by itself (an approval in an app).
function enter(s) { if (!s.entered) { s.entered = true; saveSessions(); } }
function own(s, conn) {
  const net = netOf(s, conn);
  if (s.device !== conn.device) { s.device = conn.device; s.used = false; s.nets = []; }
  if (net && !s.nets?.includes(net)) s.nets = [...(s.nets || []), net].slice(-6); // from Wi-Fi to mobile data
}

// What tells whether a page has moved on: its address, its fields, and words that only a signed-in page has.
const lookOf = (st) => ({ url: st.url.split("#")[0], fields: st.fields.map((f) => f.kind).join(), words: st.words });
function firstLook(s, st) {
  if (!s.opened || s.entered || (s.start && !(Date.now() - s.startAt < SETTLE))) return;
  const look = lookOf(st);
  s.startAt ||= Date.now();
  if (JSON.stringify(look) !== JSON.stringify(s.start)) { s.start = look; saveSessions(); }
}
async function asItWas(s) {
  if (s.entered || s.done || s.dialog) return false;
  if (!s.start) return !s.used; // nobody has been shown anything yet
  const st = await readState(s).catch(() => null), now = st && lookOf(st);
  return !!now && !s.entered && now.url === s.start.url && now.fields === s.start.fields && now.words.every((w) => s.start.words.includes(w));
}

const looking = async (conn) => !!conn?.open && !conn.away && (await conn.answers(1500));
async function mayUse(s, conn) {
  if (!s.device || s.device === conn.device) return true;
  const first = s.phone, owner = s.device, net = netOf(s, conn);
  const known = () => !!net && !!s.nets?.includes(net);
  const same = await asItWas(s);
  if (same && !s.used) return true;
  if (!same && !known()) return false;
  if (await looking(first)) return false;
  // Someone may have been quicker, or the first window did something after all.
  return s.device === owner && (s.phone === first || !s.phone?.open) && (known() || !s.entered);
}

// The user cannot get back into the window that has the link (it is gone, and this is another internet connection): a
// new link for the same page, as it is. The old one is dead from here on; whoever waits for it now waits for this one.
async function renew(s) {
  const key = newKey(), k = await K.derive(key);
  if (!(await asItWas(s))) s.openUrl = null; // not to be loaded anew: what was done in it would be lost
  s.phone?.close(4000);
  sessions.delete(s.id);
  Object.assign(s, { was: [...(s.was || []), s.id], key, k, id: k.id, created: Date.now(), last: Date.now(), opened: 0, device: null, used: false, nets: null, entered: false, start: null, startAt: 0 });
  sessions.set(s.id, s);
  saveSessions();
  log(`new link for the same page (${origin(s.site?.url)})`);
}

let strangers = 0; // connections that have not proved a key yet

function onPhone(conn) {
  if (strangers >= 40) return conn.close(1013);
  strangers++;
  conn.nonce = randomBytes(18).toString("base64url");
  let cand = null, s = null, inSeq = 0, known = false, q = Promise.resolve();
  const settle = () => { if (!known) { known = true; strangers--; clearTimeout(late); } };
  const late = setTimeout(() => { if (!known) conn.close(1008); }, 15000);
  conn.send(JSON.stringify({ t: "nonce", n: conn.nonce, v: VERSION }));
  const deny = (why) => { conn.send(JSON.stringify({ t: "deny", why })); setTimeout(() => conn.close(4000), 50); };

  async function message(text) {
    if (!conn.open) return;
    if (!cand) { // 1. which link, and proof of its key (one try per connection; the key has 256 bits)
      const h = JSON.parse(text);
      const c = sessions.get(String(h.id));
      if (!c || !(await K.checkProof(c.k, conn.nonce, String(h.proof)))) return deny("expired");
      if (!alive(c) && !(c.done === "done" && Date.now() - c.doneAt < UNDO)) return deny(c.done === "done" ? "done" : c.done ? "finished" : "expired");
      settle();
      cand = c;
      return;
    }
    const { seq, msg } = await K.open(cand.k, "p", conn.nonce, text);
    if (seq <= inSeq) return;
    inSeq = seq;
    if (s && msg.op === "dialog") { answered(conn, msg); return; } // too late: that question is gone
    if (!s) { // 2. which phone
      if (msg.op !== "hello" || !/^[\w-]{20,64}$/.test(msg.device || "")) return conn.close(1008);
      const d = conn.device = hash(msg.device);
      if (!(await mayUse(cand, conn))) { conn.send(await K.seal(cand.k, "c", conn.nonce, 1, { t: "end", why: "other-phone" })); return setTimeout(() => conn.close(4000), 50); }
      if (cand.phone && cand.phone !== conn) cand.phone.close(4001); // the newest page: a reload, or Safari after KakaoTalk
      s = cand;
      s.phone = conn;
      if (s.device && s.device !== d) log("another window goes on with the link");
      own(s, conn);
      if (!s.opened) { s.opened = Date.now(); s.first = true; }
      s.last = Date.now();
      saveSessions();
      // Which kind of device, and four letters that tell whether it is the same one as before: enough to answer "who was that?".
      log(`phone joined (${origin(s.site?.url)}) from ${conn.kind || "?"}, device ${d.slice(0, 4)}`);
      if (s.done) return push(s, { t: "done", kept: !!s.keep?.on });
      push(s, { t: "pong" }); // connected: reading a page that is still loading can take seconds
      if (s.dialog) { s.joining = true; return putQuestion(s); } // the page is stopped by its own question
      return sendState(s);
    }
    if (s.done) {
      if (msg.op !== "reopen" || s.done !== "done" || s.released) return;
      clearTimeout(s.release);
      s.done = false;
      s.last = Date.now();
      s.forcedScreen = s.undone = true; // our guess was wrong: from here the user says when it is over
      conn.lastShot = null; // the phone has put the picture away
      saveSessions();
      return sendState(s);
    }
    if (msg.op === "ping") return push(s, { t: "pong" });
    if (msg.op === "seen") { conn.under = Math.max(0, (conn.under || 0) - 1); return pumpFrames(s, conn); }
    if (msg.op === "away") { conn.away = msg.on === true; return; }
    if (msg.op !== "view" && !(s.used && s.device === conn.device)) { own(s, conn); s.used = true; saveSessions(); }
    if (/^(pick|file|back|done)$/.test(msg.op) || (msg.op === "edit" && msg.s) || (msg.op === "key" && msg.k === "Enter")) enter(s);
    if (!alive(s)) return finish(s, "expired");
    s.last = Date.now();
    s.busy = true;
    try { await handle(s, msg, conn); } finally { s.busy = false; }
  }

  conn.on("message", (text) => {
    // An open confirm() blocks the page and with it the queue, so its answer goes around the queue.
    if (s?.dialog) {
      K.open(s.k, "p", conn.nonce, text).then(({ seq, msg }) => {
        if (seq <= inSeq) return;
        inSeq = seq;
        if (msg.op === "ping") return push(s, { t: "pong" });
        if (msg.op === "seen") { conn.under = Math.max(0, (conn.under || 0) - 1); return pumpFrames(s, conn); }
        if (msg.op === "away") { conn.away = msg.on === true; return; }
        if (msg.op !== "dialog") return;
        const n = answered(conn, msg);
        if (!s.dialog || n !== s.dialog.ask.n) return;
        own(s, conn);
        s.used = true;
        enter(s);
        acted(s);
        answer(s, msg.ok, msg.text);
      }).catch(() => {});
      return;
    }
    q = q.then(() => message(text)).catch(async (e) => {
      if (s && errCode(e) === "tab-gone" && (await lost(s).catch(() => false))) return;
      log(`phone message failed: ${e.message}`);
      if (!cand) return conn.close(1008);
      if (s) push(s, { t: "error", code: errCode(e) }).catch(() => {});
    });
  });
  conn.on("close", () => {
    settle();
    if (s && s.phone === conn) { 
      s.phone = null;
      s.up = null;
      s.hostShown = "";
      if (s.finger?.pressed && s.cdp) press(s.cdp, "mouseReleased", s.finger.x, s.finger.y, 0).catch(() => {});
      s.finger = null;
      stopLive(s).catch(() => {});
    }
  });
}

function errCode(e) {
  const m = String(e.message || e);
  if (/TAB_CLOSED|No target|ATTACH_FAILED/.test(m)) return "tab-gone";
  if (/TIMEOUT/.test(m)) return "slow";
  return "failed";
}

// ---- agent API (127.0.0.1, token, its own port: the tunnel cannot reach it) ----------------------------------------------------
function authed(req) {
  const got = Buffer.from((req.headers.authorization || "").replace(/^Bearer /, ""));
  const want = Buffer.from(control.token);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Read to its end even when it is too long: only then does the answer arrive.
async function body(req) {
  const parts = [];
  let n = 0, o;
  for await (const c of req) if ((n += c.length) <= 4e5) parts.push(c);
  const text = Buffer.concat(parts).toString("utf8");
  if (n > 4e5 || text.length > 1e5) throw Object.assign(new Error("too-long"), { status: 413 });
  try { o = JSON.parse(text || "{}"); } catch {}
  if (!o || typeof o !== "object") throw Object.assign(new Error("bad-request"), { status: 400 });
  return o;
}

function json(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

async function waitTunnel(ms) {
  if (!tunnel) return true;
  const end = Date.now() + ms;
  while (Date.now() < end) { if (tunnel.ready) return true; await sleep(250); }
  return tunnel.ready;
}

// The second way in (Tailscale, when the user has it), opened only while Cloudflare's does not work.
// checked: it was seen working by this run of nod, not only found open from the one before.
let backup = null, opening = null, checked = false, closeAt = 0;
const useBackup = () => backup && checked ? Promise.resolve(backup) : (opening ||= openBackup(DIR, phonePort, log).then((u) => { if (u) { backup = u; checked = true; } return u; }).finally(() => { opening = null; }));

// Links already given that no longer work: the agent's wait returns with the new one to pass on. (The phone's own
// secret was stored for the old address, so the new one starts without.)
function moveLinks(url) {
  for (const s of sessions.values()) {
    if (!alive(s) || !s.base || s.base === url || (backup && s.base === backup)) continue;
    s.base = url; s.device = s.nets = null; s.moved = true;
    if (!s.opened) s.created = Date.now(); else s.last = Date.now();
    for (const w of s.waiters.splice(0)) w();
  }
  saveSessions();
}

// What is asked for the same tab at the same time goes one after the other: two at once would each make a link.
const turns = new Map(); // tab -> the last one in the row
function inTurn(tab, f) {
  const p = (turns.get(tab) || Promise.resolve()).then(f), after = p.catch(() => {}).then(() => { if (turns.get(tab) === after) turns.delete(tab); });
  turns.set(tab, after);
  return p;
}
// The site's own alert or confirm window stops a page until it is answered, and while an agent works there nobody else
// is there to do it. A question gets "cancel": OK is for the user to say. Often it opens only after the command that
// pressed the button has ended, so the tab is looked after a little longer; the next command tells of it.
const lookedAfter = new Map(); // tab -> { t, windows, later }
async function lookAfter(b, tab) {
  const old = lookedAfter.get(tab);
  if (old && !old.t.closed) { clearTimeout(old.timer); return old; }
  const t = await browserOf(b).attach(tab), w = { t, windows: old?.windows || [] };
  t.on("Page.javascriptDialogOpening", (d) => {
    if ([...sessions.values()].some((s) => s.tab === tab && s.cdp && !s.cdp.closed) || signing.has(tab)) return; // the person with the link answers
    const ok = !!d.answered || /^(alert|beforeunload)$/.test(d.type);
    w.windows.push({ type: d.type, text: String(d.message || "").slice(0, 300), ok });
    if (!d.answered) t.send("Page.handleJavaScriptDialog", { accept: ok }).catch(() => {});
  });
  w.later = () => { clearTimeout(w.timer); w.timer = setTimeout(() => { t.close(); if (lookedAfter.get(tab) === w && !w.windows.length) lookedAfter.delete(tab); }, 10000).unref(); };
  lookedAfter.set(tab, w);
  await t.send("Page.enable", {}, 5000).catch(() => {});
  return w;
}
const signing = new Map(); // tab -> a sign-in with a kept login that is going on
let byHand = null;
let usedAt = Date.now();
async function api(req, res, url) {
  if (!authed(req)) return json(res, 403, { error: "forbidden" });
  if (url.pathname !== "/api/status") usedAt = Date.now();
  if (url.pathname === "/api/status") {
    if (url.searchParams.has("quick")) return json(res, 200, { version: VERSION, pid: process.pid }); // only: is nod there?
    return json(res, 200, {
      version: VERSION, pid: process.pid, tunnel: tunnel ? { ready: tunnel.ready, url: tunnel.ready ? tunnel.url : null, protocol: tunnel.protocol, problem: tunnel.ready ? null : tunnel.lastError || null } : "off",
      // Starting it, or fetching it the first time, can take a while: said, not waited for.
      browser: await Promise.race([browser.version().then((v) => v.Browser).catch((e) => "error: " + e.message), sleep(2500).then(() => "starting")]),
      chrome: chrome ? ((await chrome.bridge.answers()) ? "connected" : "not connected") : null,
      others: Object.keys(OTHERS).filter((k) => toolOf(k)).map((k) => ({ at: k, name: OTHERS[k].name, connected: !!others[k]?.connected })),
      sessions: [...sessions.values()].filter(alive).map((s) => ({ id: s.id, host: s.site?.host, opened: !!s.opened, phone: !!s.phone?.open })),
    });
  }
  if (url.pathname === "/api/cdp" || url.pathname === "/api/by-hand" || url.pathname === "/api/page") {
    // While a person types in it, nobody new gets hold of the browser.
    if (!(byHand && url.pathname === "/api/by-hand") && (signing.size || [...sessions.values()].some((s) => !s.released && (alive(s) || s.done) && s.opened))) return json(res, 409, { error: "in-use" });
  }
  if (url.pathname === "/api/by-hand" && req.method === "POST") {
    const b = await body(req);
    if (!isWeb(b.url)) return json(res, 400, { error: "bad-url" });
    // Asked again while the window is open: wait for that one. A second window would disturb the step in the first.
    const again = !!byHand;
    if (!byHand && !b.wait) byHand = browser.byHand(b.url).finally(() => { byHand = null; });
    const open = !!byHand && (await Promise.race([byHand.then(() => false), sleep(Math.min(+b.timeout || 3000, 3000) * 1000).then(() => true)]));
    return json(res, 200, { ok: true, open, again });
  }
  if (byHand && url.pathname !== "/api/status" && url.pathname !== "/api/wait") return json(res, 409, { error: "at-computer" });
  // The folder of the extension for the user's own Chrome, and whether Chrome has it.
  if (url.pathname === "/api/chrome" && req.method === "POST") {
    if (process.env.NOD_BROWSER) return json(res, 503, { error: "browser" });
    const c = await wayToChrome();
    return json(res, 200, { dir: CHROME_EXT, connected: await c.start().then(() => true, () => false) });
  }
  if (url.pathname === "/api/cdp") {
    const browser = browserOf({ at: url.searchParams.get("at") });
    await browser.start();
    return json(res, 200, { port: browser.port, ws: (await browser.version()).webSocketDebuggerUrl });
  }
  // For agents without a browser tool of their own: read the page, take a picture, run a line of JavaScript in it.
  if (url.pathname === "/api/page" && req.method === "POST") {
    const b = await body(req);
    let tab;
    try { tab = await pickTab({ match: b.match, tab: b.tab, at: b.at }); } catch (e) { return json(res, 503, why(e, b)); }
    if (!tab) return json(res, 404, { error: "no-tab", at: b.at });
    if (b.what === "close") {
      const r = await fetch(`http://127.0.0.1:${browserOf(b).port}/json/close/${tab.id}`);
      if (!r.ok) return json(res, 503, { error: "cannot-close" });
      return json(res, 200, { tab });
    }
    // Its question waits for the person who gets the link.
    if ([...sessions.values()].some((s) => s.dialog && s.tab === tab.id)) return json(res, 409, { error: "in-use" });
    const w = await lookAfter(b, tab.id), { t } = w, windows = () => w.windows.splice(0);
    try {
      // A tab behind another one is not drawn, and some sites then never finish opening the next page.
      // That looks like a site that refuses us, so the tab comes to the front.
      await t.send("Page.bringToFront", {}, 5000).catch(() => {});
      if (b.what === "shot") { const jpeg = (await t.send("Page.captureScreenshot", { format: "jpeg", quality: 80 })).data; return json(res, 200, { tab, jpeg, windows: windows() }); }
      const r = await t.send("Runtime.evaluate", { expression: b.what === "run" ? String(b.js) : "document.body ? document.body.innerText : ''", returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) return json(res, 200, { tab, failed: r.exceptionDetails.exception?.description || r.exceptionDetails.text, windows: windows() });
      return json(res, 200, { tab, value: r.result.value ?? null, windows: windows() });
    } finally { w.later(); }
  }
  // Which sites have a kept login (never the login itself), and forgetting them.
  if (url.pathname === "/api/saved") {
    try { return json(res, 200, { list: await vault.list() }); } catch { return json(res, 503, { error: "vault-locked" }); }
  }
  if (url.pathname === "/api/forget" && req.method === "POST") {
    const b = await body(req);
    if (b.all) { await vault.reset(); return json(res, 200, { all: true }); }
    try { return json(res, 200, { n: await vault.forget(b.site) }); } catch { return json(res, 503, { error: "vault-locked" }); }
  }
  if (url.pathname === "/api/open" && req.method === "POST") {
    const b = await body(req);
    if (!isWeb(b.url)) return json(res, 400, { error: "bad-url" });
    let browser, tab;
    try { browser = browserOf(b); tab = await browser.open(b.url, false, b.profile); } catch (e) { return json(res, 503, why(e, b)); }
    await fetch(`http://127.0.0.1:${browser.port}/json/activate/${tab.id}`).catch(() => {});
    return json(res, 200, tab);
  }
  if (url.pathname === "/api/ask" && req.method === "POST") {
    const b = await body(req);
    let tab;
    try { tab = await pickTab(b); } catch (e) { return json(res, 503, why(e, b)); }
    if (!tab) return json(res, 404, { error: "no-tab", at: b.at });
    return inTurn(tab.id, () => giveLink(res, b, tab));
  }
  if (url.pathname === "/api/wait") {
    const s = sessionOf(url.searchParams.get("id"));
    if (!s) return json(res, 404, { status: "unknown" });
    const ms = Math.min(+url.searchParams.get("timeout") || 900, 3600) * 1000;
    if (!s.released && !s.moved) await Promise.race([new Promise((r) => s.waiters.push(r)), sleep(ms)]);
    if (s.moved && !s.released) { s.moved = false; return json(res, 200, { status: "link-changed", link: linkOf(s), tailscale: s.base === backup }); }
    return json(res, 200, { status: s.released ? s.done : "timeout", reason: s.reason || null, others: s.reason ? s.others : undefined, host: s.site?.host || null, tab: s.tab, at: s.at, worked: s.worked, from: s.from });
  }
  if (url.pathname === "/api/cancel" && req.method === "POST") {
    const b = await body(req);
    const s = sessionOf(b.id);
    if (s) finish(s, "cancelled", "agent");
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: "not-found" });
}

async function giveLink(res, b, tab) {
  const browser = browserOf(b);
  // A window another page opened: it may close by itself, and that page is where to look then.
  const all = await browser.targets().catch(() => []), opener = all.find((x) => x.targetId === all.find((y) => y.targetId === tab.id)?.openerId);
  const popup = opener && { id: opener.targetId, url: opener.url };
  // First with the login the user chose to keep; a link only for what is left.
  let mine = null, got = "";
  const handed = () => [...sessions.values()].find((x) => alive(x) && (x.tab === tab.id || x.back?.includes(tab.id)));
  if (!b.noSaved && vault.any && !handed()) {
    mine = { tab: tab.id, at: b.at || undefined, profile: b.profile, seen: [], waiters: [], done: false, site: { url: tab.url } };
    const job = signIn(mine).catch((e) => (log("sign-in failed: " + e.message), ""));
    signing.set(tab.id, job);
    got = await job.finally(() => signing.delete(tab.id));
    if (got) log(`saved login used for ${origin(mine.site.url || tab.url)}: ${got}`);
    const now = (await browser.tabs().catch(() => [])).find((x) => x.id === tab.id);
    if (now) Object.assign(tab, { url: now.url, title: now.title });
    if (got === "done") { mine.cdp?.close(); return json(res, 200, { status: "done", saved: got, tab: { id: tab.id, url: tab.url, title: tab.title } }); }
    if (got === "gone") { mine.cdp?.close(); return json(res, 200, { status: popup ? "closed" : "failed", reason: "tab-closed", worked: !!mine.acted, from: popup, at: b.at, tab: { id: tab.id, url: tab.url, title: tab.title } }); }
    if (!mine.dialog) { mine.cdp?.close(); mine.cdp = null; }
  }
  for (let i = 0; tunnel && !tunnel.ready && i < 30 && tunnel.lastError !== "rate-limited"; i++) await sleep(500);
  const base0 = !tunnel ? `http://127.0.0.1:${phonePort}` : tunnel.ready ? tunnel.url : (await useBackup()) || ((await waitTunnel(tunnel.lastError === "rate-limited" ? 0 : 45000)) ? tunnel.url : null);
  if (!base0) return json(res, 503, { error: tunnel.lastError === "rate-limited" ? "tunnel-rate-limited" : "no-tunnel" });
  // One link per tab: asking again for a tab that is still handed over gives the same link, or a new one when the
  // window that used it is gone.
  const same = handed();
  if (same) {
    const inUse = !!same.opened && (await looking(same.phone)), renewed = !!same.opened && !inUse;
    if (renewed) { await renew(same); same.base = base0; saveSessions(); }
    if (!same.opened) same.created = Date.now();
    if (b.why) same.why = String(b.why).slice(0, 120);
    return json(res, 200, { id: same.id, link: linkOf(same), tab: { id: tab.id, url: tab.url, title: tab.title }, expiresIn: OPEN_WINDOW / 1000, again: true, inUse, renewed, popup, tailscale: same.base === backup });
  }
  const seen = (await browser.targets().catch(() => [])).filter((x) => x.openerId === tab.id).map((x) => x.targetId); // windows opened earlier are not the login's
  const key = newKey();
  const k = await K.derive(key);
  const s = Object.assign(mine || {}, { key, id: k.id, k, tab: tab.id, at: b.at || undefined, profile: b.profile, openUrl: b.open || null, loadedAt: Date.now(), why: String(b.why || "").slice(0, 120), created: Date.now(), opened: 0, last: Date.now(), done: false, waiters: [], seen, opener: popup?.id, site: { url: tab.url, host: new URL(tab.url).host }, auto: got === "rest" });
  sessions.set(s.id, s);
  const base = s.base = base0;
  saveSessions();
  log(`link made for ${origin(tab.url)}`);
  return json(res, 200, { id: s.id, link: linkOf(s), tab: { id: tab.id, url: tab.url, title: tab.title }, expiresIn: OPEN_WINDOW / 1000, tailscale: base === backup, saved: got || undefined, popup });
}

// ---- the phone's server ----------------------------------------------------------------------------------------
let phonePort = 0, PHONE_HTML = "";
// Only names that can be ours: stops another site's name from being pointed at this port.
const goodHost = (h) => /^[a-z0-9-]+\.trycloudflare\.com$/i.test(h || "") || ((backup || opening) && (backup ? h === new URL(backup).host : /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net:844[3-6]$/i.test(h || ""))) || h === `127.0.0.1:${phonePort}` || h === `localhost:${phonePort}`;
const pathOf = (req) => String(req.url).split(/[?#]/)[0];

const phoneServer = createServer((req, res) => {
  const path = pathOf(req);
  if (!goodHost(req.headers.host)) { res.writeHead(421); return res.end(); }
  if (path === "/health") { res.writeHead(200, { "cache-control": "no-store" }); return res.end("nod " + VERSION); }
  if (path !== "/" && !/^\/[\w-]{16}$/.test(path)) { res.writeHead(404); return res.end(); }
  const n = randomBytes(16).toString("base64");
  const ws = (/^(127|localhost)/.test(req.headers.host) ? "ws://" : "wss://") + req.headers.host;
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff", "x-frame-options": "DENY",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${n}'; style-src 'unsafe-inline'; img-src data: blob:; connect-src ${ws}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  res.end(PHONE_HTML.replace("<script>", `<script nonce="${n}">`));
});
phoneServer.on("upgrade", (req, socket) => {
  socket.on("error", () => {});
  const from = req.headers.origin;
  if (pathOf(req) !== "/ws" || !goodHost(req.headers.host) || (from && from.replace(/^https?:\/\//, "") !== req.headers.host)) return socket.destroy();
  acceptUpgrade(req, socket, (conn) => { conn.kind = kindOf(req.headers["user-agent"]); if (!/\.ts\.net/i.test(req.headers.host)) conn.ip = String(req.headers["cf-connecting-ip"] || ""); onPhone(conn); });
});

const apiServer = createServer((req, res) => {
  let url;
  try { url = new URL(req.url, "http://x"); } catch { res.writeHead(400); return res.end(); }
  if (req.headers.host !== `127.0.0.1:${control.port}`) { res.writeHead(421); return res.end(); }
  api(req, res, url).catch((e) => {
    if (e.message === "NO_CHROME") return json(res, 503, { error: "no-chrome" });
    if (e.status) return json(res, e.status, { error: e.message });
    log("api error " + e.message);
    try { json(res, 500, { error: "internal" }); } catch {}
  });
});

async function listen(server, ports) {
  for (const port of ports) {
    try {
      await new Promise((ok, bad) => { server.once("error", bad); server.listen(port, "127.0.0.1", ok); });
      return server.address().port;
    } catch (e) { if (e.code !== "EADDRINUSE" && e.code !== "EACCES") throw e; }
  }
  throw new Error("no free port");
}

async function main() {
  const { KEYS_JS } = await import("./keys.mjs");
  PHONE_HTML = readFileSync(join(HERE, "phone.html"), "utf8").replace("/*KEYS_JS*/", () => KEYS_JS);
  rmSync(UPLOADS, { recursive: true, force: true });
  await loadSessions();
  if (bridge) {
    try { await bridge.start(); writePrivate(join(DIR, "extension.json"), JSON.stringify({ port: bridge.port, secret: bridge.secret })); }
    catch (e) { log("no way to the extension: " + e.message); browser.bridge = null; }
  }
  if (existsSync(CHROME_AT) && !process.env.NOD_BROWSER) await wayToChrome().catch((e) => log("no way to the user's Chrome: " + e.message));
  phonePort = await listen(phoneServer, [+process.env.NOD_PORT || 47380, 0]);
  control.port = await listen(apiServer, [0]);
  writePrivate(join(DIR, "control.json"), JSON.stringify(control));
  log(`daemon ${VERSION}, phone port ${phonePort} (pid ${process.pid})`);
  if (!process.env.NOD_NO_TUNNEL) {
    backup = keptBackup(DIR, phonePort); // left open by the run before: used and closed like our own
    if (!backup) closeBackup(DIR).catch(() => {}); // one that leads to another port helps nobody
    tunnel = new Tunnel(DIR, phonePort, log);
    tunnel.on("ready", moveLinks);
    // Cloudflare is gone while a link is out: move it to the second way in, if there is one.
    tunnel.on("down", () => { if ([...sessions.values()].some((s) => alive(s) && s.base !== backup)) useBackup().then((u) => u && !tunnel.ready && moveLinks(u)).catch(() => {}); });
    tunnel.start().catch((e) => log("tunnel failed: " + e.message));
  }
  setInterval(() => {
    for (const s of sessions.values()) if (!alive(s) && !s.done) finish(s, "expired");
    for (const [id, s] of sessions) if (s.released && Date.now() - s.doneAt > 3600000) { sessions.delete(id); }
    if (backup && tunnel?.ready && Date.now() > closeAt && ![...sessions.values()].some((s) => alive(s) && s.base === backup)) {
      closeAt = Date.now() + 10 * 60000; // Tailscale may not be up yet after a restart of the computer
      checked = false;
      closeBackup(DIR).then((closed) => { if (closed && !checked) backup = null; }).catch(() => {});
    }
    saveSessions();
  }, 15000).unref();
  // The browser gets its security updates here, while no link is out and no agent has used it for an hour.
  const idle = () => !byHand && !signing.size && ![...sessions.values()].some((s) => alive(s) || !s.released) && Date.now() - usedAt > 3600000;
  setInterval(() => { if (idle()) browser.update(log, idle).catch((e) => log("browser not updated: " + e.message)); }, 12 * 3600000).unref();
  // nod's own browser could not be had for a moment, and an installed one took its place: back to its own.
  setInterval(() => { if (idle()) browser.tryAgain(); }, 10 * 60000).unref();
  const bye = () => { tunnel?.stop(); process.exit(0); };
  // One bad request or a page that vanished must not take the whole program down.
  process.on("unhandledRejection", (e) => log("unhandled: " + (e?.message || e)));
  process.on("SIGTERM", bye);
  process.on("SIGINT", bye);
}

main().catch((e) => { log("could not start: " + e.message); process.exit(1); });
