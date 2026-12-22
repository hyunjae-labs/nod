// Where the system does not restart a stopped program by itself (Windows, Linux without a user systemd): keep the
// daemon running. Usage: node supervise.mjs <dir>. Its pid is in <dir>/supervisor.pid so uninstall can stop it.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2];
const daemon = join(dirname(fileURLToPath(import.meta.url)), "daemon.mjs");
writeFileSync(join(dir, "supervisor.pid"), String(process.pid), { mode: 0o600 });
let child, quick = 0;
function start() {
  const t0 = Date.now();
  child = spawn(process.execPath, [daemon], { env: { ...process.env, NOD_DIR: dir }, stdio: "ignore", windowsHide: true });
  child.on("exit", () => {
    quick = Date.now() - t0 < 10000 ? quick + 1 : 0;
    setTimeout(start, Math.min(60000, 2000 * 2 ** Math.min(quick, 5)));
  });
}
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { child?.kill(); process.exit(0); });
start();
