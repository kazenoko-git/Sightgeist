// The background job loop with a fake database and fake web: `node --test site/tests/*.mjs`
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, runJobs } from "../cloud/jobs.js";

function fakeDB(jobs) {
  return { prepare: (sql) => ({ bind: (...v) => ({
    async first() { return { id: "u", sarvam_key: null }; },
    async all() { return { results: jobs.filter((j) => j.state === "queued") }; },
    async run() {
      let changes = 0;
      for (const j of jobs) {
        if (sql.includes("'It took too long.'") && ["queued", "running"].includes(j.state) && j.ts < v[1]) { j.state = "failed"; changes++; }
        else if (sql.includes("SET state = 'running'") && j.id === v[0] && j.state === "queued") { j.state = "running"; changes++; }
        else if (sql.includes("SET state = ?") && j.id === v[3]) { j.state = v[0]; j.result = v[1]; changes++; }
      }
      return { meta: { changes } };
    },
  }), async all() { return { results: jobs.filter((j) => j.state === "queued") }; } }) };
}
const reply = (message) => new Response(JSON.stringify({ choices: [{ message }] }));
const env = (jobs) => ({ DB: fakeDB(jobs), SARVAM_KEY: "test", EXA_KEY: "test" });
const job = () => ({ id: 1, user_id: "u", title: "t", task: "find it", state: "queued", ts: Date.now() });

test("bad tool calls, no ids, huge and binary pages: still an answer", async (t) => {
  const sent = [];
  let turn = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (String(url).includes("api.sarvam.ai")) {
      sent.push(JSON.parse(opts.body));
      if (turn++) return reply({ content: "the answer" });
      const call = (name, args) => ({ function: { name, arguments: args } });
      return reply({ tool_calls: [call("read_page", '{"url":"https://big.test"}'), call("web_search", "null"),
        call("read_page", '{"url":"https://pdf.test"}'), call("nope", "{"), call("web_search", "{}")] });
    }
    if (String(url).includes("exa.ai")) throw new Error("network down");
    if (String(url).includes("pdf")) return new Response("%PDF", { headers: { "content-type": "application/pdf" } });
    return new Response("<p>" + "word ".repeat(2e6), { headers: { "content-type": "text/html" } });
  });
  const jobs = [job()];
  await runJobs(env(jobs));
  assert.deepEqual([jobs[0].state, jobs[0].result], ["done", "the answer"]);
  const tools = sent[1].messages.filter((m) => m.role === "tool");
  assert.equal(tools.length, 5);
  assert.ok(tools.every((m) => m.tool_call_id && m.content.length <= 8000));
  assert.match(tools[1].content, /search failed/);
  assert.match(tools[2].content, /application\/pdf/);
  assert.match(tools[4].content, /too many/);
});

test("a busy model is asked again; a refusal marks the job failed, never stuck", async (t) => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => (n++ ? reply({ content: "ok" }) : new Response("slow down", { status: 429 })));
  assert.equal(await run(env([]), job(), 1), "ok");
  t.mock.method(globalThis, "fetch", async () => new Response("insufficient balance", { status: 402 }));
  const jobs = [job(), { ...job(), id: 2, state: "running", ts: 0 }];
  await runJobs(env(jobs));
  assert.deepEqual(jobs.map((j) => j.state), ["failed", "failed"]);
  assert.match(jobs[0].result, /credit/);
});

test("the last round must answer", async (t) => {
  const choices = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (!String(url).includes("sarvam")) return new Response("{}");
    choices.push(JSON.parse(opts.body).tool_choice);
    return reply({ content: "partial", tool_calls: [{ id: "a", function: { name: "nope", arguments: "" } }] });
  });
  assert.equal(await run(env([]), job()), "partial");
  assert.equal(choices.length, 9);
  assert.equal(choices.at(-1), "none");
});
