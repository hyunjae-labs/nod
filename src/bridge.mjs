// Speaks the DevTools address format (/json/..., /devtools/page/<id>) to the rest of nod and passes everything on to
// the extension in nod's browser. So nothing else in nod needs to know which browser it is.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { acceptUpgrade } from "./ws.mjs";

export const EXTENSION_ID = "afcidfninglcdgofbghkpblalaenanop"; // follows from "key" in extension/manifest.json
const BIG = 64 * 1024 * 1024; // pictures of the page come through here

export class Bridge {
  constructor({ ports = [0], id = EXTENSION_ID, version = null, secret = null, users = false } = {}) {
    this.users = users; // the extension in the user's own Chrome, which may have it in several profiles: the first one stays
    this.secret = secret || randomBytes(18).toString("base64url");
    this.version = version; // of the extension files on this computer
    this.kids = new Map(); // frame of another site -> { info, parent }
    this.roots = new Set(); // whole-browser clients (Playwright)
    this.ports = ports; this.id = id; this.ext = null; this.n = 0; this.waiting = new Map(); this.clients = new Map(); this.waiters = [];
  }
  // Used where nod has a port: the secret in the path keeps other programs on this computer out of the browser.
  get address() { return `${this.port}/${this.secret}`; }

  async start() {
    this.server = createServer((q, r) => this.http(q, r).catch((e) => { r.writeHead(500); r.end(e.message); }));
    this.server.on("upgrade", (q, s) => {
      s.on("error", () => {});
      if (q.url === "/extension/" + this.secret) {
        // Only this extension: a web page always sends its own address here and cannot change it.
        const from = q.headers.origin || "";
        if (!/^chrome-extension:\/\/[a-p]{32}$/.test(from) || (this.id && from !== "chrome-extension://" + this.id)) return s.destroy();
        return acceptUpgrade(q, s, (c) => this.onExtension(c), BIG);
      }
      const m = /^\/devtools\/(page|browser)\/([\w-]+)$/.exec(this.inside(q.url));
      if (!m || q.headers.origin) return s.destroy();
      acceptUpgrade(q, s, (c) => m[1] === "page" ? this.onClient(c, m[2]) : this.onRoot(c), BIG);
    });
    for (const p of this.ports) {
      try { await new Promise((ok, no) => { this.server.once("error", no); this.server.listen(p, "127.0.0.1", ok); }); this.port = this.server.address().port; return this.port; } catch (e) { if (e.code !== "EADDRINUSE") throw e; }
    }
    throw new Error("BRIDGE_NO_PORT");
  }
  inside(url) { const p = "/" + this.secret; return url.startsWith(p + "/") ? url.slice(p.length) : ""; }
  stop() { this.ext?.close(); this.server?.close(); this.server?.closeAllConnections?.(); }

  ready(ms = 5000) {
    if (this.ext) return Promise.resolve(true);
    return new Promise((r) => { const t = setTimeout(() => r(false), ms); this.waiters.push(() => { clearTimeout(t); r(true); }); });
  }
  onExtension(c) {
    if (this.users && this.ext && Date.now() - this.heard < 45000) return c.close(4001);
    this.ext?.close();
    this.ext = c;
    this.okAt = 0;
    this.heard = Date.now();
    c.on("message", (t) => {
      this.heard = Date.now();
      const m = JSON.parse(t);
      if (m.hello) {
        this.about = m.hello;
        if (this.version && m.hello.version !== this.version && !this.told) { this.told = true; this.renew?.(); c.send(JSON.stringify({ n: 0, op: "reload" })); return; } // nod was updated: load the new files
         for (const w of this.waiters.splice(0)) w(); }
      else if (m.n) { const p = this.waiting.get(m.n); this.waiting.delete(m.n); if (p) m.error ? p.no(new Error(m.error)) : p.ok(m.result); }
      else if (m.kid) { this.kids.set(m.kid.targetId, { info: m.kid, parent: m.parent }); for (const x of this.roots) if (x.seen.has(m.parent)) x.show(m.kid, m.parent); }
      else if (m.born) this.tell(m.born);
      else if (m.gone) {
        this.kids.delete(m.gone);
        for (const x of this.clients.get(m.gone) || []) x.close();
        for (const x of this.roots) x.hide(m.gone);
      } else if (m.target) {
        const s = JSON.stringify({ method: m.method, params: m.params });
        for (const x of this.clients.get(m.target) || []) x.send(s);
        for (const x of this.roots) if (x.seen.has(m.target)) x.send(JSON.stringify({ sessionId: m.target, method: m.method, params: m.params }));
      }
    });
    c.on("close", () => {
      if (this.ext !== c) return;
      this.ext = null;
      for (const p of this.waiting.values()) p.no(new Error("NO_EXTENSION"));
      this.waiting.clear();
      this.kids.clear();
      for (const set of [...this.clients.values(), this.roots]) for (const x of [...set]) x.close();
    });
  }
  // A browser that is closing keeps its connection for up to 20 seconds and answers nothing (2026-12-22).
  drop() { const c = this.ext; if (c) { c.close(); c.socket.destroy(); } }
  async answers(now = false) {
    if (!this.ext) return false;
    if (!now && Date.now() - (this.okAt || 0) < 2000) return true;
    const c = this.ext;
    this.asking ||= Promise.race([this.ask("list").then(() => true, () => false), new Promise((r) => setTimeout(r, 4000, false))]).finally(() => { this.asking = null; });
    if (await this.asking) { this.okAt = Date.now(); return true; }
    if (this.ext === c) this.drop();
    return false;
  }
  ask(op, more = {}) {
    if (!this.ext) return Promise.reject(new Error("NO_EXTENSION"));
    return new Promise((ok, no) => { const n = ++this.n; this.waiting.set(n, { ok, no }); this.ext.send(JSON.stringify({ n, op, ...more })); });
  }

  async http(q, r) {
    const send = (o, code = 200) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(o)); };
    if (q.headers.host !== `127.0.0.1:${this.port}` || q.headers.origin || !this.inside(q.url)) return send({}, 403);
    const u = new URL(this.inside(q.url) || "/", "http://x"), page = (t) => ({ type: "page", id: t.id, url: t.url, title: t.title, webSocketDebuggerUrl: `ws://127.0.0.1:${this.address}/devtools/page/${t.id}` });
    u.pathname = u.pathname.replace(/\/$/, "");
    if (u.pathname === "/json/version") {
      if (!this.ext) return send({}, 503);
      return send({ Browser: "Chrome/" + (/Chrome\/([\d.]+)/.exec(this.about?.agent || "")?.[1] || "?"), webSocketDebuggerUrl: `ws://127.0.0.1:${this.address}/devtools/browser/nod` });
    }
    if (u.pathname === "/json/list" || u.pathname === "/json") return send((await this.ask("list")).map(page));
    if (u.pathname === "/json/new") return q.method === "PUT" ? send(page(await this.open(decodeURIComponent(u.search.slice(1))))) : send({}, 405);
    const m = /^\/json\/(close|activate)\/([\w-]+)$/.exec(u.pathname);
    if (m) { await this.ask(m[1], { target: m[2] }); return send({}); }
    send({}, 404);
  }

  async open(url) { const x = await this.ask("open", { url }); await this.tell(x); return x; }
  async tell(x) { // a new tab, for clients that follow the whole browser
    const who = [...this.roots].filter((c) => c.auto);
    if (who.length && (await this.ask("attach", { target: x.id }).then(() => true, () => false))) for (const c of who) c.show(info(x));
  }
  async command(target, method, params) {
    // Several clients share one connection to the tab. These only report what is already there when switched on anew.
    if (method === "Runtime.enable") await this.ask("cmd", { target, method: "Runtime.disable" }).catch(() => {});
    if (method === "Page.setLifecycleEventsEnabled" && params?.enabled) await this.ask("cmd", { target, method, params: { enabled: false } }).catch(() => {});
    if (/^(Runtime|Network|Page|DOM)\.disable$/.test(method)) return {}; // another client may still need it
    return this.ask("cmd", { target, method, params });
  }

  // One tab, or one frame of another site in it.
  onClient(c, target) {
    const set = this.clients.get(target) || this.clients.set(target, new Set()).get(target);
    set.add(c);
    c.on("message", (t) => {
      const m = JSON.parse(t);
      this.command(target, m.method, m.params).then((result) => c.send(JSON.stringify({ id: m.id, result })), (e) => c.send(JSON.stringify({ id: m.id, error: { message: e.message } })));
    });
    c.on("close", () => { set.delete(c); if (!set.size) { this.clients.delete(target); this.letGo(target); } });
    this.ask("attach", { target }).catch(() => c.close());
  }
  // Chrome shows a bar while a tab is connected: gone again soon after the last client.
  letGo(target) {
    setTimeout(() => {
      if (this.ext && !this.kids.has(target) && !this.clients.has(target) && ![...this.roots].some((x) => x.seen.has(target))) this.ask("detach", { target }).catch(() => {});
    }, 3000).unref?.();
  }

  // The whole browser, as Playwright's connectOverCDP expects it. A tab's id is also the name of its session.
  onRoot(c) {
    c.seen = new Set();
    this.roots.add(c);
    const event = (method, params, sessionId) => c.send(JSON.stringify({ method, params, ...(sessionId ? { sessionId } : {}) }));
    c.show = (targetInfo, parent) => {
      if (c.seen.has(targetInfo.targetId)) return;
      c.seen.add(targetInfo.targetId);
      event("Target.attachedToTarget", { sessionId: targetInfo.targetId, targetInfo: { ...targetInfo, attached: true }, waitingForDebugger: false }, parent);
    };
    c.hide = (id) => { if (c.seen.delete(id)) event("Target.detachedFromTarget", { sessionId: id, targetId: id }, this.kids.get(id)?.parent); };
    const open = async (id) => { await this.ask("attach", { target: id }); };
    const own = {
      "Browser.getVersion": async () => ({ protocolVersion: "1.3", product: "Chrome/" + (/Chrome\/([\d.]+)/.exec(this.about?.agent || "")?.[1] || "0"), revision: "", userAgent: this.about?.agent || "", jsVersion: "" }),
      "Browser.setDownloadBehavior": async () => ({}),
      "Browser.close": async () => ({}), // never the user's browser
      "Target.getBrowserContexts": async () => ({ browserContextIds: [] }),
      "Target.setDiscoverTargets": async () => ({}),
      "Target.getTargets": async () => ({ targetInfos: (await this.ask("list")).map(info) }),
      "Target.getTargetInfo": async (p) => ({ targetInfo: p?.targetId ? (await this.ask("list")).map(info).find((x) => x.targetId === p.targetId) : { targetId: "nod", type: "browser", title: "", url: "", attached: true, canAccessOpener: false } }),
      "Target.setAutoAttach": async (p) => { c.auto = !!p.autoAttach; if (c.auto) for (const x of await this.ask("list")) { await open(x.id); c.show(info(x)); } return {}; },
      "Target.attachToTarget": async (p) => { const x = (await this.ask("list")).find((y) => y.id === p.targetId); if (!x) throw new Error("No target with given id found"); await open(x.id); c.show(info(x)); return { sessionId: x.id }; },
      "Target.createTarget": async (p) => { const x = await this.open(p.url || "about:blank"); await open(x.id); c.show(info(x)); return { targetId: x.id }; },
      "Target.closeTarget": async (p) => { await this.ask("close", { target: p.targetId }); return { success: true }; },
    };
    c.on("message", (t) => {
      const m = JSON.parse(t), sid = m.sessionId;
      let run;
      if (!sid) run = own[m.method] ? own[m.method](m.params) : Promise.reject(new Error(`'${m.method}' wasn't found`));
      else if (m.method === "Target.setAutoAttach") { run = Promise.resolve({}); for (const [, k] of this.kids) if (k.parent === sid) c.show(k.info, sid); }
      else run = this.command(sid, m.method, m.params);
      run.then((result) => c.send(JSON.stringify({ id: m.id, sessionId: sid, result })), (e) => c.send(JSON.stringify({ id: m.id, sessionId: sid, error: { message: e.message } })));
    });
    c.on("close", () => { this.roots.delete(c); for (const id of c.seen) this.letGo(id); });
  }
}
const info = (x) => ({ targetId: x.id, type: "page", title: x.title, url: x.url, attached: false, canAccessOpener: false, openerId: x.openerId, browserContextId: "nod" });
