import test from "node:test";
import assert from "node:assert/strict";
import { reportHash, toHex, encodeReport, encodeVerdict, encodeRules, decodePayload, normalizeReport, STATUS, rulesHash } from "../public/lib/zbb.js";

test("same text, different line endings and trailing spaces → same hash", async () => {
  const a = toHex(await reportHash("GHSA-abcd-1234-efgh", "Line one  \r\nLine two\r\n"));
  const b = toHex(await reportHash("ghsa-abcd-1234-efgh", "Line one\nLine two"));
  assert.equal(a, b);
});
test("one changed character → different hash", async () => {
  const a = toHex(await reportHash("GHSA-abcd-1234-efgh", "amount = 10"));
  const b = toHex(await reportHash("GHSA-abcd-1234-efgh", "amount = 11"));
  assert.notEqual(a, b);
});
test("report payload round-trips and fits OP_RETURN (80 bytes)", async () => {
  const h = await reportHash("GHSA-abcd-1234-efgh", "x");
  const p = encodeReport("GHSA-abcd-1234-efgh", h);
  assert.ok(p.length <= 80, `payload is ${p.length} bytes`);
  assert.deepEqual(decodePayload(p), { type: "REPORT", ref: "GHSA-ABCD-1234-EFGH", hash: toHex(h) });
});
test("verdict and rules payloads round-trip", async () => {
  assert.deepEqual(decodePayload(encodeVerdict("GHSA-abcd-1234-efgh", STATUS.FIXED)), { type: "VERDICT", ref: "GHSA-ABCD-1234-EFGH", status: "FIXED" });
  const r = await rulesHash({ b: 1, a: [2, 3] });
  assert.deepEqual(decodePayload(encodeRules("zebra", r)), { type: "RULES", ref: "zebra", hash: toHex(r) });
});
test("rules hash ignores key order", async () => {
  assert.equal(toHex(await rulesHash({ a: 1, b: 2 })), toHex(await rulesHash({ b: 2, a: 1 })));
});
test("non-ZBB bytes decode to null", () => {
  assert.equal(decodePayload(Uint8Array.from([1, 2, 3, 4, 5, 6])), null);
});
test("normalizeReport trims ends", () => assert.equal(normalizeReport("  a \n b \n"), "a\n b"));
