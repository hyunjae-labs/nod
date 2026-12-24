// Layout check of every phone screen: nothing overlaps, every block keeps at least 12 px from the next, nothing is
// wider than the screen, and buttons stay reachable. Over phones from iPhone SE to Pro Max and small Androids, with
// the keyboard up and down, larger text, dark mode, a long address and a long error, and landscape.
// Saves a picture of each case for a look by eye. Run: node test/layout.mjs [out-dir]
import { chromium, webkit, devices } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "../src/browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.argv[2] || join(ROOT, "test", "layout-out");
mkdirSync(OUT, { recursive: true });
const PAGE = "file://" + join(ROOT, "src", "phone.html").replace(/\\/g, "/");

const PHONES = {
  "iPhone SE": { engine: "webkit", device: devices["iPhone SE"] },
  "iPhone 13": { engine: "webkit", device: devices["iPhone 13"] },
  "iPhone 15 Pro Max": { engine: "webkit", device: devices["iPhone 15 Pro Max"] },
  "Galaxy S8": { engine: "chromium", device: devices["Galaxy S8"] },
  "Pixel 7": { engine: "chromium", device: devices["Pixel 7"] },
};
const SCREENS = ["connect", "card", "screen", "code", "login", "pick", "file", "done", "lost", "end"];
const VARIANTS = [
  { name: "기본" },
  { name: "키보드", keyboard: true },
  { name: "글자125", font: 1.25 },
  { name: "글자150+키보드", font: 1.5, keyboard: true },
  { name: "어두운", dark: true },
  { name: "긴주소·긴오류", host: "very-long-subdomain-for-a-login-page.accounts.example-company-with-a-long-name.co.kr", alert: "아이디 또는 비밀번호가 맞지 않아요. 입력한 내용을 다시 확인해 주세요. 계속 안 되면 비밀번호 찾기를 해 주세요." },
  { name: "가로", landscape: true },
];

const CHECK = (want) => {
  const scr = [...document.querySelectorAll(".screen")].find((s) => !s.hidden);
  const issues = [];
  if (!scr) return ["no screen"];
  if (scr.id !== "s-" + ({ code: "screen", login: "screen", file: "pick" }[want] || want)) return ["shows " + scr.id + " instead"];
  if (document.documentElement.scrollWidth > innerWidth + 1) issues.push(`wider than screen: ${document.documentElement.scrollWidth} > ${innerWidth}`);
  const kids = [...scr.children].filter((e) => !e.hidden && getComputedStyle(e).display !== "none" && !e.classList.contains("grow"));
  const rects = kids.map((e) => ({ e, r: e.getBoundingClientRect(), n: e.id || e.className || e.tagName }));
  for (let i = 1; i < rects.length; i++) {
    const a = rects[i - 1], b = rects[i];
    const gap = b.r.top - a.r.bottom;
    if (gap < 12 - 0.5) issues.push(`gap ${gap.toFixed(1)}px between ${a.n} and ${b.n}`);
  }
  for (const { r, n } of rects) if (r.left < -0.5 || r.right > innerWidth + 0.5) issues.push(`${n} sticks out sideways`);
  // inside blocks: fields and buttons must not overlap each other
  const parts = [...scr.querySelectorAll(".box, .cta, .site, .hint, .alert, .shot, label, h1, .lead, .note")].filter((e) => !e.hidden && e.offsetParent !== null);
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (a.contains(b) || b.contains(a)) continue;
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    if (p.width && q.width && p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5)
      issues.push(`${a.className || a.tagName} overlaps ${b.className || b.tagName}`);
  }
  // text that does not fit its box (clipped words)
  for (const e of scr.querySelectorAll("h1, .lead, .site b, .cta, label")) if (e.scrollWidth > e.clientWidth + 1) issues.push(`text cut in ${e.className || e.tagName}`);
  // the main button must be reachable by scrolling (inside the document)
  const cta = scr.querySelector(".cta:not(.ghost)");
  if (cta && !cta.hidden && cta.getBoundingClientRect().bottom > document.documentElement.scrollHeight + 1) issues.push("button below the end of the page");
  return issues;
};

const engines = { chromium: await chromium.launch({ executablePath: findBrowser() || undefined }), webkit: await webkit.launch().catch(() => null) };
let fails = 0, total = 0;
for (const [phoneName, { engine, device }] of Object.entries(PHONES)) {
  const b = engines[engine] || engines.chromium;
  for (const v of VARIANTS) {
    let { width, height } = device.viewport;
    if (v.landscape) [width, height] = [height, width];
    if (v.keyboard) height = Math.max(260, height - (v.landscape ? 200 : 300));
    const ctx = await b.newContext({ locale: "ko-KR", ...device, viewport: { width, height }, colorScheme: v.dark ? "dark" : "light", defaultBrowserType: undefined });
    for (const sname of SCREENS) {
      const page = await ctx.newPage();
      page.on("pageerror", (e) => { broken = e.message; });
      let broken = "";
      const q = new URLSearchParams({ demo: sname, ...(v.host ? { host: v.host } : {}), ...(v.alert ? { alert: v.alert } : {}) });
      await page.goto(`${PAGE}?${q}`);
      if (v.font) await page.addStyleTag({ content: `html{font-size:${v.font * 100}%}` });
      await page.waitForTimeout(120);
      if (v.keyboard && /^(card|code|login)$/.test(sname)) await page.focus(sname === "card" ? "#card-fields input" : "#typer").catch(() => {});
      const issues = await page.evaluate(CHECK, sname);
      if (broken) issues.push("script error: " + broken);
      total++;
      if (issues.length) { fails++; console.log(`FAIL ${phoneName} · ${v.name} · ${sname}: ${issues.join("; ")}`); }
      await page.screenshot({ path: join(OUT, `${phoneName.replace(/\s+/g, "_")}__${v.name}__${sname}.png`), fullPage: true });
      await page.close();
    }
    await ctx.close();
  }
}
for (const e of Object.values(engines)) await e?.close();
console.log(`\n${total - fails}/${total} layouts clean${engines.webkit ? "" : " (WebKit missing: iPhone cases ran in Chromium)"}`);
process.exit(fails ? 1 : 0);
