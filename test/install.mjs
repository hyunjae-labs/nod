// The whole life on this computer: install, runs by itself, comes back when killed, survives an update with a link
// open, uninstall leaves nothing running, --purge deletes only our own files.
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(mkdtempSync(join(tmpdir(), "nod inst ")), "데이터 100%"); // spaces, Korean and % on purpose
const env = { ...process.env, NOD_DIR: DIR, NOD_HEADLESS: "1", NOD_PORT: "44123" };
if (!process.env.E2E_TUNNEL) env.NOD_NO_TUNNEL = "1";
if (process.platform === "linux") env.NOD_NO_SANDBOX = "1";
process.env.NOD_DIR = DIR;
const { NAME } = await import("../src/service.mjs");
// The user's own installation on this computer, if there is one, must not notice this test.
const mine = () => { try { const p = JSON.parse(readFileSync(join(homedir(), ".nod/control.json"), "utf8")).pid; process.kill(p, 0); return p; } catch { return 0; } };
const before = mine();
let n = 0, bad = 0;
const check = (name, ok, extra = "") => { n++; if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " · " + extra : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const node = (...a) => spawnSync(process.execPath, [join(ROOT, "cli/nod.mjs"), ...a], { env, encoding: "utf8", timeout: 300000 });
const win = process.platform === "win32";
const command = join(DIR, "bin", win ? "nod.cmd" : "nod");
const own = (...a) => win ? spawnSync(`"${command}" ${a.map((x) => `"${x}"`).join(" ")}`, { env, encoding: "utf8", shell: true, timeout: 120000 }) : spawnSync(command, a, { env: { ...env, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 120000 });
const pid = () => JSON.parse(readFileSync(join(DIR, "control.json"), "utf8")).pid;
const lives = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };

try {
  const t0 = Date.now();
  const r = node("install");
  check("설치 명령 하나로 설치되고 켜짐", r.status === 0 && /installed and running/.test(r.stdout), `${Date.now() - t0} ms · ${(r.stdout + r.stderr).trim().split("\n").slice(-2)[0]}`);
  const p0 = pid();
  const twice = node("install");
  check("켜져 있는 위에 다시 설치해도 켜짐", twice.status === 0 && /installed and running/.test(twice.stdout), (twice.stdout + twice.stderr).trim().split("\n").slice(-2)[0]);
  check("다시 설치하면 새로 켜진 것이 돎", pid() !== p0);
  const st = own("status");
  check("설치된 nod 명령이 동작", st.status === 0, (st.stdout + st.stderr).trim().split("\n")[0]);
  const ask = own("ask", "--why", "test", "--open", "http://127.0.0.1:9/", "--no-wait");
  const link = (ask.stdout.match(/https?:\/\/\S+#k=/) || [])[0];
  check("링크를 줌", !!link, link ? "" : ask.stdout + ask.stderr);

  const p1 = pid();
  process.kill(p1, "SIGKILL");
  let back = 0;
  for (let i = 0; i < 100 && !back; i++) { await sleep(300); try { if (pid() !== p1 && lives(pid()) && own("status").status === 0) back = i; } catch {} }
  check("강제로 꺼도 저절로 다시 켜짐", !!back);
  check("다시 켜져도 열어 둔 링크가 남아 있음", /not opened yet/.test(own("status").stdout));
  const p2 = pid();
  const up = node("update");
  check("업데이트 뒤에도 켜져 있음", /running/.test(up.stdout) && pid() !== p2, up.stdout.trim().replace(/\n/g, " / "));

  if (process.platform === "darwin") check("로그인할 때 켜지게 등록됨(launchd)", /com\.nod\.daemon/.test(execFileSync("launchctl", ["list"], { encoding: "utf8" })));
  else if (win) check("로그온할 때 켜지게 등록됨(Run)", /supervise/.test(execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", NAME], { encoding: "utf8" })));
  else check("로그인할 때 켜지게 등록됨", existsSync(join(homedir(), ".config/systemd/user", NAME + ".service")) || existsSync(join(homedir(), ".config/autostart", NAME + ".desktop")), r.stdout.match(/running \((.*?)\)\./)?.[1]);

  writeFileSync(join(DIR, "someone-elses.txt"), "keep");
  const p3 = pid();
  const un = node("uninstall", "--purge");
  await sleep(4000);
  check("제거하면 프로그램이 꺼지고 다시 켜지지 않음", un.status === 0 && !lives(p3), (un.stdout + un.stderr).trim().split("\n")[0]);
  const left = readdirSync(DIR);
  check("--purge는 우리 파일만 지움", left.join() === "someone-elses.txt", left.join(", "));
  const procs = win ? execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*nod inst*' -and $_.Name -notmatch 'powershell' } | ForEach-Object { $_.CommandLine }"], { encoding: "utf8" }) : execFileSync("ps", ["-axww", "-o", "command"], { encoding: "utf8" }).split("\n").filter((l) => l.includes("nod inst") && !l.includes("<defunct>")).join("\n");
  if (before) check("이미 설치해 쓰던 nod는 그대로 켜져 있음", mine() === before);
  check("남은 프로세스가 없음", !procs.trim(), procs.trim().slice(0, 300));
} catch (e) { check("진행 중 오류: " + e.stack.split("\n").slice(0, 3).join(" "), false); }
finally {
  if (bad) try { console.log(readFileSync(join(DIR, "daemon.log"), "utf8")); } catch {}
  if (existsSync(join(DIR, "control.json"))) node("uninstall", "--purge");
  try { rmSync(dirname(DIR), { recursive: true, force: true }); } catch {}
  console.log(`\n${n - bad}/${n} passed`);
  process.exit(bad ? 1 : 0);
}
