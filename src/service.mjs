// Start the daemon at logon, per user, without admin rights: launchd on macOS, the user's own Run key on Windows
// (Task Scheduler refuses "at logon" tasks to accounts without admin rights), systemd --user on Linux (an XDG
// autostart entry when there is no user systemd). Each function returns what it did.
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, unlinkSync, readFileSync, realpathSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { createHash } from "node:crypto";
import { join, dirname, delimiter } from "node:path";
import { pidIs } from "./tunnel.mjs";

// One name per data folder: a second copy (a test, another folder) must never stop or replace the user's own.
// (the account's own home, not $HOME: with another HOME this is another installation and must not replace the real one)
const HOME = process.env.NOD_DIR || join(homedir(), ".nod"), TAG = HOME === join(userInfo().homedir, ".nod") ? "" : "-" + createHash("sha256").update(HOME).digest("hex").slice(0, 8);
export const NAME = "nod" + TAG;
const LABEL = "com.nod.daemon" + TAG;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
const tryRun = (cmd, args, opts) => { try { return { ok: true, out: run(cmd, args, opts) }; } catch (e) { return { ok: false, out: String(e.stderr || e.message) }; } };
const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

// The path to write into the service: /opt/homebrew/bin/node rather than the versioned folder it points to, which is
// gone after the next upgrade.
export function stableNode() {
  const name = process.platform === "win32" ? "node.exe" : "node";
  for (const d of (process.env.PATH || "").split(delimiter)) {
    try { if (d && realpathSync(join(d, name)) === realpathSync(process.execPath)) return join(d, name); } catch {}
  }
  return process.execPath;
}

export function install({ node, daemon, dir, env = {} }) {
  const p = process.platform;
  if (p === "darwin") return installMac({ node, daemon, dir, env });
  if (p === "win32") return installWindows({ node, daemon, dir, env });
  return installLinux({ node, daemon, dir, env });
}

export function uninstall({ dir }) {
  const p = process.platform;
  if (p === "darwin") {
    const plist = join(homedir(), "Library/LaunchAgents", LABEL + ".plist");
    tryRun("launchctl", ["bootout", `gui/${process.getuid()}/${LABEL}`]);
    tryRun("launchctl", ["unload", plist]);
    if (existsSync(plist)) unlinkSync(plist);
    killDaemon(dir); // started without launchd where that refused the job
    return "launchd job removed";
  }
  if (p === "win32") {
    tryRun("reg", ["delete", RUN_KEY, "/v", NAME, "/f"]);
    killDaemon(dir);
    return "logon entry removed";
  }
  const unit = join(homedir(), ".config/systemd/user", NAME + ".service");
  tryRun("systemctl", ["--user", "disable", "--now", NAME + ".service"]);
  if (existsSync(unit)) { unlinkSync(unit); tryRun("systemctl", ["--user", "daemon-reload"]); }
  const auto = join(homedir(), ".config/autostart", NAME + ".desktop");
  if (existsSync(auto)) unlinkSync(auto);
  killDaemon(dir);
  return "service removed";
}

function installMac({ node, daemon, dir, env }) {
  const agents = join(homedir(), "Library/LaunchAgents");
  mkdirSync(agents, { recursive: true });
  const plist = join(agents, LABEL + ".plist");
  const envXml = Object.entries({ NOD_DIR: dir, ...env }).map(([k, v]) => `<key>${xml(k)}</key><string>${xml(String(v))}</string>`).join("");
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(daemon)}</string></array>
<key>EnvironmentVariables</key><dict>${envXml}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>${xml(join(dir, "daemon.out"))}</string>
<key>StandardErrorPath</key><string>${xml(join(dir, "daemon.out"))}</string>
</dict></plist>
`);
  const uid = process.getuid();
  tryRun("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
  // Installed over a running copy: launchd needs a moment to let the old one go and refuses the new one until then.
  const there = () => tryRun("launchctl", ["list", LABEL]).ok;
  let r;
  for (let i = 0; i < 20; i++) {
    r = tryRun("launchctl", ["bootstrap", `gui/${uid}`, plist]);
    if (r.ok) return "launchd (gui session)";
    if (/domain does not support|Could not find domain|125/i.test(r.out)) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  // No GUI session (e.g. a CI runner or ssh): the old interface still loads it for this user.
  tryRun("launchctl", ["load", "-w", plist]); // says "ok" even when it did not load
  if (there()) return "launchd (load)";
  startDetached(node, daemon, dir, env);
  return "launchd file written; started directly (" + r.out.trim().slice(0, 120) + ")";
}

function installWindows({ node, daemon, dir, env }) {
  // conhost --headless: no black window at logon.
  const cmd = `conhost.exe --headless "${node}" "${join(dirname(daemon), "supervise.mjs")}" "${dir}"`;
  const r = tryRun("reg", ["add", RUN_KEY, "/v", NAME, "/t", "REG_SZ", "/d", cmd, "/f"]);
  startDetached(node, daemon, dir, env); // the entry runs at the next logon; start it now too
  return r.ok ? "starts at logon" : "started now; logon entry not created (" + r.out.trim().slice(0, 160) + ")";
}

const unitArg = (v) => `"${String(v).replace(/[\\"]/g, "\\$&").replace(/%/g, "%%")}"`;

function installLinux({ node, daemon, dir, env }) {
  const hasUserSystemd = tryRun("systemctl", ["--user", "is-system-running"]).out.match(/running|degraded|starting/);
  if (hasUserSystemd) {
    const d = join(homedir(), ".config/systemd/user");
    mkdirSync(d, { recursive: true });
    const envLines = Object.entries({ NOD_DIR: dir, ...env }).map(([k, v]) => `Environment=${unitArg(`${k}=${v}`)}`).join("\n");
    writeFileSync(join(d, NAME + ".service"), `[Unit]
Description=nod: finish logins from your phone
After=network-online.target

[Service]
ExecStart=${unitArg(node)} ${unitArg(daemon)}
${envLines}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
`);
    tryRun("systemctl", ["--user", "daemon-reload"]);
    // restart, not "enable --now": that leaves an older one running as it is.
    if (tryRun("systemctl", ["--user", "enable", NAME + ".service"]).ok && tryRun("systemctl", ["--user", "restart", NAME + ".service"]).ok) return "systemd --user";
  }
  const auto = join(homedir(), ".config/autostart");
  mkdirSync(auto, { recursive: true });
  writeFileSync(join(auto, NAME + ".desktop"), `[Desktop Entry]\nType=Application\nName=nod\nExec=${unitArg(node)} ${unitArg(join(dirname(daemon), "supervise.mjs"))} ${unitArg(dir)}\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n`);
  startDetached(node, daemon, dir, env);
  return "XDG autostart (no user systemd); started now";
}

export function startDetached(node, daemon, dir, env = {}) {
  killDaemon(dir);
  const child = spawn(node, [join(dirname(daemon), "supervise.mjs"), dir], { env: { ...process.env, NOD_DIR: dir, ...env }, detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
}

export function killDaemon(dir) {
  try {
    const pid = +readFileSync(join(dir, "supervisor.pid"), "utf8");
    if (pidIs(pid, process.platform === "win32" ? "node" : "supervise.mjs")) process.kill(pid);
    unlinkSync(join(dir, "supervisor.pid"));
  } catch {}
  try {
    const { pid } = JSON.parse(readFileSync(join(dir, "control.json"), "utf8"));
    if (pid !== process.pid && pidIs(pid, process.platform === "win32" ? "node" : "daemon.mjs")) process.kill(pid);
  } catch {}
}

export function restart({ node, daemon, dir, env = {} }) {
  const p = process.platform;
  if (p === "darwin") {
    const r = tryRun("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/${LABEL}`]);
    if (r.ok) return "launchd restarted";
  } else if (p === "linux") {
    const r = tryRun("systemctl", ["--user", "restart", NAME + ".service"]);
    if (r.ok) return "systemd restarted";
  }
  startDetached(node, daemon, dir, env);
  return "restarted directly";
}
