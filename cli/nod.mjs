#!/usr/bin/env node
// nod: the user finishes a login, a one-time code or a CAPTCHA on their phone, in the browser the agent uses.
//
// For agents, one line:
//   nod ask [--match example | --tab <id> | --open <url>]
//     checks everything is ready, prints the link to give the user, waits until the user is done (exit 0),
//     the link ended unused (exit 2), something is not ready (exit 3, with the reason) or --timeout passed (exit 4).
// Setup and upkeep:
//   nod install | uninstall [--purge] | status | update | browser | open <url> | tabs
import { readFileSync, readdirSync, copyFileSync, existsSync, mkdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as service from "../src/service.mjs";
import { stopTunnel, closeBackup, ensureCloudflared } from "../src/tunnel.mjs";
import { browserExe, killProfile } from "../src/browser.mjs";
import { fetchBrowser } from "../src/fetchbrowser.mjs";
import { keyStore } from "../src/vault.mjs";

if (parseInt(process.versions.node, 10) < 22) {
  console.log(`nod needs Node.js 22 or newer (this is ${process.versions.node}). Run the installer script instead: it brings its own Node.`);
  process.exit(3);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(HERE, "..");
const DIR = process.env.NOD_DIR || join(homedir(), ".nod");
const APP = join(DIR, "app");
const COMMAND = join(DIR, "bin", process.platform === "win32" ? "nod.cmd" : "nod");
const NODE = service.stableNode();
// Everything nod keeps in DIR; other files there are not ours to delete.
const OURS = ["app", "bin", "node", "browser", "browser.part", "browser-profile", "uploads", "vault.json", "vault.key", "config.json", "control.json", "extension.json", "extension", "chrome-extension", "chrome-extension.json", "sessions.json", "tunnel.json", "tunnel.log", "backup.json", "daemon.log", "daemon.log.1", "daemon.out", "supervisor.pid"];
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const has = (n) => args.includes(n);
const AT = { chrome: "the user's Chrome", aside: "Aside", ego: "ego lite" }; // browsers of the user, each with a flag of its name
const at = Object.keys(AT).find((k) => has("--" + k));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function control() {
  try { return JSON.parse(readFileSync(join(DIR, "control.json"), "utf8")); } catch { return null; }
}

async function call(path, { method = "GET", body, timeout = 20000 } = {}) {
  const c = control();
  if (!c) throw new Error("NOT_RUNNING");
  const r = await fetch(`http://127.0.0.1:${c.port}${path}`, {
    method, headers: { authorization: "Bearer " + c.token, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout),
  });
  return { code: r.status, data: await r.json() };
}

async function running() {
  try { return (await call("/api/status?quick", { timeout: 4000 })).code === 200; } catch { return false; }
}

// fs.cpSync of Node 22 loses files on Windows when the path has Korean letters in it.
function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) (e.isDirectory() ? copyDir : copyFileSync)(join(from, e.name), join(to, e.name));
}
function copyApp() {
  mkdirSync(APP, { recursive: true });
  if (SRC_ROOT !== APP) {
    for (const d of ["src", "cli", "extension"]) { rmSync(join(APP, d), { recursive: true, force: true }); copyDir(join(SRC_ROOT, d), join(APP, d)); }
    copyFileSync(join(SRC_ROOT, "package.json"), join(APP, "package.json"));
  }
  // One command that works from anywhere, with the Node it was installed with.
  mkdirSync(dirname(COMMAND), { recursive: true });
  const js = join(APP, "cli", "nod.mjs");
  if (process.platform === "win32") {
    // cmd.exe reads this file in the system's old code page: no names outside ASCII, only paths relative to the file.
    const node = NODE.startsWith(DIR) ? "%~dp0.." + NODE.slice(DIR.length) : /^[\x20-\x7e]+$/.test(NODE) ? NODE.replace(/%/g, "%%") : "node";
    writeFileSync(COMMAND, `@"${node}" "%~dp0..\\app\\cli\\nod.mjs" %*\r\n`);
  }
  else writeFileSync(COMMAND, `#!/bin/sh\nexec '${NODE.replace(/'/g, "'\\''")}' '${js.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
}

const SAY = {
  "NOT_RUNNING": "nod is not running on this computer. Run: nod install",
  "no-browser": "No Chrome, Edge or Chromium was found on this computer. Install one, then try again.",
  "bad-url": "Only http:// and https:// pages can be handed to a phone.",
  "which-tab": "Several pages are open. Say which one with --match <text in its address or title> or --tab <id>:",
  "at-computer": "The user is doing a step in the ordinary window on the computer. Wait until nod at-computer returns.",
  "cloud": "This Claude runs in the cloud, not on the user's own computer, and the login has to happen in a browser on their computer. Tell the user: open Claude Code on your computer (the desktop app or the terminal), turn on Remote Control there, and ask again from your phone in that session.",
  "in-use": "The user is working in this browser on their phone right now. Wait for nod ask / nod wait to return.",
  "browser": process.platform === "linux" ? "The browser could not be started. Install Google Chrome or Chromium with this computer's package manager, then try again (some Linux systems do not let a downloaded browser run its sandbox)." : "The browser could not be started. Run: nod status",
  "too-long": "That is too long for one command (100,000 characters at most), so nothing was run. Send it in smaller pieces.",
  "vault-locked": "The saved logins cannot be read (the key in this computer's key store is not available). Links still work. To start over: nod forget --all",
  "no-tab": "That page is not open in the nod browser. Open it there first (nod open <url>), or pass --open <url>.",
  "no-chrome": "The user's Chrome does not answer: it is closed, or it does not have the nod extension yet. Open Chrome on this computer, wait half a minute and try again. For the first setup: nod chrome",
  "cannot-close": "That tab could not be closed from here. Aside lets a tab be closed only by the tool that opened it.",
  "tunnel-rate-limited": "Cloudflare is limiting how often this computer may open a new phone connection. It retries by itself; try again in about 10 minutes.",
  "no-tunnel": "The phone connection is not up yet: Cloudflare has given no address so far (it is slow, or there is no internet). nod keeps trying by itself. Try again every few minutes, and tell the user why it takes so long. If they use Tailscale: with it on, here and on their phone, the link comes at once.",
};

async function main() {
  // A cloud session: its machine is thrown away, and its network lets no tunnel out.
  if (process.env.CLAUDE_CODE_REMOTE === "true" && /^(install|ask|open)$/.test(cmd || "") && !process.env.NOD_ALLOW_CLOUD) return fail({ error: "cloud" });
  if (cmd === "install") {
    // Everything it needs, fetched now so the first link is fast: a browser (if none is installed) and cloudflared.
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    try { console.log("browser: " + (process.env.NOD_BROWSER || (await fetchBrowser(DIR, (m) => console.log(m)).catch((e) => { if (process.env.NOD_CFT) return process.env.NOD_CFT; console.log("Chrome for Testing could not be had (" + e.message + "); using an installed browser. Some sites turn that one away."); return browserExe(DIR); })))); }
    catch (e) { console.log(e.message === "NO_BROWSER_BUILD" ? "No browser build for this computer. Install Chromium (for example: sudo apt install chromium), then run nod install again." : "Could not get a browser (" + e.message + "). Check the internet connection, then run nod install again."); process.exit(3); }
    if (!process.env.NOD_NO_TUNNEL) {
      try { console.log("tunnel program: " + (await ensureCloudflared(DIR, (m) => console.log(m)))); }
      catch (e) { console.log("Could not get cloudflared (" + e.message + "). Check the internet connection, then run nod install again."); process.exit(3); }
    }
    copyApp();
    const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^NOD_(HEADLESS|NO_TUNNEL|PORT|BROWSER|CFT|IGNORE_SYSTEM_BROWSER|NO_SANDBOX|PLAIN_STORE|CLOUDFLARED|ASIDE|EGO)$/.test(k)));
    writeFileSync(join(DIR, "config.json"), JSON.stringify(keep), { mode: 0o600 });
    const how = service.install({ node: NODE, daemon: join(APP, "src", "daemon.mjs"), dir: DIR });
    for (let i = 0; i < 40 && !(await running()); i++) await sleep(500);
    if (!(await running())) { console.log(`installed (${how}), but it did not answer yet. Run: nod status`); process.exit(3); }
    console.log(`installed and running (${how}). Data: ${DIR}\nThe command: ${COMMAND}`);
    return;
  }
  if (cmd === "update") {
    copyApp();
    console.log(service.restart({ node: NODE, daemon: join(APP, "src", "daemon.mjs"), dir: DIR }));
    for (let i = 0; i < 40 && !(await running()); i++) await sleep(500);
    console.log((await running()) ? "running" : "not answering yet: nod status");
    return;
  }
  if (cmd === "uninstall") {
    console.log(service.uninstall({ dir: DIR }));
    if (existsSync(join(DIR, "chrome-extension.json"))) console.log("The nod extension in the user's own Chrome stays until it is removed at chrome://extensions.");
    stopTunnel(DIR);
    await closeBackup(DIR);
    killProfile(join(DIR, "browser-profile"));
    if (has("--purge")) {
      await keyStore(DIR).drop();
      await sleep(1500); // Windows: files of a program that is still closing cannot be deleted
      // The Node.js running this very command cannot delete itself on Windows: said instead of failing half-way.
      const left = [...OURS, ...readdirSync(DIR).filter((f) => f.startsWith("browser-profile-before-"))].filter((f) => { try { rmSync(join(DIR, f), { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); return false; } catch { return true; } });
      if (left.length) { console.log(`removed, except ${left.map((f) => join(DIR, f)).join(", ")} (in use). Delete that folder by hand.`); return; }
      try { rmdirSync(DIR); } catch {}
      console.log(`removed ${DIR} (browser profile and logins included)`);
    }
    else console.log(`kept ${DIR} (browser profile with its logins). nod uninstall --purge removes it.`);
    return;
  }
  if (cmd === "status") {
    if (!(await running())) { console.log(SAY.NOT_RUNNING); process.exit(3); }
    const s = (await call("/api/status")).data;
    console.log(`nod ${s.version} · pid ${s.pid}`);
    console.log(`phone connection: ${s.tunnel === "off" ? "local only (no tunnel)" : s.tunnel.ready ? "ready" : "not ready (" + s.tunnel.protocol + ")"}`);
    console.log(`browser: ${s.browser}`);
    if (s.chrome) console.log(`the user's Chrome: ${s.chrome}`);
    if (s.others?.length) console.log(`also on this computer: ${s.others.map((o) => `${o.name} (--${o.at}${o.connected ? ", connected" : ""})`).join(", ")}`);
    console.log(`open links: ${s.sessions.length ? s.sessions.map((x) => `${x.host || "?"}${x.phone ? " (phone connected)" : x.opened ? "" : " (not opened yet)"}`).join(", ") : "none"}`);
    return;
  }
  if (cmd === "browser") {
    if (at === "aside" || at === "ego") { console.log(`${AT[at]} has a tool of its own for that: use it, or nod open, read, shot, run and close with --${at}.`); process.exit(1); }
    const r = await call("/api/cdp" + (at ? "?at=" + at : ""));
    if (r.code !== 200) return fail(r.data);
    console.log(r.data.ws);
    console.error(`Drive this browser so logins done on the phone are yours, e.g. Playwright: chromium.connectOverCDP("http://127.0.0.1:${r.data.port}")`);
    return;
  }
  if (cmd === "open") {
    const r = await call("/api/open", { method: "POST", timeout: 90000, body: { url: args.slice(1).find((a, i, l) => !a.startsWith("--") && l[i - 1] !== "--profile"), at, profile: opt("--profile") } });
    if (r.code !== 200) return fail(r.data);
    console.log(`${r.data.id}  ${r.data.url}`);
    return;
  }
  if (cmd === "chrome") {
    if (!(await running())) { console.log(SAY.NOT_RUNNING); process.exit(3); }
    const r = await call("/api/chrome", { method: "POST" });
    if (r.code !== 200) return fail(r.data);
    if (r.data.connected) return console.log("connected: the user's own Chrome can be used with --chrome (nod open, read, shot, run, ask).");
    console.log(`not connected yet. If Chrome is only closed, open it and run this again after half a minute. The first time, once, in the Chrome profile whose logins are to be used (on this computer; nod cannot do it by itself):
  1. Open chrome://extensions
  2. Turn on "Developer mode" (top right)
  3. Press "Load unpacked" and choose this folder: ${r.data.dir}
Then run nod chrome again.`);
    process.exit(3);
  }
  if (cmd === "ask") {
    if (!(await running())) { console.log(SAY.NOT_RUNNING); process.exit(3); }
    const r = await call("/api/ask", { method: "POST", timeout: 150000, body: { at, profile: opt("--profile"), noSaved: has("--no-saved"), why: opt("--why") || "", match: opt("--match"), tab: opt("--tab"), open: opt("--open") } });
    if (r.code !== 200) return fail(r.data);
    if (r.data.status === "done") {
      if (has("--json")) return console.log(JSON.stringify(r.data));
      return console.log(`done: signed in with the login the user saved, so no link is needed and there is nothing to wait for. Look at the page (tab ${r.data.tab.id}, ${r.data.tab.url.split(/[?#]/)[0]}) before you go on. If it is not signed in: nod ask --no-saved.`);
    }
    if (/^(closed|failed)$/.test(r.data.status)) { // while nod typed the saved login
      console.log(has("--json") ? JSON.stringify(r.data) : r.data.status === "closed" ? closed(r.data) : "failed: " + WHY["tab-closed"]);
      process.exit(EXIT[r.data.status]);
    }
    if (has("--json") && has("--no-wait")) return console.log(JSON.stringify({ status: "waiting", ...r.data }));
    if (has("--json")) { console.log(JSON.stringify({ status: "waiting", ...r.data })); return wait(r.data.id); }
    const { id, link, tab, expiresIn } = r.data;
    if (r.data.tailscale) console.log("(Cloudflare cannot be reached right now, so this link goes through the user's own Tailscale: it opens only while Tailscale is on on their phone. Tell them.)");
    if (r.data.saved === "rest") console.log("(The saved login was typed in already. What is left needs the user: a code, a CAPTCHA, an approval, or a look at the page. Tell them that.)");
    if (r.data.saved === "wrong") console.log("(The site did not take the saved login, so the user has to type it. It will not be tried again until they save a new one. Tell them.)");
    if (r.data.popup) console.log(`(Another page opened this window: ${short(r.data.popup.url)}. Some sites close such a window by themselves, for example after a minute, and then the link ends. Read "Login windows" in the nod skill before you send it.)`);
    if (r.data.renewed) console.log("(The link given before for this page was used in a window that nobody has open any more. This is a new one for the same page, as it is now; the old one no longer works.)");
    if (r.data.inUse) console.log(`(This is the link given before: it is open in a window right now and works only there. If the user cannot get to that window: nod cancel ${id}, then ask again.)`);
    console.log(`Give the user this link (it works on one phone only; it must be opened within ${Math.round(expiresIn / 60)} minutes):`);
    console.log(link);
    console.log(`Page: ${tab.url.split(/[?#]/)[0]}`);
    console.log("Do not touch that tab until this command returns.");
    if (has("--no-wait")) { console.log(`wait later with: nod wait ${id}`); return; }
    return wait(id);
  }
  if (cmd === "wait" && args[1] && !args.includes("--help")) return wait(args[1]);
  if (cmd === "read" || cmd === "shot" || cmd === "run" || cmd === "close") {
    if (!(await running())) return fail({ error: "NOT_RUNNING" });
    const free = args.slice(1).filter((a, i, l) => !a.startsWith("--") && !/^--(match|tab)$/.test(l[i - 1] || ""))[0];
    if (/^(shot|run)$/.test(cmd) && !free) { console.log(`usage: nod ${cmd} ${cmd === "shot" ? "<file.jpg>" : "<javascript>"} [--match <text> | --tab <id>]`); process.exit(1); }
    const r = await call("/api/page", { method: "POST", timeout: 90000, body: { at, what: cmd, js: free, match: opt("--match"), tab: opt("--tab") } });
    if (r.code !== 200) return fail(r.data);
    for (const w of r.data.windows || []) console.error(`(The site opened a window of its own (${w.type}): "${w.text}". It was answered with ${w.ok ? "OK" : "cancel"}.)`);
    if (cmd === "close") return console.log("closed " + r.data.tab.url.split(/[?#]/)[0]);
    if (cmd === "shot") { writeFileSync(free, Buffer.from(r.data.jpeg, "base64")); return console.log("saved " + free); }
    if (r.data.failed) { console.log("the page answered with an error: " + r.data.failed); process.exit(1); }
    if (cmd === "run") return console.log(typeof r.data.value === "string" ? r.data.value : JSON.stringify(r.data.value));
    return console.log(`${r.data.tab.title}\n${r.data.tab.url}\n\n${String(r.data.value).slice(0, 30000)}`);
  }
  if (cmd === "at-computer") {
    if (!(await running())) return fail({ error: "NOT_RUNNING" });
    console.log("An ordinary browser window opens on the computer. Ask the user to do the step there and then close that window. Waiting.");
    for (let wait = false; ; wait = true) { // in short pieces: a request held for minutes is cut off
      const r = await call("/api/by-hand", { method: "POST", body: { url: args[1], wait, timeout: 60 }, timeout: 90000 });
      if (r.code !== 200) return fail(r.data);
      if (!wait && r.data.again) console.log("A window from before is still open, so no second one was opened: this waits for that one.");
      if (!r.data.open) break;
    }
    console.log("the window was closed. The logins made there are kept: open the page again (nod open <url>) and look whether it worked.");
    return;
  }
  if (cmd === "saved") {
    const r = await call("/api/saved");
    if (r.code !== 200) return fail(r.data);
    if (has("--json")) return console.log(JSON.stringify(r.data.list));
    return console.log(r.data.list.map((x) => `${x.site}  ${x.user}${x.bad ? "  (not accepted last time; the user has to type it once more)" : ""}`).join("\n") || "no saved logins");
  }
  if (cmd === "forget" && args[1]) {
    const r = await call("/api/forget", { method: "POST", body: has("--all") ? { all: true } : { site: args[1] } });
    if (r.code !== 200) return fail(r.data);
    return console.log(r.data.all ? "all saved logins are deleted" : r.data.n ? `deleted ${r.data.n} saved login(s). The browser may still be signed in there.` : "no saved login for that site (see: nod saved)");
  }
  if (cmd === "cancel") { await call("/api/cancel", { method: "POST", body: { id: args[1] } }); return console.log("cancelled"); }
  console.log("usage: nod ask [--match <text> | --tab <id> | --open <url>] [--chrome | --aside | --ego] [--no-saved] [--no-wait] [--json] | saved | forget <site|--all> | wait <id> [--timeout seconds] [--json] | cancel <id> | read | shot <file> | run <javascript> | close | at-computer <url> | install | uninstall [--purge] | status | update | browser | open <url> | chrome (the user's own Chrome: then add --chrome to ask, open, read, shot, run, close, browser; --aside and --ego do the same for Aside and ego lite, nothing to set up)");
  process.exit(1);
}

function fail(d) {
  if (has("--json")) console.log(JSON.stringify({ status: "not-ready", ...d }));
  else {
    const b = AT[d.at];
    console.log(d.error === "no-tab" && b ? `No tab in ${b} fits. Open the page there with nod open <url> --${d.at}, or pass --open <url>.${{ chrome: " Only the Chrome profile that has the nod extension is seen.", ego: " Only tabs of a task are seen, not the user's own." }[d.at] || ""}`
      : d.error === "no-other" ? `${b} cannot be reached: ${d.why}. ${d.why === "not installed" ? "Its command-line tool is not on this computer." : `Open ${b} on this computer, check that its own tool works, then try again.`} Until then use nod's own browser (without --${d.at}).`
      : d.error === "no-profile" ? `No such profile in ego lite. It has: ${d.profiles}`
      : SAY[d.error] || "not ready: " + d.error);
    for (const t of d.tabs || []) console.log(`  ${t.id}  ${t.title.slice(0, 60)}  ${t.url.split(/[?#]/)[0]}`);
  }
  process.exit(3);
}

// Ways that keep the user on the phone come first; the computer is the last one.
const LAST = " Only if none of these exists and the user is at the computer: nod at-computer <url>.";
const TRY = " Open the site's login page again and use one that needs only the phone: approval in the site's app, a QR code, a text message, id and password, or a simple login (Kakao, Naver, Toss, PASS). Or the user does the step in the site's own phone app." + LAST;
const WHY = {
  browser: "this site refuses this login in a browser that is driven by a program." + TRY,
  program: "this login needs a security program or certificate on the computer." + TRY,
  passkey: "this login wants a passkey or fingerprint." + TRY,
  camera: "this step needs a camera. Ask the user to do it in the site's own phone app, or by opening the site in their phone's browser." + LAST,
  "tab-closed": "the page was closed. If another page had opened it (a login window), look at that page first: it may be signed in. Otherwise open it again and ask again.",
  user: "the user says they cannot do this step. Ask them what they saw.",
  agent: "the link was cancelled.",
};
const EXIT = { done: 0, expired: 2, unknown: 2, timeout: 4, cancelled: 5, failed: 6, "link-changed": 7, closed: 8 };
const short = (u) => u.split(/[?#]/)[0];
// A login window closes itself when the login worked, and also when the site gives it only so long.
const closed = (d) => `closed: the login window closed by itself ${d.worked ? "after the user worked in it, as it does when the login worked" : "before the user did anything in it"}. Look first at the page that had opened it (${short(d.from.url)}): nod read --tab ${d.from.id}${d.at ? " --" + d.at : ""}\nSigned in there: go on. Not signed in: the site probably closes that window after a while; read "Login windows" in the nod skill before you ask again.`;
async function wait(id) {
  const limit = (+opt("--timeout") || 7500) * 1000, t0 = Date.now();
  let d = { status: "timeout" };
  while (Date.now() - t0 < limit) {
    let r;
    const left = Math.max(1, Math.min(60, Math.ceil((limit - (Date.now() - t0)) / 1000)));
    try { r = await call(`/api/wait?id=${encodeURIComponent(id)}&timeout=${left}`, { timeout: 70000 }); }
    catch { await sleep(2000); continue; } // the daemon may be restarting: keep waiting
    d = r.data;
    if (d.status !== "timeout") break;
  }
  if (has("--json")) console.log(JSON.stringify({ id, ...d }));
  else console.log({
    done: `done: the user finished on the phone${d.host ? " (" + d.host + ")" : ""}. Look at the page (tab ${d.tab}) before you go on; if it needs the user again, run nod ask again.`,
    expired: "expired: the link ended without the user finishing. Ask again if still needed.",
    unknown: "unknown link (it ended more than an hour ago, or the id is wrong).",
    cancelled: "cancelled: " + (WHY[d.reason] || ""),
    closed: d.status === "closed" && closed(d),
    failed: "failed: " + (WHY[d.reason] || d.reason) + (d.others?.length ? "\nOther ways seen on that page: " + d.others.join(" / ") : ""),
    "link-changed": `the connection got a new address, so the old link no longer works. ${d.tailscale ? "Give the user this one instead (it opens only while Tailscale is on on their phone):" : "Give the user this one instead:"}\n${d.link}\nthen run: nod wait ${id}`,
    timeout: "still waiting after the timeout; the link stays open. Run: nod wait " + id,
  }[d.status]);
  process.exit(EXIT[d.status] ?? 6);
}

main().catch((e) => { console.log(SAY[e.message] || "error: " + e.message); process.exit(3); });
