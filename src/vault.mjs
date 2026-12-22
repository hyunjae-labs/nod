// Logins the user chose to keep, so nod can sign in again by itself. One encrypted file (AES-256-GCM); its key is kept
// apart from it: in the Keychain on macOS, sealed to the Windows account (DPAPI) on Windows, and in a file only the
// user can read on Linux (asking a locked keyring would open a window at the computer).
// Protects: the file alone (a backup, a synced or stolen copy), and other accounts of this computer. Does not protect
// from programs that run as this user: they can ask for the key just as nod does.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, renameSync, rmSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes, createCipheriv, createDecipheriv, createHash } from "node:crypto";

// Secrets go to the helper program through its input, never on its command line.
function run(cmd, args, input = "", timeout = 20000) {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.on("error", rej);
    c.on("close", (code) => (code === 0 ? res(out.trim()) : rej(new Error("KEY_STORE " + code))));
    c.stdin.on("error", () => {});
    c.stdin.end(input);
  });
}
const PS = (body) => ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${body}($b,$null,'CurrentUser')))`];

export function keyStore(dir, platform = process.platform) {
  const file = join(dir, "vault.key");
  const put = (text) => { writeFileSync(file + ".tmp", text, { mode: 0o600 }); renameSync(file + ".tmp", file); };
  if (platform === "darwin") {
    // One item per data folder, so a test or a second copy never touches the real one.
    const name = "nod saved logins" + (dir === join(homedir(), ".nod") ? "" : " " + createHash("sha256").update(dir).digest("hex").slice(0, 8));
    return {
      get: () => run("security", ["find-generic-password", "-a", "nod", "-s", name, "-w"]),
      set: (k) => run("security", ["-i"], `add-generic-password -a nod -s "${name}" -w ${k} -U\n`),
      drop: () => run("security", ["delete-generic-password", "-a", "nod", "-s", name]).catch(() => {}),
    };
  }
  if (platform === "win32") return {
    get: async () => run("powershell.exe", PS("Unprotect"), readFileSync(file, "utf8")),
    set: async (k) => put(await run("powershell.exe", PS("Protect"), k)),
    drop: async () => rmSync(file, { force: true }),
  };
  return { get: async () => readFileSync(file, "utf8").trim(), set: async (k) => put(k), drop: async () => rmSync(file, { force: true }) };
}

// The exact address a login belongs to: another host, port or an unencrypted page never gets it.
export function siteOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || (u.protocol === "http:" && /^(127\.0\.0\.1|localhost)$/.test(u.hostname)) ? u.origin : null;
  } catch { return null; }
}
export const hideUser = (u) => { const [a, ...b] = String(u || "").split("@"); return a ? a.slice(0, 2) + "***" + (b.length ? "@" + b.join("@") : "") : ""; };

export class Vault {
  constructor(dir, store = keyStore(dir)) { this.dir = dir; this.file = join(dir, "vault.json"); this.store = store; this.q = Promise.resolve(); }
  get any() { return existsSync(this.file); }
  async key(make) {
    if (this.k) return this.k;
    let text = await this.store.get().catch(() => "");
    // A file whose key cannot be read is left alone: a new key would lose it.
    if (!text && this.any) throw new Error("VAULT_LOCKED");
    if (!text) {
      if (!make) return null;
      text = randomBytes(32).toString("base64");
      await this.store.set(text);
      if ((await this.store.get()) !== text) throw new Error("KEY_STORE");
    }
    const k = Buffer.from(text, "base64");
    if (k.length !== 32) throw new Error("VAULT_LOCKED");
    return (this.k = k);
  }
  async read() {
    if (!this.any) return {};
    const k = await this.key(), f = JSON.parse(readFileSync(this.file, "utf8"));
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(f.iv, "base64"), { authTagLength: 16 });
    d.setAAD(Buffer.from("nod-vault-1"));
    d.setAuthTag(Buffer.from(f.tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.ct, "base64")), d.final()]).toString("utf8"));
  }
  // One change at a time, each on what is in the file now.
  change(f) {
    const p = this.q.then(async () => {
      const all = await this.read();
      f(all);
      const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", await this.key(true), iv);
      c.setAAD(Buffer.from("nod-vault-1"));
      const ct = Buffer.concat([c.update(JSON.stringify(all), "utf8"), c.final()]);
      writeFileSync(this.file + ".tmp", JSON.stringify({ v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), ct: ct.toString("base64") }), { mode: 0o600 });
      renameSync(this.file + ".tmp", this.file);
    });
    this.q = p.catch(() => {});
    return p;
  }
  async get(site) { const all = await this.read(); return site && Object.hasOwn(all, site) ? all[site] : null; }
  save(site, item) { return this.change((all) => { all[site] = { ...item, at: Date.now() }; }); }
  spoil(site) { return this.change((all) => { if (Object.hasOwn(all, site)) all[site].bad = true; }); }
  async list() { return Object.entries(await this.read()).map(([site, i]) => ({ site, user: hideUser(i.user), at: i.at, bad: !!i.bad })); }
  async forget(what, exact = false) {
    let n = 0;
    const m = String(what || "").toLowerCase();
    if (m) await this.change((all) => { for (const s of Object.keys(all)) if (s === m || new URL(s).host === m || (!exact && new URL(s).hostname.replace(/^www\./, "") === m.replace(/^www\./, "")) || (!exact && new URL(s).hostname.endsWith("." + m))) { delete all[s]; n++; } });
    return n;
  }
  // Everything, also when the key is lost.
  async reset() { this.k = null; rmSync(this.file, { force: true }); await this.store.drop(); }
}
