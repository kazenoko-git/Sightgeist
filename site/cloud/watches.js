// Watches: "keep an eye on ML competitions for me". Each watch is a conversation with the user's own
// "Sightgeist Background" agent on Sarvam Managed Agents (web search + sandbox). Every good-morning
// and good-evening check-in first asks each watch what's new since last time; the session keeps
// what it said before, so it only reports changes. Runs on Sarvam's servers: the Mac can be off.

const BASE = "https://chat.sarvamclaw.sarvam.ai";
const NAME = "Sightgeist Background";
const MODEL = "deepseekv4.1-flash-1017";
const INSTRUCTIONS = `You are Sightgeist's background worker. The user's assistant handed you a job that doesn't need their
screen. Do it completely on your own: search the web for anything current, use the sandbox to calculate,
compare and make files when a file would help. Never ask questions: make sensible assumptions.
Reply with a short, skimmable result (under 150 words: the answer first, then key points). Cite sources briefly.
Files you make are delivered automatically; never mention sandbox paths. Prices in INR unless told otherwise.`;

async function ma(key, method, path, body) {
  const r = await fetch(BASE + path, { method, body: body ? JSON.stringify(body) : undefined, headers: {
    authorization: `Bearer ${key}`, "x-panja-origin": "managed_agents", "content-type": "application/json",
    "idempotency-key": crypto.randomUUID() } });
  const t = await r.text();
  if (!r.ok && r.status !== 409) throw new Error(`managed agents ${r.status}: ${t.slice(0, 160)}`);
  try { return JSON.parse(t); } catch { return {}; }
}

// The user's agent, found by name or made and deployed once (the same one the Mac uses).
async function agentId(key) {
  const list = await ma(key, "GET", "/v2/agents");
  const items = list.data || list.items || list.agents || [];
  const found = items.find((a) => a.name === NAME);
  if (found) return found.id;
  const a = await ma(key, "POST", "/v2/agents", { name: NAME, instructions: INSTRUCTIONS,
    settings: { model: MODEL, builtin_tools: { sandbox: true, web_search: true } } });
  const v = await ma(key, "POST", `/v2/agents/${a.id}/versions`, { note: "sightgeist" });
  await ma(key, "POST", `/v2/agents/${a.id}/deploy`, { version: v.version || 1 });
  return a.id;
}

async function ask(key, conv, text) {
  const r = await ma(key, "POST", "/v1/responses", { id: conv, stream: false,
    message: { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] } });
  return r.responseId || r.id;
}

export async function addWatch(env, user, key, task, title) {
  const agent = await agentId(key);
  const conv = (await ma(key, "POST", "/v1/conversations", { agentId: agent })).id;
  const r = await env.DB.prepare("INSERT INTO watches (user_id, title, task, conv, ts) VALUES (?, ?, ?, ?, ?)")
    .bind(user.id, String(title || task).slice(0, 60), String(task).slice(0, 1500), conv, Date.now()).run();
  // A first look right away, so the user sees it working; the result arrives as a message.
  const rid = await ask(key, conv, `${task}\n\nThis is the first check: give the current picture in under 120 words.`);
  await env.DB.prepare("UPDATE watches SET pending = ?, pending_ts = ? WHERE id = ?").bind(rid, Date.now(), r.meta.last_row_id).run();
  return `Watch ${r.meta.last_row_id} "${title}" is on. A first look arrives in a minute or two, then updates come with every good-morning and good-evening check-in.`;
}

export async function listWatches(env, user) {
  return (await env.DB.prepare("SELECT id, title, task, last_ts FROM watches WHERE user_id = ? AND active = 1 ORDER BY id").bind(user.id).all()).results;
}

export async function stopWatch(env, user, id) {
  const r = await env.DB.prepare("UPDATE watches SET active = 0 WHERE id = ? AND user_id = ?").bind(Number(id), user.id).run();
  return r.meta.changes ? "Stopped." : "No such watch.";
}

// Check-in time: ask every watch what's new (results are collected by collect()).
export async function startRuns(env, user, key) {
  const ws = await listWatches(env, user);
  for (const w of ws) {
    try {
      const rid = await ask(key, (await env.DB.prepare("SELECT conv FROM watches WHERE id = ?").bind(w.id).first()).conv,
        `Check again: ${w.task}\n\nReport ONLY what's new or changed since your last report (new items, deadlines coming up, ` +
        "changes), in under 80 words, written like a news update: lead with the news in one sentence. If nothing is new, reply exactly: NOTHING NEW.");
      await env.DB.prepare("UPDATE watches SET pending = ?, pending_ts = ? WHERE id = ?").bind(rid, Date.now(), w.id).run();
    } catch (e) { console.log("watch run", w.id, e.message); }
  }
  return ws.length;
}

// Finished runs: [{id, title, text}]. A run that takes over 12 minutes is given up on.
export async function collect(env, user, key) {
  const ws = (await env.DB.prepare("SELECT id, title, conv, pending, pending_ts FROM watches WHERE user_id = ? AND active = 1 AND pending IS NOT NULL")
    .bind(user.id).all()).results;
  const done = [];
  for (const w of ws) {
    let st = "in_progress";
    try { st = (await ma(key, "GET", `/v1/conversations/${w.conv}/responses/${w.pending}/status`)).status; } catch {}
    if (st === "in_progress" || st === "requires_action") {
      if (Date.now() - w.pending_ts < 12 * 60000) continue;
    }
    let text = "";
    if (st === "completed") {
      const r = await ma(key, "GET", `/v1/conversations/${w.conv}/responses/${w.pending}`);
      const texts = (r.output || []).filter((m) => m.role !== "user").flatMap((m) => (m.parts || []).filter((p) => p.type === "text").map((p) => p.text));
      text = (texts.pop() || "").replace(/\[cite:[^\]]*\],?/g, "").trim();
    }
    await env.DB.prepare("UPDATE watches SET pending = NULL, last = ?, last_ts = ? WHERE id = ?").bind(text, Date.now(), w.id).run();
    done.push({ id: w.id, title: w.title, text });
  }
  return { done, waiting: ws.length - done.length };
}

export const WATCH_TOOLS = [
  { type: "function", function: { name: "add_watch", description:
    "Keep watch on something for the user and report news with every good-morning and good-evening check-in " +
    "(\"keep a competition watch for ML competitions\", \"tell me when new open-source models come out\"). A Sarvam-hosted " +
    "agent with web search does the checking, even when their computer is off.",
    parameters: { type: "object", properties: {
      task: { type: "string", description: "what to watch, self-contained, with the user's interests and location if relevant" },
      title: { type: "string", description: "2-4 words, e.g. 'ML competitions'" } }, required: ["task", "title"] } } },
  { type: "function", function: { name: "list_watches", description: "List what the user is watching.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "stop_watch", description: "Stop a watch by its id.",
    parameters: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } } },
];
