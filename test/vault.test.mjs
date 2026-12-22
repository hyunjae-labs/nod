import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Vault, siteOf, hideUser } from "../src/vault.mjs";

const dir = () => mkdtempSync(join(tmpdir(), "nod-vault-"));
const mem = () => { let k = ""; return { get: async () => k, set: async (v) => { k = v; }, drop: async () => { k = ""; } }; };

test("a login belongs to one exact address, and never to an unencrypted page", () => {
  assert.equal(siteOf("https://a.example.com/login?x=1"), "https://a.example.com");
  assert.notEqual(siteOf("https://a.example.com.evil.net/"), siteOf("https://a.example.com/"));
  assert.notEqual(siteOf("https://example.com:8443/"), siteOf("https://example.com/"));
  assert.equal(siteOf("http://example.com/login"), null);
  assert.equal(siteOf("http://127.0.0.1.evil.net/"), null);
  assert.equal(hideUser("someone@example.com"), "so***@example.com");
});

test("this system's own key store: kept, read by a new process, nothing readable in the files, deleted", async () => {
  const d = dir();
  const v = new Vault(d);
  try {
    await v.save("https://a.example.com", { user: "someone@example.com", pass: "S3cret-비번" });
    for (const f of readdirSync(d)) assert.ok(!/S3cret|someone|example/.test(readFileSync(join(d, f), "utf8")), f);
    if (process.platform !== "win32") assert.equal(statSync(join(d, "vault.json")).mode & 0o777, 0o600);
    if (process.platform !== "linux") assert.ok(!readdirSync(d).some((f) => Buffer.from(readFileSync(join(d, f), "utf8"), "base64").equals(v.k)), "the key lies next to the file");
    const again = new Vault(d);
    assert.equal((await again.get("https://a.example.com")).pass, "S3cret-비번");
    assert.equal(await again.get("https://b.example.com"), null);
    assert.equal(await again.get("__proto__"), null);
    assert.equal(JSON.stringify(await again.list()).includes("S3cret"), false);
    await again.reset();
    assert.equal(await again.store.get().catch(() => ""), "");
  } finally { await v.reset(); rmSync(d, { recursive: true, force: true }); }
});

test("changes at the same moment are all kept; forgetting takes one site", async () => {
  const d = dir(), v = new Vault(d, mem());
  await Promise.all([1, 2, 3, 4].map((n) => v.save(`https://s${n}.example.com`, { user: "u", pass: "p" })));
  assert.equal((await v.list()).length, 4);
  assert.equal(await v.forget("s2.example.com"), 1);
  assert.equal(await v.forget("nothing.com"), 0);
  assert.equal(await v.forget("example.com"), 3);
  rmSync(d, { recursive: true, force: true });
});

test("a lost key or a changed file: an error, and the file is not overwritten", async () => {
  const d = dir(), store = mem(), v = new Vault(d, store);
  await v.save("https://a.example.com", { user: "u", pass: "p" });
  const text = readFileSync(v.file, "utf8");
  await store.drop();
  const w = new Vault(d, store);
  await assert.rejects(w.get("https://a.example.com"), /VAULT_LOCKED/);
  await assert.rejects(w.save("https://b.example.com", { user: "u", pass: "p" }), /VAULT_LOCKED/);
  assert.equal(readFileSync(v.file, "utf8"), text);
  const f = JSON.parse(text); f.ct = Buffer.from("x" + f.ct).toString("base64"); writeFileSync(v.file, JSON.stringify(f));
  await assert.rejects(v.get("https://a.example.com"));
  rmSync(d, { recursive: true, force: true });
});
