import { test } from "node:test";
import assert from "node:assert/strict";
import { K, newKey } from "../src/keys.mjs";

test("both sides derive the same id and keys; proof checks; wrong key fails", async () => {
  const key = newKey();
  const a = await K.derive(key), b = await K.derive(key);
  assert.equal(a.id, b.id);
  const proof = await K.prove(a, "n1");
  assert.ok(await K.checkProof(b, "n1", proof));
  assert.ok(!(await K.checkProof(b, "n2", proof)));
  const other = await K.derive(newKey());
  assert.ok(!(await K.checkProof(other, "n1", proof)));
});

test("sealed messages open only with the right key, direction and sequence", async () => {
  const k = await K.derive(newKey());
  const box = await K.seal(k, "p", "conn1", 3, { op: "fill", values: { a: "a long password" } });
  assert.ok(!box.includes("password"));
  assert.deepEqual((await K.open(k, "p", "conn1", box)).msg, { op: "fill", values: { a: "a long password" } });
  await assert.rejects(K.open(k, "c", "conn1", box));
  await assert.rejects(K.open(k, "p", "conn2", box)); // recorded on one connection, sent on another
  await assert.rejects(K.open(k, "p", "conn1", JSON.stringify({ ...JSON.parse(box), s: "3" })));
  const tampered = JSON.stringify({ ...JSON.parse(box), s: 4 });
  await assert.rejects(K.open(k, "p", "conn1", tampered));
  await assert.rejects(K.open(await K.derive(newKey()), "p", "conn1", box));
});

test("a large screen picture can be sealed", async () => {
  const k = await K.derive(newKey());
  const jpeg = "x".repeat(900000);
  assert.equal((await K.open(k, "c", "n", await K.seal(k, "c", "n", 1, { jpeg }))).msg.jpeg.length, jpeg.length);
});
