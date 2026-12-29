// The phone reaches this computer through a Cloudflare Quick Tunnel: no account, nothing to open on the router,
// the computer only connects out. Limits from Cloudflare's docs (checked 2026-12-22): no uptime guarantee, 200
// requests in flight, no Server-Sent Events (WebSocket works: measured), a new hostname on every start, meant for
// testing and development.
//
// Because the hostname changes on every start, cloudflared runs on its own (detached) and outlives the daemon: when
// the daemon restarts (an update), it adopts the running tunnel, the address stays, and an open phone page just
// reconnects. A tunnel counts as ready only after a request through its public address reached our /health.
import { spawn, execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, chmodSync, renameSync, writeFileSync, readFileSync, openSync, closeSync, statSync, rmSync } from "node:fs";
import { join, delimiter, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { Resolver, promises as dnsPromises } from "node:dns";
import { request } from "node:https";

// The self-check must not use the system resolver: a lookup made before Cloudflare publishes the new name is cached
// as "no such host" (macOS kept it for minutes, 2026-12-22) and every later check, and every program on this computer,
// then fails. Asking the DNS servers directly skips that cache.
const resolver = new Resolver({ timeout: 3000, tries: 1 });
try { resolver.setServers([...new Set([...new Resolver().getServers(), "1.1.1.1", "8.8.8.8"])]); } catch {}
const lookup = (host, opts, cb) => resolver.resolve4(host, (err, addrs) => {
  if (err || !addrs?.length) return cb(err || new Error("ENOTFOUND"));
  if (opts?.all) return cb(null, addrs.map((a) => ({ address: a, family: 4 })));
  cb(null, addrs[0], 4);
});
// A new address takes about 10 seconds to appear in DNS, on some days many minutes: a new tunnel would only begin the
// wait anew. Asking any ordinary DNS server before that makes it remember
// "no such address" for up to a minute, also for a phone on the same network. So first ask the servers that hold the
// record themselves (they remember nothing), and nobody else until it is there.
export async function inDns(host, { limit = 900000, servers, blind = 15000 } = {}) {
  const t0 = Date.now(), direct = new dnsPromises.Resolver({ timeout: 2000, tries: 1 });
  try {
    if (!servers) {
      const usual = new dnsPromises.Resolver({ timeout: 3000, tries: 2 });
      const names = await usual.resolveNs(host.split(".").slice(-2).join("."));
      servers = (await Promise.all(names.map((n) => usual.resolve4(n).catch(() => [])))).flat();
    }
    direct.setServers(servers);
  } catch { servers = []; }
  for (let silent = 0; servers.length && silent < 3 && Date.now() - t0 < limit; ) {
    try { if ((await direct.resolve4(host)).length) return true; }
    catch (e) { if (/ENOTFOUND|ENODATA/.test(e.code)) silent = 0; else silent++; }
    await sleep(500);
  }
  if (Date.now() - t0 >= limit) return false;
  await sleep(blind); // this network lets nobody ask them directly
  return null;
}
const online = () => new Promise((res) => {
  const req = request("https://www.cloudflare.com/cdn-cgi/trace", { lookup, timeout: 5000 }, (r) => { r.resume(); res(true); });
  req.on("timeout", () => req.destroy());
  req.on("error", () => res(false));
  req.end();
});
export function getHealth(url, ownDns = false, ask = request) {
  return new Promise((res) => {
    const req = ask(url + "/health", { ...(ownDns ? {} : { lookup }), timeout: 5000, headers: { "cache-control": "no-store" } }, (r) => {
      let body = "";
      r.on("data", (d) => (body += d));
      r.on("end", () => res(r.statusCode === 200 && body.startsWith("nod ")));
      r.on("error", () => res(false)); // cut off half-way: neither "end" nor an error of the request
      r.on("close", () => res(false));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => res(false));
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One known version with its SHA-256 (from Cloudflare's release page, 2026-12-22), so a changed download never runs.
export const CLOUDFLARED = "2026.12.2";
const SUMS = {
  "cloudflared-darwin-amd64.tgz": "f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97",
  "cloudflared-darwin-arm64.tgz": "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3",
  "cloudflared-linux-amd64": "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
  "cloudflared-linux-arm": "e175a36a85d351d0eb2078bd1f7b7b1ce65330644ab85ce30849244f4eb60010",
  "cloudflared-linux-arm64": "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
  "cloudflared-windows-amd64.exe": "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
};

export function releaseAsset(platform = process.platform, arch = process.arch) {
  const a = { arm64: "arm64", x64: "amd64", arm: "arm" }[arch];
  const name = !a ? "" : platform === "darwin" ? `cloudflared-darwin-${a}.tgz`
    : platform === "win32" ? "cloudflared-windows-amd64.exe" // Windows on ARM runs it too
    : platform === "linux" ? `cloudflared-linux-${a}` : "";
  return SUMS[name] ? { name, sha256: SUMS[name], tgz: name.endsWith(".tgz") } : null;
}

// Looks in PATH itself: Windows' "where" would also pick a file from the current folder.
function onPath(name) {
  for (const d of (process.env.PATH || "").split(delimiter)) if (d && isAbsolute(d) && existsSync(join(d, name))) return join(d, name);
  return null;
}

// cloudflared on PATH, else in <dir>/bin, else downloaded there from Cloudflare's GitHub releases.
export async function ensureCloudflared(dir, log = () => {}) {
  const exe = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
  const local = join(dir, "bin", exe);
  if (process.env.NOD_CLOUDFLARED && existsSync(process.env.NOD_CLOUDFLARED)) return process.env.NOD_CLOUDFLARED;
  if (existsSync(local)) return local;
  const found = onPath(exe);
  if (found) return found;
  const asset = releaseAsset();
  if (!asset) throw new Error("NO_TUNNEL_BINARY");
  mkdirSync(join(dir, "bin"), { recursive: true });
  const url = `https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED}/${asset.name}`;
  log(`downloading ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`DOWNLOAD_FAILED ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (createHash("sha256").update(buf).digest("hex") !== asset.sha256) throw new Error("DOWNLOAD_CHANGED");
  if (asset.tgz) {
    const tgz = join(dir, "bin", asset.name);
    writeFileSync(tgz, buf);
    execFileSync("tar", ["-xzf", tgz, "-C", join(dir, "bin"), "cloudflared"]);
  } else {
    writeFileSync(local + ".part", buf);
    renameSync(local + ".part", local);
  }
  if (process.platform !== "win32") chmodSync(local, 0o755);
  return local;
}

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// A saved pid may belong to some other program after a reboot: check what it is before trusting or stopping it.
export function pidIs(pid, what) {
  if (!Number.isSafeInteger(pid) || pid < 2 || !pidAlive(pid)) return false;
  try {
    const out = process.platform === "win32"
      ? execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true })
      : execFileSync("ps", ["-ww", "-p", String(pid), "-o", "command="], { encoding: "utf8" });
    return out.includes(what);
  } catch { return false; }
}

export class Tunnel extends EventEmitter {
  constructor(dir, port, log = () => {}) {
    super();
    this.dir = dir;
    this.port = port;
    this.log = log;
    this.url = null;
    this.ready = false;
    // http2 only makes outgoing connections. QUIC (cloudflared's own first choice) opens a UDP port, for which Windows
    // shows a firewall window that nobody at the computer clicks away.
    this.protocol = "http2";
    this.failures = 0;
    this.firstWait = 5000;
    this.file = join(dir, "tunnel.json");
    this.logFile = join(dir, "tunnel.log");
  }

  async start() {
    // Without internet for a moment (just after logon, say) it cannot be fetched: tried again, more and more rarely.
    for (let n = 0; !this.bin; n++) {
      try { this.bin = await ensureCloudflared(this.dir, this.log); } catch (e) {
        const wait = Math.min(600000, this.firstWait * 2 ** n);
        this.lastError = "no-program";
        this.log(`cloudflared could not be had (${e.message}); again in ${wait} ms`);
        this.emit("down", this.lastError);
        await sleep(wait);
        if (this.stopped) return;
      }
    }
    if (!(await this.adopt())) await this.launch();
    this.watch = setInterval(() => this.check(), 15000);
    this.watch.unref?.();
  }

  // A tunnel left running by the previous daemon, for this port, that still answers: keep it (same address).
  async adopt() {
    let t;
    try { t = JSON.parse(readFileSync(this.file, "utf8")); } catch { return false; }
    if (!pidIs(t.pid, "cloudflared")) return false;
    if (t.port !== this.port || !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(t.url || "") || !t.ready) { try { process.kill(t.pid); } catch {} return false; }
    this.pid = t.pid;
    this.url = t.url;
    this.protocol = t.protocol || "http2";
    // Still running: it is the address the user may already have, so it is kept even if the internet is away right now.
    // check() replaces it only when it really stays dead.
    if (!(await this.reaches(5))) { this.log("tunnel kept, not reachable yet " + this.url); this.lostAt = Date.now(); return true; }
    {
      this.ready = true;
      this.log("tunnel adopted " + this.url);
      this.emit("ready", this.url);
      return true;
    }
  }

  async launch() {
    this.kill();
    this.url = null;
    this.ready = false;
    const args = ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${this.port}`];
    if (this.protocol !== "auto") args.push("--protocol", this.protocol);
    writeFileSync(this.logFile, "");
    const fd = openSync(this.logFile, "a");
    const child = spawn(this.bin, args, { stdio: ["ignore", fd, fd], detached: true, windowsHide: true });
    closeSync(fd);
    child.on("error", (e) => this.log("cloudflared did not start: " + e.message)); // without this the daemon would die
    child.unref();
    this.pid = child.pid || null;
    this.save(false);
    const t0 = Date.now();
    let registered = false;
    while (Date.now() - t0 < 45000) {
      await sleep(500);
      if (!this.pid || !pidAlive(this.pid)) break;
      const text = readFileSync(this.logFile, "utf8");
      const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m && !this.url) this.url = m[0];
      if (/Registered tunnel connection/.test(text)) { registered = true; break; }
    }
    if (registered && this.url) await inDns(new URL(this.url).hostname);
    if (registered && this.url && (await this.reaches(30))) {
      this.ready = true;
      this.lastError = null;
      this.failures = 0;
      this.save(true);
      this.log("tunnel ready " + this.url);
      this.emit("ready", this.url);
      return;
    }
    this.failures++;
    let limited = false;
    try { limited = /status 429/.test(readFileSync(this.logFile, "utf8")); } catch {}
    // 429: Cloudflare limits how often one computer may ask for a new quick tunnel. Back off for minutes, not seconds.
    this.lastError = limited ? "rate-limited" : registered ? "not-reachable" : "no-connection";
    if (!limited && process.platform !== "win32") this.protocol = this.failures % 4 < 2 ? "http2" : "auto"; // some networks let only one of them out
    this.emit("down", this.lastError);
    const wait = limited ? Math.min(600000, 60000 * this.failures) : Math.min(30000, 1000 * 2 ** Math.min(this.failures, 5));
    this.log(`tunnel not reachable; retry in ${wait} ms with protocol ${this.protocol}`);
    this.kill();
    await sleep(wait);
    return this.launch();
  }

  // Written as soon as cloudflared starts, so that uninstall (and a crashed test) can always find and stop it.
  save(ready) {
    try { writeFileSync(this.file, JSON.stringify({ pid: this.pid, url: this.url, port: this.port, protocol: this.protocol, ready, at: Date.now() })); } catch {}
  }

  async reaches(tries) {
    for (let i = 0; i < tries; i++) {
      if (await getHealth(this.url)) return true;
      await sleep(1000);
    }
    return false;
  }

  // Every 15 s: is the public address still reaching us? A new tunnel means a new address, and the link the user has
  // stops working, so the running one gets time to reconnect by itself: it is replaced only when it has exited, or
  // when the internet works and the address has not for 90 seconds.
  async check() {
    if (this.busy || !this.url) return;
    this.busy = true;
    try {
      const runs = pidAlive(this.pid);
      if (runs && (await this.reaches(2))) { this.lostAt = 0; if (!this.ready) { this.ready = true; this.emit("ready", this.url); } return; }
      if (!(await online())) { this.lostAt = 0; this.ready = false; this.lastError = "no-connection"; return; }
      this.lostAt ||= Date.now();
      if (runs && Date.now() - this.lostAt < (+process.env.NOD_TUNNEL_GRACE_MS || 90000)) return;
      this.log("tunnel lost; starting a new one");
      this.ready = false;
      this.lostAt = 0;
      await this.launch();
    } finally { this.busy = false; }
  }

  kill() {
    if (this.pid && pidAlive(this.pid)) { try { process.kill(this.pid); } catch {} }
    this.pid = null;
  }

  // The daemon stopping for an update leaves the tunnel running; uninstall stops it.
  stop({ keep = true } = {}) {
    this.stopped = true;
    clearInterval(this.watch);
    if (!keep) this.kill();
  }
}

// The way in when Cloudflare cannot be used: Tailscale, if the user already has it with HTTPS. Reachable only from the
// user's own devices, through nobody else's server. Never set up or asked for by nod.
// The one of these that is ours already, or the first that is free: something may be served on one, by the user or by a nod that was killed.
const TS_PORTS = [8443, 8444, 8445, 8446];
export const freePort = (web, name, target) => { const at = (p) => web?.[`${name}:${p}`]; return TS_PORTS.find((p) => at(p)?.Handlers?.["/"]?.Proxy === target) ?? TS_PORTS.find((p) => !at(p)); };
function tailscale() {
  if (process.env.NOD_NO_TAILSCALE) return null;
  const win = process.platform === "win32";
  return [onPath(win ? "tailscale.exe" : "tailscale"), "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/usr/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale", "C:\\Program Files\\Tailscale\\tailscale.exe"].find((p) => p && existsSync(p)) || null;
}
const ts = (exe, ...args) => new Promise((res) => {
  try { execFile(exe, args, { encoding: "utf8", timeout: 20000, windowsHide: true, env: { ...process.env, TAILSCALE_BE_CLI: "1" } }, (e, out) => res(e ? null : out)); } catch { res(null); }
});
export async function openBackup(dir, port, log = () => {}) {
  const exe = tailscale();
  if (!exe) return null;
  try {
    const st = JSON.parse(await ts(exe, "status", "--json"));
    const name = st.CertDomains?.[0];
    // Only when a phone is on the same Tailscale network right now: otherwise the link could not be opened.
    if (st.BackendState !== "Running" || !name || !Object.values(st.Peer || {}).some((p) => p.Online && /^(iOS|android)$/i.test(p.OS))) return null;
    if (!keptBackup(dir, port)) await closeBackup(dir); // one for an earlier port, before its note is written over
    const target = `http://127.0.0.1:${port}`, now = await ts(exe, "serve", "status", "--json");
    const all = JSON.parse(now || "{}").Web, at = freePort(all, name, target);
    if (!at || (!all?.[`${name}:${at}`] && (await ts(exe, "serve", "--bg", `--https=${at}`, target)) === null)) return null;
    writeFileSync(join(dir, "backup.json"), JSON.stringify({ target, name, port: at }));
    const url = `https://${name}:${at}`;
    for (let i = 0; i < 20; i++) { if (await getHealth(url, true)) { log("backup way in is ready (Tailscale)"); return url; } await sleep(1000); }
  } catch {}
  await closeBackup(dir);
  return null;
}
// The address of the way in that an earlier run of nod opened to this port and did not close, or null.
export function keptBackup(dir, port) {
  try { const b = JSON.parse(readFileSync(join(dir, "backup.json"), "utf8")); return b.name && b.target === `http://127.0.0.1:${port}` ? `https://${b.name}:${b.port || TS_PORTS[0]}` : null; } catch { return null; }
}
// True when nothing of ours is open any more. While Tailscale does not answer, the note of it stays for the next time.
export async function closeBackup(dir) {
  const file = join(dir, "backup.json");
  let b;
  try { b = JSON.parse(readFileSync(file, "utf8")); } catch { return true; }
  const exe = tailscale();
  if (exe) {
    const at = b.port || TS_PORTS[0], now = await ts(exe, "serve", "status", "--json");
    if (now === null) return false;
    if (JSON.parse(now || "{}").Web?.[`${b.name}:${at}`]?.Handlers?.["/"]?.Proxy === b.target && (await ts(exe, "serve", `--https=${at}`, "off")) === null) return false;
  }
  rmSync(file, { force: true });
  return true;
}

export function stopTunnel(dir) {
  try {
    const t = JSON.parse(readFileSync(join(dir, "tunnel.json"), "utf8"));
    if (pidIs(t.pid, "cloudflared")) process.kill(t.pid);
  } catch {}
}
