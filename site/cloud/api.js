// Routes for Sightgeist accounts: /auth/* (sign-in) and /api/* (everything a signed-in device does).

import { json, seal, CORS } from "./util.js";
import * as auth from "./auth.js";
import { turn, addMessage, tick, runTool, thumbs, hear, speak, sarvamKey } from "./brain.js";
import { open } from "./util.js";
import { addJob, getJob } from "./jobs.js";

export { tick };

async function body(request) {
  return request.json().catch(() => ({}));
}

export async function handle(request, env, url) {
  const p = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (p === "/auth/google") return auth.start(request, env, url);
  if (p === "/auth/google/callback") return auth.callback(request, env, url);
  if (p === "/auth/login" && request.method === "POST") return auth.loginStart(request, env, url);
  if (p === "/auth/login/poll") return auth.loginPoll(request, env, url);
  if (p === "/auth/login/confirm" && request.method === "POST") return auth.loginConfirm(request, env, url);

  const user = await auth.userFrom(request, env);
  if (!user) return json({ error: "signed out" }, 401);
  const m = request.method;

  if (p === "/api/me" && m === "GET") {
    return json({ email: user.email, name: user.name, key: !!user.sarvam_key, builtin: !!env.SARVAM_KEY,
                  calendar: !!user.gcal, tz: user.tz, prefs: JSON.parse(user.prefs || "{}") });
  }
  if (p === "/api/me" && m === "POST") {
    const b = await body(request);
    if (typeof b.tz === "string" && b.tz.length < 60) {
      try { new Intl.DateTimeFormat("en", { timeZone: b.tz }); await env.DB.prepare("UPDATE users SET tz = ? WHERE id = ?").bind(b.tz, user.id).run(); } catch {}
    }
    if (b.prefs && typeof b.prefs === "object") {
      const merged = { ...JSON.parse(user.prefs || "{}"), ...b.prefs };
      await env.DB.prepare("UPDATE users SET prefs = ? WHERE id = ?").bind(JSON.stringify(merged), user.id).run();
    }
    return json({ ok: true });
  }
  if (p === "/api/key" && m === "POST") {
    const key = String((await body(request)).key || "").trim();
    if (!/^[A-Za-z0-9_\-]{16,200}$/.test(key)) return json({ error: "That doesn't look like a Sarvam key." }, 400);
    // Check it works before saving, with the cheapest call there is.
    const r = await fetch("https://api.sarvam.ai/text-lid", { method: "POST", body: JSON.stringify({ input: "hello" }),
      headers: { "content-type": "application/json", "api-subscription-key": key } });
    if (r.status === 401 || r.status === 403) return json({ error: "Sarvam didn't accept that key." }, 400);
    await env.DB.prepare("UPDATE users SET sarvam_key = ? WHERE id = ?").bind(await seal(env, key), user.id).run();
    return json({ ok: true });
  }
  if (p === "/api/key" && m === "DELETE") {
    await env.DB.prepare("UPDATE users SET sarvam_key = NULL WHERE id = ?").bind(user.id).run();
    return json({ ok: true });
  }
  if (p === "/api/calendar" && m === "DELETE") {
    await env.DB.prepare("UPDATE users SET gcal = NULL WHERE id = ?").bind(user.id).run();
    return json({ ok: true });
  }
  if (p === "/api/messages" && m === "GET") {
    const after = Number(url.searchParams.get("after") || 0);
    const rows = (await env.DB.prepare(
      after ? "SELECT * FROM messages WHERE user_id = ? AND id > ? ORDER BY id LIMIT 200"
            : "SELECT * FROM (SELECT * FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 100) ORDER BY id")
      .bind(...(after ? [user.id, after] : [user.id])).all()).results;
    return json({ messages: rows.map((r) => ({ ...r, meta: JSON.parse(r.meta || "{}") })) });
  }
  // The desktop app answers with its own (richer) brain and stores both sides here, so every
  // device shows the same conversation.
  if (p === "/api/messages" && m === "POST") {
    const b = await body(request);
    const role = b.role === "user" ? "user" : "assistant";
    const kind = b.kind === "nudge" ? "nudge" : "chat";
    const text = String(b.text || "").slice(0, 20000);
    if (!text) return json({ error: "empty" }, 400);
    const meta = { ...(b.meta || {}), device: user.device };
    delete meta.pics;
    const pics = role === "user" ? thumbs(b.meta?.pics) : [];
    if (pics.length) meta.pics = pics;
    return json({ message: await addMessage(env, user.id, role, text, kind, meta) });
  }
  if (p === "/api/chat" && m === "POST") {
    const b = await body(request);
    const text = String(b.text || "").trim().slice(0, 8000);
    const images = (Array.isArray(b.images) ? b.images : []).filter((u) => typeof u === "string" && u.startsWith("data:image/")).slice(0, 4);
    if (!text && !images.length) return json({ error: "empty" }, 400);
    try {
      return json({ messages: await turn(env, user, text || "What is this?", user.device, images, b.pics) });
    } catch (e) {
      const broke = /Sarvam 402|balance|exhaust/i.test(e.message);
      return json({ error: broke ? "Your Sarvam key has run out of credit. Paste a key with credit in Settings, then ask again."
        : "Sightgeist couldn't answer just now. Try again in a moment.", detail: e.message }, 502);
    }
  }
  if (p === "/api/stt" && m === "POST") {
    const b = await body(request);
    const key = await sarvamKey(env, user);
    if (!key) return json({ error: "no key" }, 400);
    if (typeof b.audio !== "string" || b.audio.length > 4_000_000) return json({ error: "bad audio" }, 400);
    try { return json(await hear(key, b.audio, String(b.type || "audio/webm"))); }
    catch (e) { return json({ error: String(e.message || e) }, 502); }
  }
  if (p === "/api/tts" && m === "POST") {
    const b = await body(request);
    const key = await sarvamKey(env, user);
    if (!key) return json({ error: "no key" }, 400);
    if (!String(b.text || "").trim()) return json({ error: "empty" }, 400);
    try { return json({ audio: await speak(key, String(b.text), String(b.language || "en-IN"), String(b.speaker || "")) }); }
    catch (e) { return json({ error: String(e.message || e) }, 502); }
  }
  if (p === "/api/jobs" && m === "POST") {
    const b = await body(request);
    const task = String(b.task || "").trim();
    if (!task) return json({ error: "empty" }, 400);
    return json(await addJob(env, user, task, String(b.title || task.slice(0, 60))));
  }
  if (p.startsWith("/api/jobs/") && m === "GET") {
    const job = await getJob(env, user, Number(p.split("/").pop()));
    return job ? json(job) : json({ error: "not found" }, 404);
  }
  if (p === "/api/facts" && m === "GET") {
    return json({ facts: (await env.DB.prepare("SELECT id, text FROM facts WHERE user_id = ? ORDER BY id DESC").bind(user.id).all()).results });
  }
  if (p === "/api/facts" && m === "POST") {
    const texts = [].concat((await body(request)).facts || []).map((t) => String(t).trim().slice(0, 500)).filter(Boolean).slice(0, 100);
    const have = new Set((await env.DB.prepare("SELECT text FROM facts WHERE user_id = ?").bind(user.id).all()).results.map((r) => r.text));
    for (const t of texts) if (!have.has(t)) await env.DB.prepare("INSERT INTO facts (user_id, text, ts) VALUES (?, ?, ?)").bind(user.id, t, Date.now()).run();
    return json({ ok: true });
  }
  if (p.startsWith("/api/facts/") && m === "DELETE") {
    await env.DB.prepare("DELETE FROM facts WHERE id = ? AND user_id = ?").bind(Number(p.split("/").pop()), user.id).run();
    return json({ ok: true });
  }
  if (p === "/api/reminders" && m === "GET") {
    return json({ reminders: (await env.DB.prepare("SELECT id, text, due FROM reminders WHERE user_id = ? AND done = 0 ORDER BY due").bind(user.id).all()).results });
  }
  if (p === "/api/reminders" && m === "POST") {
    const b = await body(request);
    return json({ result: await runTool(env, user, "set_reminder", { text: b.text, at: b.at, minutes_from_now: b.in_minutes }) });
  }
  if (p.startsWith("/api/reminders/") && m === "DELETE") {
    const r = await env.DB.prepare("UPDATE reminders SET done = 1 WHERE id = ? AND user_id = ?").bind(Number(p.split("/").pop()), user.id).run();
    return json({ ok: r.meta.changes > 0 });
  }
  if (p === "/api/watches" && (m === "GET" || m === "POST")) {
    const b = m === "POST" ? await body(request) : {};
    return json({ result: await runTool(env, user, m === "POST" ? "add_watch" : "list_watches", b) });
  }
  if (p.startsWith("/api/watches/") && m === "DELETE") {
    return json({ result: await runTool(env, user, "stop_watch", { id: Number(p.split("/").pop()) }) });
  }
  // A signed-in computer uses the key saved on the account, so it's pasted only once.
  if (p === "/api/key" && m === "GET") return json({ key: await open(env, user.sarvam_key) });
  if (p === "/api/push" && m === "POST") {
    const token = String((await body(request)).token || "");
    if (token.length < 20 || token.length > 4096) return json({ error: "bad token" }, 400);
    await env.DB.prepare("INSERT OR REPLACE INTO push (token, user_id, ts) VALUES (?, ?, ?)").bind(token, user.id, Date.now()).run();
    return json({ ok: true });
  }
  if (p === "/api/logout" && m === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(user.session).run();
    return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}
