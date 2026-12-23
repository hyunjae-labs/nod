// Runs inside the other browser's own agent tool (Aside, ego lite), not in nod. It fetches what nod asks for and
// answers, in the same words as the nod extension. Everything goes through these two addresses: what a person types
// never becomes part of a script or of what the tool prints and keeps.
const NOD = "__NOD__", NAME = "__NAME__";
const post = async (path, body) => {
  const r = await fetch(NOD + path, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) throw new Error("NOD_GONE");
  return JSON.parse(await r.text());
};
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [], busy = new Set();
let wake = null, over = false, turn = 0;
const say = (m) => { out.push(m); wake?.(); };
const deliver = async (going) => {
  for (let bad = 0; !over && (going.on || out.length); ) {
    if (!out.length) await new Promise((r) => { wake = r; setTimeout(r, 1000); });
    if (!out.length) continue;
    const l = out.splice(0);
    try { await post("/out", l); bad = 0; } catch { if (++bad > 5) over = true; else { out.unshift(...l); await nap(200); } }
  }
};
const mine = new Set(); // the only tabs nod gets to know: those it opened, those the agent named, and their pop-ups
const web = (u) => /^https?:/.test(u);
const during = (p) => { busy.add(p); p.finally(() => busy.delete(p)); };
const run = async (c) => {
  try { say({ n: c.n, result: (await DO[c.op](c)) || {} }); } catch (e) { say({ n: c.n, error: String(e?.message || e).slice(0, 500) }); }
};
// Takes orders until the time is up ("more") or nod has no use for it any longer ("bye"). In Aside everything still
// running stops for good when a call ends: so what is under way is finished first, and films start again with each turn.
const work = async (until, begin = () => {}) => {
  const going = { on: true }, sending = deliver(going);
  turn++;
  begin();
  for (let bad = 0; Date.now() < until && !over; ) {
    try { const { bye, list } = await post("/in", {}); bad = 0; for (const c of list) during(run(c)); if (bye) { over = true; break; } } catch { if (++bad > 5) { over = true; break; } await nap(300); }
  }
  turn++;
  await Promise.race([Promise.all(busy), nap(8000)]);
  going.on = false;
  wake?.();
  await sending;
  return over ? "bye" : "more";
};
// Only what nod uses, and of a request only its number and kind.
const EVENTS = ["Page.javascriptDialogOpening", "Page.javascriptDialogClosed", "Page.fileChooserOpened", "Page.screencastFrame", "Network.requestWillBeSent", "Network.loadingFinished", "Network.loadingFailed"];
const pass = (target, method, p) => say({ target, method, params: method.startsWith("Network.") ? { requestId: p.requestId, type: p.type, frameId: p.frameId, request: { url: (p.request?.url || "").slice(0, 20) } } : p });
const only = (fit) => { if (fit.length === 1) mine.add(fit[0].id); return { tabs: fit.map(({ id, url, title }) => ({ id, url, title })) }; };
const fits = (t, { match, id }) => web(t.url) && (id ? t.id === id : !!match && (t.url + " " + t.title).toLowerCase().includes(String(match).toLowerCase()));
