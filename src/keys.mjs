// Link keys. A link is https://<host>/#k=<key>; browsers never send the part after #, so whoever only relays or logs
// the traffic cannot read the messages. What this does NOT protect against: the page that reads the key is itself
// delivered through the tunnel, so a tunnel operator who rewrites that page could. Cloudflare is trusted for that,
// as any website's host is (README, "What is trusted").
// From the key both sides derive an id (sent in clear to find the session, says nothing about the key), a MAC key
// (the phone proves it holds the key) and an AES-GCM key (every message after the handshake).
// Same code runs in Node (webcrypto) and in the phone's browser (copied into the page as text).
export const KEYS_JS = `
const te = new TextEncoder(), td = new TextDecoder();
const bin = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; };
const b64u = (u8) => btoa(bin(u8)).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function derive(keyB64) {
  const raw = unb64u(keyB64);
  if (raw.length !== 32) throw new Error("bad key");
  const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey", "deriveBits"]);
  const hk = (info) => ({ name: "HKDF", hash: "SHA-256", salt: te.encode("nod-1"), info: te.encode(info) });
  const idBits = new Uint8Array(await crypto.subtle.deriveBits(hk("id"), base, 96));
  const mac = await crypto.subtle.deriveKey(hk("mac"), base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
  const aes = await crypto.subtle.deriveKey(hk("aes"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { id: b64u(idBits), mac, aes };
}
async function prove(k, nonce) { return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k.mac, te.encode("hello:" + nonce)))); }
async function checkProof(k, nonce, proof) {
  try { return await crypto.subtle.verify("HMAC", k.mac, unb64u(proof), te.encode("hello:" + nonce)); } catch { return false; }
}
// dir is "p" (phone to computer) or "c" (computer to phone); conn is the computer's random number for this
// connection; seq must grow. So a recorded message cannot be sent again, now, on a later connection or backwards.
const aad = (dir, conn, seq) => te.encode(dir + ":" + conn + ":" + seq);
async function seal(k, dir, conn, seq, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(dir, conn, seq) }, k.aes, te.encode(JSON.stringify(obj))));
  return JSON.stringify({ s: seq, iv: b64u(iv), ct: b64u(ct) });
}
async function open(k, dir, conn, text) {
  const m = JSON.parse(text);
  if (!Number.isSafeInteger(m.s) || m.s < 1) throw new Error("bad seq");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(m.iv), additionalData: aad(dir, conn, m.s) }, k.aes, unb64u(m.ct));
  return { seq: m.s, msg: JSON.parse(td.decode(pt)) };
}
// A screen picture: raw bytes instead of text in text. [4 bytes number][12 bytes iv][encrypted jpeg]
async function sealBytes(k, conn, seq, u8) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad("f", conn, seq) }, k.aes, u8));
  const out = new Uint8Array(16 + ct.length);
  new DataView(out.buffer).setUint32(0, seq);
  out.set(iv, 4); out.set(ct, 16);
  return out;
}
async function openBytes(k, conn, buf) {
  const u8 = new Uint8Array(buf), seq = new DataView(u8.buffer, u8.byteOffset).getUint32(0);
  return { seq, bytes: new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.slice(4, 16), additionalData: aad("f", conn, seq) }, k.aes, u8.slice(16))) };
}
`;

// Node side: evaluate the same text with Node's webcrypto.
const mod = new Function("crypto", "btoa", "atob", KEYS_JS + "return { derive, prove, checkProof, seal, open, sealBytes, openBytes, b64u, unb64u };");
export const K = mod(globalThis.crypto, globalThis.btoa, globalThis.atob);

export function newKey() {
  return K.b64u(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}
