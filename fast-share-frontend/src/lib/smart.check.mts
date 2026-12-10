// Self-check for the string helpers: node --experimental-strip-types src/lib/smart.check.mts
import assert from "node:assert/strict";
import { detectSecret } from "./secrets.ts";
import { linkifyHtml, linkifyText, firstUrl } from "./linkify.ts";
import { extractRoomCode } from "./format.ts";
import { b64url, newRoomKey, keyFromLink, encryptText, decryptText, encryptBytes, decryptBytes, shortenName, E2EE_OVERHEAD } from "./e2ee.ts";

assert.equal(detectSecret("my key AKIAIOSFODNN7EXAMPLE ok"), "AWS access key");
assert.equal(detectSecret("ghp_" + "a".repeat(36)), "GitHub token");
assert.equal(detectSecret("postgres://user:hunter22@db.example.com/x"), "password in a URL");
assert.equal(detectSecret("password: correcthorse"), "password");
assert.equal(detectSecret("-----BEGIN OPENSSH PRIVATE KEY-----"), "private key");
assert.equal(detectSecret("see https://example.com/page and meet at 5"), null);
assert.equal(detectSecret("the password is short"), null);

assert.equal(
  linkifyText("go to https://a.com/x?y=1&z=2."),
  'go to <a target="_blank" rel="noopener noreferrer nofollow" href="https://a.com/x?y=1&amp;z=2">https://a.com/x?y=1&amp;z=2</a>.'
);
assert.equal(linkifyText("<script>"), "&lt;script&gt;");
// existing anchors are not double-linked, but do get target/rel
assert.equal(
  linkifyHtml('<a href="https://b.com">https://b.com</a>'),
  '<a target="_blank" rel="noopener noreferrer nofollow" href="https://b.com">https://b.com</a>'
);
assert.equal(firstUrl("<p>see https://a.com/?q=1&amp;r=2, ok</p>"), "https://a.com/?q=1&r=2");
assert.equal(firstUrl("no links"), null);
assert.equal(extractRoomCode("http://192.168.1.90:8081/room/Quiet-Harbor/T9QBMB"), "T9QBMB");
assert.equal(extractRoomCode("join https://x.app/room/A%20b/ab12cd please"), "AB12CD");
assert.equal(extractRoomCode("t9q-bmb"), "T9QBMB");
assert.equal(extractRoomCode("ABCDEFGH"), "ABCDEF");
// e2ee: round trips, key in the link fragment, encrypted names survive the server's filename rules
{
  const raw = newRoomKey();
  assert.equal(raw.length, 43);
  assert.deepEqual(b64url.decode(b64url.encode(new Uint8Array([0, 250, 251, 255]))), new Uint8Array([0, 250, 251, 255]));
  assert.equal(keyFromLink(`https://x.app/room/A/ABC123#k=${raw}`), raw);
  assert.equal(keyFromLink("https://x.app/room/A/ABC123"), null);
  const key = await crypto.subtle.importKey("raw", b64url.decode(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
  const ct = await encryptText(key, "<p>héllo 👋</p>");
  assert.ok(ct.startsWith("e1.") && !ct.includes("héllo"));
  assert.equal(await decryptText(key, ct), "<p>héllo 👋</p>");
  assert.equal(await decryptText(key, "plain"), "plain");
  assert.match(await decryptText(null, ct), /Encrypted message/);
  const otherKey = await crypto.subtle.importKey("raw", b64url.decode(newRoomKey()), "AES-GCM", false, ["encrypt", "decrypt"]);
  assert.match(await decryptText(otherKey, ct), /Couldn't decrypt/);
  const bytes = crypto.getRandomValues(new Uint8Array(5000));
  const enc = await encryptBytes(key, bytes);
  assert.equal(enc.length, bytes.length + E2EE_OVERHEAD);
  assert.deepEqual(await decryptBytes(key, enc), bytes);
  const longName = shortenName("a".repeat(300) + ".pdf");
  assert.ok(longName.length <= 100 && longName.endsWith(".pdf"));
  const cjk = shortenName("文件".repeat(200) + ".docx");
  assert.ok(new TextEncoder().encode(cjk).length <= 100 && cjk.endsWith(".docx"));
  const encName = await encryptText(key, cjk); // multibyte worst case
  assert.ok(encName.length <= 200 && !encName.includes("/"), `encrypted name ${encName.length}`);
}
console.log("smart helpers ok");
