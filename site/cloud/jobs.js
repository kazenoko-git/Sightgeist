// Background jobs on Sightgeist's own servers: the cheap alternative to Sarvam Cowork.
// A job is a research-and-write task that doesn't need the user's screen. The computer posts it,
// the minute cron runs it here with DeepSeek V4.1 Flash (web search and page reading as tools),
// and the computer collects the answer. No sandbox, so no files or code: text, tables and sources.

import { sarvamKey } from "./brain.js";

const SARVAM = "https://api.sarvam.ai/v2/chat/completions";
const MODEL = "deepseekv4.1-flash-1214";
const ROUNDS = 8;          // tool rounds before it must answer
const MAX_AGE = 15 * 60e3; // a job not done in 15 minutes has failed
const PER_ROUND = 4;       // tool calls run at once; a Worker can only fetch so much
const PAGE_BYTES = 1e6;    // of a page read before the rest is dropped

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

async function chat(key, messages, answerNow, wait) {
  const body = JSON.stringify({ model: MODEL, messages, tools: TOOLS, tool_choice: answerNow ? "none" : "auto", max_tokens: 2500 });
  for (let go = 0; ; go++) {
    const r = await fetch(SARVAM, { method: "POST", headers: { "content-type": "application/json", "api-subscription-key": key },
      body, signal: AbortSignal.timeout(120000) });
    if (r.ok) {
      const msg = (await r.json()).choices?.[0]?.message;
      if (!msg) throw new Error("Sarvam sent no answer");
      return msg;
    }
    const detail = (await r.text()).slice(0, 200);
    if (go >= 2 || (r.status !== 429 && r.status < 500)) throw new Error(`Sarvam ${r.status}: ${detail}`);
    await new Promise((done) => setTimeout(done, wait * (go + 1)));  // busy: a little later
  }
}

async function webSearch(env, query) {
  if (!env.EXA_KEY) return "Web search isn't set up on the server: answer from what you know and say it may be out of date.";
  let d;
  try {
    const r = await fetch("https://api.exa.ai/search", { method: "POST",
      headers: { "content-type": "application/json", "x-api-key": env.EXA_KEY }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ query, type: "auto", numResults: 5, contents: { text: { maxCharacters: 1500 } } }) });
    if (!r.ok) return `search failed (${r.status})`;
    d = await r.json();
  } catch (e) {
    return `search failed: ${e.message}`;
  }
  return (d.results || []).map((x) => `${x.title}\n${x.url}\n${(x.text || "").slice(0, 1500)}`).join("\n\n") || "no results";
}

// The start of a page as text: a 50 MB one would run the Worker out of memory and CPU.
async function firstBytes(r) {
  if (!r.body) return "";
  const reader = r.body.getReader(), decoder = new TextDecoder();
  let text = "", size = 0;
  while (size < PAGE_BYTES) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text;
}

async function readPage(url) {
  if (!/^https?:\/\//.test(url)) return "not a web address";
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Sightgeist background worker)" },
      signal: AbortSignal.timeout(15000) });
    const type = r.headers.get("content-type") || "";
    if (type && !/text|html|json|xml/i.test(type)) return `couldn't read it: it's a ${type.split(";")[0]} file`;
    const html = await firstBytes(r);
    const text = html.replace(/<(script|style|noscript)\b[\s\S]*?(<\/\1>|$)/gi, " ").replace(/<[^<>]*>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    return text.slice(0, 8000) || "the page had no readable text";
  } catch (e) {
    return `couldn't read it: ${e.message}`;
  }
}

async function useTool(env, job, call) {
  let a = {};
  try { a = JSON.parse(call.function?.arguments || "{}") || {}; } catch {}
  if (call.function?.name === "web_search") return webSearch(env, String(a.query || job.title));
  if (call.function?.name === "read_page") return readPage(String(a.url || ""));
  return "unknown tool";
}

export async function run(env, job, wait = 3000) {
  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(job.user_id).first();
  const key = user && await sarvamKey(env, user);
  if (!key) throw new Error("no Sarvam key on the account");
  const messages = [{ role: "system", content: INSTRUCTIONS }, { role: "user", content: job.task }];
  for (let i = 0; i <= ROUNDS; i++) {
    if (i === ROUNDS) messages.push({ role: "user", content: "(system) Out of steps: write the answer now from what you have." });
    const msg = await chat(key, messages, i === ROUNDS, wait);
    // Every call needs an id to be answered by, or the next request is refused.
    const calls = i < ROUNDS ? (msg.tool_calls || []).map((c, n) => ({ ...c, type: "function", id: c.id || `call_${i}_${n}` })) : [];
    if (!calls.length) return (msg.content || "").trim() || "The job finished without an answer.";
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
    const results = await Promise.all(calls.map(async (c, n) => ({ role: "tool", tool_call_id: c.id,
      content: n < PER_ROUND ? await useTool(env, job, c) : "skipped: too many at once, ask again if still needed" })));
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
