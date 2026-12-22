// nod's browser. Installed Chrome takes no extension from the command line, this one does: fetch Google's "Chrome for Testing"
// into <dir>/browser, without admin rights. It is the same Chrome, built for automation, from Google's own download
// site.
import { existsSync, readFileSync, mkdirSync, writeFileSync, symlinkSync, chmodSync, rmSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { inflateRawSync } from "node:zlib";

const INDEX = "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";

export function cftPlatform(platform = process.platform, arch = process.arch) {
  if (platform === "darwin") return arch === "arm64" ? "mac-arm64" : "mac-x64";
  if (platform === "win32") return arch === "ia32" ? "win32" : "win64";
  if (platform === "linux") return arch === "x64" ? "linux64" : arch === "arm64" ? "linux-arm64" : null;
  return null;
}

export function cftExe(dir, plat = cftPlatform()) {
  const root = join(dir, "browser", `chrome-${plat}`);
  if (plat?.startsWith("mac")) return join(root, "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing");
  if (plat?.startsWith("win")) return join(root, "chrome.exe");
  return join(root, "chrome");
}

// A small zip reader (central directory, stored or deflated entries, unix modes and symlinks kept: the macOS app
// bundle is full of framework symlinks). Enough for Google's zips; no extra program needed on any OS.
export function unzip(buf, dest) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("BAD_ZIP");
  let count = buf.readUInt16LE(eocd + 10), off = buf.readUInt32LE(eocd + 16);
  // zip64 (the Chrome zips are over 100 MB but under 4 GB; entry count can exceed 65535 only in zip64)
  if (count === 0xffff || off === 0xffffffff) {
    const loc = buf.readUInt32LE(eocd - 20) === 0x07064b50 ? Number(buf.readBigUInt64LE(eocd - 12)) : -1;
    if (loc < 0) throw new Error("BAD_ZIP64");
    count = Number(buf.readBigUInt64LE(loc + 32));
    off = Number(buf.readBigUInt64LE(loc + 48));
  }
  const links = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error("BAD_ZIP_ENTRY");
    const method = buf.readUInt16LE(off + 10);
    let csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const attr = buf.readUInt32LE(off + 38) >>> 16;
    let local = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nlen);
    if (csize === 0xffffffff || local === 0xffffffff) {
      let x = off + 46 + nlen;
      const end = x + xlen;
      while (x < end) {
        const id = buf.readUInt16LE(x), size = buf.readUInt16LE(x + 2);
        if (id === 1) {
          let p = x + 4;
          if (buf.readUInt32LE(off + 24) === 0xffffffff) p += 8;
          if (csize === 0xffffffff) { csize = Number(buf.readBigUInt64LE(p)); p += 8; }
          if (local === 0xffffffff) local = Number(buf.readBigUInt64LE(p));
        }
        x += 4 + size;
      }
    }
    off += 46 + nlen + xlen + clen;
    if (name.includes("..") || name.startsWith("/") || /^[a-zA-Z]:/.test(name)) throw new Error("UNSAFE_ZIP_PATH");
    const target = join(dest, name);
    if (name.endsWith("/")) { mkdirSync(target, { recursive: true }); continue; }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (!data) throw new Error("ZIP_METHOD_" + method);
    mkdirSync(dirname(target), { recursive: true });
    if ((attr & 0o170000) === 0o120000) { links.push([data.toString("utf8"), target]); continue; }
    writeFileSync(target, data);
    if (process.platform !== "win32" && attr & 0o111) chmodSync(target, attr & 0o777);
  }
  for (const [to, at] of links) { try { symlinkSync(to, at); } catch {} }
}

// newer: also when one is there already, if Google has a newer one. Answers null then when there is nothing to do.
export async function fetchBrowser(dir, log = () => {}, { newer = false, swap = async () => {} } = {}) {
  const plat = cftPlatform();
  if (!plat) throw new Error("NO_BROWSER_BUILD");
  const exe = cftExe(dir, plat);
  const note = join(dir, "browser", "version");
  if (existsSync(exe) && !newer) return exe;
  const index = await (await fetch(INDEX)).json();
  const entry = index.channels.Stable.downloads.chrome.find((d) => d.platform === plat);
  if (newer && existsSync(note) && readFileSync(note, "utf8") === index.channels.Stable.version) return null;
  if (!entry) throw new Error("NO_BROWSER_BUILD");
  log(`downloading Chrome for Testing ${index.channels.Stable.version} (${plat})`);
  const res = await fetch(entry.url);
  if (!res.ok) throw new Error("BROWSER_DOWNLOAD_FAILED " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = join(dir, "browser.part");
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  unzip(buf, tmp);
  writeFileSync(join(tmp, "version"), index.channels.Stable.version);
  await swap(); // the browser has to be closed first
  rmSync(join(dir, "browser"), { recursive: true, force: true });
  renameSync(tmp, join(dir, "browser"));
  if (!existsSync(exe)) throw new Error("BROWSER_UNPACK_FAILED");
  return exe;
}
