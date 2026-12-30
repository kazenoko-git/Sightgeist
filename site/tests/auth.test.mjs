// App sign-in with the typed code, against a fake database and a fake Google: `node --test site/tests/*.mjs`
import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../cloud/api.js";

// Just enough of D1 for the sign-in tables.
function fakeDB() {
  const t = { logins: new Map(), sessions: new Map(), users: new Map() };
  const prepare = (sql) => {
    const st = (...v) => ({
      async first() {
        if (sql.includes("FROM logins WHERE code")) return t.logins.get(v[0]) ? { ...t.logins.get(v[0]) } : null;
        if (sql.includes("FROM users WHERE google_sub")) return [...t.users.values()].find((u) => u.google_sub === v[0]) || null;
        if (sql.includes("FROM sessions s JOIN users")) {
          const s = t.sessions.get(v[0]);
          return s ? { ...t.users.get(s.user_id), device: s.device } : null;
        }
        return null;
      },
      async run() {
        if (sql.startsWith("INSERT INTO logins")) t.logins.set(v[0], { code: v[0], device: v[1], created: v[2], pair: v[3], tries: 0, token: null });
        else if (sql.startsWith("DELETE FROM logins WHERE created")) for (const [k, r] of t.logins) { if (r.created < v[0]) t.logins.delete(k); }
        else if (sql.startsWith("DELETE FROM logins WHERE code")) t.logins.delete(v[0]);
        else if (sql.startsWith("UPDATE logins SET tries")) t.logins.get(v[1]).tries = v[0];
        else if (sql.startsWith("UPDATE logins SET token")) t.logins.get(v[1]).token = v[0];
        else if (sql.startsWith("INSERT INTO users")) t.users.set(v[0], { id: v[0], google_sub: v[1], email: v[2], name: v[3] });
        else if (sql.startsWith("INSERT INTO sessions")) t.sessions.set(v[0], { user_id: v[1], device: v[2] });
        return { meta: { changes: 1 } };
      },
    });
    return { bind: st };
  };
  return { prepare, t };
}

const env = () => ({ DB: fakeDB(), ENC_KEY: "test-enc-key", GOOGLE_WEB_ID: "id", GOOGLE_WEB_SECRET: "secret" });
const ORIGIN = "https://sightgeist.test";
const call = (env, path, init) => { const u = new URL(ORIGIN + path); return handle(new Request(u, init), env, u); };

// Google: hand back an id_token for this person whatever the code.
function fakeGoogle(t, sub = "victim-sub", email = "victim@example.com") {
  const claims = btoa(JSON.stringify({ sub, email, email_verified: true, name: "V" }));
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /oauth2\.googleapis\.com\/token/);
    return new Response(JSON.stringify({ id_token: `x.${claims}.y` }));
  });
}

// The app asks for a login, then the browser goes to Google and comes back.
async function startAndReturn(e) {
  const start = await (await call(e, "/auth/login", { method: "POST", body: JSON.stringify({ device: "mac" }) })).json();
  const toGoogle = await call(e, `/auth/google?login=${start.code}`);
  const state = new URL(toGoogle.headers.get("location")).searchParams.get("state");
  const back = await call(e, `/auth/google/callback?code=g&state=${encodeURIComponent(state)}`);
  const html = await back.text();
  const ticket = /name="ticket" value="([^"]+)"/.exec(html)?.[1];
  return { start, back, html, ticket };
}
const confirm = (e, ticket, pair) => call(e, "/auth/login/confirm", { method: "POST",
  body: new URLSearchParams({ ticket, pair }), headers: { "content-type": "application/x-www-form-urlencoded" } });
const poll = async (e, code) => (await call(e, `/auth/login/poll?code=${code}`)).json();

test("the app gets a readable code with its login", async () => {
  const e = env();
  const start = await (await call(e, "/auth/login", { method: "POST", body: JSON.stringify({ device: "mac" }) })).json();
  assert.match(start.pair, /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
  assert.ok(start.code && start.url.includes(start.code));
});

test("signing in with Google alone no longer gives the app a session", async (t) => {
  const e = env();
  fakeGoogle(t);
  const { start, html, ticket, back } = await startAndReturn(e);
  assert.ok(ticket, "the page asks for the code");
  assert.match(html, /Type the code from Sightgeist/);
  assert.match(html, /If someone sent you this link/);
  assert.equal(back.headers.get("x-frame-options"), "DENY");
  assert.deepEqual(await poll(e, start.code), { waiting: true });
  assert.equal(e.DB.t.sessions.size, 0);
});

test("the right code finishes the sign-in, in any case and with or without the dash", async (t) => {
  const e = env();
  fakeGoogle(t);
  const { start, ticket } = await startAndReturn(e);
  const res = await confirm(e, ticket, start.pair.replace("-", "").toLowerCase());
  assert.match(await res.text(), /You're signed in/);
  const r = await poll(e, start.code);
  assert.ok(r.token);
  // the token works, and it's the Google account that signed in
  const me = await (await call(e, "/api/me", { headers: { authorization: `Bearer ${r.token}` } })).json();
  assert.equal(me.email, "victim@example.com");
  // handed out once
  assert.equal((await poll(e, start.code)).error, "expired");
});

test("a phishing link: the victim signs in but doesn't know the attacker's code", async (t) => {
  const e = env();
  fakeGoogle(t);
  const { start, ticket } = await startAndReturn(e);  // the attacker made the login, the victim opened it
  for (let i = 1; i < 5; i++) {
    const html = await (await confirm(e, ticket, "AAA-AAA")).text();
    assert.match(html, new RegExp(`${5 - i} tr`));
    assert.deepEqual(await poll(e, start.code), { waiting: true });
  }
  assert.match(await (await confirm(e, ticket, "BBB-BBB")).text(), /Too many wrong codes/);
  // the login is gone: even the right code doesn't work now
  assert.match(await (await confirm(e, ticket, start.pair)).text(), /expired/);
  assert.equal((await poll(e, start.code)).error, "expired");
  assert.equal(e.DB.t.sessions.size, 0);
});

test("a forged or changed ticket is refused", async (t) => {
  const e = env();
  fakeGoogle(t);
  const { start, ticket } = await startAndReturn(e);
  const [body, sig] = ticket.split(".");
  const data = JSON.parse(atob(body));
  const forged = `${btoa(JSON.stringify({ ...data, uid: "someone-else" }))}.${sig}`;
  assert.match(await (await confirm(e, forged, start.pair)).text(), /expired/);
  assert.match(await (await confirm(e, "garbage", start.pair)).text(), /expired/);
  assert.match(await (await confirm(e, "", start.pair)).text(), /expired/);
  assert.equal(e.DB.t.sessions.size, 0);
});

test("a ticket can't be used twice once the sign-in is done", async (t) => {
  const e = env();
  fakeGoogle(t);
  const { start, ticket } = await startAndReturn(e);
  await confirm(e, ticket, start.pair);
  assert.match(await (await confirm(e, ticket, start.pair)).text(), /expired/);
  assert.equal(e.DB.t.sessions.size, 1);
});

test("the plain web sign-in still works without a code", async (t) => {
  const e = env();
  fakeGoogle(t);
  const toGoogle = await call(e, "/auth/google");
  const state = new URL(toGoogle.headers.get("location")).searchParams.get("state");
  const back = await call(e, `/auth/google/callback?code=g&state=${encodeURIComponent(state)}`);
  assert.match(back.headers.get("location"), /\/app#token=/);
});
