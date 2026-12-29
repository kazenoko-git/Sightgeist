// Persistent mode in the cloud: the same conversation, memory and reminders on every device,
// and check-ins that arrive even when the user's computer is off.

import { open, zoned, fromLocal, isoLocal } from "./util.js";
import { calendarToken } from "./auth.js";
import { notify } from "./push.js";
import { WATCH_TOOLS, addWatch, listWatches, stopWatch, startRuns, collect } from "./watches.js";

const SARVAM = "https://api.sarvam.ai/v2/chat/completions";
const MODEL = "sarvam-105b";
const VISION = "glm5.3-flash";
const HISTORY = 30;

export async function sarvamKey(env, user) {
  return (await open(env, user.sarvam_key)) || env.SARVAM_KEY || null;
}

// Backup brains on Google AI Studio (env.AI_STUDIO_KEY), tried in order when Sarvam fails
// (out of credit, down, too slow), each with its own time limit. Gemma is the last resort.
const AI_STUDIO = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const BACKUPS = [
  { model: "gemini-3.5-flash", extra: { reasoning_effort: "low" }, ms: 30000 },
  { model: "gemma-4-31b-it", extra: {}, ms: 30000 },
];

async function complete(url, headers, body, ms, name) {
  const r = await fetch(url, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
    headers: { "content-type": "application/json", ...headers } });
  if (!r.ok) throw new Error(`${name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const m = (await r.json()).choices?.[0]?.message;
  if (!m || (!m.content && !m.tool_calls?.length)) throw new Error(`${name}: empty reply`);
  return m;
}

/** One model call. `state` is shared across a turn: once a backup answered, the rest of the
 * turn stays on it (its tool calls carry signatures only it understands). */
async function chat(env, key, messages, tools, maxTokens = 1200, state = {}) {
  const extra = tools ? { tools, tool_choice: "auto" } : {};
  let error;
  if (key && state.backup === undefined) {
    try {
      return await complete(SARVAM, { "api-subscription-key": key },
        { model: MODEL, messages, max_tokens: maxTokens, reasoning_effort: "none", ...extra }, 45000, "Sarvam");
    } catch (e) { error = e; }
  }
  if (!env.AI_STUDIO_KEY) throw error || new Error("no Sarvam key");
  for (let i = state.backup ?? 0; i < BACKUPS.length; i++) {
    const b = BACKUPS[i];
    try {
      const m = await complete(AI_STUDIO, { authorization: `Bearer ${env.AI_STUDIO_KEY}` },
        { model: b.model, messages, max_tokens: Math.max(maxTokens, 2000), ...b.extra, ...extra }, b.ms, b.model);
      if (state.backup === undefined) console.log(`backup: ${b.model} answered (${error?.message || "no Sarvam key"})`);
      state.backup = i;
      return m;
    } catch (e) { error = e; if (state.backup !== undefined) break; }
  }
  throw error;
}

function prefs(user) {
  try { return { proactive: true, quiet: ["23:00", "07:00"], ...JSON.parse(user.prefs || "{}") }; } catch { return { proactive: true, quiet: ["23:00", "07:00"] }; }
}

/** Small picture thumbnails kept with a message, so every device can show them above it. */
export function thumbs(list) {
  return (Array.isArray(list) ? list : [])
    .filter((u) => typeof u === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length <= 80000)
    .slice(0, 4);
}

export async function addMessage(env, userId, role, text, kind = "chat", meta = {}) {
  const ts = Date.now();
  const r = await env.DB.prepare("INSERT INTO messages (user_id, role, text, kind, meta, ts) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(userId, role, text, kind, JSON.stringify(meta), ts).run();
  return { id: r.meta.last_row_id, role, text, kind, meta, ts };
}

async function facts(env, userId) {
  const r = await env.DB.prepare("SELECT id, text FROM facts WHERE user_id = ? ORDER BY id DESC LIMIT 80").bind(userId).all();
  return r.results;
}

// ---- Google Calendar (read-only) ----

async function calendar(env, user, startMs, endMs) {
  const refresh = await open(env, user.gcal);
  if (!refresh) return null;
  const token = await calendarToken(env, refresh);
  if (!token) return null;
  const q = new URLSearchParams({ timeMin: new Date(startMs).toISOString(), timeMax: new Date(endMs).toISOString(),
    singleEvents: "true", orderBy: "startTime", maxResults: "15" });
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`,
    { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  return (await r.json()).items || [];
}

function describe(events, tz) {
  if (!events.length) return "Nothing on the calendar.";
  return events.map((e) => {
    const s = e.start?.dateTime ? zoned(Date.parse(e.start.dateTime), tz).clock : `${e.start?.date} (all day)`;
    return `- ${s}: ${e.summary || "(no title)"}${e.location ? ` @ ${e.location}` : ""}`;
  }).join("\n");
}

// ---- tools the cloud brain can use ----

const TOOLS = [
  { type: "function", function: { name: "remember", description: "Save a lasting fact about the user (preferences, people, plans) to memory.",
    parameters: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } } },
  { type: "function", function: { name: "forget", description: "Delete remembered facts that contain these words.",
    parameters: { type: "object", properties: { words: { type: "string" } }, required: ["words"] } } },
  { type: "function", function: { name: "set_reminder", description: "Remind the user later. Give minutes_from_now for relative times (\"in 20 minutes\"), or at as local time YYYY-MM-DDTHH:MM.",
    parameters: { type: "object", properties: { text: { type: "string" }, minutes_from_now: { type: "number" }, at: { type: "string" } }, required: ["text"] } } },
  { type: "function", function: { name: "list_reminders", description: "List the user's upcoming reminders.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "cancel_reminder", description: "Cancel a reminder by its id.",
    parameters: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } } },
  { type: "function", function: { name: "calendar_events", description: "Read the user's Google Calendar between two local times (YYYY-MM-DDTHH:MM).",
    parameters: { type: "object", properties: { start: { type: "string" }, end: { type: "string" } }, required: ["start", "end"] } } },
  ...WATCH_TOOLS,
];

export async function runTool(env, user, name, a) {
  const tz = user.tz || "Asia/Kolkata";
  if (name === "remember") {
    const text = String(a.fact || "").trim().slice(0, 500);
    if (text) await env.DB.prepare("INSERT INTO facts (user_id, text, ts) VALUES (?, ?, ?)").bind(user.id, text, Date.now()).run();
    return "Saved.";
  }
  if (name === "forget") {
    const words = String(a.words || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    if (!words.length) return "Nothing matched.";
    const gone = (await facts(env, user.id)).filter((f) => words.every((w) => f.text.toLowerCase().includes(w)));
    for (const f of gone) await env.DB.prepare("DELETE FROM facts WHERE id = ? AND user_id = ?").bind(f.id, user.id).run();
    return gone.length ? `Forgot: ${gone.map((f) => f.text).join("; ")}` : "Nothing matched.";
  }
  if (name === "set_reminder") {
    const due = a.minutes_from_now != null ? Date.now() + Number(a.minutes_from_now) * 60000 : fromLocal(a.at, tz);
    if (!due || Number.isNaN(due)) return "I couldn't tell when. Ask the user for a time.";
    const r = await env.DB.prepare("INSERT INTO reminders (user_id, text, due) VALUES (?, ?, ?)").bind(user.id, String(a.text).slice(0, 300), due).run();
    return `Reminder ${r.meta.last_row_id} set for ${zoned(due, tz).clock}.`;
  }
  if (name === "list_reminders") {
    const r = await env.DB.prepare("SELECT id, text, due FROM reminders WHERE user_id = ? AND done = 0 ORDER BY due").bind(user.id).all();
    return r.results.length ? r.results.map((x) => `${x.id}: ${x.text} (${zoned(x.due, tz).clock})`).join("\n") : "No reminders.";
  }
  if (name === "cancel_reminder") {
    const r = await env.DB.prepare("UPDATE reminders SET done = 1 WHERE id = ? AND user_id = ?").bind(a.id, user.id).run();
    return r.meta.changes ? "Cancelled." : "No such reminder.";
  }
  if (name === "calendar_events") {
    const ev = await calendar(env, user, fromLocal(a.start, tz) || Date.now(), fromLocal(a.end, tz) || Date.now() + 86400000);
    return ev ? describe(ev, tz) : "Google Calendar isn't connected. They can connect it in Sightgeist's settings on the web or phone.";
  }
  if (name === "add_watch" || name === "list_watches" || name === "stop_watch") {
    const key = await sarvamKey(env, user);
    if (!key) return "Add a Sarvam API key in Settings first.";
    try {
      if (name === "add_watch") return await addWatch(env, user, key, a.task || "", a.title || "Watch");
      if (name === "stop_watch") return await stopWatch(env, user, a.id);
      const ws = await listWatches(env, user);
      return ws.length ? ws.map((w) => `${w.id}: ${w.title} (${w.task.slice(0, 80)})`).join("\n") : "No watches.";
    } catch (e) { return `The watch service failed: ${e.message}`; }
  }
  return "Unknown tool.";
}

function system(user, known) {
  const tz = user.tz || "Asia/Kolkata";
  return `You are Sightgeist, the user's friendly assistant, chatting in the Sightgeist app on their phone or the web.
Keep replies short and warm. Reply in the language of the user's latest message: English gets English; only if they write Hindi in Latin letters (Hinglish) reply in Hinglish. Markdown is fine.
Right now it is ${zoned(Date.now(), tz).clock} (${tz}, ${isoLocal(Date.now(), tz)}).
Your own knowledge stops well before today: products, chips, models and events you don't know may be real and new. Never call something fake or a scam just because you haven't heard of it; say you don't know it yet. Never repeat an earlier "fake" claim of yours: drop it.
Never say you did something (set, added, changed, saved) unless a tool call in this turn did it. Watches can't be edited: to widen one, call add_watch with the new, combined task and then stop_watch on the old id (list_watches gives ids).
You can remember facts, set and cancel reminders${user.gcal ? " and read their Google Calendar" : ""}. On this device you cannot see or control the computer; if they want that, tell them to use Computer mode on their Mac or PC.
When the user tells you something lasting about themselves, call remember.
${known.length ? "What you know about the user:\n- " + known.map((f) => f.text).join("\n- ") : ""}`;
}

// One user turn: store it, think (with tools), store and return the reply.
// Pictures go to Sarvam's vision model first; the chat model gets what it read.
async function readPictures(env, key, images, request) {
  const content = [{ type: "text", text: `The user attached ${images.length > 1 ? "these pictures" : "this picture"} to the message: "${request}"\n` +
    "Describe what's relevant to it precisely: all readable text, numbers, names, errors, and what the picture is. " +
    "Name an app only from what the picture shows (its title bar, logo or name), never from a word in its text. A screen with a white ghost logo or the word \"Sightgeist\" is Sightgeist itself (this assistant), even when it mentions other products such as Sarvam Cowork. " +
    "If the message asks a question about it, answer it. Under 250 words." },
    ...images.map((url) => ({ type: "image_url", image_url: { url } }))];
  const messages = [{ role: "user", content }];
  const tries = [];
  if (key) tries.push(() => complete(SARVAM, { "api-subscription-key": key }, { model: VISION, messages, max_tokens: 3000 }, 45000, "Sarvam vision"));
  if (env.AI_STUDIO_KEY) tries.push(() => complete(AI_STUDIO, { authorization: `Bearer ${env.AI_STUDIO_KEY}` },
    { model: BACKUPS[0].model, messages, max_tokens: 3000, ...BACKUPS[0].extra }, BACKUPS[0].ms, BACKUPS[0].model));
  for (const t of tries) {
    try {
      const m = await t();
      const seen = (m.content || m.reasoning_content || "").trim();
      if (seen) return seen;
    } catch (e) { console.log(`vision: ${e.message}`); }
  }
  return "(the vision model couldn't read it)";
}

export async function turn(env, user, text, device, images = [], pics = []) {
  const key = await sarvamKey(env, user);
  // What the vision model saw stays in the stored text (every device's model needs it as
  // context); the chats hide it and show the thumbnails instead.
  if ((key || env.AI_STUDIO_KEY) && images.length) {
    text = `${text}\n\n[The user attached ${images.length} picture(s). Sarvam's vision model read them: ${await readPictures(env, key, images, text)}]`;
  }
  const meta = { device, ...(thumbs(pics).length ? { pics: thumbs(pics) } : {}) };
  const mine = await addMessage(env, user.id, "user", text, "chat", meta);
  if (!key && !env.AI_STUDIO_KEY) {
    const r = await addMessage(env, user.id, "assistant", "Add your Sarvam API key in Settings first, then ask again.");
    return [mine, r];
  }
  const hist = (await env.DB.prepare("SELECT role, text, kind, meta FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT ?")
    .bind(user.id, HISTORY).all()).results.reverse();
  const messages = [{ role: "system", content: system(user, await facts(env, user.id)) },
    ...hist.map((m) => ({ role: m.role, content: m.kind === "nudge" ? `(You messaged them first) ${m.text}` : m.text }))];
  let reply = "";
  const state = {};
  for (let i = 0; i < 5; i++) {
    const msg = await chat(env, key, messages, TOOLS, 1200, state);
    if (!msg.tool_calls?.length) { reply = (msg.content || "").trim(); break; }
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls });
    for (const c of msg.tool_calls) {
      let args = {};
      try { args = JSON.parse(c.function.arguments || "{}"); } catch {}
      messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(env, user, c.function.name, args) });
    }
  }
  const r = await addMessage(env, user.id, "assistant", reply || "Done.");
  return [mine, r];
}

// ---- voice: Saaras hears, Bulbul speaks (the web chat's mic and calls) ----

const TTS_LANGUAGES = new Set(["bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"]);
export const VOICES = new Set(["shubh_enhi_ads", "sunny_enhi_customer", "ishita_enhi_companion",
  "shalini_enhi_companion", "simran_enhi_companion", "sanchita_enhi_companion"]);

export async function hear(key, b64, type = "audio/webm") {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), type.includes("mp4") ? "speech.m4a" : type.includes("ogg") ? "speech.ogg" : "speech.webm");
  form.append("model", "saaras:v4");
  form.append("mode", "transcribe");
  form.append("language_code", "unknown");
  const r = await fetch("https://api.sarvam.ai/speech-to-text", { method: "POST", body: form, headers: { "api-subscription-key": key } });
  if (!r.ok) throw new Error(`stt ${r.status}`);
  const d = await r.json();
  return { text: (d.transcript || "").trim(), language: d.language_code || "en-IN" };
}

export async function speak(key, text, language, speaker) {
  const clean = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`#>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 1500);
  const r = await fetch("https://api.sarvam.ai/text-to-speech", { method: "POST",
    headers: { "content-type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({ text: clean, language_code: TTS_LANGUAGES.has(language) ? language : "en-IN",
      model: "bulbul:v4-flash", speaker: VOICES.has(speaker) ? speaker : "shubh_enhi_ads", speech_sample_rate: 24000 }) });
  if (!r.ok) throw new Error(`tts ${r.status}`);
  return (await r.json()).audios[0];
}

// ---- proactive: runs from the cron trigger every minute ----

const SLOTS = [["morning", 8, 30, 11], ["afternoon", 13, 30, 16], ["evening", 18, 30, 20], ["night", 21, 30, 23]];
const ASK = {
  morning: "Give the day's brief: what's on today (with times). End with one question about their plan for today.",
  afternoon: "A light midday check: what's still ahead today. End with one question, e.g. how the morning went or what they need help with next.",
  evening: "An evening check: what's left today and anything early tomorrow. End with one question about how the day went or what to wrap up.",
  night: "A short night check: tomorrow's first commitments and anything to prepare. End with one gentle question, e.g. whether they want a reminder or a plan for tomorrow.",
};

// When the calendar has nothing (or none is connected): the same check-ins with no schedule in
// them, so the model isn't asked for "tomorrow's first commitments" that don't exist.
const ASK_FREE = {
  morning: "A short good morning. Their calendar has nothing on today: don't mention plans, meetings or a schedule. End with one question about what they want to get done today.",
  afternoon: "A light midday check. Their calendar has nothing: don't mention plans or a schedule. End with one question, e.g. how the morning went or what they need help with next.",
  evening: "An evening check. Their calendar has nothing: don't mention plans or a schedule. End with one question about how the day went or what to wrap up.",
  night: "A short good night. Their calendar has nothing tomorrow morning: don't mention commitments, plans or a schedule. End with one gentle question, e.g. whether they want a reminder for anything.",
};

function quiet(p, hm) {
  const [s, e] = p.quiet || ["23:00", "07:00"];
  return s > e ? s <= hm || hm < e : s <= hm && hm < e;
}

async function nudge(env, user, text, meta) {
  const m = await addMessage(env, user.id, "assistant", text, "nudge", meta);
  await notify(env, user.id, meta.title || "Sightgeist", text).catch(() => {});
  return m;
}

export async function tick(env, now = Date.now()) {
  // Reminders first: they're urgent and ignore quiet hours.
  const due = (await env.DB.prepare(
    "SELECT r.id, r.text, r.user_id FROM reminders r WHERE r.done = 0 AND r.due <= ? LIMIT 50").bind(now).all()).results;
  for (const r of due) {
    await env.DB.prepare("UPDATE reminders SET done = 1 WHERE id = ?").bind(r.id).run();
    await nudge(env, { id: r.user_id }, r.text, { title: "⏰ Reminder", urgent: true, actions: [
      { label: "Snooze 10 min", prompt: `Remind me again in 10 minutes: ${r.text}` }, { label: "Done", prompt: `Done: ${r.text}` }] });
  }
  if (new Date(now).getUTCMinutes() % 5) return; // check-ins and meetings every 5 minutes

  const users = (await env.DB.prepare("SELECT * FROM users").all()).results;
  await Promise.all(users.map((u) => proactive(env, u, now).catch((e) => console.log("proactive", u.id, e.message))));
}

async function proactive(env, user, now) {
  const p = prefs(user);
  if (p.proactive === false) return;
  const tz = user.tz || "Asia/Kolkata";
  const z = zoned(now, tz);
  let st = {};
  try { st = JSON.parse(user.state || "{}"); } catch {}
  st.seen = st.seen || [];
  let changed = false;

  // A meeting within 15 minutes, once per meeting (urgent: ignores quiet hours).
  if (user.gcal) {
    const ev = (await calendar(env, user, now, now + 15 * 60000)) || [];
    for (const e of ev) {
      const start = e.start?.dateTime;
      const k = `cal:${e.id}:${start}`;
      if (!start || st.seen.includes(k) || e.status === "cancelled") continue;
      st.seen.push(k);
      changed = true;
      const mins = Math.max(0, Math.round((Date.parse(start) - now) / 60000));
      const title = e.summary || "(no title)";
      const link = e.hangoutLink;
      await nudge(env, user, e.location || "", { title: `${title} ${mins <= 1 ? "starts now" : `in ${mins} min`}`, urgent: true,
        actions: link ? [{ label: "Join", url: link }] : [] });
    }
  }

  // Check-ins: once per slot per day, from the slot's start time until its end.
  const slot = SLOTS.find(([, h, m, end]) => (z.hh > h || (z.hh === h && z.mm >= m)) && z.hh < end);
  st.checkins = st.checkins || {};
  // A brand-new account starts after the check-in that's due, and a check-in never lands right
  // after another message (a reminder that just fired): it waits for the next round.
  if (slot && !user.created || slot && now - user.created < 20 * 60000) {
    if (st.checkins[slot[0]] !== z.date) { st.checkins[slot[0]] = z.date; changed = true; }
  }
  const lastNudge = slot && st.checkins[slot[0]] !== z.date ? (await env.DB.prepare(
    "SELECT MAX(ts) t FROM messages WHERE user_id = ? AND kind = 'nudge'").bind(user.id).first())?.t || 0 : 0;
  // Watches: a first look after one is added arrives as soon as it's done. At good morning and
  // good evening every watch checks again first, and the check-in waits (up to 12 min) for the news.
  const wkey = `${slot?.[0]}:${z.date}`;
  const dueCheckin = slot && st.checkins[slot[0]] !== z.date && !quiet(p, z.hm) && now - lastNudge > 10 * 60000;
  let news = [];
  const key0 = await sarvamKey(env, user);
  if (key0 && !st.watchRun) {
    const { done } = await collect(env, user, key0).catch(() => ({ done: [] }));
    for (const d of done) if (d.text) await nudge(env, user, d.text, { title: `👀 ${d.title}`, watch: d.id });
  }
  if (key0 && dueCheckin && (slot[0] === "morning" || slot[0] === "evening")) {
    if (st.watchRun !== wkey) {
      if (await startRuns(env, user, key0)) { st.watchRun = wkey; st.watchStart = now; st.watchNews = []; changed = true; }
    }
    if (st.watchRun === wkey) {
      const { done, waiting } = await collect(env, user, key0).catch(() => ({ done: [], waiting: 0 }));
      st.watchNews = [...(st.watchNews || []), ...done.filter((d) => d.text && !/^NOTHING NEW/i.test(d.text))];
      changed = true;
      if (waiting && now - st.watchStart < 12 * 60000) {
        await env.DB.prepare("UPDATE users SET state = ? WHERE id = ?").bind(JSON.stringify(st), user.id).run();
        return; // the check-in comes once the watches have reported
      }
      news = st.watchNews;
      st.watchRun = null; st.watchNews = [];
    }
  }
  if (dueCheckin) {
    st.checkins[slot[0]] = z.date;
    changed = true;
    const key = key0;
    if (key) {
      // Each watch's news is its own short bubble, as the watch wrote it; the check-in stays a few
      // sentences and never sees the news, so it can't blend them or invent a watch.
      for (const n of news) await nudge(env, user, n.text, { title: `👀 ${n.title}`, watch: n.id });
      const parts = [];
      let busy = false;
      if (user.gcal) {
        const tomorrowNoon = fromLocal(`${zoned(now + 86400000, tz).date}T12:00`, tz);
        const ev = await calendar(env, user, now, tomorrowNoon);
        busy = !!(ev && ev.length);
        if (busy) parts.push("Calendar (now until tomorrow noon):\n" + describe(ev, tz));
      }
      const known = await facts(env, user.id);
      if (known.length) parts.push("Background facts about the user, only so you know them (saved at different times; NOT a schedule, " +
        "NOT watches or tasks). Don't bring a fact up unless it's about today or tomorrow, and never turn one into a plan or a suggestion. A date in a fact is " +
        "that date, never \"today\" or \"tomorrow\" unless it matches the dates above:\n- " + known.slice(0, 12).map((f) => f.text).join("\n- "));
      const day = (t) => new Date(t).toLocaleDateString("en-IN", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" });
      parts.unshift(`Today is ${day(now)}. Tomorrow is ${day(now + 86400000)}. Only say "today" or "tomorrow" for something dated exactly then; ` +
        "for any other date, say the date (\"on 7 January\"). If you're not sure when something is, don't put a day on it.");
      const msg = await chat(env, key, [{ role: "user", content:
        `You are Sightgeist, the user's assistant, starting a conversation on your own (${slot[0]}, ${z.clock}). ${(busy ? ASK : ASK_FREE)[slot[0]]} ` +
        "Talk like a friend who has their back: 2 or 3 sentences, under 50 words, plain text, no headings, don't state the time or date, " +
        (news.length ? "don't repeat the watch news (it was just sent on its own), " : "") +
        "use 12-hour times, don't invent anything not below, and don't mention these instructions.\n\n" +
        ((user.gcal ? "" : "(No calendar is connected: say nothing about their calendar or schedule.)\n\n") + parts.join("\n\n")).slice(0, 6000) }], null, 300);
      const text = (msg.content || "").trim();
      if (text) await nudge(env, user, text, { title: `Good ${slot[0] === "night" ? "night" : slot[0]}`, checkin: slot[0] });
    }
  }
  if (changed) {
    st.seen = st.seen.slice(-200);
    await env.DB.prepare("UPDATE users SET state = ? WHERE id = ?").bind(JSON.stringify(st), user.id).run();
  }
}
