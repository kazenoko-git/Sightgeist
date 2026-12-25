// Static assets don't answer HTTP Range requests, and Safari won't play a
// <video> without them. Serve the videos with proper 206 partial responses.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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
