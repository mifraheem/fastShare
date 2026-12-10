// End-to-end check of the API against a running server (local or deployed).
// Usage: node scripts/api-smoke.mjs [baseUrl]   (default http://localhost:8081)
// Creates and then deletes its own room, messages and file.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = (process.argv[2] ?? "http://localhost:8081").replace(/\/$/, "");
const owner = randomUUID(), member = randomUUID(), outsider = randomUUID();

async function call(uuid, method, path, body, { cookie = false } = {}) {
  const headers = {};
  if (uuid && !cookie) headers["X-Client-UUID"] = uuid;
  if (uuid && cookie) headers["Cookie"] = `X-Client-UUID=${uuid}`;
  if (typeof body === "string") headers["Content-Type"] = "text/plain";
  else if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + "/api" + path, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  const json = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  return { status: res.status, json, location: res.headers.get("location") };
}
const step = (name) => console.log("✓", name);

// --- health / identity ---
assert.equal((await call(null, "GET", "/health")).status, 200); step("health");
assert.equal((await call(null, "GET", "/rooms/joined")).status, 400); step("missing client uuid -> 400");
assert.deepEqual((await call(owner, "PUT", "/me", { name: "OwnerName-TooLongForSure" })).json.data, { name: "OwnerName-TooLo" });
await call(member, "PUT", "/me", { name: "Member" });
step("PUT /me trims to 15 chars");

// --- rooms ---
const created = await call(owner, "POST", "/rooms", { name: "Smoke Test" });
assert.equal(created.status, 201);
const code = created.json.data.code;
assert.equal(created.json.data.owner, true);
assert.equal(created.json.data.expires_in, 3000);
step(`create room ${code}`);

assert.equal((await call(owner, "GET", "/rooms/joined")).json.data.rooms[0].code, code); step("joined rooms");
assert.equal((await call(member, "GET", `/rooms/${code}`)).status, 403); step("detail before join -> 403");
assert.equal((await call(member, "GET", "/rooms/NOPE99")).status, 404); step("unknown room -> 404");
assert.equal((await call(member, "POST", "/rooms/NOPE99/join")).status, 404);
assert.equal((await call(member, "POST", `/rooms/${code}/join`)).json.data.status, "joined");
assert.equal((await call(member, "POST", `/rooms/${code}/join`)).status, 200); step("join (idempotent)");

const detail = (await call(member, "GET", `/rooms/${code}`)).json.data;
assert.equal(detail.member_count, 2);
assert.equal(detail.owner, false);
assert.deepEqual(detail.members.map((m) => [m.name, m.role, m.me]), [["OwnerName-TooLo", "owner", false], ["Member", "member", true]]);
assert.match(detail.realtime_key, /^[0-9a-f-]{36}$/);
step("detail with members (+ realtime key for members only)");

assert.equal((await call(member, "POST", `/rooms/${code}/extend`, { minutes: 5 })).status, 403);
assert.equal((await call(owner, "POST", `/rooms/${code}/extend`, { minutes: 0 })).status, 400);
const ext = (await call(owner, "POST", `/rooms/${code}/extend`, { minutes: 5 })).json.data;
assert.equal(ext.expires_at - ext.old_expires, 300); step("extend (owner only, 1-60 min)");

// --- messages ---
assert.equal((await call(outsider, "POST", `/rooms/${code}/messages`, "hi")).status, 403);
assert.equal((await call(owner, "POST", `/rooms/${code}/messages`, "   ")).status, 400);
const m1 = (await call(owner, "POST", `/rooms/${code}/messages`, "<b>hello</b>")).json.data;
const m2 = (await call(member, "POST", `/rooms/${code}/messages`, "hey")).json.data;
const list = (await call(member, "GET", `/rooms/${code}/messages`)).json.data.messages;
assert.deepEqual(list.map((m) => [m.content, m.sender_name, m.mine]), [["<b>hello</b>", "OwnerName-TooLo", false], ["hey", "Member", true]]);
assert.equal((await call(member, "GET", `/rooms/${code}/messages?after=${m1.id}`)).json.data.messages.length, 1);
// Without `after`, the latest N come back (oldest first): limit=1 must return the newest message
assert.deepEqual((await call(member, "GET", `/rooms/${code}/messages?limit=1`)).json.data.messages.map((m) => m.content), ["hey"]);
step("send / list latest / after");

assert.equal((await call(member, "PUT", `/messages/${m1.id}`, "hacked")).status, 403);
assert.equal((await call(owner, "PUT", `/messages/${m1.id}`, "edited")).json.data.status, "updated");
assert.equal((await call(owner, "PUT", "/messages/abc", "x")).status, 400);
assert.equal((await call(member, "DELETE", `/messages/${m1.id}`)).status, 403);
assert.deepEqual((await call(owner, "DELETE", `/messages/${m2.id}`)).json.data, { status: "deleted", by: "admin" });
assert.deepEqual((await call(owner, "DELETE", `/messages/${m1.id}`)).json.data, { status: "deleted" });
step("edit own only; delete own or as owner");

// --- files ---
const payload = "fastshare smoke " + randomUUID();
const tooBig = await call(member, "POST", `/rooms/${code}/files/upload-url`, { size: 51 * 1024 * 1024 });
assert.equal(tooBig.status, 413);
assert.equal((await call(outsider, "POST", `/rooms/${code}/files/upload-url`, { size: 1 })).status, 403);
const signed = (await call(member, "POST", `/rooms/${code}/files/upload-url`, {
  size: Buffer.byteLength(payload),
})).json.data;
assert.match(signed.key, new RegExp(`^rooms/${code}/[0-9a-f-]{36}$`));
step("upload-url (50 MB limit, members only)");

const finalize = { key: signed.key, filename: "../../evil/notes.txt" };
assert.equal((await call(member, "POST", `/rooms/${code}/files`, finalize)).status, 400); // not uploaded yet
const up = await fetch(signed.upload_url, {
  method: "PUT", body: payload, headers: { "Content-Type": "text/plain", "x-upsert": "false" },
});
assert.ok(up.ok, `upload to storage failed: ${up.status} ${await up.text()}`);
assert.equal((await call(member, "POST", `/rooms/${code}/files`, { ...finalize, key: `rooms/OTHER1/${randomUUID()}` })).status, 400);
const rec = await call(member, "POST", `/rooms/${code}/files`, finalize);
assert.equal(rec.status, 201);
assert.equal(rec.json.data.size, Buffer.byteLength(payload));
assert.equal(rec.json.data.filename, "notes.txt");
assert.equal((await call(member, "POST", `/rooms/${code}/files`, finalize)).status, 409);
const fileId = rec.json.data.id;
step("direct upload to storage + record (key checked, filename sanitized, no duplicates)");

const files = (await call(owner, "GET", `/rooms/${code}/files`)).json.data.files;
assert.deepEqual(files.map((f) => [f.id, f.filename, f.url]), [[fileId, "notes.txt", `/api/files/${fileId}/download`]]);
step("list files");

const dl = await call(owner, "GET", `/files/${fileId}/download?download=1`, undefined, { cookie: true });
assert.equal(dl.status, 302);
const fetched = await fetch(dl.location);
assert.equal(await fetched.text(), payload);
assert.match(fetched.headers.get("content-disposition") ?? "", /attachment.*notes\.txt/);
assert.equal((await call(outsider, "GET", `/files/${fileId}/download`)).status, 404);
assert.equal((await call(owner, "GET", `/rooms/${code}/files`)).json.data.files[0].downloaded, 1);
step("download via cookie -> signed storage URL with filename, members only, counted");

assert.equal((await call(member, "DELETE", `/files/${fileId}`)).status, 403);
assert.equal((await call(owner, "DELETE", `/files/${fileId}`)).status, 200);
// Links already handed out may be served from CDN cache until they expire (5 min); new ones are refused.
// Removal from storage is proven below: the room delete finds only the orphan upload.
assert.equal((await call(owner, "GET", `/files/${fileId}/download`)).status, 404);
step("delete file (owner/admin only, object removed)");

// --- delete room (also removes uploads that were never recorded) ---
const orphan = (await call(member, "POST", `/rooms/${code}/files/upload-url`, { size: 3 })).json.data;
await fetch(orphan.upload_url, { method: "PUT", body: "abc", headers: { "Content-Type": "text/plain" } });
assert.equal((await call(member, "DELETE", `/rooms/${code}`)).status, 403);
assert.deepEqual((await call(owner, "DELETE", `/rooms/${code}`)).json.data, { status: "deleted", code, files_deleted: 1 });
assert.equal((await call(owner, "GET", `/rooms/${code}`)).status, 404);
step("delete room (owner only, stored files removed)");

// --- cleanup cron ---
assert.equal((await call(null, "GET", "/cron/cleanup")).status, 401);
step("cleanup cron rejects unauthenticated calls");


// --- rooms v2: PIN, quiet close, co-owners, removal, replies, reactions, burn, notes, encrypted ---
{
  const a = randomUUID(), b = randomUUID(), c = randomUUID();
  assert.equal((await call(a, "POST", "/rooms", { pin: "12ab" })).status, 400);
  assert.equal((await call(a, "POST", "/rooms", { minutes: 500 })).status, 400);
  const r = (await call(a, "POST", "/rooms", { name: "V2", minutes: 30, pin: "4321", idle_minutes: 5 })).json.data;
  const v = r.code;
  assert.ok(r.expires_in <= 300 && r.expires_in > 290, `quiet close starts at idle: ${r.expires_in}`);

  // PIN: required, wrong, right; existing members don't need it again
  assert.equal((await call(b, "POST", `/rooms/${v}/join`)).json.error.code, "PIN_REQUIRED");
  assert.equal((await call(b, "POST", `/rooms/${v}/join`, { pin: "0000" })).json.error.code, "PIN_WRONG");
  assert.equal((await call(b, "POST", `/rooms/${v}/join`, { pin: "4321" })).status, 200);
  assert.equal((await call(b, "POST", `/rooms/${v}/join`)).status, 200);
  const d = (await call(b, "GET", `/rooms/${v}`)).json.data;
  assert.equal(d.has_pin, true); assert.equal(d.idle_secs, 300); assert.equal(d.can_manage, false);
  assert.ok(!JSON.stringify(d).includes("4321") && !("pin_hash" in d));
  step("PIN required / wrong / right; never returned");

  // co-owner: owner promotes b; b can extend + lock; b can't promote or change settings
  assert.equal((await call(b, "POST", `/rooms/${v}/extend`, { minutes: 5 })).status, 403);
  assert.equal((await call(a, "POST", `/rooms/${v}/members/${d.members.find((m) => m.me).id}`, { role: "admin" })).status, 200);
  assert.equal((await call(b, "POST", `/rooms/${v}/extend`, { minutes: 10 })).status, 200);
  assert.equal((await call(b, "GET", `/rooms/${v}`)).json.data.can_manage, true);
  assert.equal((await call(b, "POST", `/rooms/${v}/settings`, { owner_uploads_only: true })).status, 403);
  step("co-owner can extend, not change settings");

  // remove c: can't rejoin even with the PIN
  assert.equal((await call(c, "POST", `/rooms/${v}/join`, { pin: "4321" })).status, 200);
  const cId = (await call(c, "GET", `/rooms/${v}`)).json.data.members.find((m) => m.me).id;
  assert.equal((await call(b, "DELETE", `/rooms/${v}/members/${cId}`)).status, 200);
  assert.equal((await call(c, "GET", `/rooms/${v}/messages`)).status, 403);
  assert.equal((await call(c, "POST", `/rooms/${v}/join`, { pin: "4321" })).json.error.code, "REMOVED");
  step("removed member can't rejoin");

  // owner-only uploads
  assert.equal((await call(a, "POST", `/rooms/${v}/settings`, { owner_uploads_only: true })).status, 200);
  const m2 = randomUUID();
  await call(m2, "POST", `/rooms/${v}/join`, { pin: "4321" });
  assert.equal((await call(m2, "POST", `/rooms/${v}/files/upload-url`, { size: 10 })).json.error.code, "OWNERS_ONLY");
  assert.equal((await call(b, "POST", `/rooms/${v}/files/upload-url`, { size: 10 })).status, 200);
  step("owner-only uploads");

  // quiet close: a message pushes the close time forward (capped by the hard limit)
  const before = (await call(a, "GET", `/rooms/${v}`)).json.data.expires_at;
  await new Promise((r) => setTimeout(r, 2500));
  const parent = (await call(a, "POST", `/rooms/${v}/messages`, "parent")).json.data;
  const afterBump = (await call(a, "GET", `/rooms/${v}`)).json.data;
  assert.ok(afterBump.expires_at > before, `quiet bump ${before} -> ${afterBump.expires_at}`);
  assert.ok(afterBump.expires_at <= afterBump.hard_expires_at);
  step("quiet close: activity pushes the close time");

  // replies (same room only) + reactions
  assert.equal((await call(b, "POST", `/rooms/${v}/messages?reply_to=${parent.id}`, "child")).status, 201);
  assert.equal((await call(b, "POST", `/rooms/${code}/messages?reply_to=${parent.id}`, "x")).status, 403); // not a member there
  const other = (await call(a, "POST", "/rooms", {})).json.data.code;
  assert.equal((await call(a, "POST", `/rooms/${other}/messages?reply_to=${parent.id}`, "x")).status, 400);
  await call(a, "DELETE", `/rooms/${other}`);
  assert.equal((await call(b, "POST", `/messages/${parent.id}/reactions`, { emoji: "💩" })).status, 400);
  assert.equal((await call(b, "POST", `/messages/${parent.id}/reactions`, { emoji: "👍" })).json.data.on, true);
  await call(a, "POST", `/messages/${parent.id}/reactions`, { emoji: "👍" });
  let msgs = (await call(a, "GET", `/rooms/${v}/messages`)).json.data.messages;
  assert.deepEqual(msgs.find((m) => m.id === parent.id).reactions, [{ emoji: "👍", count: 2, mine: true }]);
  assert.equal(msgs.find((m) => m.content === "child").reply_to, parent.id);
  assert.equal((await call(b, "POST", `/messages/${parent.id}/reactions`, { emoji: "👍" })).json.data.on, false);
  assert.equal((await call(c, "POST", `/messages/${parent.id}/reactions`, { emoji: "👍" })).status, 404);
  step("replies (same room only) + reactions toggle");

  // burn after reading: gone once every other member has seen it
  const burn = (await call(a, "POST", `/rooms/${v}/messages?burn=1`, "burn me")).json.data;
  assert.equal(burn.burn, true);
  await call(b, "POST", `/rooms/${v}/seen`, { at: burn.created_at });
  assert.ok((await call(a, "GET", `/rooms/${v}/messages`)).json.data.messages.some((m) => m.id === burn.id), "m2 hasn't seen it yet");
  await call(m2, "POST", `/rooms/${v}/seen`, { at: burn.created_at });
  assert.ok(!(await call(a, "GET", `/rooms/${v}/messages`)).json.data.messages.some((m) => m.id === burn.id));
  step("burn after reading");

  // notes with version check
  const n0 = (await call(b, "GET", `/rooms/${v}/notes`)).json.data;
  assert.deepEqual(n0, { notes: "", version: 0 });
  assert.equal((await call(a, "PUT", `/rooms/${v}/notes`, { notes: "wifi: x", version: 0 })).json.data.version, 1);
  const conflict = await call(b, "PUT", `/rooms/${v}/notes`, { notes: "mine", version: 0 });
  assert.equal(conflict.status, 409); assert.equal(conflict.json.data.notes, "wifi: x");
  assert.equal((await call(c, "GET", `/rooms/${v}/notes`)).status, 403);
  step("notes (409 on conflicting edit)");

  // wrong PINs lock the room
  const p = (await call(a, "POST", "/rooms", { pin: "1111" })).json.data.code;
  for (let i = 0; i < 10; i++) await call(randomUUID(), "POST", `/rooms/${p}/join`, { pin: "9999" });
  assert.equal((await call(randomUUID(), "POST", `/rooms/${p}/join`, { pin: "1111" })).json.error.code, "ROOM_LOCKED");
  await call(a, "DELETE", `/rooms/${p}`);
  step("10 wrong PINs lock the room");

  // encrypted room: no server-side preview / summary
  const e = (await call(a, "POST", "/rooms", { encrypted: true })).json.data;
  assert.equal(e.encrypted, true);
  assert.equal((await call(a, "GET", `/rooms/${e.code}/link-preview?url=${encodeURIComponent("https://example.com/")}`)).json.error.code, "ENCRYPTED_ROOM");
  assert.ok([400, 503].includes((await call(a, "POST", `/rooms/${e.code}/summary`, { since: 0 })).status)); // 503 = no AI key; 400 = refused
  await call(a, "DELETE", `/rooms/${e.code}`);
  step("encrypted room refuses link preview");

  assert.equal((await call(a, "DELETE", `/rooms/${v}`)).status, 200);
}

// --- smart features (own room, so the counts above stay untouched) ---
const s2 = (await call(owner, "POST", "/rooms", { name: "Smoke Smart" })).json.data.code;
await call(member, "POST", `/rooms/${s2}/join`);

// self-destructing message: sent now, checked at the end once it has expired
assert.equal((await call(owner, "POST", `/rooms/${s2}/messages?ttl=5`, "x")).status, 400);
const ttlMsg = (await call(owner, "POST", `/rooms/${s2}/messages?ttl=60`, "secret: hunter22")).json.data;
assert.ok(ttlMsg.expires_at - ttlMsg.created_at === 60);
const keep = (await call(member, "POST", `/rooms/${s2}/messages`, "visit https://example.com")).json.data;
assert.equal((await call(member, "GET", `/rooms/${s2}/messages`)).json.data.messages.find((m) => m.id === ttlMsg.id).expires_at, ttlMsg.expires_at);
const ttlSentAt = Date.now();
step("ttl message (60-3600 s)");

// lock
assert.equal((await call(member, "POST", `/rooms/${s2}/lock`, { locked: true })).status, 403);
assert.equal((await call(owner, "POST", `/rooms/${s2}/lock`, { locked: "yes" })).status, 400);
assert.equal((await call(owner, "POST", `/rooms/${s2}/lock`, { locked: true })).status, 200);
assert.equal((await call(owner, "GET", `/rooms/${s2}`)).json.data.locked, true);
assert.equal((await call(outsider, "POST", `/rooms/${s2}/join`)).status, 423);
assert.equal((await call(member, "POST", `/rooms/${s2}/join`)).status, 200);
await call(owner, "POST", `/rooms/${s2}/lock`, { locked: false });
step("lock: no new members, existing members still get in, owner only");

// one-time file
const onceSigned = (await call(member, "POST", `/rooms/${s2}/files/upload-url`, { size: 4 })).json.data;
await fetch(onceSigned.upload_url, { method: "PUT", body: "once", headers: { "Content-Type": "text/plain" } });
const onceId = (await call(member, "POST", `/rooms/${s2}/files`, { key: onceSigned.key, filename: "once.txt", once: true })).json.data.id;
const mineView = (await call(member, "GET", `/rooms/${s2}/files`)).json.data.files[0];
assert.deepEqual([mineView.once, mineView.mine], [true, true]);
assert.equal((await call(member, "GET", `/files/${onceId}/download`, undefined, { cookie: true })).status, 302); // uploader: free
assert.equal((await call(owner, "GET", `/files/${onceId}/download`, undefined, { cookie: true })).status, 302); // consumes
assert.equal((await call(owner, "GET", `/files/${onceId}/download`, undefined, { cookie: true })).status, 410);
assert.equal((await call(member, "GET", `/files/${onceId}/download`, undefined, { cookie: true })).status, 410);
assert.equal((await call(member, "GET", `/rooms/${s2}/files`)).json.data.files.length, 0);
step("one-time file: uploader free, first other download consumes, then 410 + hidden");

// export
const exp = (await call(member, "GET", `/rooms/${s2}/export`)).json.data;
assert.ok(exp.messages.some((m) => m.content.includes("example.com")));
assert.deepEqual(exp.files, []); // the once-file is never exported
assert.equal((await call(outsider, "GET", `/rooms/${s2}/export`)).status, 403);
step("export (members only, no one-time files)");

// link preview: members only, internal addresses refused
assert.equal((await call(outsider, "GET", `/rooms/${s2}/link-preview?url=https://example.com`)).status, 403);
for (const bad of ["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "http://localtest.me/", "file:///etc/passwd"]) {
  assert.equal((await call(member, "GET", `/rooms/${s2}/link-preview?url=${encodeURIComponent(bad)}`)).status, 422, bad);
}
const lp = await call(member, "GET", `/rooms/${s2}/link-preview?url=${encodeURIComponent("https://example.com/")}`);
assert.equal(lp.json?.data?.title, "Example Domain");
step("link preview (SSRF targets refused, real page works)");

// summary: 503 without AI Gateway credentials, 200 with
const sum = await call(owner, "POST", `/rooms/${s2}/summary`, { since: 0 });
assert.ok([200, 503].includes(sum.status), `summary status ${sum.status}`);
step(`summary (${sum.status === 503 ? "not configured: 503" : "ok"})`);

// ttl message disappears after it expires
const wait = ttlSentAt + 62_000 - Date.now();
if (wait > 0) { console.log(`  waiting ${Math.ceil(wait / 1000)} s for the ttl message to expire…`); await new Promise((r) => setTimeout(r, wait)); }
const after = (await call(member, "GET", `/rooms/${s2}/messages`)).json.data.messages.map((m) => m.id);
assert.ok(!after.includes(ttlMsg.id) && after.includes(keep.id));
step("expired ttl message hidden from GET");

assert.equal((await call(owner, "DELETE", `/rooms/${s2}`)).status, 200);

console.log("\nAll API checks passed against", BASE);
