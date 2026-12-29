// The browser the user takes over: a dedicated profile of Chrome, Edge or Chromium driven over the DevTools
// protocol (CDP). The agent uses the same browser (`nod browser` prints its address), so a login done on the
// phone is the agent's login too. Works the same on macOS, Windows and Linux.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, unlinkSync, chmodSync, writeFileSync, renameSync, readdirSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { cftExe, fetchBrowser } from "./fetchbrowser.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The browser to use: NOD_BROWSER, else an installed Chrome / Edge / Chromium / Brave, else the Chrome for
// Testing that nod fetched into <dir>/browser. NOD_IGNORE_SYSTEM_BROWSER=1 skips installed ones (tests).
export async function browserExe(dir, log) {
  const found = findBrowser();
  if (found) return found;
  const own = cftExe(dir);
  if (own && existsSync(own)) return own;
  return fetchBrowser(dir, log);
}

export function findBrowser(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.NOD_BROWSER && exists(env.NOD_BROWSER)) return env.NOD_BROWSER;
  if (env.NOD_IGNORE_SYSTEM_BROWSER) return null;
  const c = [];
  if (platform === "darwin") {
    for (const app of ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"])
      c.push(`/Applications/${app}.app/Contents/MacOS/${app}`, join(env.HOME || "", `Applications/${app}.app/Contents/MacOS/${app}`));
  } else if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots)
      c.push(join(r, "Google/Chrome/Application/chrome.exe"), join(r, "Microsoft/Edge/Application/msedge.exe"), join(r, "Chromium/Application/chrome.exe"));
  } else {
    for (const dir of (env.PATH || "").split(":"))
      for (const n of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"])
        c.push(join(dir, n));
  }
  return c.find((p) => p && exists(p)) || null;
}

async function answers(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}

export function plainStore(exe, platform = process.platform, env = process.env) {
  if (env.NOD_PLAIN_STORE) return true;
  if (platform === "linux") return true; // a locked keyring asks for its password in a window, and pages wait for it
  return platform === "darwin" && /\/(Chromium|Google Chrome for Testing)$/.test(exe);
}

// Looking for TVs to cast to opens a port to the local network: a firewall window (Windows) or a "find devices on your
// local network" window (macOS) would wait for a click from someone who is not at the computer.
const QUIET = ["--disable-features=MediaRouter,DialMediaRouteProvider", "--media-router=0"];

export class Browser extends EventEmitter {
  constructor(dir, { headless = false, bridge = null } = {}) {
    super();
    this.dir = dir;
    this.profile = join(dir, "browser-profile");
    this.headless = headless;
    this.bridge = bridge; // to the extension in nod's browser; null: an installed browser with a debugging port
    this.port = 0;
  }

  async portFromFile(tries) {
    const f = join(this.profile, "DevToolsActivePort");
    for (let i = 0; i < tries; i++) {
      if (existsSync(f)) {
        const p = parseInt(readFileSync(f, "utf8").split("\n")[0], 10);
        if (p && (await answers(p))) return p;
      }
      await sleep(100);
    }
    return 0;
  }

  // Start the browser, or reuse the one already running on this profile. A port file left by a browser that has
  // exited is ignored (seen in v1), and a browser that holds the profile without a port is closed first.
  async start() {
    if (this.bridge && (await this.withExtension())) return this.port;
    if (this.port && (await answers(this.port))) return this.port;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      mkdirSync(this.profile, { recursive: true, mode: 0o700 });
      try { chmodSync(this.profile, 0o700); chmodSync(dirname(this.profile), 0o700); } catch {}
      this.port = await this.portFromFile(5);
      if (this.port) return this.port;
      try { unlinkSync(join(this.profile, "DevToolsActivePort")); } catch {}
      await stopProfile(this.profile);
      let exe;
      try { exe = await browserExe(this.dir); } catch (e) { throw new Error("NO_BROWSER"); }
      const args = [
        `--user-data-dir=${this.profile}`, "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
        "--no-first-run", "--no-default-browser-check", "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding", ...QUIET, "--disable-background-timer-throttling",
      ];
      // Installed Chrome, Edge and Brave encrypt cookies with the OS store (macOS Keychain, Windows DPAPI, Linux
      // keyring). On macOS, Chromium and Chrome for Testing share one Keychain item that another program may own;
      // macOS then asks for permission in a dialog and every page load hangs until someone answers it (2026-12-22).
      // Those two run without the Keychain: their logins are protected only by the owner-only profile folder.
      // NOD_PLAIN_STORE=1 does the same for any browser.
      if (plainStore(exe)) args.push(process.platform === "darwin" ? "--use-mock-keychain" : "--password-store=basic");
      if (this.headless) args.push("--headless=new", "--window-size=1280,900");
      if (process.env.NOD_NO_SANDBOX) args.push("--no-sandbox");
      args.push("about:blank");
      const child = spawn(exe, args, { stdio: "ignore", detached: true });
      child.on("error", () => {}); // no port will come: reported below
      child.unref();
      this.port = await this.portFromFile(150);
      if (!this.port) throw new Error("BROWSER_NO_PORT");
      this.startedAt = Date.now();
      return this.port;
    })().finally(() => { this.starting = null; });
    return this.starting;
  }

  // nod's browser: Google's Chrome for Testing, started as an ordinary browser (no debugging port), with the nod
  // extension in it. Sites that turn away a browser started for debugging let this one in (Google's
  // sign-in, for one). False: it cannot be had here, use an installed browser the older way.
  async withExtension() {
    if (await this.bridge.answers()) { this.port = this.bridge.address; return true; }
    // Not under the hands of whoever works in the installed browser now; when that is not open, there is nothing to lose.
    if (this.older && !this.starting && !(this.port && (await answers(this.port)))) this.tryAgain();
    if (this.older) return false;
    await (this.launching ||= this.launch().finally(() => { this.launching = null; }));
    if (this.bridge.ext) this.port = this.bridge.address;
    return !!this.bridge.ext;
  }
  // An installed browser has to do: for good when there is no build for this computer, else for a while.
  makeDo(forGood = false) {
    this.older = true;
    this.againAt = forGood ? Infinity : Date.now() + 600000;
  }
  tryAgain() { if (this.older && Date.now() > this.againAt) this.older = false; }
  async launch() {
    // Still running from before nod was restarted: its extension comes back by itself.
    if (!this.launched && profileRuns(this.profile) && (await this.bridge.ready(8000))) return;
    this.launched = true;
    let exe = process.env.NOD_CFT;
    try { exe ||= await fetchBrowser(this.dir); } catch (e) { return this.makeDo(e.message === "NO_BROWSER_BUILD"); }
    const ext = join(this.dir, "extension");
    writeExtension(ext, this.bridge);
    await stopProfile(this.profile);
    this.bridge.drop();
    // A profile made by another browser: its logins cannot be read here, and it stays whole for that browser.
    const mark = join(this.profile, "nod-chrome-for-testing");
    if (existsSync(this.profile) && !existsSync(mark)) renameSync(this.profile, `${this.profile}-before-${Date.now()}`);
    mkdirSync(this.profile, { recursive: true, mode: 0o700 });
    writeFileSync(mark, "");
    const args = [`--user-data-dir=${this.profile}`, "--no-first-run", "--no-default-browser-check", "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding", "--disable-background-timer-throttling", ...QUIET, `--load-extension=${ext}`];
    if (plainStore(exe)) args.push(process.platform === "darwin" ? "--use-mock-keychain" : "--password-store=basic");
    if (this.headless) args.push("--headless=new", "--window-size=1280,900");
    if (process.env.NOD_NO_SANDBOX) args.push("--no-sandbox");
    const child = spawn(exe, [...args, "about:blank"], { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
    // It runs, but a busy computer (just started, say) can take longer.
    if (!(await this.bridge.ready(20000)) && !(profileRuns(this.profile) && (await this.bridge.ready(40000)))) { await stopProfile(this.profile); return this.makeDo(); }
    if (process.env.NOD_DEBUG || process.env.NOD_HEADLESS) writeFileSync(join(this.profile, "DevToolsActivePort"), this.bridge.address + "\n"); // tests look inside
  }
  // This browser does not update itself. Only while nobody uses it (idle): asked again after the download, which takes a while.
  async update(log, idle) {
    if (this.older || !this.bridge || process.env.NOD_CFT || !existsSync(cftExe(this.dir) || "")) return;
    const got = await fetchBrowser(this.dir, log, { newer: true, swap: async () => { if (!idle()) throw new Error("it is in use again; later"); this.port = 0; this.root?.close(); this.root = null; await stopProfile(this.profile); this.bridge.drop(); } });
    if (got) log("browser updated");
  }

  // The same profile in an ordinary window, without the debugging port: for the steps only a person at the computer
  // can do (a passkey, a certificate program, a site that refuses driven browsers). Resolves when it is closed.
  async byHand(url) {
    if (this.bridge && (await this.withExtension())) { // already an ordinary browser: open the page, wait until it is closed
      const { id } = await this.bridge.ask("open", { url, focused: true });
      return (this.starting = (async () => { while ((await this.bridge.ask("list").catch(() => [])).some((t) => t.id === id)) await sleep(1000); })().finally(() => { this.starting = null; }));
    }
    const exe = await browserExe(this.dir);
    this.port = 0;
    this.root = null;
    await stopProfile(this.profile);
    const args = [`--user-data-dir=${this.profile}`, "--no-first-run", "--no-default-browser-check", ...QUIET];
    if (plainStore(exe)) args.push(process.platform === "darwin" ? "--use-mock-keychain" : "--password-store=basic");
    if (process.env.NOD_NO_SANDBOX) args.push("--no-sandbox");
    if (this.headless) args.push("--headless=new");
    const child = spawn(exe, [...args, "--new-window", url], { stdio: "ignore" });
    this.starting = new Promise((res) => { child.on("exit", res); child.on("error", res); }).finally(() => { this.starting = null; });
    return this.starting;
  }

  async version() {
    await this.start();
    return (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json();
  }

  async tabs() {
    await this.start();
    const list = await (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json();
    return list.filter((t) => t.type === "page" && !t.url.startsWith("devtools://")).map((t) => ({ id: t.id, title: t.title, url: t.url }));
  }

  // Right after its start a browser can lose the first page for good (seen on Windows: the site is never even asked;
  // the next tab works). So in the first minute each opened page is checked, and opened again when nothing came.
  // "sure": after a stuck tab, whose process can take a moment to go and would take the new tab with it.
  async newTab(url, profile) { // profile: only ego lite has a choice
    const r = await fetch(`http://127.0.0.1:${this.port}/json/new?${encodeURIComponent(url)}`, { method: "PUT", signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error("NO_NEW_TAB");
    return r.json();
  }
  async open(url, sure = false, profile) {
    if (this.bridge) await this.bridge.answers(true); // it may have been closed a moment ago
    await this.start();
    for (let n = 0; ; n++) {
      const t = await this.newTab(url, profile).catch(async (e) => { // closed just now: start it again, once
        if (!this.bridge || (await this.bridge.answers(true))) throw e;
        await this.start();
        return this.newTab(url, profile);
      });
      const tab = { id: t.id, title: t.title, url: t.url };
      if (n >= 3 || (!sure && Date.now() - (this.startedAt || 0) > 60000) || (await this.arrived(t.id, 3000 + n * 3000))) return tab;
      this.emit("reopened"); if (process.env.NOD_DEBUG) console.error("the page did not start loading; opening it again");
      await fetch(`http://127.0.0.1:${this.port}/json/close/${t.id}`).catch(() => {});
    }
  }
  async arrived(id, ms) {
    const end = Date.now() + ms;
    let t = null;
    try {
      while (Date.now() < end) {
        t ||= await this.attach(id).catch(() => null);
        // Only looks, sets nothing up in the page: an agent may be attaching to the same tab right now.
        const at = (await t?.send("Runtime.evaluate", { expression: "location.href", returnByValue: true }, 1000).catch(() => null))?.result?.value;
        if (at && at !== "about:blank") return true;
        await sleep(100);
      }
      return false;
    } finally { t?.close(); }
  }

  // Every page with the tab that opened it (login pop-ups name their opener here; /json/list does not).
  async targets() {
    await this.start();
    if (!this.root || this.root.closed) {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json();
      const ws = new WebSocket(webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ATTACH_FAILED")); });
      this.root = new Tab(ws, null);
    }
    return (await this.root.send("Target.getTargets", {}, 3000)).targetInfos.filter((t) => t.type === "page");
  }

  // The same list without ever starting the browser: null when it is not running or does not answer.
  async openNow() {
    if (this.bridge && !this.older ? !this.bridge.ext : !this.port || !(await answers(this.port))) return null;
    return Promise.race([this.targets().catch(() => null), sleep(5000).then(() => null)]);
  }

  async attach(targetId) {
    await this.start();
    const ws = new WebSocket(`ws://127.0.0.1:${this.port}/devtools/page/${targetId}`);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ATTACH_FAILED")); });
    return new Tab(ws, targetId);
  }
}

// Ends the browser on this profile and waits until it is really gone: a new one started before that would hand its
// page to the dying one and exit.
async function stopProfile(profile) {
  if (process.platform === "win32") { killProfile(profile); return sleep(1500); }
  const pids = () => { try { return execFileSync("pgrep", ["-f", `user-data-dir=${profile}`], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number); } catch { return []; } };
  if (!pids().length) return;
  killProfile(profile);
  for (let i = 0; i < 50 && pids().length; i++) await sleep(200);
  for (const p of pids()) try { process.kill(p, "SIGKILL"); } catch {}
  await sleep(300);
}

function profileRuns(profile) {
  if (process.platform === "win32") return existsSync(join(profile, "lockfile"));
  try { return !!execFileSync("pgrep", ["-f", `user-data-dir=${profile}`], { encoding: "utf8" }).trim(); } catch { return false; }
}

// The extension with the way to this nod written into it: no other program can pose as nod to it, or as it to nod.
export function writeExtension(to, bridge) {
  const users = !!bridge.users;
  const from = join(dirname(fileURLToPath(import.meta.url)), "../extension");
  mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const f of readdirSync(from)) copyFileSync(join(from, f), join(to, f));
  const js = join(to, "background.js");
  writeFileSync(js, readFileSync(js, "utf8").replace(/const NOD = .*/, () => `const NOD = "ws://127.0.0.1:${bridge.port}/extension/${bridge.secret}";`).replace(/const USERS = .*/, `const USERS = ${users};`), { mode: 0o600 });
  if (!users) return;
  const about = join(to, "manifest.json");
  writeFileSync(about, JSON.stringify({ ...JSON.parse(readFileSync(about, "utf8")), description: "Hands the one tab the agent names to your phone when only you can go on." }, null, 2));
}

// The user's own Chrome, with the logins it already has. nod never starts or closes it, and reaches it only through the
// extension the user put there once.
export class UsersChrome extends Browser {
  async start() {
    if (!(await this.bridge.ready(4000)) || !(await this.bridge.answers())) throw new Error("NO_CHROME");
    return (this.port = this.bridge.address);
  }
  // A tab the user or another tool opened: { tabs } that fit. With exactly one, nod may work in it from now on.
  async adopt(how) { await this.start(); return (await this.bridge.ask("adopt", how)).tabs; }
}

export function killProfile(profile) {
  try {
    if (process.platform === "win32") {
      const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${profile.replace(/'/g, "''")}*' -and $_.Name -match 'chrome|msedge' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
      execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
    } else {
      execFileSync("pkill", ["-f", `user-data-dir=${profile}`], { stdio: "ignore" });
    }
  } catch {}
}

export class Tab extends EventEmitter {
  constructor(ws, id) {
    super();
    this.ws = ws;
    this.id = id;
    this.seq = 0;
    this.pending = new Map();
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) {
        const p = this.pending.get(d.id);
        this.pending.delete(d.id);
        clearTimeout(p.t);
        d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
      } else if (d.method) {
        if (d.method.startsWith("Network.")) this.net(d.method.slice(8), d.params);
        this.emit(d.method, d.params);
      }
    };
    ws.onclose = () => { this.closed = true; this.emit("closed"); for (const p of this.pending.values()) p.rej(new Error("TAB_CLOSED")); };
  }
  // Requests under way that can still change what the page shows. Not those of extensions: the frame one puts into
  // every page (Aside has one built in) never reports its end.
  net(what, p) {
    this.under ||= new Map();
    if (what === "reset") this.under.clear();
    else if (what === "requestWillBeSent" && /^(Document|XHR|Fetch|Script)$/.test(p.type || "") && !/^chrome-extension:/.test(p.request?.url || "")) {
      const first = this.under.get(p.requestId)?.first || Date.now();
      this.under.delete(p.requestId); // sent on to another address: it is the newest again
      this.under.set(p.requestId, { at: Date.now(), first, page: p.type === "Document" && p.frameId === this.id, frame: p.type === "Document" && p.frameId !== this.id });
    } else if (what === "loadingFinished" || what === "loadingFailed") {
      const r = this.under.get(p.requestId);
      if (!r) return;
      // A new page is there: what the one before it had asked for may never report its end.
      if (r.page && what === "loadingFinished") this.upTo(p.requestId); else this.under.delete(p.requestId);
    } else return;
    this.netAt = Date.now();
  }
  upTo(last) { for (const id of [...this.under.keys()]) { this.under.delete(id); if (id === last) return; } }
  // The page says itself that it is there, and since when: its request is over, also when the news of that got lost
  // (ego lite connects to a tab anew at times, and what happens meanwhile is not heard).
  arrived(since) {
    const r = [...(this.under || [])].findLast(([, r]) => r.page && r.first - 500 < since);
    if (r) this.upTo(r[0]);
  }
  // Is something the page asked for after that moment still under way? However long it takes, unlike quiet().
  waits(since) { return [...(this.under?.values() || [])].some((r) => !r.frame && r.at >= since); }
  // Since when the next page is on its way (0: it is not). Until it is there, this one answers nothing it is asked.
  get leaving() { const at = [...(this.under?.values() || [])].filter((r) => r.page).map((r) => r.first); return at.length ? Math.min(...at) : 0; }
  // The end of a frame from another site (an advert, a card company) is reported to that frame only: not waited for long.
  quiet(ms) {
    const now = Date.now();
    return now - (this.netAt || 0) > ms && ![...(this.under || new Map()).values()].some((r) => now - r.at < (r.frame ? 3000 : 15000));
  }
  send(method, params = {}, timeout = 15000) {
    if (this.closed) return Promise.reject(new Error("TAB_CLOSED"));
    return new Promise((res, rej) => {
      const id = ++this.seq;
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error("TIMEOUT " + method)); }, timeout);
      this.pending.set(id, { res, rej, t });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  // Runs in an isolated world: it sees the page's elements, but the page's own scripts can neither see nor replace
  // what is kept there (the list of fields a password is typed into). A page target's id is its main frame's id.
  async eval(expression, timeout, frameId = this.id) {
    const { executionContextId } = await this.send("Page.createIsolatedWorld", { frameId, worldName: "nod" }, timeout);
    const r = await this.send("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true, awaitPromise: true }, timeout);
    if (r.exceptionDetails) throw new Error("EVAL " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  // The frame id behind the iframe element HIT_JS kept.
  async frameOf(frameId = this.id) {
    const { executionContextId } = await this.send("Page.createIsolatedWorld", { frameId, worldName: "nod" });
    const { result } = await this.send("Runtime.evaluate", { expression: "window.__frame", contextId: executionContextId });
    return (await this.send("DOM.describeNode", { objectId: result.objectId })).node.frameId;
  }
  close() { try { this.ws.close(); } catch {} }
}
