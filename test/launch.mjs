// The installed browser, which plays the phone in the tests.
import { chromium } from "playwright-core";
import { findBrowser } from "../src/browser.mjs";

// On a Mac, Chrome keeps a copy of itself in the temporary folder while it runs (its "code sign clone"), and leaves it
// there when it is killed: not in the tests. Chrome heeds only the last --disable-features, and Playwright passes one of
// its own: ours carries that list along. Playwright tells it nowhere but in the report of a browser that did not start.
async function noClone() {
  if (process.platform !== "darwin") return [];
  const own = await chromium.launch({ executablePath: process.execPath }).then((b) => b.close(), (e) => /--disable-features=(\S+)/.exec(e.message)?.[1]);
  if (!own) throw new Error("Playwright's own --disable-features not found");
  return [`--disable-features=${own},MacAppCodeSignClone`];
}

// otherwise: the browser to take when none is installed.
export async function launchChrome({ otherwise, args = [] } = {}) {
  return chromium.launch({ executablePath: findBrowser() || otherwise || undefined, headless: true, args: [...args, ...(process.platform === "linux" ? ["--no-sandbox"] : []), ...(await noClone())] });
}
