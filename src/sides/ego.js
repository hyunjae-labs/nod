// ego lite: every task has a space of its own there. nod keeps one for the tabs it opens, and reaches the tab of
// another task when the agent names it. The spaces of the user are left alone.
const on = new Set(); // tabs whose events are wanted
const spaces = new Map(); // name -> space
const pages = new Map(); // tab id -> { space, page }
const space = async (name) => { if (!spaces.has(name)) spaces.set(name, await useTaskSpace(name)); return spaces.get(name); };
const home = async (profile) => {
  let name = NAME, profileId;
  if (profile) {
    const p = (await profiles()).find((x) => x.id === profile || x.name.toLowerCase() === String(profile).toLowerCase());
    if (!p) throw new Error("NO_PROFILE " + (await profiles()).map((x) => x.name).join(", "));
    if (!p.isDefault) { name += " · " + p.name; profileId = p.id; }
  }
  try { return await space(name); } catch { spaces.set(name, await createTaskSpace(name, { profileId })); return spaces.get(name); }
};
const see = async (name) => {
  try {
    const s = await space(name);
    return (await s.tabs()).filter((t) => t.label).map((t) => { if (!pages.has(t.targetId)) pages.set(t.targetId, { space: s, page: s.page(t.label) }); return { id: t.targetId, url: t.url, title: t.title }; });
  } catch { spaces.delete(name); return []; }
};
// ego holds on to one space at a time: a look into another one makes it connect to the first anew. So only spaces with a
// tab of nod's are asked, first the one somebody is working in, and the others only for what is still missing.
const known = async () => {
  const at = new Map(), ours = [...mine].filter((id) => pages.has(id)).sort((a, b) => on.has(b) - on.has(a)), asked = new Set();
  for (const id of ours) {
    const s = pages.get(id).space;
    if (at.has(id) || asked.has(s)) continue;
    asked.add(s);
    for (const t of (await s.cdp("Target.getTargets").catch(() => ({ targetInfos: [] }))).targetInfos) if (t.type === "page") at.set(t.targetId, { id: t.targetId, url: t.url, title: t.title, openerId: t.openerId });
  }
  for (const t of at.values()) if (mine.has(t.openerId) && !mine.has(t.id) && pages.has(t.openerId)) { mine.add(t.id); await see([...spaces].find(([, s]) => s === pages.get(t.openerId).space)[0]); }
  for (const id of ours) if (!at.has(id)) { mine.delete(id); pages.delete(id); }
  return [...at.values()].filter((t) => mine.has(t.id));
};
const pageOf = async (id) => { if (!mine.has(id) || !pages.has(id)) throw new Error("NO_TAB"); return pages.get(id); };
// Should ego connect to a tab anew all the same, what was set up in it is set up again. What a request did meanwhile was
// not heard, so nod must not go on waiting for its end.
const SETUP = /^(Page\.(enable|setInterceptFileChooserDialog|startScreencast)|Network\.enable)$/;
const again = async (id, p, now) => { if (p.session && p.session !== now) { pass(id, "Network.reset", {}); for (const [k, f] of frames) if (f.tab === id) drop(k); for (const [m, q] of p.setup || []) await p.page.cdp(m, q).catch(() => {}); } p.session = now; };
// A frame of another site is a program of its own. ego passes no orders on to it, but the tab does, as messages: the
// answers come among the tab's events. Only frames that stand in a tab of nod's.
const frames = new Map(); // frame id -> { tab, session }
const asked = new Map(); // session + number -> who waits for the answer
let count = 0;
const drop = (id) => { if (!frames.delete(id)) return; if (!over) say({ gone: id }); };
const toFrame = (f, method, params, ms = 5000) => new Promise((ok, no) => {
  const id = ++count, k = f.session + id, end = () => { clearTimeout(late); asked.delete(k); }, late = setTimeout(() => { end(); no(new Error("TIMEOUT " + method)); }, ms);
  asked.set(k, (m) => { end(); m.error ? no(new Error(m.error.message)) : ok(m.result); });
  pages.get(f.tab)?.page.cdp("Target.sendMessageToTarget", { sessionId: f.session, message: JSON.stringify({ id, method, params }) }).catch((e) => { end(); no(e); });
});
const owns = async (send, frameId) => { try { await send("DOM.enable", {}); await send("DOM.getFrameOwner", { frameId }); return true; } catch { return false; } };
const coming = new Map(); // frame id -> on its way: orders for it may come before it is there
const enter = (id) => { if (!coming.has(id)) coming.set(id, reach(id).finally(() => coming.delete(id))); return coming.get(id); };
const reach = async (id) => {
  if (frames.has(id)) return;
  let tab;
  for (const t of on) if (pages.has(t) && (await owns((m, q) => pages.get(t).page.cdp(m, q), id))) { tab = t; break; }
  // One frame in another.
  if (!tab) for (const f of [...frames.values()]) if (await owns((m, q) => toFrame(f, m, q, 1000), id)) { tab = f.tab; break; }
  if (!tab) throw new Error("NO_TAB");
  const { sessionId } = await pages.get(tab).page.cdp("Target.attachToTarget", { targetId: id, flatten: false });
  frames.set(id, { tab, session: sessionId });
};
const fromFrame = (x) => {
  const { sessionId, message } = x.params;
  if (x.method === "Target.receivedMessageFromTarget") { const m = JSON.parse(message); if (m.id) asked.get(sessionId + m.id)?.(m); }
  if (x.method === "Target.detachedFromTarget") for (const [id, f] of frames) if (f.session === sessionId) drop(id);
};
const listen = async (id) => {
  if (on.has(id)) return;
  on.add(id);
  const p = pages.get(id), { page } = p;
  for (let bad = 0; on.has(id) && !over; ) {
    try { const e = await page.events(); bad = 0; for (const x of Array.isArray(e) ? e : e?.events || []) { if (x.sessionId) await again(id, p, x.sessionId); fromFrame(x); if (EVENTS.includes(x.method)) pass(id, x.method, x.params); } await nap(30); }
    catch { if (++bad > 5) break; await nap(200); }
  }
  for (const [k, f] of frames) if (f.tab === id) drop(k);
  if (on.delete(id) && !over) say({ gone: id });
};
// A tab just made is blank until its page comes, and must not look free to the next one: so tabs are taken one after the
// other. One that hangs does not hold up the rest for long.
let opening = Promise.resolve();
const taken = new Set(); // tabs on the way to their page
const freeTab = async (profile) => {
  const s = await home(profile), blank = (await s.tabs()).find((t) => t.label && t.url === "about:blank" && !taken.has(t.targetId));
  const page = blank ? s.page(blank.label) : await s.newPage();
  const id = (await s.tabs()).find((x) => x.label === page.label).targetId;
  taken.add(id);
  pages.set(id, { space: s, page });
  mine.add(id);
  return { id, page };
};
const DO = {
  list: known,
  async open({ url, profile }) {
    const next = Promise.race([opening, nap(15000)]).then(() => freeTab(profile));
    opening = next.catch(() => {});
    const { id, page } = await next;
    try { await page.cdp("Page.navigate", { url }); } finally { taken.delete(id); }
    return { id, url, title: "" };
  },
  async adopt(how) {
    const names = new Set((await listTaskSpaces()).filter((s) => s.ownership === "agent").map((s) => s.name));
    const l = only((await Promise.all([...names].map(see))).flat().filter((t) => fits(t, how)));
    for (const id of pages.keys()) if (!mine.has(id)) pages.delete(id);
    return l;
  },
  async attach({ target }) { if (!pages.has(target)) return enter(target); await pageOf(target); listen(target); },
  async detach({ target }) {
    await coming.get(target)?.catch(() => {});
    const f = frames.get(target);
    if (!f) return void on.delete(target);
    frames.delete(target);
    await pages.get(f.tab)?.page.cdp("Target.detachFromTarget", { sessionId: f.session }).catch(() => {});
  },
  async close({ target }) { on.delete(target); await (await pageOf(target)).page.close(); pages.delete(target); mine.delete(target); },
  async activate({ target }) { await (await pageOf(target)).page.cdp("Page.bringToFront"); },
  async cmd({ target, method, params }) {
    await coming.get(target);
    if (frames.has(target)) return toFrame(frames.get(target), method, params || {});
    const p = await pageOf(target), { page, space } = p;
    p.setup ||= new Map();
    if (SETUP.test(method)) p.setup.set(method, params || {});
    if (method === "Page.stopScreencast") p.setup.delete("Page.startScreencast");
    if (method !== "Nod.fieldInFrame") return page.cdp(method, params || {});
    // A frame that could not be reached: does it have a text box at all?
    const url = (await space.cdp("Target.getTargets")).targetInfos.find((t) => t.targetId === params.frameId)?.url;
    // ego writes a long address in short: "https://pay.example/window?…".
    const same = (line) => { const [head, cut] = (/\burl=([^\s\]]*)/.exec(line)?.[1] || "").split("…"); return !!head && (cut === undefined ? url === head : url.startsWith(head)); };
    let depth = -1, found = false;
    for (const line of url ? (await page.snapshot()).split("\n") : []) {
      const d = line.search(/\S/);
      if (depth >= 0 && d <= depth) depth = -1;
      if (depth < 0) { if (/^\s*iframe /.test(line) && same(line)) { depth = d; found = true; } } else if (/^\s*(textbox|searchbox|spinbutton|combobox)\b/.test(line)) return { field: true };
    }
    return found ? { field: false } : { unsure: true };
  },
};
process.on("uncaughtException", () => {});
process.on("unhandledRejection", () => {});
for (const s of await listTaskSpaces()) if (s.ownership === "agent" && (s.name === NAME || s.name.startsWith(NAME + " · "))) for (const t of await see(s.name)) mine.add(t.id); // from before nod was restarted
say({ hello: {} });
await work(Infinity);
process.exit(0);
