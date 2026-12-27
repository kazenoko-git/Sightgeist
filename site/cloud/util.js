// Small helpers shared by the account API: random ids, hashing, encryption at rest, time zones.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function randomId(bytes = 24) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(text) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Secrets we keep for a user (their Sarvam key, a calendar refresh token) are encrypted with
// AES-GCM under ENC_KEY, a Cloudflare secret, so a database dump alone reveals nothing.
async function aesKey(env) {
  if (!env.ENC_KEY) throw new Error("ENC_KEY secret is not set");
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(env.ENC_KEY));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(env, text) {
  if (!text) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(text)));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv);
  all.set(ct, 12);
  return btoa(String.fromCharCode(...all));
}

export async function open(env, sealed) {
  if (!sealed) return null;
  try {
    const all = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, await aesKey(env), all.slice(12));
    return dec.decode(pt);
  } catch {
    return null;
  }
}

// ---- time zones: the cron runs in UTC, check-ins follow the user's own clock ----

export function zoned(ts, tz) {
  // {y, m, d, hh, mm, weekday, date:"2026-12-27", clock:"Sunday 27 December, 4:05 PM"}
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "long" });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long",
    hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ts));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, weekday: p.weekday,
           date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, clock };
}

// Minutes the zone is ahead of UTC at that moment (+330 for India).
export function offsetMin(ts, tz) {
  const z = zoned(ts, tz);
  const asUtc = Date.UTC(z.y, z.m - 1, z.d, z.hh, z.mm);
  return Math.round((asUtc - Math.floor(ts / 60000) * 60000) / 60000);
}

// "2026-12-27T16:00" in the user's zone -> epoch ms.
export function fromLocal(text, tz) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(text || "");
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return guess - offsetMin(guess, tz) * 60000;
}

export function isoLocal(ts, tz) {
  const z = zoned(ts, tz);
  const off = offsetMin(ts, tz);
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${z.date}T${z.hm}:00${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra } });
}

// The Android app and the desktop app call the API from their own origins with a bearer
// token (no cookies), so allowing any origin exposes nothing extra.
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
};
