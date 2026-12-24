// The phone's page in the phone's language: Korean on a Korean phone, English on any other, no Korean left over.
import { chromium, devices } from "playwright-core";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
const dir = process.env.SHOTS || mkdtempSync(join(tmpdir(), "nod-lang-"));
const file = join(dir, "phone.html");
writeFileSync(file, readFileSync(new URL("../src/phone.html", import.meta.url), "utf8").replace("/*KEYS_JS*/", ""));
const browser = await chromium.launch({ executablePath: process.env.NOD_CFT || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
let bad = 0;
const check = (name, ok, why = "") => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " · " + why)); };
for (const locale of ["en-US", "fr-FR", "ja-JP", "ko-KR"]) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, locale });
  for (const s of ["connect", "card", "screen", "code", "login", "pick", "file", "done", "lost", "end"]) {
    const p = await ctx.newPage();
    await p.goto(pathToFileURL(file) + "?demo=" + s);
    await p.waitForTimeout(150);
    const all = await p.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll("[aria-label],[alt]")].map((e) => (e.ariaLabel || "") + (e.alt || "")), ...[...document.querySelectorAll("body *:not(script):not(style)")].flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue))].join("\n"));
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const ko = /[^\n]*[가-힣][^\n]*/.exec(all);
    check(`${locale} · ${s}`, (locale === "ko-KR" ? !!ko : !ko) && !wide, wide ? "넘침" : String(ko));
    if (process.env.SHOTS && locale === "en-US") await p.screenshot({ path: join(dir, s + ".png") });
    await p.close();
  }
}
await browser.close();
process.exit(bad ? 1 : 0);
