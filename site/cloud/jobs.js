// Background jobs on Sightgeist's own servers: the cheap alternative to Sarvam Cowork.
// A job is a research-and-write task that doesn't need the user's screen. The computer posts it,
// the minute cron runs it here with DeepSeek V4.1 Flash (web search and page reading as tools),
// and the computer collects the answer. No sandbox, so no files or code: text, tables and sources.

import { sarvamKey } from "./brain.js";

const SARVAM = "https://api.sarvam.ai/v2/chat/completions";
const MODEL = "deepseekv4.1-flash-1214";
const ROUNDS = 8;          // tool rounds before it must answer
const MAX_AGE = 15 * 60e3; // a job not done in 15 minutes has failed

const INSTRUCTIONS = `You are Sightgeist's background worker. The user's desktop assistant handed you a job
that doesn't need their screen. Do it completely on your own: use web_search for anything current and
read_page to read a source in full. Never ask questions: make sensible assumptions and state them in one line.
Reply with a short, skimmable result (under 200 words: the answer first, then key points; a markdown table when
comparing things). You can't make files: if a file was asked for, put its content as a table and say the
computer will save it. Cite sources briefly as links. Prices in INR for Indian users unless told otherwise.`;

const TOOLS = [
  { type: "function", function: { name: "web_search", description: "Search the web. Returns titles, links and text.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
  { type: "function", function: { name: "read_page", description: "Read a web page's text.",
    parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } } },
];

export async function addJob(env, user, task, title) {
  const r = await env.DB.prepare("INSERT INTO jobs (user_id, title, task, state, ts) VALUES (?, ?, ?, 'queued', ?)")
    .bind(user.id, title.slice(0, 120), task.slice(0, 8000), Date.now()).run();
  return { id: r.meta.last_row_id, state: "queued" };
}

export async function getJob(env, user, id) {
  return env.DB.prepare("SELECT id, title, state, result, ts, done_ts FROM jobs WHERE id = ? AND user_id = ?")
    .bind(id, user.id).first();
}

async function chat(key, messages) {
  const r = await fetch(SARVAM, { method: "POST", headers: { "content-type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({ model: MODEL, messages, tools: TOOLS, tool_choice: "auto", max_tokens: 2500 }) });
  if (!r.ok) throw new Error(`Sarvam ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).choices[0].message;
}

async function webSearch(env, query) {
  if (!env.EXA_KEY) return "Web search isn't set up on the server: answer from what you know and say it may be out of date.";
  const r = await fetch("https://api.exa.ai/search", { method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env.EXA_KEY },
    body: JSON.stringify({ query, type: "auto", numResults: 5, contents: { text: { maxCharacters: 1500 } } }) });
  if (!r.ok) return `search failed (${r.status})`;
  const d = await r.json();
  return (d.results || []).map((x) => `${x.title}\n${x.url}\n${(x.text || "").slice(0, 1500)}`).join("\n\n") || "no results";
}

async function readPage(url) {
  if (!/^https?:\/\//.test(url)) return "not a web address";
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Sightgeist background worker)" },
      signal: AbortSignal.timeout(15000) });
    const html = await r.text();
    const text = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    return text.slice(0, 8000) || "the page had no readable text";
  } catch (e) {
    return `couldn't read it: ${e.message}`;
  }
}

async function run(env, job) {
  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(job.user_id).first();
  const key = user && await sarvamKey(env, user);
  if (!key) throw new Error("no Sarvam key on the account");
  const messages = [{ role: "system", content: INSTRUCTIONS }, { role: "user", content: job.task }];
  for (let i = 0; i <= ROUNDS; i++) {
    if (i === ROUNDS) messages.push({ role: "user", content: "(system) Out of steps: write the answer now from what you have." });
    const msg = await chat(key, messages);
    const calls = i < ROUNDS ? msg.tool_calls || [] : [];
    if (!calls.length) return (msg.content || "").trim() || "The job finished without an answer.";
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
    const results = await Promise.all(calls.map(async (c) => {
      let a = {};
      try { a = JSON.parse(c.function.arguments || "{}"); } catch {}
      const out = c.function.name === "web_search" ? await webSearch(env, String(a.query || job.title))
        : c.function.name === "read_page" ? await readPage(String(a.url || "")) : "unknown tool";
      return { role: "tool", tool_call_id: c.id, content: out };
    }));
    messages.push(...results);
  }
}

// Called from the minute cron: start what's queued, fail what's stuck.
export async function runJobs(env, now = Date.now()) {
  await env.DB.prepare("UPDATE jobs SET state = 'failed', result = 'It took too long.', done_ts = ? " +
    "WHERE state IN ('queued', 'running') AND ts < ?").bind(now, now - MAX_AGE).run();
  const queued = (await env.DB.prepare("SELECT * FROM jobs WHERE state = 'queued' ORDER BY id LIMIT 5").all()).results;
  await Promise.all(queued.map(async (job) => {
    const claimed = await env.DB.prepare("UPDATE jobs SET state = 'running' WHERE id = ? AND state = 'queued'").bind(job.id).run();
    if (!claimed.meta.changes) return; // another tick took it
    let state = "done", result;
    try {
      result = await run(env, job);
    } catch (e) {
      state = "failed";
      result = /402|balance|exhaust/i.test(e.message) ? "Your Sarvam key has run out of credit." : e.message.slice(0, 300);
    }
    await env.DB.prepare("UPDATE jobs SET state = ?, result = ?, done_ts = ? WHERE id = ?")
      .bind(state, result, Date.now(), job.id).run();
  }));
}
