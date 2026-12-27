// Phone notifications through Firebase Cloud Messaging (HTTP v1).
// FCM_SA holds the Firebase service-account JSON (a Cloudflare secret). Without it, nothing is sent
// and the app simply shows new messages when it's opened.

let cached = { token: null, until: 0 };

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function accessToken(sa) {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const head = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${head}.${claim}`)));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }) });
  const t = await r.json();
  cached = { token: t.access_token, until: Date.now() + 50 * 60000 };
  return t.access_token;
}

export async function notify(env, userId, title, body) {
  if (!env.FCM_SA) return;
  const sa = JSON.parse(env.FCM_SA);
  const tokens = (await env.DB.prepare("SELECT token FROM push WHERE user_id = ?").bind(userId).all()).results;
  if (!tokens.length) return;
  const at = await accessToken(sa);
  for (const { token } of tokens) {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST", headers: { authorization: `Bearer ${at}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { token, notification: { title, body: (body || "").slice(0, 240) },
        android: { priority: "high", notification: { channel_id: "sightgeist" } } } }) });
    // A phone that uninstalled the app: forget its token.
    if (r.status === 404 || r.status === 400) await env.DB.prepare("DELETE FROM push WHERE token = ?").bind(token).run();
  }
}
