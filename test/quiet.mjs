// Nobody is at the computer: nothing may ask for a click there. A real install with the real tunnel and the browser in
// an ordinary window; then: does anything of ours listen on the network (firewall window), look for devices on it
// (mDNS: firewall window on Windows, "find devices on your local network" on macOS), or carry the "came from the
// internet" mark (SmartScreen, Gatekeeper)?
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), win = process.platform === "win32";
const DIR = join(mkdtempSync(join(tmpdir(), "nod-quiet-")), "d");
const env = { ...process.env, NOD_DIR: DIR, NOD_PORT: "44321", ...(process.platform === "linux" ? { NOD_NO_SANDBOX: "1" } : {}) };
const nod = (...a) => spawnSync(process.execPath, [join(ROOT, "cli/nod.mjs"), ...a], { env, encoding: "utf8", timeout: 300000 });
const ps = (c) => execFileSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" });
let bad = 0, n = 0, since = "";
if (win && process.env.CI) { ps("Set-NetFirewallProfile -All -Enabled True -NotifyOnListen True -DefaultInboundAction Block"); since = ps("(Get-Date).ToString('s')").trim(); }
const check = (name, ok, extra = "") => { n++; if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
try {
  const i = nod("install");
  check("설치됨", i.status === 0, (i.stdout + i.stderr).trim().split("\n").at(-2));
  const a = nod("ask", "--why", "test", "--open", "https://example.com/", "--no-wait");
  check("진짜 터널로 링크를 줌", /https:\/\/\S+trycloudflare\.com\/[\w-]+#k=/.test(a.stdout), a.status ? a.stdout.trim() : "");
  await new Promise((r) => setTimeout(r, 15000));
  let tcp = [], udp = [];
  if (win) {
    const ids = `$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR}*' -and $_.ProcessId -ne $PID }; `;
    tcp = ps(ids + "Get-NetTCPConnection -State Listen | Where-Object { $p.ProcessId -contains $_.OwningProcess } | ForEach-Object { $o=$_; ($p | Where-Object ProcessId -eq $o.OwningProcess).Name + ' ' + $o.LocalAddress + ':' + $o.LocalPort }").trim().split(/\r?\n/).filter(Boolean);
    udp = ps(ids + "Get-NetUDPEndpoint | Where-Object { $p.ProcessId -contains $_.OwningProcess } | ForEach-Object { $o=$_; ($p | Where-Object ProcessId -eq $o.OwningProcess).Name + ' ' + $o.LocalAddress + ':' + $o.LocalPort }").trim().split(/\r?\n/).filter(Boolean);
  } else {
    const pids = execFileSync("pgrep", ["-f", DIR], { encoding: "utf8" }).trim().split("\n").map(Number).filter((p) => p !== process.pid);
    const out = spawnSync("lsof", ["-nP", "-a", "-p", pids.join(","), "-i"], { encoding: "utf8" }).stdout.split("\n").slice(1).filter(Boolean).map((l) => l.trim().split(/\s+/));
    tcp = out.filter((l) => l.at(-1) === "(LISTEN)").map((l) => l[0] + " " + l.at(-2));
    udp = out.filter((l) => l.includes("UDP") && !l.at(-1).includes("->")).map((l) => l[0] + " " + l.at(-1));
  }
  const local = (x) => / (127\.0\.0\.1|\[?::1\]?):/.test(x);
  check("네트워크로 열린 TCP 포트 없음(이 컴퓨터 안에서만)", tcp.length > 0 && tcp.every(local), tcp.join(" , "));
  // Windows cannot tell a UDP port that only sends (Chrome's own HTTP/3) from one that waits; the firewall below can.
  check("주변 기기 찾기(mDNS 5353)나 대기하는 UDP 없음", !udp.some((x) => !local(x) && !(win && +x.split(":").at(-1) >= 49152)), udp.join(" , ") || "없음");
  if (win && process.env.CI) { // the firewall itself: a program it stops gets a rule or an event with its path
    const seen = (what) => ps(`$t = [datetime]'${since}'; $r = @(Get-NetFirewallApplicationFilter -PolicyStore ActiveStore | Where-Object { $_.Program -like '*${what}*' } | ForEach-Object Program); $e = @(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Firewall With Advanced Security/Firewall'; StartTime=$t} -ErrorAction SilentlyContinue | Where-Object { $_.Message -like '*${what}*' } | ForEach-Object { 'event ' + $_.Id }); ($r + $e | Select-Object -Unique) -join ' , '`).trim();
    const chrome = JSON.parse(ps(`ConvertTo-Json @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR}*' -and $_.Name -match 'chrome|cloudflared|node' } | ForEach-Object ExecutablePath | Select-Object -Unique)`));
    const ctl = join(DIR, "nod-control.exe");
    copyFileSync(process.execPath, ctl);
    const c = spawn(ctl, ["-e", "require('net').createServer().listen(45999,'0.0.0.0')"], { stdio: "ignore" });
    await new Promise((r) => setTimeout(r, 8000));
    const control = seen("nod-control.exe");
    c.kill();
    check("방화벽 기록이 보이는지: 일부러 네트워크에 연 프로그램은 걸림", !!control, control);
    for (const exe of chrome) { const x = seen(exe.split(/[\\/]/).at(-1)); check("방화벽이 묻지 않음: " + exe.split(/[\\/]/).at(-1), !new RegExp("event").test(x), x); }
  }
  if (win) {
    const marked = ps(`Get-ChildItem -LiteralPath '${DIR}' -Recurse -File -Include *.exe,*.cmd,*.mjs | Where-Object { Get-Item -LiteralPath $_.FullName -Stream Zone.Identifier -ErrorAction SilentlyContinue } | ForEach-Object FullName`).trim();
    check("인터넷에서 받은 파일 표시가 없음(SmartScreen)", !marked, marked);
  } else if (process.platform === "darwin") {
    const q = spawnSync("xattr", ["-r", DIR], { encoding: "utf8" }).stdout.split("\n").filter((l) => /com\.apple\.quarantine/.test(l) && /\/(bin|node|browser)\//.test(l));
    check("인터넷에서 받은 파일 표시가 없음(Gatekeeper)", !q.length, q[0] || "");
  }
} finally {
  const u = nod("uninstall", "--purge");
  check("제거됨", u.status === 0 && !existsSync(join(DIR, "app")), u.stdout.trim().split("\n")[0]);
  try { rmSync(DIR, { recursive: true, force: true }); } catch {}
}
console.log(`\n${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
