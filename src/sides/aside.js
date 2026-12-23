// Aside: its tool keeps this between calls, and one call may last two minutes. nod calls work() again and again.
// Most commands go straight to the page; the few Aside has its own words for are translated.
const pages = new Map(); // tab id -> { page, cdp, frames, live, ... }
const opener = new Map(), since = new Map(); // tab id -> when it was first there
const all = async () => (await listBrowserTabs()).map((t) => { if (!since.has(t.targetId)) since.set(t.targetId, Date.now()); return { id: t.targetId, url: t.url, title: t.title }; });
const known = async () => {
  const l = await all();
  return l.filter((t) => mine.has(t.id)).map((t) => ({ ...t, openerId: opener.get(t.id) }));
};
const pageOf = async (id) => {
  if (!mine.has(id)) throw new Error("NO_TAB");
  if (!pages.has(id)) pages.set(id, attachBrowserTab(id).then((page) => ({ page, files: [] })));
  const p = await pages.get(id); // a promise until it is there
  pages.set(id, p);
  return p;
};
// Which tab a pop-up is: the page says that it opened one and at which address, not which tab. (Aside's own "popup" event
// hands over a page object; reading anything from it at that moment stops the whole tool.)
const popped = async (id, url) => {
  const at = Date.now();
  for (let i = 0; i < 30; i++) {
    const fresh = (await all()).filter((t) => !mine.has(t.id) && since.get(t.id) > at - 1000), t = fresh.find((x) => x.url === url) || (i > 5 && fresh.length === 1 && fresh[0]);
    if (t) { mine.add(t.id); opener.set(t.id, id); return; }
    await nap(100);
  }
};
const hold = async (id) => {
  const p = await pageOf(id);
  await (p.holding ||= take(id, p).catch((e) => { p.holding = null; throw e; }));
  return p;
};
const take = async (id, p) => {
  await known();
  p.cdp = await p.page.newCDPSession();
  for (const e of EVENTS) p.cdp.on(e, (x) => pass(id, e, x.type === "confirm" ? { ...x, answered: true } : x));
  p.cdp.on("Page.windowOpen", ({ url }) => during(popped(id, url).catch(() => {})));
  if (p.heard) return;
  p.heard = true;
  p.page.on("filechooser", (c) => { p.files.push(c); pass(id, "Page.fileChooserOpened", { backendNodeId: p.files.length, mode: c.isMultiple?.() ? "selectMultiple" : "selectSingle" }); });
};
const picture = async (p, q) => {
  const b = await p.page.screenshot({ type: q?.format === "png" ? "png" : "jpeg", ...(q?.format === "png" ? {} : { quality: q?.quality || 55 }) });
  return typeof b === "string" ? b : Buffer.from(b).toString("base64");
};
const film = async (id, p, q) => {
  const me = (p.live = { q }), mine = turn;
  let last = "", n = 0;
  while (p.live === me && turn === mine && !over) {
    const at = Date.now(), data = await picture(p, q).catch(() => last);
    if (p.live !== me || turn !== mine) break;
    if (data !== last) { last = data; me.free = false; pass(id, "Page.screencastFrame", { data, sessionId: ++n }); for (let i = 0; i < 50 && !me.free; i++) await nap(20); }
    await nap(Math.max(30, 80 - (Date.now() - at)));
  }
};
// A frame is named by its way down from the top, which it can tell itself also when its parent is another site.
const WAY = "(() => { let w = window; const way = []; while (w !== w.top) { const p = w.parent; let i = 0; while (i < p.length && p[i] !== w) i++; way.unshift(i); w = p; } return way.join('.'); })()";
const frameOf = async (p, id, target) => {
  if (id === target || id === "F") return p.page.mainFrame();
  for (const f of p.page.frames()) if ("F" + (await f.evaluate(WAY).catch(() => "?")) === id) return f;
  throw new Error("NO_FRAME");
};
const inside = async (p, id, target) => {
  const f = await frameOf(p, id, target);
  const i = await f.evaluate("(() => { const w = window.__pick && window.__pick.contentWindow; for (let i = 0; i < frames.length; i++) if (w && frames[i] === w) return i; return -1; })()");
  if (i < 0) throw new Error("NO_FRAME");
  return "F" + [await f.evaluate(WAY), i].filter((x) => x !== "").join(".");
};
const AS = {
  // It has no world apart from the page's own scripts for us, so a "world" is only the name of the frame here.
  "Page.createIsolatedWorld": async (p, q, target) => { await frameOf(p, q.frameId, target); p.worlds ||= [null]; let i = p.worlds.indexOf(q.frameId); if (i < 0) i = p.worlds.push(q.frameId) - 1; return { executionContextId: i }; },
  "Runtime.evaluate": async (p, q, target) => {
    const f = q.contextId ? await frameOf(p, p.worlds?.[q.contextId], target) : p.page;
    if (q.expression === "window.__pick" && !q.returnByValue) return { result: { objectId: String(q.contextId) } };
    try { const value = await f.evaluate(q.expression); return { result: { type: typeof value, value } }; } catch (e) {
      if (/dialog open|closed|detached|destroyed/i.test(String(e))) throw e;
      return { result: {}, exceptionDetails: { text: String(e?.message || e) } };
    }
  },
  "DOM.describeNode": async (p, q, target) => ({ node: { frameId: await inside(p, p.worlds[+q.objectId], target) } }),
  "Page.captureScreenshot": async (p, q) => ({ data: await picture(p, q) }),
  "Page.startScreencast": (p, q, target) => { film(target, p, q); return {}; },
  "Page.stopScreencast": (p) => { p.live = null; return {}; },
  "Page.screencastFrameAck": (p) => { if (p.live) p.live.free = true; return {}; },
  "Page.handleJavaScriptDialog": async (p, q) => { await (q.accept ? p.page.acceptDialog(q.promptText) : p.page.dismissDialog()); return {}; },
  "Page.setInterceptFileChooserDialog": () => ({}), // on by itself while somebody listens for it
  "DOM.setFileInputFiles": async (p, q) => { await p.files[q.backendNodeId - 1].setFiles(q.files.map((f) => ({ name: f.name, mimeType: f.type, buffer: Buffer.from(f.data, "base64") }))); return {}; },
  "Emulation.setDeviceMetricsOverride": async (p, q) => { await p.page.setViewportSize({ width: q.width, height: q.height }); return {}; },
  "Emulation.clearDeviceMetricsOverride": async (p) => { await p.page.emulate(null); return {}; },
};
const DO = {
  list: known,
  async open({ url }) {
    const page = await openTab(url, { waitUntil: "domcontentloaded" }), id = page.targetId;
    pages.set(id, { page, files: [] });
    mine.add(id);
    return { id, url, title: "" };
  },
  adopt: async (how) => only((await all()).filter((t) => fits(t, how))),
  async attach({ target }) { await hold(target); },
  async detach({ target }) { const p = pages.get(target); if (!p) return; p.live = null; const c = p.cdp; p.cdp = p.holding = null; await c?.detach(); },
  async close({ target }) { const p = await pageOf(target); p.live = null; await p.cdp?.detach().catch(() => {}); await closeTab(p.page); pages.delete(target); if ((await all()).some((t) => t.id === target)) throw new Error("NOT_OURS"); mine.delete(target); },
  async activate({ target }) { await (await hold(target)).cdp.send("Page.bringToFront"); },
  async cmd({ target, method, params }) { const p = await hold(target); return AS[method] ? AS[method](p, params || {}, target) : p.cdp.send(method, params || {}); },
};
const refilm = () => { for (const [id, p] of pages) if (p.live) film(id, p, p.live.q); };
say({ hello: {} });
