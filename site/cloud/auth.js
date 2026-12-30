// Sign in to Sightgeist with Google.
//
// Web: /auth/google -> Google -> /auth/google/callback -> /app#token=... (the token stays in the
// URL fragment, which browsers never send to a server).
// Apps (Mac, Windows, Android): Google refuses sign-in inside embedded web views, so the app asks
// for a login code, opens /auth/google?login=<code> in the real browser, and polls
// /auth/login/poll until the browser finishes. Then it gets its own token.
//
// The app also gets a short code (e.g. K7M-2QX) to show, and the browser asks for it before the
// sign-in goes through. Without it, anyone could request a sign-in link, send it to someone, and
// collect that person's session when they signed in: the code proves the person signing in is
// the one sitting at the app.
//
// Plain sign-in asks only for name and email. Google Calendar (read-only) is a separate, optional
// step (/auth/google?calendar=1) so the first sign-in shows no scary permission screen.

import { randomId, sha256, seal, json } from "./util.js";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const CAL_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const LOGIN_TTL = 10 * 60 * 1000;

function redirectUri(url) {
  // A page opened over plain http still has to send Google the https address it knows.
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return `${local ? url.origin : `https://${url.host}`}/auth/google/callback`;
}

export async function newSession(env, userId, device) {
  const token = randomId(32);
  const now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token, user_id, device, created, seen) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(token), userId, device || "web", now, now).run();
  return token;
}

// Bearer token -> user row (or null).
export async function userFrom(request, env) {
  const h = request.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!token) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT u.*, s.device AS device FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?")
    .bind(hash).first();
  if (row) {
    await env.DB.prepare("UPDATE sessions SET seen = ? WHERE token = ?").bind(Date.now(), hash).run();
    row.session = hash;
  }
  return row;
}

// State carried through Google: what to do once we're back. Signed so it can't be forged.
async function packState(env, data) {
  const body = btoa(JSON.stringify({ ...data, t: Date.now() }));
  return `${body}.${(await sha256(body + env.ENC_KEY)).slice(0, 32)}`;
}

async function unpackState(env, state) {
  const [body, sig] = (state || "").split(".");
  if (!body || sig !== (await sha256(body + env.ENC_KEY)).slice(0, 32)) return null;
  const data = JSON.parse(atob(body));
  return Date.now() - data.t < LOGIN_TTL ? data : null;
}

export async function start(request, env, url) {
  if (!env.GOOGLE_WEB_ID) return new Response("Sign-in isn't set up on the server yet.", { status: 503 });
  const login = url.searchParams.get("login") || "";
  const calendar = url.searchParams.get("calendar") === "1";
  // Connecting the calendar happens for an account that's already signed in: the page passes
  // its token so we know whose calendar it is.
  const link = url.searchParams.get("link") || "";
  const app = url.searchParams.get("app") === "1";  // from the phone app: it finishes in the phone's browser
  const state = await packState(env, { login, calendar, link, app });
  const q = new URLSearchParams({
    client_id: env.GOOGLE_WEB_ID, redirect_uri: redirectUri(url), response_type: "code",
    scope: ["openid", "email", "profile", ...(calendar ? [CAL_SCOPE] : [])].join(" "),
    state, prompt: calendar ? "consent" : "select_account",
    ...(calendar ? { access_type: "offline", include_granted_scopes: "true" } : {}),
  });
  return Response.redirect(`${GOOGLE_AUTH}?${q}`, 302);
}

function page(title, text) {
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><body style="font:17px system-ui;background:#0f1014;color:#eee;display:grid;place-items:center;height:90vh;text-align:center">
<div><div style="font-size:42px">👻</div><h2>${title}</h2><p style="color:#aaa">${text}</p></div>`,
    { headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function callback(request, env, url) {
  const st = await unpackState(env, url.searchParams.get("state"));
  if (!st) return page("That sign-in link expired", "Go back to Sightgeist and try again.");
  const code = url.searchParams.get("code");
  if (!code) return page("Sign-in cancelled", "You can close this tab.");
  const r = await fetch(GOOGLE_TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_WEB_ID, client_secret: env.GOOGLE_WEB_SECRET,
      redirect_uri: redirectUri(url), grant_type: "authorization_code" }) });
  const tok = await r.json();
  if (!tok.id_token) return page("Google didn't sign you in", "Please try again.");
  // The id_token came straight from Google over TLS in exchange for our secret, so its claims
  // can be read without verifying the signature again.
  const claims = JSON.parse(atob(tok.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  if (!claims.sub || !claims.email_verified) return page("Google didn't sign you in", "Your email isn't verified with Google.");

  let user = await env.DB.prepare("SELECT * FROM users WHERE google_sub = ?").bind(claims.sub).first();
  if (!user) {
    user = { id: randomId(12) };
    await env.DB.prepare("INSERT INTO users (id, google_sub, email, name, created) VALUES (?, ?, ?, ?, ?)")
      .bind(user.id, claims.sub, claims.email, claims.name || "", Date.now()).run();
  } else {
    await env.DB.prepare("UPDATE users SET email = ?, name = ? WHERE id = ?").bind(claims.email, claims.name || "", user.id).run();
  }
  const gotCal = st.calendar && tok.refresh_token && (tok.scope || "").includes(CAL_SCOPE);
  if (gotCal) {
    await env.DB.prepare("UPDATE users SET gcal = ? WHERE id = ?").bind(await seal(env, tok.refresh_token), user.id).run();
  }
  // From the phone app this tab is the phone's browser, not the app: say where to go next.
  if (st.calendar && st.app) return gotCal ? page("Calendar connected", "Go back to Sightgeist. You can close this tab.")
    : page("Calendar not connected", "Google didn't share your calendar. Go back to Sightgeist and try again, and tick the calendar box.");
  if (st.calendar) return Response.redirect(`${url.origin}/app#calendar=${gotCal ? 1 : 0}`, 302);

  if (st.login) {
    const row = await env.DB.prepare("SELECT * FROM logins WHERE code = ?").bind(st.login).first();
    if (!row || Date.now() - row.created > LOGIN_TTL) return page("That sign-in link expired", "Go back to Sightgeist and try again.");
    return askPair(await packState(env, { login: st.login, uid: user.id }), row.device);
  }
  const token = await newSession(env, user.id, "web");
  return Response.redirect(`${url.origin}/app#token=${token}`, 302);
}

const PAIR_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";  // no 0/O, 1/I: easy to read off a screen
const MAX_TRIES = 5;
const DEVICES = { mac: "Mac", windows: "PC", android: "phone", web: "browser", app: "device" };

function newPair() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  const s = [...b].map((x) => PAIR_ABC[x % PAIR_ABC.length]).join("");
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}
const norm = (t) => String(t || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function askPair(ticket, device, error = "") {
  const where = DEVICES[device] || "device";
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Finish signing in</title><body style="font:17px system-ui;background:#0f1014;color:#eee;display:grid;place-items:center;min-height:90vh;text-align:center;margin:0;padding:20px">
<form method="post" action="/auth/login/confirm" style="max-width:420px">
<div style="font-size:42px">👻</div><h2>Type the code from Sightgeist</h2>
<p style="color:#aaa">Sightgeist on your ${where} shows a code. Type it here to finish signing in.</p>
<input type="hidden" name="ticket" value="${ticket}">
<input name="pair" required autofocus autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="ABC-123"
  style="font:600 26px ui-monospace,monospace;letter-spacing:3px;text-align:center;width:220px;padding:10px;border-radius:12px;border:2px solid #444;background:#1a1b22;color:#fff">
${error ? `<p style="color:#ff8a7a">${error}</p>` : ""}
<p><button style="font:600 17px system-ui;padding:12px 28px;border-radius:12px;border:0;background:#f5a623;color:#111;cursor:pointer">Sign in</button></p>
<p style="color:#ff8a7a;font-size:15px">If someone sent you this link or told you a code, stop here. Only finish if you just pressed Sign in in Sightgeist yourself.</p>
</form>`, { headers: { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY",
    "content-security-policy": "frame-ancestors 'none'", "cache-control": "no-store" } });
}

// App sign-in, step 2 (in the browser, after Google): the code the app shows.
export async function loginConfirm(request, env, url) {
  const form = await request.formData().catch(() => null);
  const ticket = String(form?.get("ticket") || "");
  const st = await unpackState(env, ticket).catch(() => null);
  if (!st?.login || !st.uid) return page("That sign-in link expired", "Go back to Sightgeist and try again.");
  const row = await env.DB.prepare("SELECT * FROM logins WHERE code = ?").bind(st.login).first();
  if (!row || Date.now() - row.created > LOGIN_TTL || !row.pair || row.token)
    return page("That sign-in link expired", "Go back to Sightgeist and try again.");
  if (norm(form.get("pair")) !== norm(row.pair)) {
    const tries = (row.tries || 0) + 1;
    if (tries >= MAX_TRIES) {
      await env.DB.prepare("DELETE FROM logins WHERE code = ?").bind(st.login).run();
      return page("Too many wrong codes", "This sign-in was stopped. Go back to Sightgeist and press Sign in again.");
    }
    await env.DB.prepare("UPDATE logins SET tries = ? WHERE code = ?").bind(tries, st.login).run();
    return askPair(ticket, row.device, `That's not the code. ${MAX_TRIES - tries} ${MAX_TRIES - tries === 1 ? "try" : "tries"} left.`);
  }
  const token = await newSession(env, st.uid, row.device);
  await env.DB.prepare("UPDATE logins SET token = ? WHERE code = ?").bind(token, st.login).run();
  return page("You're signed in", "Go back to Sightgeist. You can close this tab.");
}

// App sign-in, step 1: get a code and the link to open in the browser.
export async function loginStart(request, env, url) {
  const body = await request.json().catch(() => ({}));
  const device = ["mac", "windows", "android", "web"].includes(body.device) ? body.device : "app";
  const code = randomId(18), pair = newPair();
  await env.DB.prepare("DELETE FROM logins WHERE created < ?").bind(Date.now() - LOGIN_TTL).run();
  await env.DB.prepare("INSERT INTO logins (code, device, created, pair, tries) VALUES (?, ?, ?, ?, 0)").bind(code, device, Date.now(), pair).run();
  return json({ code, pair, url: `${url.origin}/auth/google?login=${code}` });
}

// App sign-in, step 2: poll until the browser is done. The token is handed out once.
export async function loginPoll(request, env, url) {
  const code = url.searchParams.get("code") || "";
  const row = await env.DB.prepare("SELECT * FROM logins WHERE code = ?").bind(code).first();
  if (!row || Date.now() - row.created > LOGIN_TTL) return json({ error: "expired" }, 410);
  if (!row.token) return json({ waiting: true });
  await env.DB.prepare("DELETE FROM logins WHERE code = ?").bind(code).run();
  return json({ token: row.token });
}

// Fresh Google access token for the user's calendar, from the stored refresh token.
export async function calendarToken(env, refresh) {
  const r = await fetch(GOOGLE_TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_WEB_ID, client_secret: env.GOOGLE_WEB_SECRET,
      refresh_token: refresh, grant_type: "refresh_token" }) });
  const t = await r.json();
  return t.access_token || null;
}
