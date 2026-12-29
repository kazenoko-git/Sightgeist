import { handle, tick } from "./cloud/api.js";
import { runJobs } from "./cloud/jobs.js";

// Static assets don't answer HTTP Range requests, and Safari won't play a
// <video> without them. Serve the videos with proper 206 partial responses.
// Sign-in helper for Notion, Slack and LinkedIn: their client secret can't ship inside the
// app, so the app sends the one-time code here and this adds the secret (a Cloudflare secret)
// and returns the provider's answer unchanged. Nothing is stored or logged.
const BROKER = {
  notion: { token: "https://api.notion.com/v1/oauth/token", id: "NOTION_CLIENT_ID", secret: "NOTION_CLIENT_SECRET",
            redirects: ["http://localhost:53682/callback"], style: "basic-json" },
  slack: { token: "https://slack.com/api/oauth.v2.access", id: "SLACK_CLIENT_ID", secret: "SLACK_CLIENT_SECRET",
           redirects: ["https://sightgeist.wingit.tech/oauth/slack"], style: "form" },
  linkedin: { token: "https://www.linkedin.com/oauth/v2/accessToken", id: "LINKEDIN_CLIENT_ID",
              secret: "LINKEDIN_CLIENT_SECRET", redirects: ["http://localhost:53682/callback"], style: "form" },
};

async function broker(request, env) {
  if (request.method !== "POST") return new Response("POST only", { status: 405 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: "bad json" }, { status: 400 }); }
  const p = BROKER[body.service];
  if (!p) return Response.json({ error: "unknown service" }, { status: 400 });
  if (!p.redirects.includes(body.redirect_uri)) return Response.json({ error: "redirect not allowed" }, { status: 400 });
  if (typeof body.code !== "string" || !body.code || body.code.length > 2000)
    return Response.json({ error: "bad code" }, { status: 400 });
  const id = env[p.id], secret = env[p.secret];
  if (!id || !secret) return Response.json({ error: "not set up on the server" }, { status: 503 });
  const form = { grant_type: "authorization_code", code: body.code, redirect_uri: body.redirect_uri };
  const r = p.style === "basic-json"
    ? await fetch(p.token, { method: "POST", body: JSON.stringify(form), headers: {
        "content-type": "application/json", authorization: "Basic " + btoa(`${id}:${secret}`) } })
    : await fetch(p.token, { method: "POST", body: new URLSearchParams({ ...form, client_id: id, client_secret: secret }),
        headers: { "content-type": "application/x-www-form-urlencoded" } });
  return new Response(await r.text(), { status: r.status, headers: {
    "content-type": r.headers.get("content-type") || "application/json", "cache-control": "no-store" } });
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, event.scheduledTime));
    ctx.waitUntil(runJobs(env, event.scheduledTime).catch((e) => console.log("jobs", e.message)));  // apart, so a long job never holds up reminders
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return handle(request, env, url);
    if (url.pathname === "/oauth/token") return broker(request, env);
    if (!url.pathname.endsWith(".mp4")) return env.ASSETS.fetch(request);

    const full = await env.ASSETS.fetch(new Request(new URL(url.pathname, url), { method: "GET" }));
    if (!full.ok) return full;
    const body = new Uint8Array(await full.arrayBuffer());
    const size = body.byteLength;
    const headers = {
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "cache-control": "public, max-age=86400",
    };

    const range = request.headers.get("range");
    const m = range && /bytes=(\d*)-(\d*)/.exec(range);
    if (!m) {
      return new Response(request.method === "HEAD" ? null : body, {
        headers: { ...headers, "content-length": String(size) },
      });
    }
    let start = m[1] === "" ? size - Number(m[2]) : Number(m[1]);
    let end = m[1] !== "" && m[2] !== "" ? Number(m[2]) : size - 1;
    end = Math.min(end, size - 1);
    if (start < 0 || start > end) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    }
    return new Response(request.method === "HEAD" ? null : body.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  },
};
