// The hands of nod in its browser. It carries DevTools commands between the nod program on this computer and
// the tabs nod opened itself (and the windows those open). In the user's own Chrome also a tab the agent named by a part
// of its address or title ("adopt"). The user's other tabs are never listed, read or touched.
const NOD = ""; // nod writes its address here
const USERS = false; // nod writes true into the copy that the user puts into their own Chrome
let ws = null, trying = false;
const mine = new Set();      // tab ids
const on = new Map();        // tab id -> attaching/attached promise
const kids = new Map();      // frame target id -> { tabId, sessionId }
const loaded = chrome.storage.session.get("mine").then((v) => { for (const t of v.mine || []) mine.add(t); });
const keep = () => chrome.storage.session.set({ mine: [...mine] });
const say = (o) => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); };

async function connect() {
  if (trying || ws?.readyState === 1) return;
  trying = true;
  await loaded;
  try {
    const w = new WebSocket(NOD);
    if (await new Promise((r) => { w.onopen = () => r(true); w.onerror = w.onclose = () => r(false); })) {
      ws = w;
      w.onmessage = (m) => handle(JSON.parse(m.data));
      w.onclose = (e) => { if (ws === w) ws = null; for (const t of [...on.keys()]) release(t); setTimeout(connect, e.code === 4001 ? 20000 : 1000); }; // 4001: another profile of this Chrome has the place
      say({ hello: { version: chrome.runtime.getManifest().version, agent: navigator.userAgent } });
    }
  } finally { trying = false; }
  if (!ws) setTimeout(connect, 1500); // nod is restarting; once this worker sleeps, the alarm wakes it
}
chrome.alarms.create("connect", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
setInterval(() => say({ ping: 1 }), 20000); // a worker with traffic stays awake
connect();

async function pages() {
  const all = await chrome.debugger.getTargets();
  const out = [];
  for (const t of all) {
    if (t.type !== "page" || !mine.has(t.tabId)) continue;
    const tab = await chrome.tabs.get(t.tabId).catch(() => null);
    if (tab) out.push({ id: t.id, tabId: t.tabId, url: t.url, title: t.title, openerTabId: tab.openerTabId });
  }
  for (const p of out) p.openerId = out.find((x) => x.tabId === p.openerTabId)?.id;
  return out;
}

async function where(target) {
  const p = (await pages()).find((x) => x.id === target);
  if (p) return { tabId: p.tabId };
  if (kids.has(target)) return kids.get(target);
  throw new Error("NO_TARGET");
}

// In the user's Chrome a command may reach one tab, never what belongs to the whole browser (every site's logins).
const WHOLE = /^(Network\.(\w*Cookies?|clearBrowser\w+)|Storage\.\w+|Browser\.\w+|Target\.(?!setAutoAttach)\w+)$/;

const DEEP = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };
function hold(tabId) {
  if (!on.has(tabId)) {
    const p = (async () => {
      await chrome.debugger.attach({ tabId }, "1.3");
      await chrome.debugger.sendCommand({ tabId }, "Target.setAutoAttach", DEEP).catch(() => {}); // frames of other sites
    })();
    on.set(tabId, p);
    p.catch(() => on.delete(tabId));
  }
  return on.get(tabId);
}
function release(tabId) { on.delete(tabId); for (const [k, v] of kids) if (v.tabId === tabId) kids.delete(k); chrome.debugger.detach({ tabId }).catch(() => {}); }

const idOf = new Map(); // tab id -> page target id
const nameOf = (src) => (src.sessionId ? [...kids].find(([, v]) => v.sessionId === src.sessionId)?.[0] : idOf.get(src.tabId));
chrome.debugger.onEvent.addListener((src, method, params) => {
  // A frame of another site is a target of its own. Its id doubles as the session name on the other side.
  if (method === "Target.attachedToTarget") {
    const id = params.targetInfo.targetId;
    if (params.targetInfo.type !== "iframe") return;
    kids.set(id, { tabId: src.tabId, sessionId: params.sessionId });
    chrome.debugger.sendCommand({ tabId: src.tabId, sessionId: params.sessionId }, "Target.setAutoAttach", DEEP).catch(() => {});
    return say({ kid: params.targetInfo, parent: nameOf(src) });
  }
  if (method === "Target.detachedFromTarget") { for (const [k, v] of kids) if (v.sessionId === params.sessionId) { kids.delete(k); say({ gone: k }); } return; }
  const target = nameOf(src);
  if (target) say({ target, method, params });
});
chrome.debugger.onDetach.addListener((src, reason) => { on.delete(src.tabId); if (idOf.has(src.tabId)) say({ gone: idOf.get(src.tabId), reason }); });
chrome.tabs.onCreated.addListener(async (t) => {
  await loaded;
  if (!t.openerTabId || !mine.has(t.openerTabId)) return;
  mine.add(t.id); keep();
  const p = await page(t.id).catch(() => null);
  if (p) say({ born: p });
});
chrome.tabs.onRemoved.addListener((id) => { if (mine.delete(id)) keep(); on.delete(id); if (idOf.has(id)) { say({ gone: idOf.get(id) }); idOf.delete(id); } });
async function page(tabId) {
  for (let i = 0; i < 50; i++) { const p = (await pages()).find((x) => x.tabId === tabId); if (p) return p; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error("NO_TAB");
}

const DO = {
  reload: () => chrome.runtime.reload(),
  list: () => pages(),
  async open({ url, focused = false }) {
    // The page has to be in front to be drawn.
    const first = (await Promise.all([...mine].map((t) => chrome.tabs.get(t).catch(() => null)))).find(Boolean);
    const tab = first ? await chrome.tabs.create({ windowId: first.windowId, url, active: true })
      : (await chrome.windows.create({ url, focused, width: 1200, height: 900 })).tabs[0];
    if (focused) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    mine.add(tab.id); keep();
    const p = await page(tab.id);
    return { ...p, url: p.url || url };
  },
  // The user's Chrome: the tab the agent asked for. Only tabs that fit are ever named to nod; one that fits alone is taken.
  async adopt({ match, id }) {
    if (!USERS) throw new Error("NOT_HERE");
    const text = String(match || "").toLowerCase();
    if (!text && !id) return { tabs: [] };
    const fit = (await chrome.debugger.getTargets()).filter((t) => t.type === "page" && t.tabId && /^https?:/.test(t.url) && (id ? t.id === id : (t.url + " " + t.title).toLowerCase().includes(text)));
    if (fit.length === 1) { mine.add(fit[0].tabId); keep(); }
    return { tabs: fit.map((t) => ({ id: t.id, url: t.url, title: t.title })) };
  },
  async close({ target }) {
    const { tabId } = await where(target);
    // A page stuck in a loop keeps its process, and the next tab of the same site would land in it: end that one first.
    if (on.has(tabId) && !USERS) { // the user's own tabs of that site may share the process
      const cmd = (m, p, ms) => Promise.race([chrome.debugger.sendCommand({ tabId }, m, p).then(() => true, () => true), new Promise((r) => setTimeout(r, ms, false))]);
      if (!(await cmd("Runtime.evaluate", { expression: "1" }, 1500))) await cmd("Page.crash", {}, 1000);
    }
    await chrome.tabs.remove(tabId);
    return {};
  },
  async activate({ target }) { await chrome.tabs.update((await where(target)).tabId, { active: true }); return {}; },
  async attach({ target }) { const w = await where(target); if (!w.sessionId) idOf.set(w.tabId, target); await hold(w.tabId); return {}; },
  async detach({ target }) { const w = await where(target); if (!w.sessionId) release(w.tabId); return {}; },
  async cmd({ target, method, params }) { if (USERS && WHOLE.test(method)) throw new Error("NOT_IN_USERS_CHROME"); const w = await where(target); await hold(w.tabId); return chrome.debugger.sendCommand(w, method, params || {}); },
};
async function handle(m) {
  try { say({ n: m.n, result: (await DO[m.op](m)) || {} }); } catch (e) {
    let text = e?.message || String(e);
    try { text = JSON.parse(text).message || text; } catch {}
    say({ n: m.n, error: text });
  }
}
