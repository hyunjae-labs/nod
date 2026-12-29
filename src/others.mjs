// Browsers made for agents (Aside, ego lite) already have a way in: the tool they install next to themselves. nod runs a
// small script in that tool, which answers the way the nod extension does. Nothing has to be put into the browser.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, delimiter, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { Bridge } from "./bridge.mjs";
import { UsersChrome } from "./browser.mjs";

export const OTHERS = { aside: { name: "Aside", tool: "aside", env: "NOD_ASIDE" }, ego: { name: "ego lite", tool: "ego-browser", env: "NOD_EGO" } };
const HERE = dirname(fileURLToPath(import.meta.url));
// nod's own background program has a short PATH, so the usual places are looked in as well.
export function toolOf(kind, env = process.env) {
  const { tool, env: key } = OTHERS[kind];
  if (env[key]) return existsSync(env[key]) ? env[key] : null;
  const names = process.platform === "win32" ? [tool + ".exe", tool + ".cmd"] : [tool];
  const dirs = [...(env.PATH || "").split(delimiter), join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean);
  for (const d of dirs) for (const n of names) if (existsSync(join(d, n))) return join(d, n);
  return null;
}

// Of the whole browser, not of one tab: never asked for there.
const WHOLE = /^(Network\.(\w*Cookies?|clearBrowser\w+)|Storage\.\w+|Browser\.\w+|Target\.\w+)$/;
const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".heic": "image/heic", ".pdf": "application/pdf", ".txt": "text/plain" };

// Stands where the extension's connection to the Bridge would be: messages in, messages out.
class Side extends EventEmitter {
  constructor(kind, { name = "nod", log = () => {} } = {}) {
    super();
    this.kind = kind; this.name = name; this.log = log;
    this.queue = []; this.socket = { destroy: () => {} };
    this.secret = randomBytes(18).toString("base64url");
  }
  async start() {
    const tool = toolOf(this.kind);
    if (!tool) throw new Error("not installed");
    this.server = createServer((q, r) => this.http(q, r));
    await new Promise((ok, no) => { this.server.once("error", no); this.server.listen(0, "127.0.0.1", ok); });
    const shell = /\.cmd$/.test(tool); // which cuts a path at its first space
    this.child = spawn(shell ? `"${tool}"` : tool, this.kind === "ego" ? ["nodejs"] : ["mcp"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell });
    this.said = "";
    const hear = (d) => { this.said = (this.said + d).slice(-2000); };
    this.child.stderr.on("data", hear);
    this.child.on("error", (e) => { hear(e.message); this.end(); });
    this.child.on("exit", () => this.end());
    this.child.stdin.on("error", () => {});
    const script = (f) => readFileSync(join(HERE, "sides", f), "utf8").replaceAll("__NOD__", () => `http://127.0.0.1:${this.server.address().port}/${this.secret}`).replaceAll("__NAME__", () => this.name);
    const hello = new Promise((ok, no) => { this.once("hello", ok); this.once("close", () => no(new Error(this.said.split("\n").filter((l) => l.trim() && !/"event":"startup"/.test(l)).pop()?.trim().slice(0, 300) || "it closed at once"))); });
    if (this.kind === "ego") { this.child.stdout.on("data", hear); this.child.stdin.end(script("common.js") + script("ego.js")); }
    else this.calls(script("common.js") + script("aside.js") + "globalThis.nodWork = (until) => work(until, refilm);").catch((e) => { hear("\n" + e.message); this.end(); });
    const late = setTimeout(() => { this.said += "\nit did not answer"; this.end(); }, 20000);
    try { await hello; } finally { clearTimeout(late); }
    // The tool is alive as long as it comes back for more.
    this.watch = setInterval(() => { if (Date.now() - this.heard > 60000) this.end(); }, 10000);
    this.watch.unref();
  }
  // Aside's tool speaks MCP.
  async calls(script) {
    let rest = "", n = 0;
    const waits = new Map();
    this.child.stdout.setEncoding("utf8").on("data", (d) => {
      rest += d;
      for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) { try { const m = JSON.parse(rest.slice(0, i)); waits.get(m.id)?.(m); waits.delete(m.id); } catch {} }
    });
    const send = (o) => this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
    const ask = (method, params) => new Promise((ok, no) => { const id = ++n; waits.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); send({ id, method, params }); });
    const repl = async (code) => { const r = await ask("tools/call", { name: "repl", arguments: { code } }); const text = (r.content || []).map((c) => c.text || "").join("\n"); if (r.isError) throw new Error(text.slice(0, 500)); return text; };
    await ask("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "nod", version: "1" } });
    send({ method: "notifications/initialized" });
    const first = await repl(`${script}\nconsole.log("nod ready");`);
    if (!/nod ready/.test(first)) throw new Error(first.slice(0, 500));
    while (!this.over) if (!/nod more/.test(await repl(`console.log("nod " + (await nodWork(Date.now() + 90000)));`))) break;
    this.end();
  }
  http(q, r) {
    const answer = (o, code = 200) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(o)); };
    // A web page always names itself and does not know the secret.
    if (q.headers.origin || q.method !== "POST" || !q.url.startsWith(`/${this.secret}/`)) { q.resume(); return answer({}, 403); }
    this.heard = Date.now();
    const parts = [];
    q.on("data", (d) => parts.push(d));
    q.on("end", () => {
      if (q.url.endsWith("/in")) {
        this.wake?.();
        const give = () => { clearTimeout(t); this.wake = null; answer({ bye: !!this.over, list: this.queue.splice(0) }); };
        const t = setTimeout(give, this.queue.length || this.over ? 0 : 15000);
        this.wake = give;
        r.once("close", () => { if (this.wake === give) { clearTimeout(t); this.wake = null; } });
        return;
      }
      answer({});
      let l = [];
      try { l = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch {}
      for (const m of l) { if (m.hello) { m.hello.agent = ""; this.emit("hello"); } this.emit("message", JSON.stringify(m)); }
    });
  }
  // From the Bridge.
  send(text) {
    const m = JSON.parse(text);
    if (m.op === "cmd" && WHOLE.test(m.method)) return void setImmediate(() => this.emit("message", JSON.stringify({ n: m.n, error: "NOT_IN_USERS_CHROME" })));
    if (this.kind === "aside" && m.method === "DOM.setFileInputFiles") // it may not read nod's folder
      try { m.params.files = m.params.files.map((f) => ({ name: basename(f), type: TYPES[extname(f).toLowerCase()] || "application/octet-stream", data: readFileSync(f).toString("base64") })); } catch {}
    this.queue.push(m);
    this.wake?.();
  }
  close() { this.end(); }
  end() {
    if (this.over) return;
    this.over = true;
    clearInterval(this.watch);
    this.wake?.();
    this.emit("close");
    // It ends by itself when told "bye"; not left behind if it does not.
    setTimeout(() => { try { this.child?.kill(); } catch {} this.server?.close(); this.server?.closeAllConnections?.(); }, 1500);
  }
}

export class OtherBrowser extends UsersChrome {
  constructor(dir, kind, { name, log } = {}) {
    super(dir, { bridge: new Bridge({ ports: [0], id: null }) });
    this.kind = kind; this.opts = { name, log };
  }
  get connected() { return !!this.bridge.ext; }
  async start() {
    this.usedAt = Date.now();
    if (!this.bridge.server) await (this.opening ||= this.bridge.start());
    // A tool that is still starting answers nothing yet, and must not be taken for a dead one.
    if (this.joining) await this.joining;
    else if (!(await this.bridge.answers())) await (this.joining ||= this.join().finally(() => { this.joining = null; }));
    return (this.port = this.bridge.address);
  }
  async join() {
    const side = new Side(this.kind, this.opts);
    side.on("hello", () => {}); // the Bridge listens from the first message on
    this.bridge.onExtension(side);
    try { await side.start(); } catch (e) { side.end(); throw Object.assign(new Error("NO_OTHER"), { kind: this.kind, why: e.message }); }
    this.root = null;
  }
  async open(...how) { if (this.joining) await this.joining; return super.open(...how); }
  async newTab(url, profile) { return Promise.race([this.bridge.ask("open", { url, profile }), new Promise((_, no) => setTimeout(no, 60000, new Error("NO_NEW_TAB")).unref())]); }
  stop() { this.bridge.ext?.close(); }
}
