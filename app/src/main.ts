import { startVoiceAgent, vaIds } from "./voiceagents";
import { emitTo, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import * as keys from "./shortcuts";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import { connectCore, type CoreEvent } from "./core";
import { md } from "./md";
import { ask as askEngine, type EngineAsk } from "./engine";
import { record, recordLong, toBase64, type Recording } from "./voice";

/**
 * One window, two shapes:
 * - pill  = CV mode: replies are drawn on the overlay
 * - chat  = persistent mode: replies are bubbles in an iMessage-style log
 * Both share one conversation in the core.
 */

const win = getCurrentWindow();
const body = document.body;
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const form = $<HTMLFormElement>("#bar");
const input = $<HTMLInputElement>("#prompt");
const log = $<HTMLElement>("#log");

const PILL = { w: 440, h: 64 };
// Persistent window: size and place are remembered between openings
type Place = { w: number; h: number; x?: number; y?: number };
const wide = () => "wide" in body.dataset;
const placeKey = () => (wide() ? "persistent-wide" : "persistent-compact");
const savedPlace = (): Place | null => { try { return JSON.parse(localStorage.getItem(placeKey()) || ""); } catch { return null; } };
async function savePlace() {
  const [s, pos, k] = await Promise.all([win.innerSize(), win.outerPosition(), win.scaleFactor()]);
  localStorage.setItem(placeKey(), JSON.stringify({
    w: Math.round(s.width / k), h: Math.round(s.height / k), x: Math.round(pos.x / k), y: Math.round(pos.y / k) }));
}
/** Size and place the persistent window: where it was last time, else (compact) growing out of
 *  the pill like before, or (wide) centred. */
type Rect = { x: number; y: number; w: number; h: number };
async function currentRect(): Promise<Rect> {
  const [pos, sz, k] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor()]);
  return { x: pos.x / k, y: pos.y / k, w: sz.width / k, h: sz.height / k };
}
/* ---------- the morph between the pill and the chat window ----------
 * Resizing a native window frame by frame (two IPC calls a frame) can't be smooth: size and place
 * land in different frames and the page relays out every step. So the window jumps to its new
 * size in one step while nothing is drawn, and the motion is a CSS clip on the content, which runs
 * on the compositor: the pill's outline grows into the window, or the window shrinks into the
 * pill at the spot it will snap to, with no second slide afterwards. */
const stage = $<HTMLElement>(".stage");
const frames = (n: number) => new Promise<void>((done) => {
  const f = () => (--n <= 0 ? done() : requestAnimationFrame(f));
  requestAnimationFrame(f);
});
/** Move and resize the window in one step while nothing is drawn, so no frame shows it half-way. */
async function jumpTo(r: Rect) {
  body.dataset.jump = "";
  await frames(1);
  await win.setSize(new LogicalSize(Math.round(r.w), Math.round(r.h)));
  await win.setPosition(new LogicalPosition(Math.round(r.x), Math.round(r.y)));
  await frames(2);
}
/** The pill's own outline (the bar) inside the pill window, measured while it is the pill. */
let barIn = { x: 10, y: 12, w: 424, h: 46, r: 23 };
function measureBar() {
  const b = form.getBoundingClientRect();
  if (b.width > 100) barIn = { x: b.left, y: b.top, w: b.width, h: b.height, r: parseFloat(getComputedStyle(form).borderTopLeftRadius) || 23 };
}
const inside = (a: Rect, b: Rect) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;
const clip = (bar: Rect, win: Rect, r: number) =>
  `inset(${bar.y - win.y}px ${win.x + win.w - bar.x - bar.w}px ${win.y + win.h - bar.y - bar.h}px ${bar.x - win.x}px round ${r}px)`;
const EASE = "cubic-bezier(.2, .85, .25, 1)";
/** Reveal the window: from the pill's outline when the pill sits inside it, else a quick zoom-in. */
function reveal(from: Rect | null, at: Rect) {
  delete body.dataset.jump;
  const r = parseFloat(getComputedStyle(stage).borderTopLeftRadius) || 14;
  if (from && inside(from, at))
    stage.animate([{ clipPath: clip(from, at, barIn.r) }, { clipPath: `inset(0px 0px 0px 0px round ${r}px)` }],
                  { duration: 340, easing: EASE });
  else stage.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: EASE });
}
/** Where the pill will snap (same six spots as the Rust side), for a pill centred at (cx, cy). */
async function snapSpot(cx: number, cy: number): Promise<Rect> {
  const m = await currentMonitor(), k = m?.scaleFactor ?? 1;
  const mw = (m?.size.width ?? 1440 * k) / k, mh = (m?.size.height ?? 900 * k) / k;
  const mx = (m?.position.x ?? 0) / k, my = (m?.position.y ?? 0) / k;
  const xs = [mx + 24, mx + (mw - PILL.w) / 2, mx + mw - PILL.w - 24];
  const ys = [my + 40, my + mh - PILL.h - 90];
  let best: Rect = { x: xs[1], y: ys[1], w: PILL.w, h: PILL.h }, d = Infinity;
  for (const x of xs) for (const y of ys) {
    const dd = (x + PILL.w / 2 - cx) ** 2 + (y + PILL.h / 2 - cy) ** 2;
    if (dd < d) { d = dd; best = { x, y, w: PILL.w, h: PILL.h }; }
  }
  return best;
}

async function targetRect(pill?: Rect): Promise<Rect> {
  const p = savedPlace();
  const size = p ?? (wide() ? { w: 820, h: 580 } : { w: 400, h: 560 });
  let x: number, y: number;
  if (p?.x !== undefined && p?.y !== undefined) ({ x, y } = p as Required<Place>);
  else if (!wide() && pill) { x = Math.max(0, pill.x + pill.w / 2 - size.w / 2); y = Math.max(30, pill.y + pill.h - size.h); }
  else {
    const m = await currentMonitor(), k = m?.scaleFactor ?? 1;
    const mw = (m?.size.width ?? 1440 * k) / k, mh = (m?.size.height ?? 900 * k) / k;
    const mx = (m?.position.x ?? 0) / k, my = (m?.position.y ?? 0) / k;
    x = mx + (mw - size.w) / 2; y = my + (mh - size.h) / 2;
  }
  return { x, y, w: size.w, h: size.h };
}
async function toggleWide() {
  await savePlace();
  await win.setMinSize(null);
  body.dataset.jump = "";
  await frames(1);
  if (wide()) { delete body.dataset.wide; showPage("chat"); } else body.dataset.wide = "";
  widenTitle();
  const to = await targetRect();
  await jumpTo(to);
  await win.setMinSize(wide() ? new LogicalSize(560, 420) : new LogicalSize(320, 320));
  reveal(null, to);
  reportBox();
}

/** The expand button says which way it goes. */
function widenTitle() {
  const t = wide() ? "Compact chat" : "Expand: Connections and Settings";
  $("#widen").title = t;
  $("#widen").setAttribute("aria-label", wide() ? "Compact chat" : "Expand");
}
widenTitle();

const expanded = () => "expanded" in body.dataset;
const mode = () => (expanded() ? "persistent" : "cv");
/** What the message box says while nothing is going on. */
const restingHint = () => (needKey ? "Paste your Sarvam API key" : expanded() ? "Message Sightgeist" : "Control computer");

/* ---------- window shape ---------- */

/** Persistent mode: computer mode stops (notes hidden, no snapping) and the pill becomes a
 *  normal resizable window with a sidebar, like Dots or Duet. */
async function expand() {
  if (ghostOn) {  // the chat opens from the pill, not from the ghost
    ghostOn = false;
    body.dataset.jump = "";
    delete body.dataset.ghost;
    await jumpTo(await (async () => { const r = await currentRect(); return { x: r.x + r.w / 2 - PILL.w / 2, y: r.y + r.h / 2 - PILL.h / 2, ...PILL }; })());
  }
  delete body.dataset.nudge;  // the nudge is now in front of them, in the chat
  await invoke("set_persistent", { on: true }); // hides the notes overlay, stops snapping
  measureBar();
  const pill = await currentRect();
  const bar = { x: pill.x + barIn.x, y: pill.y + barIn.y, w: barIn.w, h: barIn.h };
  const to = await targetRect(pill);
  body.dataset.jump = "";
  await frames(1);
  body.dataset.expanded = "";
  input.placeholder = restingHint();  // until a key is in, it asks for the key: what's typed is the key
  modeTitle();
  // The tutorial isn't finished: always come back to it, however narrow the window.
  const touring = localStorage.getItem("tour") !== "done" && body.dataset.page === "tour";
  showPage(touring ? "tour" : wide() ? body.dataset.page || "chat" : "chat");
  await win.setMinSize(null);
  await win.setAlwaysOnTop(false);
  await win.setResizable(true);
  await jumpTo(to);
  log.scrollTop = log.scrollHeight;
  reveal(bar, to);
  await win.setMinSize(wide() ? new LogicalSize(560, 420) : new LogicalSize(320, 320));
  reportBox();
  input.focus();
}

async function collapse() {
  await savePlace();
  const r = await currentRect();
  // The pill goes to the snap spot nearest the window's bottom middle, where it used to appear.
  const spot = await snapSpot(r.x + r.w / 2, r.y + r.h - PILL.h / 2);
  const bar = { x: spot.x + barIn.x, y: spot.y + barIn.y, w: barIn.w, h: barIn.h };
  const radius = parseFloat(getComputedStyle(stage).borderTopLeftRadius) || 14;
  const morph = inside(bar, r);
  body.dataset.leaving = ""; // content fades while the outline shrinks into the pill
  await stage.animate(morph
    ? [{ clipPath: `inset(0px 0px 0px 0px round ${radius}px)` }, { clipPath: clip(bar, r, barIn.r) }]
    : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.96)" }],
    { duration: morph ? 280 : 160, easing: morph ? "cubic-bezier(.4, 0, .2, 1)" : EASE, fill: "forwards" }).finished;
  body.dataset.jump = "";
  await frames(1);
  stage.getAnimations().forEach((a) => a.cancel());
  delete body.dataset.leaving;
  delete body.dataset.expanded;
  input.placeholder = restingHint();
  modeTitle();
  await win.setMinSize(null);
  await win.setResizable(false);
  await win.setAlwaysOnTop(true);
  await jumpTo(spot);
  delete body.dataset.jump;
  if (!morph) form.animate([{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE });
  await invoke("set_persistent", { on: false }); // notes come back; the pill is already at its spot
  reportBox();
  input.focus();
  setTimeout(ghostShape);  // still in voice mode: back to the ghost
}

/* ---------- persistent window pages ---------- */

function showPage(page: string) {
  body.dataset.page = page;
  document.querySelectorAll<HTMLElement>(".side button").forEach((b) => b.classList.toggle("on", b.dataset.page === page));
  document.querySelectorAll<HTMLElement>(".page").forEach((el) => el.classList.toggle("on", el.id === `page-${page}`));
  if (page === "settings") send({ type: "settings" });
  if (page === "connections") renderConnections();
  if (page === "chat") input.focus();
}
document.querySelectorAll<HTMLElement>(".side button").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.page!)));

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const X = '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>';

type Settings = { key: { name: string; hint: string; ok?: boolean }; facts: { id: number; text: string }[];
  perms: { accessibility: boolean | null; screen: boolean | null }; platform: string; proactive?: boolean;
  account?: Account };
type Account = { signed_in: boolean; email: string; name?: string; waiting?: boolean; error?: string; pair?: string };
/** What to do in the browser: type the code the server gave this sign-in. */
const finishIn = (a: Account) => a.pair ? `In your browser, type this code: ${a.pair}` : "Finish signing in in your browser…";
let account: Account | null = null;
/** A moment of feedback in Settings after a new key is saved there. */
let keyNote = "";

function renderAccount() {
  const a = account;
  $("#account-status").textContent = !a ? "…" : a.signed_in ? `Signed in as ${a.email}. Same chat, memory and reminders on your phone and at sightgeist.wingit.tech/app.`
    : a.waiting ? finishIn(a) : "Sign in to use the same chat on your phone and the web, and get check-ins even when this computer is off.";
  $("#account-btn").textContent = a?.signed_in ? "Sign out" : a?.waiting ? "Try again" : "Sign in with Google";
  $("#account-btn").title = a?.waiting ? "Open Google sign-in again" : "";
}
$("#account-btn").addEventListener("click", () => send({ type: account?.signed_in ? "sign_out" : "sign_in" }));

function renderSettings(s: Settings) {
  if (s.account) { account = s.account; renderAccount(); }
  $("#key-status").textContent = keyNote || (s.key.name
    ? "Your key is saved. Paste a new one below to replace it."
    : "No key yet: paste one below.");
  ($("#speak-toggle") as HTMLInputElement).checked = speaking();
  ($("#proactive-toggle") as HTMLInputElement).checked = s.proactive !== false;
  ($("#offers-toggle") as HTMLInputElement).checked = (s as any).offers !== false;
  ($("#background-pick") as HTMLSelectElement).value = (s as any).background || "auto";
  const perm = (label: string, ok: boolean | null, how: string) =>
    `<div class="item"><span class="grow">${label}<div class="sub">${ok ? "Granted" : how}</div></span>` +
    `<span class="${ok ? "ok" : "bad"}">${ok ? "✓" : "✕"}</span></div>`;
  $("#perms").innerHTML = s.platform === "darwin"
    ? perm("Accessibility (read and control apps)", s.perms.accessibility,
        "System Settings → Privacy & Security → Accessibility → turn on Sightgeist, then restart it") +
      perm("Screen Recording (see the screen)", s.perms.screen,
        "System Settings → Privacy & Security → Screen Recording → turn on Sightgeist, then restart it")
    : perm("Read and control apps", true, "") + perm("See the screen", true, "");
  $("#facts").innerHTML = s.facts.length
    ? s.facts.map((f) => `<div class="item"><span class="grow">${esc(f.text)}</span>` +
        `<button type="button" class="x" data-forget="${f.id}" title="Forget this" aria-label="Forget this">${X}</button></div>`).join("")
    : '<div class="empty">Nothing remembered yet.</div>';
}

/* ---------- Get started: first launch walks through the key and each permission ---------- */

let lastSettings: Settings | null = null;
let micOk = localStorage.getItem("mic") === "1";
let setupPoll = 0;
const isMac = navigator.userAgent.includes("Mac");

function renderSetup(s: Settings | null = lastSettings) {
  const mark = (id: string, ok: boolean) => $(`#${id}`).classList.toggle("ok", ok);
  const keyOk = !!s?.key.ok;
  mark("step-key", keyOk);
  document.querySelectorAll<HTMLElement>("#page-setup .mac").forEach((el) => { el.hidden = !isMac; });
  mark("step-accessibility", !!s?.perms.accessibility);
  mark("step-screen", !!s?.perms.screen);
  mark("step-mic", micOk);
  const left = [!keyOk && "the key", isMac && !s?.perms.accessibility && "Accessibility",
                isMac && !s?.perms.screen && "Screen Recording"].filter(Boolean);
  $("#setup-left").textContent = !s ? "Starting up…" : left.length ? `Still to do: ${left.join(", ")}` : "All set ✓";
  ($("#setup-done") as HTMLButtonElement).textContent = left.length ? "Skip for now" : "I'm ready";
}

let opening: Promise<void> | null = null;
async function openSetup() {
  if (!expanded()) { opening ??= expand(); await opening; opening = null; }
  showPage("setup");
  renderSetup();
  clearInterval(setupPoll);  // granted in Settings? tick it off without a click
  setupPoll = window.setInterval(() => { if (body.dataset.page === "setup") send({ type: "settings" }); else clearInterval(setupPoll); }, 2000);
  send({ type: "settings" });
}

document.querySelectorAll<HTMLElement>("#page-setup [data-perm]").forEach((b) => b.addEventListener("click", () => {
  const which = b.dataset.perm!;
  send({ type: "request_perm", which });  // macOS's own prompt adds Sightgeist to the list
  setTimeout(() => invoke("open_privacy", { pane: which }), 600);
}));
$("#setup-restart").addEventListener("click", () => {
  localStorage.setItem("setupResume", "1");
  invoke("restart_app");
});
$("#setup-mic").addEventListener("click", async () => {
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } });
    st.getTracks().forEach((t) => t.stop());
    micOk = true; localStorage.setItem("mic", "1");
  } catch {
    micOk = false;
    invoke("open_privacy", { pane: "microphone" });
  }
  renderSetup();
});
$("#setup-key-save").addEventListener("click", () => {
  const k = $("#setup-key") as HTMLInputElement;
  if (k.value.trim() && send({ type: "set_key", key: k.value.trim() })) { k.value = ""; setTimeout(() => send({ type: "settings" }), 300); }
});
($("#setup-key") as HTMLInputElement).addEventListener("keydown", (e) => { if (e.key === "Enter") $("#setup-key-save").click(); });
document.querySelectorAll<HTMLElement>("[data-open]").forEach((a) => a.addEventListener("click", (e) => {
  e.preventDefault(); openUrl(a.dataset.open!).catch(() => {});
}));
$("#setup-done").addEventListener("click", () => {
  localStorage.setItem("setup", "done");
  clearInterval(setupPoll);
  showPage("chat");
});
$("#setup-again").addEventListener("click", () => { openSetup(); });

$("#facts").addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>("[data-forget]")?.dataset.forget;
  if (id) send({ type: "forget_fact", id: Number(id) });
});
$("#key-save").addEventListener("click", () => {
  const k = ($("#key-input") as HTMLInputElement);
  if (k.value.trim() && send({ type: "set_key", key: k.value.trim() })) { k.value = ""; send({ type: "settings" }); }
});
($("#key-input") as HTMLInputElement).addEventListener("keydown", (e) => { if (e.key === "Enter") $("#key-save").click(); });
$("#offers-toggle").addEventListener("change", (e) => send({ type: "set_offers", on: (e.target as HTMLInputElement).checked }));
$("#background-pick").addEventListener("change", (e) => send({ type: "set_background", where: (e.target as HTMLSelectElement).value }));
$("#speak-toggle").addEventListener("change", (e) => setSpeaking((e.target as HTMLInputElement).checked));
$("#proactive-toggle").addEventListener("change", (e) => send({ type: "set_proactive", on: (e.target as HTMLInputElement).checked }));
$("#proactive-now").addEventListener("click", () => { showPage("chat"); send({ type: "proactive_now" }); });

// The services Sightgeist will connect to (sign-in comes in the next steps).
// [id, name, what]; an id means it can be connected now, the rest are coming next.
const SERVICES: [string | null, string, string][] = [
  ["gmail", "Gmail", "Read and search your mail"], ["calendar", "Google Calendar", "Your events and free time"],
  ["drive", "Google Drive", "Find and read your files"], ["github", "GitHub", "Repos, issues, pull requests, notifications"],
  ["apple_calendar", "Apple Calendar", "Calendars on this Mac (iCloud and accounts in Calendar)"], ["outlook", "Outlook", "Microsoft mail and calendar"],
["dropbox", "Dropbox", "Find and read your files"],
  ["notion", "Notion", "Pages you choose to share"],
  ["linkedin", "LinkedIn", "Post as you, only after you say yes (it can't read your feed)"], ["slack", "Slack", "Search and read your messages and channels"],
];
type Conn = { ready: Record<string, boolean>; status: Record<string, { connected: boolean; account: string }>; error?: string };
let conn: Conn | null = null;
const waiting = new Set<string>(); // services whose sign-in is open in the browser
const codes: Record<string, string> = {}; // GitHub's device code, shown while signing in
function renderConnections() {
  if (!conn) send({ type: "connections" });
  const err = conn?.error ? `<div class="item bad-note">${esc(conn.error)}</div>` : "";
  $("#connections").innerHTML = err + SERVICES.map(([id, name, what]) => {
    const st = id && conn?.status[id];
    const sub = st && st.connected ? `Connected as ${esc(st.account)}`
      : id && waiting.has(id) && codes[id] ? `In the browser, enter the code <b class="code">${esc(codes[id])}</b>`
      : id && waiting.has(id) ? "Finish signing in in your browser"
      : what;
    const btn = id === "apple_calendar" && conn && !conn.ready[id] ? '<button type="button" class="btn ghost" disabled>Mac only</button>'
      : !conn ? '<button type="button" class="btn ghost" disabled>…</button>'
      : !id || !conn.ready[id] ? '<button type="button" class="btn ghost" disabled>Soon</button>'
      : waiting.has(id) ? `<button type="button" class="btn ghost" data-on="${id}" title="Open the sign-in page again">Try again</button>`
      : st && st.connected ? `<button type="button" class="btn ghost" data-off="${id}">Disconnect</button>`
      : `<button type="button" class="btn" data-on="${id}">Connect</button>`;
    return `<div class="item"><span class="grow">${name}<div class="sub">${sub}</div></span>${btn}</div>`;
  }).join("");
}
$("#connections").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-on],[data-off]");
  if (!b) return;
  const id = b.dataset.on || b.dataset.off!;
  if (b.dataset.on) waiting.add(id);
  send({ type: b.dataset.on ? "connect" : "disconnect", service: id });
  if (conn) conn.error = undefined;
  renderConnections();
});

// One transition at a time: a toggle pressed mid-glide runs after it, so a half-finished
// opening can't leave its minimum size on the pill (the stretched, empty pill window).
let moving: Promise<void> = Promise.resolve();
const toggle = () => (moving = moving.then(() => (expanded() ? collapse() : expand())).catch(() => {}));

/* ---------- hold-to-dictate (any app) ----------
 * Hold ⌥Space (Alt+Space on Windows) wherever you're typing, speak, let go: Sarvam Dictate
 * cleans it up and the core types it at the cursor (replacing any selected text). Our window
 * never takes focus, so the text lands in the app you were in. */
let dictation: Awaited<ReturnType<typeof record>> | null = null;
let dictStarting = false; // key auto-repeat sends many "Pressed" while the mic opens
async function startDictation() {
  if (dictation || dictStarting) return;
  dictStarting = true;
  body.dataset.dictating = "";
  try {
    dictation = await record(async (wav) => {
      dictation = null;
      if (!wav.size) { delete body.dataset.dictating; return; }
      body.dataset.dictating = "working";
      send({ type: "dictate", audio: await toBase64(wav) });
    }, undefined, true);
  } catch {
    dictation = null; delete body.dataset.dictating;
  }
  dictStarting = false;
}
/* ⌥Esc (Alt+Esc) anywhere: stop what Sightgeist is doing, mid-task. Plain Esc stays the apps'.
 * Both shortcuts can be changed in Settings → Shortcuts. */
$("#stop").addEventListener("click", () => send({ type: "stop" }));
keys.on("stop", (pressed) => { if (pressed) send({ type: "stop" }); });
keys.on("dictate", (pressed) => { if (pressed) startDictation(); else dictation?.stop(); });

/** The ghost in the message box opens the chat from the pill, and goes back to the pill from the chat. */
function modeTitle() {
  const t = `${expanded() ? "Back to the pill" : "Open chat"} (${keys.pretty(keys.shortcut("chat"))})`;
  $("#mode").title = t;
  $("#mode").setAttribute("aria-label", t);
}

/* Settings → Shortcuts: click one, press the new keys (Esc cancels). */
let recording: keys.ShortcutId | null = null;
function renderShortcuts() {
  $("#shortcuts").innerHTML = (Object.keys(keys.DEFS) as keys.ShortcutId[]).map((id) => {
    const d = keys.DEFS[id], cur = keys.shortcut(id);
    return `<div class="setting"><div class="row"><span class="grow">${d.label}<div class="sub">${d.sub}</div></span>` +
      (cur !== d.def ? `<button type="button" class="btn ghost small" data-key-reset="${id}">Reset</button>` : "") +
      `<button type="button" class="keycap${recording === id ? " rec" : ""}" data-key="${id}">` +
      `${recording === id ? "Press the new keys…" : keys.pretty(cur)}</button></div></div>`;
  }).join("") + '<p class="sub" id="shortcut-msg"></p>';
  const chatKeys = keys.pretty(keys.shortcut("chat")), stopKeys = keys.pretty(keys.shortcut("stop"));
  modeTitle();
  $("#collapse").title = `Back to the pill (${chatKeys})`;
  $("#stop").title = `Stop (${stopKeys})`;
  // the tutorial and Get started name the keys too: Ctrl and Alt on Windows, and any the user changed
  document.querySelectorAll<HTMLElement>("[data-keys]").forEach((el) => {
    el.textContent = el.dataset.keys === "stop" ? stopKeys : chatKeys;
  });
}
document.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-key], [data-key-reset]");
  if (!t) return;
  if (t.dataset.keyReset) {
    keys.change(t.dataset.keyReset as keys.ShortcutId, null).finally(renderShortcuts);
    return;
  }
  recording = recording === t.dataset.key ? null : (t.dataset.key as keys.ShortcutId);
  renderShortcuts();
});
window.addEventListener("keydown", async (e) => {
  if (!recording) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code === "Escape" && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) { recording = null; renderShortcuts(); return; }
  const acc = keys.fromEvent(e);
  if (!acc) return;  // only modifiers so far
  const id = recording;
  if (!/^(Command|Control|Alt)\+/.test(acc) && !/^F\d+$/.test(e.code)) {
    $("#shortcut-msg").textContent = isMac ? "Use ⌘, ⌃ or ⌥ with a key (or an F key), so it doesn't get in the way of typing."
      : "Use Ctrl or Alt with a key (or an F key), so it doesn't get in the way of typing.";
    return;
  }
  recording = null;
  let err = "";
  try { await keys.change(id, acc); } catch (x) { err = `Can't use ${keys.pretty(acc)}: ${(x as Error).message}.`; }
  renderShortcuts();
  $("#shortcut-msg").textContent = err;
}, true);
renderShortcuts();

/* ---------- tutorial: every first launch, one hands-on step at a time ---------- */

const TOUR = ["welcome", "account", "key", ...(isMac ? ["perms", "folders"] : []), "mic", "can", "pill", "chat", "phone"];
let tourAt = localStorage.getItem("tourStep") || "welcome";
const tourOn = () => body.dataset.page === "tour";

function renderTour() {
  const i = Math.max(0, TOUR.indexOf(tourAt));
  // Only touch the page when something changed: each repaint makes macOS redraw the blurred glass
  // behind the window, which shows as a flash.
  const dots = TOUR.map((_, n) => `<i class="${n === i ? "on" : n < i ? "done" : ""}"></i>`).join("");
  if ($("#tour-dots").innerHTML !== dots) $("#tour-dots").innerHTML = dots;
  document.querySelectorAll<HTMLElement>(".tour-card").forEach((c) => {
    const on = c.dataset.step === tourAt;
    if (c.classList.contains("on") !== on) c.classList.toggle("on", on);
  });
  const s = lastSettings;
  if (s) {
    $("#tour-acc").classList.toggle("ok", !!s.perms.accessibility);
    $("#tour-scr").classList.toggle("ok", !!s.perms.screen);
  }
  const msg = account?.error ? `⚠️ ${account.error}` : account?.waiting ? finishIn(account) : "";
  if ($("#tour-signin-msg").textContent !== msg) $("#tour-signin-msg").textContent = msg;
}

function tourGo(step: string) {
  tourAt = step;
  localStorage.setItem("tourStep", step);
  renderTour();
}

function tourNext() {
  let i = TOUR.indexOf(tourAt) + 1;
  // Skip steps that are already done (signed in, key from the account, permissions granted).
  const done = (st: string) => (st === "account" && account?.signed_in) || (st === "key" && lastSettings?.key.ok)
    || (st === "perms" && lastSettings?.perms.accessibility && lastSettings?.perms.screen) || (st === "mic" && micOk) || (st === "folders" && localStorage.getItem("folders") === "1");
  while (i < TOUR.length - 1 && done(TOUR[i])) i++;
  tourGo(TOUR[Math.min(i, TOUR.length - 1)]);
}

async function openTour() {
  if (!expanded()) { opening ??= expand(); await opening; opening = null; }
  showPage("tour");
  renderTour();
  send({ type: "settings" });
  clearInterval(setupPoll);  // permissions granted in System Settings tick off by themselves
  setupPoll = window.setInterval(() => { if (tourOn()) send({ type: "settings" }); else clearInterval(setupPoll); }, 2000);
}

document.querySelectorAll<HTMLElement>("#page-tour [data-next]").forEach((b) => b.addEventListener("click", tourNext));
$("#tour-signin").addEventListener("click", () => send({ type: "sign_in" }));
$("#tour-key-save").addEventListener("click", () => {
  const k = $("#tour-key") as HTMLInputElement;
  if (k.value.trim() && send({ type: "set_key", key: k.value.trim() })) { k.value = ""; $("#tour-key-msg").textContent = "Checking…"; }
});
($("#tour-key") as HTMLInputElement).addEventListener("keydown", (e) => { if (e.key === "Enter") $("#tour-key-save").click(); });
document.querySelectorAll<HTMLElement>("#page-tour [data-perm]").forEach((b) => b.addEventListener("click", () => {
  send({ type: "request_perm", which: b.dataset.perm! });
  setTimeout(() => invoke("open_privacy", { pane: b.dataset.perm! }), 600);
  // Back from System Settings: say plainly that the switch only counts after a restart.
  $("#tour-restart-cue").hidden = false;
  $("#tour-restart").classList.add("pulse");
}));
$("#tour-restart").addEventListener("click", () => {
  tourGo(isMac ? "folders" : "mic");  // after the restart, carry on from the next step
  localStorage.setItem("tourResume", "1");
  invoke("restart_app");
});
$("#tour-folders").addEventListener("click", () => {
  $("#tour-folders-msg").textContent = "Answer the pop-ups from your Mac…";
  send({ type: "ask_folders" });
});
$("#tour-mic").addEventListener("click", async () => {
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } });
    st.getTracks().forEach((t) => t.stop());
    micOk = true; localStorage.setItem("mic", "1");
  } catch {
    invoke("open_privacy", { pane: "microphone" });
    return;
  }
  tourNext();
});
// Hands-on: the pill step finishes when a request from the pill is answered.
$("#tour-pill").addEventListener("click", async () => {
  localStorage.setItem("tourWatch", "pill");
  await collapse();
  input.placeholder = "Try: open YouTube and search lofi";
  emitTo("overlay", "draw", { kind: "note", id: "tour-hint",
    text: "**Your turn:** type `open YouTube and search lofi` in the pill below and press Return. I'll bring the tutorial back when I'm done." });
});
$("#tour-chat").addEventListener("click", () => {
  localStorage.setItem("tourWatch", "chat");
  showPage("chat");
  send({ type: "prompt", text: "Remind me in 2 minutes to stretch", mode: "persistent", speak: speaking() });
  bubble("user", "Remind me in 2 minutes to stretch");
});
$("#tour-done").addEventListener("click", () => {
  localStorage.setItem("tour", "done");
  localStorage.setItem("setup", "done");
  localStorage.removeItem("tourStep");
  clearInterval(setupPoll);
  showPage("chat");
});
$("#tour-again").addEventListener("click", () => { tourGo("welcome"); openTour(); });

/** A reply arrived: if the tutorial was waiting for the user to try something, move it on. */
function tourSawReply(fromPill: boolean) {
  const w = localStorage.getItem("tourWatch");
  if (!w || (w === "pill") !== fromPill) return;
  localStorage.removeItem("tourWatch");
  tourGo(w === "pill" ? "chat" : "phone");
  emitTo("overlay", "remove", "tour-hint");
  // let them see what happened first, then carry on with the tutorial
  setTimeout(() => openTour(), w === "pill" ? 3500 : 2500);
}

/* ---------- chat log ---------- */

// What Sarvam Vision saw stays in the message for the model; the chat shows the picture instead.
const SEEN = /\n*\[The user attached (\d+) picture\(s\)\. Sarvam's vision model read them:[\s\S]*\]\s*$/;
function userText(text: string, pics: string[]): string {
  const n = (text.match(SEEN) || [])[1];
  const old = text.match(/^🖼 ×(\d+) /);
  text = text.replace(SEEN, "").replace(/^🖼 ×\d+ /, "");
  return !pics.length && (n || old) ? `🖼 ×${n || old![1]} ${text}` : text;
}

function bubble(role: "user" | "assistant", text: string, via?: string, pics: string[] = []) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  if (role === "assistant") el.innerHTML = md(text);
  else {
    pics = pics.filter((u) => typeof u === "string" && u.startsWith("data:image/"));
    text = userText(text, pics);
    if (pics.length) {
      el.classList.add("with-pics");
      const box = document.createElement("div");
      box.className = "pics";
      for (const u of pics) {
        const i = document.createElement("img");
        i.src = u; i.alt = "Picture you sent";
        box.append(i);
      }
      el.append(box);
      if (text) { const t = document.createElement("div"); t.className = "txt"; t.textContent = text; el.append(t); }
    } else el.textContent = text;
  }
  if (via) { el.dataset.via = via; el.title = via === "cv" ? "From the pill" : via === "phone" ? "From your phone or the web" : ""; }
  log.querySelector(".typing")?.remove();
  log.append(el);
  try { if (calling) callCaption(role, text); } catch { /* a bubble before the call code has loaded */ }
  log.scrollTop = log.scrollHeight;
}

/** A reply of a few short paragraphs reads better as separate bubbles, like a person texting.
 *  Lists, code, tables and long answers stay in one. */
function shortParts(text: string): string[] {
  const parts = text.trim().split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const plain = (p: string) => p.length <= 320 && !/^(\s*[-*•]|\s*\d+[.)]|#|```|\|)/m.test(p);
  return parts.length >= 2 && parts.length <= 4 && parts.every(plain) ? parts : [text];
}

/** Background jobs show as a small line in the chat: "◌ Laptops under ₹80k" while running,
 *  "✓ …" when done (click it to show the file). */
const chips = new Map<string, HTMLElement>();
function taskChip(title: string, state: "running" | "done", files: string[]) {
  let el = chips.get(title);
  if (!el) {
    el = document.createElement("div");
    el.className = "task-chip";
    log.querySelector(".typing")?.remove();
    log.append(el);
    chips.set(title, el);
  }
  el.classList.toggle("done", state === "done");
  el.textContent = `${state === "done" ? "✓" : "◌"} ${title}${state === "done" ? "" : " · in the background"}`;
  if (state === "done") {
    chips.delete(title);
    if (files.length) {
      el.classList.add("link");
      el.title = "Show the file";
      el.addEventListener("click", () => openPath(files[0]).catch(() => {}));
    }
  }
  log.scrollTop = log.scrollHeight;
}

/** Proactive Persistent mode: Sightgeist speaks first (a meeting soon, important mail, the morning brief). */
function nudgeCard(n: Extract<CoreEvent, { type: "nudge" }>) {
  const el = document.createElement("div");
  el.className = `msg assistant nudge ${n.kind}`;
  const head = document.createElement("b");
  head.textContent = n.title;
  el.append(head);
  if (n.text) {
    const t = document.createElement("div");
    t.className = "nudge-text";
    t.innerHTML = md(n.text);
    el.append(t);
  }
  if (n.actions.length) {
    const row = document.createElement("div");
    row.className = "chips nudge-acts";
    for (const a of n.actions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = a.label;
      btn.addEventListener("click", () => {
        if (a.url) { openUrl(a.url).catch(() => {}); return; }
        if (a.prompt && send({ type: "prompt", text: a.prompt, mode: "persistent", speak: speaking() })) {
          bubble("user", a.prompt, "persistent");
          row.remove();
        }
      });
      row.append(btn);
    }
    el.append(row);
  }
  log.querySelector(".typing")?.before(el) ?? log.append(el);
  log.scrollTop = log.scrollHeight;
}

function typing(on: boolean) {
  log.querySelector(".typing")?.remove();
  if (!on) return;
  const el = document.createElement("div");
  el.className = "msg assistant typing";
  el.innerHTML = "<i></i><i></i><i></i>";
  log.append(el);
  log.scrollTop = log.scrollHeight;
}

// New chat: an example prompt fills the box, ready to send (or edit first)
document.querySelector(".chips [data-rec]")?.addEventListener("click", () => { toggleMeeting(); });
document.querySelectorAll<HTMLElement>(".chips [data-ask]").forEach((b) => b.addEventListener("click", () => {
  input.value = b.dataset.ask!;
  input.focus();
}));

/* ---------- meeting recorder: pieces go to the core as they come, notes come back ---------- */

let meeting: { id: string; stop: () => void; started: number; timer: number } | null = null;
const recBtn = $<HTMLButtonElement>("#rec");
const recLabel = $("#rec-label");
const meetingCards = new Map<string, HTMLElement>();

function meetingCard(id: string, title: string, text = "") {
  let el = meetingCards.get(id);
  if (!el) {
    el = document.createElement("div");
    el.className = "msg assistant nudge meeting-notes";
    meetingCards.set(id, el);
    log.append(el);
  }
  el.innerHTML = `<b></b>${text ? '<div class="nudge-text"></div>' : ""}`;
  el.querySelector("b")!.textContent = title;
  if (text) el.querySelector(".nudge-text")!.innerHTML = md(text);
  log.scrollTop = log.scrollHeight;
  return el;
}

async function toggleMeeting() {
  if (meeting) {
    const m = meeting;
    meeting = null;
    clearInterval(m.timer);
    m.stop();  // sends the last piece
    delete body.dataset.recording;
    recLabel.textContent = "Record meeting";
    recBtn.title = "Record a meeting or lecture: notes with who said what";
    setTimeout(() => send({ type: "meeting_end", id: m.id }), 300);
    meetingCard(m.id, "Making notes…", "Transcribing with speaker labels. This takes about a minute per half hour.");
    return;
  }
  const id = `m${Date.now()}`;
  try {
    const rec = await recordLong(async (wav, seq) => {
      send({ type: "meeting_piece", id, seq, audio: await toBase64(wav) });
    });
    const started = Date.now();
    const timer = window.setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      recLabel.textContent = `Stop · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      if (s >= 2 * 3600) toggleMeeting();  // Sarvam's limit per recording
    }, 1000);
    meeting = { id, stop: rec.stop, started, timer };
    body.dataset.recording = "";
    recLabel.textContent = "Stop · 0:00";
    recBtn.title = "Stop recording and make the notes";
    showPage("chat");
    meetingCard(id, "🔴 Recording", "Everything your microphone hears is recorded, including the other side of a call on speakers. Press Stop for notes.");
  } catch {
    bubble("assistant", isMac
      ? "I couldn't use the microphone. Allow it for Sightgeist in System Settings → Privacy & Security → Microphone."
      : "I couldn't use the microphone. Allow it in Settings → Privacy & security → Microphone, and check one is turned on in Sound settings.");
  }
}
recBtn.addEventListener("click", () => { toggleMeeting(); });

/* ---------- core ---------- */

let audio: HTMLAudioElement | null = null;
let needKey = false;

const send = connectCore((e) => {
  switch (e.type) {
    case "status":
      if (e.state === "thinking") body.dataset.thinking = "";
      else {
        delete body.dataset.thinking; emitTo("overlay", "cursor-hide");
        tourSawReply(!expanded());  // a task that ended without a reply still counts
        if (input.placeholder.includes(" · ") || input.placeholder.startsWith("● "))
          input.placeholder = restingHint();
      }
      typing(e.state === "thinking");
      break;
    case "reply":
      if (e.background) bubble("assistant", e.text.replace(/^\*\*Done in the background: [^*]*\*\*\s*/, ""));
      else for (const part of shortParts(e.text)) bubble("assistant", part);
      tourSawReply(!expanded());
      // (in the pill the core already drew it as a note: see "shown")
      break;
    case "background": taskChip(e.title, e.state, e.files || []); break;
    case "draw": {
      // A note popping up (an offer like "Want me to summarise…?") must not take the keyboard:
      // if the user was typing in the pill, give it back, or their Enter goes nowhere.
      const typing = document.hasFocus() && document.activeElement === input;
      emitTo("overlay", "draw", e.mark);
      if (typing) for (const ms of [120, 400]) setTimeout(() => {
        if (!document.hasFocus()) win.setFocus().then(() => input.focus()).catch(() => {});
      }, ms);
      break;
    }
    case "meeting_status": meetingCard(e.id, e.error ? "⚠️ Meeting notes" : "Making notes…", e.text); break;
    case "meeting_notes": {
      const el = meetingCard(e.id, `📝 Notes · ${e.minutes} min`, e.text);
      const row = document.createElement("div");
      row.className = "chips nudge-acts";
      const open = document.createElement("button");
      open.type = "button"; open.textContent = "Open with transcript";
      open.addEventListener("click", () => openPath(e.path).catch(() => {}));
      row.append(open);
      el.append(row);
      meetingCards.delete(e.id);
      break;
    }
    case "engine": askEngine(e as unknown as EngineAsk).then((r) => send({ type: "engine_result", ...r })); break;
    case "nudge":
      nudgeCard(e);
      if (e.urgent) ringMe(e.title, e.text || "");
      if (!expanded() && !e.quiet) {  // in the pill: the eye glows blue until the chat is opened
        body.dataset.nudge = e.urgent ? "urgent" : "";
        input.placeholder = `🔔 ${e.title}`;
        if (e.urgent) win.isVisible().then((v) => { if (!v) win.show(); }).catch(() => {});
      }
      break;
    case "cursor": emitTo("overlay", "cursor", e); lookTarget((e as any).x, (e as any).y); break;
    case "task":  // the running task's name, like "Play 2048 autonomously"
      taskName = (e as any).title || "";
      if ("thinking" in body.dataset && taskName) input.placeholder = `● ${taskName}`;
      break;
    case "folders": {
      const ok = (e as any).ok as Record<string, boolean>;
      const missing = Object.keys(ok).filter((k) => !ok[k]);
      localStorage.setItem("folders", missing.length ? "" : "1");
      if (!missing.length) tourNext();
      else $("#tour-folders-msg").textContent = `No access to ${missing.join(", ")}. You can turn it on later in System Settings → Privacy & Security → Files & Folders.`;
      break;
    }
    case "queued": flash(`Next: ${(e as any).text}`); break;
    case "steps": {  // the planner's steps, shown in the pill as "2/5 · open Gmail"
      // A step written as a tool call ('note {"text":"…"}') shows just its words.
      const step = String(e.steps[e.at] ?? "").replace(/^\w+\s*\{.*?"(?:text|title|task)"\s*:\s*"([^"]*)".*$/, "$1");
      input.placeholder = `${e.at + 1}/${e.steps.length} · ${step.length > 48 ? step.slice(0, 47) + "…" : step}`;
      break;
    }
    case "ink": emitTo("overlay", "ink", e.visible); break;
    case "update": emitTo("overlay", "update", e.patch); break;
    case "remove": emitTo("overlay", "remove", e.id); break;
    case "clear": emitTo("overlay", "clear"); break;
    case "transcript":
      if (!("thinking" in body.dataset)) input.placeholder = restingHint();
      if ((e as any).route === "steer" || (e as any).route === "side") flash(`↳ ${e.text}`);
      if ((e as any).typed) break;  // already shown when it was sent
      if (e.text.trim() && (openMic || calling)) {  // talked over it: stop speaking and listen
        speechQueue.length = 0; audio?.pause();
      }
      if (e.text.trim()) bubble("user", e.text, mode());
      else say("I didn't catch that. Try again?");
      break;
    case "speak": {
      // A reply comes sentence by sentence: the first replaces whatever was playing, the rest queue.
      const clip = new Audio(`data:audio/${e.format};base64,${e.audio}`);
      if (!e.queue) { speechQueue.length = 0; audio?.pause(); audio = null; }
      speechQueue.push(clip);
      if (!audio || audio.ended || audio.paused) playNext();
      break;
    }
    case "settings":
      lastSettings = e as unknown as Settings;
      renderSettings(lastSettings);
      if (body.dataset.page === "setup") renderSetup(lastSettings);
      if (tourOn()) renderTour();
      break;
    case "account":
      account = e as unknown as Account;
      renderAccount();
      if (tourOn()) { renderTour(); if (account.signed_in && tourAt === "account") tourNext(); }
      break;
    case "va_start": vaStart((e as any).key, (e as any).context); break;
    case "history": {  // at launch: the account's recent conversation, if this window's chat is still empty
      if (log.querySelector(".msg")) break;
      for (const m of (e as any).messages as { role: "user" | "assistant"; text: string; kind: string; title: string; device: string; pics?: string[] }[]) {
        if (m.kind === "nudge") bubble("assistant", m.title ? `**${m.title}**\n\n${m.text}` : m.text);
        else bubble(m.role, m.text, m.role === "user" && m.device && !["mac", "windows", "app"].includes(m.device) ? "phone" : undefined, m.pics || []);
      }
      break;
    }
    case "cloud_message":  // said on the phone or the web: the same conversation shows here
      bubble((e as any).role, (e as any).text, (e as any).role === "user" ? "phone" : undefined, (e as any).pics || []);
      break;
    case "dictated": delete body.dataset.dictating; break;
    case "stopped": emitTo("overlay", "clear"); break;
    case "connections": conn = e as unknown as Conn; waiting.clear(); renderConnections(); break;
    case "connect_code": codes[(e as any).service] = (e as any).code; renderConnections(); break;
    case "need_key":
      // First launch of a downloaded app: no key yet. The next thing typed is the key,
      // sent straight to the core and never shown as a chat bubble.
      needKey = true;
      input.type = "password";  // a key pasted into the box isn't shown in the clear
      input.placeholder = "Paste your Sarvam API key";
      if (tourOn()) $("#tour-key-msg").textContent = "Sarvam didn't accept that key. Copy it again from the dashboard.";
      else if (localStorage.getItem("tour") !== "done") openTour();
      else if (localStorage.getItem("setup") !== "done") openSetup();
      else say("Paste your Sarvam API key to start (get one free at dashboard.sarvam.ai). It stays on this computer.");
      break;
    case "key_saved":
      needKey = false;
      input.type = "text";
      input.placeholder = restingHint();
      if (body.dataset.page === "setup") send({ type: "settings" });
      else if (tourOn()) { $("#tour-key-msg").textContent = ""; send({ type: "settings" }); if (tourAt === "key") tourNext(); }
      else if (body.dataset.page === "settings") {  // saved from Settings: say so right there
        keyNote = "New key saved ✓";
        $("#key-status").textContent = keyNote;
        setTimeout(() => { keyNote = ""; send({ type: "settings" }); }, 3000);
      }
      else say("Key saved. Ask me anything!");
      break;
    case "key_rejected": {  // not shaped like a key (a sentence typed by mistake): nothing was saved
      const m = "That doesn't look like a Sarvam key. Copy it again from \"API Keys\" at dashboard.sarvam.ai.";
      if (tourOn()) $("#tour-key-msg").textContent = m;
      else if (body.dataset.page === "settings") {
        keyNote = m;
        $("#key-status").textContent = m;
        setTimeout(() => { keyNote = ""; send({ type: "settings" }); }, 5000);
      } else say(m);
      break;
    }
    case "error":
      if (expanded()) bubble("assistant", `⚠️ ${e.message}`);
      else emitTo("overlay", "draw", { kind: "note", id: "error", text: `⚠️ ${e.message}` });
      break;
  }
}, (up, sendNow) => {
  if (up) {
    delete body.dataset.offline;
    sendNow({ type: "hello", screen: [screen.width, screen.height], voice: localStorage.getItem("voice") });
    reportBox();
    sendNow({ type: "connections" }); // a request made before the link was up was dropped
    if (!everUp && (localStorage.getItem("tour") !== "done" || localStorage.getItem("tourResume"))) {
      localStorage.removeItem("tourResume");
      openTour();  // first launch (or back from the permission restart): the tutorial
    } else if (!everUp && localStorage.getItem("setupResume")) {
      localStorage.removeItem("setupResume");
      openSetup();
    }
    everUp = true;
  } else body.dataset.offline = "";
});

/** At launch the core takes a few seconds to start: say so instead of "isn't running". */
const bootedAt = Date.now();
let everUp = false;
const downMsg = () => (!everUp && Date.now() - bootedAt < 45_000
  ? "Starting up… try again in a few seconds."
  : "I can't reach my engine. Quit Sightgeist and open it again.");

/* Pictures: paste or drop one into the box; it goes with the next message to the vision model. */
let pictures: string[] = [];
let thumbs: string[] = [];  // small copies that sync with the message, for the phone and the web
const chip = document.createElement("span");
chip.className = "pic-chip";
chip.hidden = true;
chip.title = "Remove the pictures";
chip.setAttribute("role", "button");
chip.addEventListener("click", () => { pictures = []; thumbs = []; showChip(); });
form.insertBefore(chip, input);
function showChip() {
  chip.hidden = !pictures.length;
  chip.replaceChildren(...thumbs.map((u) => { const i = document.createElement("img"); i.src = u; i.alt = ""; return i; }));
  if (pictures.length) chip.append(" ✕");
  chip.setAttribute("aria-label", `${pictures.length} picture${pictures.length === 1 ? "" : "s"} attached, click to remove`);
}
function thumb(url: string): Promise<string> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 320 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      done(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => done("");
    img.src = url;
  });
}
function shrink(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      done(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = fail;
    img.src = URL.createObjectURL(file);
  });
}
async function addPictures(files: File[]) {
  for (const f of files.filter((f) => f.type.startsWith("image/")).slice(0, 4 - pictures.length)) {
    try { const u = await shrink(f); pictures.push(u); thumbs.push(await thumb(u)); } catch {}
  }
  showChip();
  input.focus();
}
input.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.some((f) => f.type.startsWith("image/"))) { e.preventDefault(); addPictures(files); }
});
form.addEventListener("dragover", (e) => e.preventDefault());
form.addEventListener("drop", (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) { e.preventDefault(); addPictures(files); }
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text && !pictures.length) return;
  if (needKey) {  // the key goes to the core only: no bubble, no history
    if (send({ type: "set_key", key: text })) input.value = "";
    return;
  }
  const images = pictures, small = thumbs.filter(Boolean);
  if (send({ type: "prompt", text, mode: mode(), speak: speaking(), ...(images.length ? { images, thumbs: small } : {}) })) {
    input.value = "";
    pictures = []; thumbs = []; showChip();
    bubble("user", text || (images.length ? "" : "What is this?"), mode(), small);
  } else if (expanded()) {
    bubble("assistant", downMsg());
  } else {
    emitTo("overlay", "draw", { kind: "note", id: "error", text: downMsg() });
  }
});

/* ---------- controls ---------- */

$("#close").addEventListener("click", () => { emitTo("overlay", "clear"); win.hide(); });
// Windows has no Dock: the pill comes back from its icon in the tray (by the clock).
if (!isMac) $("#close").title = "Hide (click Sightgeist in the tray, by the clock, to bring it back)";
$("#mode").addEventListener("click", toggle);
$("#collapse").addEventListener("click", () => { if (expanded()) toggle(); });
$("#widen").addEventListener("click", () => { moving = moving.then(toggleWide).catch(() => {}); });
/* ---------- speaker: read every reply aloud, or only when asked ---------- */

const speakerBtn = $<HTMLButtonElement>("#speaker");
const speechQueue: HTMLAudioElement[] = [];
function playNext() {
  audio = speechQueue.shift() ?? null;
  if (!audio) { delete body.dataset.talking; return; }
  body.dataset.talking = "";  // the voice-mode ghost talks along
  audio.onpause = () => { if (audio && !audio.ended) delete body.dataset.talking; };
  audio.onended = playNext;
  audio.play().catch(playNext);
}
const speaking = () => "speak" in body.dataset;
function setSpeaking(on: boolean) {
  if (on) body.dataset.speak = ""; else { delete body.dataset.speak; speechQueue.length = 0; audio?.pause(); }
  speakerBtn.setAttribute("aria-pressed", String(on));
  speakerBtn.title = on ? "Reading replies aloud (click to mute)" : "Muted: replies are read aloud only when you ask";
  localStorage.setItem("speak", on ? "1" : "");
}
setSpeaking(localStorage.getItem("speak") === "1");
speakerBtn.addEventListener("click", () => setSpeaking(!speaking()));

/* ---------- voice: tap the mic, speak, it stops on silence ---------- */

let rec: Recording | null = null;
let taskName = "";

/** A short line in the pill for a moment ("↳ go faster" folded into the task), then back. */
function flash(text: string) {
  const before = input.placeholder;
  input.placeholder = text.length > 50 ? text.slice(0, 49) + "…" : text;
  setTimeout(() => { if (input.placeholder.startsWith(text.slice(0, 10)))
    input.placeholder = "thinking" in body.dataset && taskName ? `● ${taskName}` : before; }, 2200);
}

function say(text: string) {
  if (expanded()) bubble("assistant", text);
  else emitTo("overlay", "draw", { kind: "note", id: "error", text });
}

async function startListening() {
  speechQueue.length = 0; audio?.pause(); // talking over Sightgeist interrupts it
  try {
    rec = await record(async (wav) => {
      rec = null;
      delete body.dataset.listening;
      if (!wav.size) { input.placeholder = restingHint(); return; } // said nothing
      input.placeholder = "Transcribing…";
      if (!send({ type: "audio", audio: await toBase64(wav), filename: "speech.wav", mode: mode(), speak: speaking() }))
        say(downMsg());
    }, (rms) => body.style.setProperty("--level", String(Math.min(1, rms * 12))));
    body.dataset.listening = "";
    input.placeholder = "Listening… (hold the mic for voice mode)";
  } catch (err) {
    rec = null;
    const e = err as Error;
    if (e?.name === "NotFoundError")
      say(isMac ? "I can't find a microphone. Plug one in, or pick one in System Settings → Sound → Input, then tap the mic again."
                : "I can't find a microphone. Plug one in, or turn one on in Settings → System → Sound → Input, then tap the mic again.");
    else if (isMac)
      say("I can't use the microphone. Open System Settings → Privacy & Security → Microphone, turn on Sightgeist, then tap the mic again.");
    else
      say(`I can't use the microphone. Check Settings → Privacy & security → Microphone ("Let desktop apps access your microphone") and that a microphone is turned on in Sound settings.`);
    // Running from a terminal (dev), macOS asks on the terminal's behalf: `tccutil reset Microphone`
    // for that terminal, then restart, makes it ask again.
    console.error(err);
  }
}

/* The mic: click = say one thing. Hold it (a ring fills for HOLD_MS) = voice mode: it keeps
 * listening, every phrase goes to the core (which works out whether it was meant for Sightgeist,
 * and mid-task folds it into the task) and every reply is spoken. */
const HOLD_MS = 600;
let holdTimer = 0, held = false;
const mic = $("#mic");
mic.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || openMic) return;
  held = false;
  body.dataset.holding = "";
  holdTimer = window.setTimeout(() => { held = true; delete body.dataset.holding; setOpenMic(true); }, HOLD_MS);
});
const cancelHold = () => { clearTimeout(holdTimer); delete body.dataset.holding; };
mic.addEventListener("pointerup", cancelHold);
mic.addEventListener("pointerleave", cancelHold);
mic.addEventListener("click", () => {
  if (held) { held = false; return; }  // the hold already turned voice mode on
  if (openMic) return setOpenMic(false);  // a click in voice mode leaves it
  rec ? rec.stop() : startListening();
});

/* Call: a hands-free conversation in Persistent mode. Bulbul (default): Saaras hears, Sightgeist
 * answers with its memory and tools, Bulbul speaks. Voice Agents (Settings): Sarvam's real-time agent. */
let calling = false;
let callMuted = false;
let callStart = 0;
/* The call screen: covers the chat while a call is on. A big ghost that ripples with your voice
 * and glows while it speaks, what it's doing, the last line said, and Mute / End / Transcript. */
const callScreen = document.createElement("div");
callScreen.className = "callscreen";
callScreen.innerHTML =
  `<div class="who"><span class="name">Sightgeist</span><span class="time">0:00</span></div>` +
  `<div class="orb"><span class="ring"></span><span class="ring two"></span>${$("#mode .ghost-mark").outerHTML}</div>` +
  `<div class="state">Connecting…</div>` +
  `<div class="caption"></div>` +
  `<div class="controls">` +
  `<label><button type="button" class="c-mute" aria-label="Mute" title="Mute your mic"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/><path class="slash" d="M4 4l16 16"/></svg></button><span>Mute</span></label>` +
  `<label><button type="button" class="c-end" aria-label="End call" title="End the call"><svg viewBox="0 0 24 24"><path d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>End</span></label>` +
  `<label><button type="button" class="c-log" aria-label="Show transcript" title="Show what was said"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button><span>Transcript</span></label>` +
  `</div>`;
$("#chat").appendChild(callScreen);
const callState = () => {
  const what = callMuted ? "Muted" : "talking" in body.dataset ? "Speaking"
    : "listening" in body.dataset ? "Listening" : "thinking" in body.dataset ? "Thinking…"
    : input.placeholder === "Transcribing…" ? "Got it…" : "Your turn";
  callScreen.querySelector(".state")!.textContent = what;
};
new MutationObserver(callState).observe(body, { attributes: true, attributeFilter: ["data-talking", "data-listening", "data-thinking"] });
/** The last thing said on the call, under the ghost. */
function callCaption(role: string, text: string) {
  const c = callScreen.querySelector<HTMLElement>(".caption")!;
  const plain = text.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
  c.textContent = plain.length > 160 ? plain.slice(0, 159) + "…" : plain;
  c.dataset.who = role === "user" ? "You" : "Sightgeist";
}
callScreen.querySelector(".c-end")!.addEventListener("click", () => setCall(false));
callScreen.querySelector(".c-log")!.addEventListener("click", () => {
  if ("calllog" in body.dataset) delete body.dataset.calllog;
  else { body.dataset.calllog = ""; requestAnimationFrame(() => log.scrollTo({ top: log.scrollHeight })); }
});
callScreen.querySelector(".c-mute")!.addEventListener("click", () => {
  callMuted = !callMuted;
  if (callMuted) { body.dataset.callmuted = ""; rec?.cancel(); rec = null; delete body.dataset.listening; }
  else delete body.dataset.callmuted;
  callScreen.querySelector(".c-mute + span")!.textContent = callMuted ? "Unmute" : "Mute";
  const mute = callScreen.querySelector<HTMLElement>(".c-mute")!;
  mute.setAttribute("aria-label", callMuted ? "Unmute" : "Mute");
  mute.title = callMuted ? "Unmute your mic" : "Mute your mic";
  callState();
});
let callTick: number | undefined;
let vaStop: (() => Promise<void>) | null = null;
let vaLines: { role: string; text: string }[] = [];
const useVa = () => localStorage.getItem("callEngine") === "voice_agents" && !!vaIds();
function setCall(on: boolean) {
  if (on && localStorage.getItem("callEngine") === "voice_agents" && !vaIds())
    bubble("assistant", "Voice Agents needs your agent's org, workspace and app ids in Settings, so this call uses Bulbul.");
  if (on && useVa()) { vaLines = []; send({ type: "va_call", on: true }); }  // the core answers with va_start
  calling = on;
  if (on) body.dataset.calling = ""; else delete body.dataset.calling;
  $("#call").title = on ? "Hang up" : "Call Sightgeist (hands-free)";
  clearInterval(callTick);
  if (on) {
    if (!expanded()) { body.dataset.page = "chat"; toggle(); }  // a call happens in the chat
    else if (body.dataset.page !== "chat") showPage("chat");  // so Transcript has the chat to show
    callStart = Date.now();
    callMuted = false; delete body.dataset.callmuted; delete body.dataset.calllog;
    callScreen.querySelector(".c-mute + span")!.textContent = "Mute";
    callScreen.querySelector(".c-mute")!.setAttribute("aria-label", "Mute");
    (callScreen.querySelector(".c-mute") as HTMLElement).title = "Mute your mic";
    callScreen.querySelector(".caption")!.textContent = "";
    callState();
    const show = () => {
      const s = Math.floor((Date.now() - callStart) / 1000);
      callScreen.querySelector(".time")!.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    show();
    callTick = window.setInterval(show, 1000);
    if (!useVa()) { openMic = true; body.dataset.openmic = ""; micLoop(); }
  } else {
    if (vaStop) { vaStop().catch(() => {}); vaStop = null; send({ type: "va_call", on: false, transcript: vaLines }); }
    openMic = false; delete body.dataset.openmic;
    rec?.cancel(); rec = null; delete body.dataset.listening;
    if (audio && !audio.paused) audio.pause();
    input.placeholder = restingHint();
  }
}
$("#call").addEventListener("click", () => setCall(!calling));

/* Sightgeist calls you (Settings → Let Sightgeist call me, off by default): an urgent reminder or a
 * meeting about to start rings like a phone call. Answer and it says it aloud on a call; decline,
 * or let it ring out after 30 s, and it stays the card it already is in the chat. */
const ringToggle = $("#ring-toggle") as HTMLInputElement;
ringToggle.checked = localStorage.getItem("ringMe") === "1";
ringToggle.addEventListener("change", () => localStorage.setItem("ringMe", ringToggle.checked ? "1" : "0"));
const incoming = document.createElement("div");
incoming.className = "incoming";
incoming.innerHTML =
  `<div class="who"><span class="name">Sightgeist</span><span class="time">is calling you</span></div>` +
  `<div class="orb"><span class="ring"></span><span class="ring two"></span>${$("#mode .ghost-mark").outerHTML}</div>` +
  `<div class="what"></div>` +
  `<div class="controls">` +
  `<label><button type="button" class="c-decline" aria-label="Decline" title="Decline (Esc)"><svg viewBox="0 0 24 24"><path d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>Decline</span></label>` +
  `<label><button type="button" class="c-answer" aria-label="Answer" title="Answer (Return)"><svg viewBox="0 0 24 24"><path d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>Answer</span></label>` +
  `</div>`;
$("#chat").appendChild(incoming);
let ringing: { title: string; text: string } | null = null;
let ringStop: (() => void) | null = null;
/** A soft two-tone ring, every 3 s, made in the page (no sound file). */
function ringtone(): () => void {
  const ctx = new AudioContext();
  const beep = (at: number, f: number) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f; o.type = "sine";
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.18, at + 0.03); g.gain.linearRampToValueAtTime(0, at + 0.35);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.4);
  };
  const ring = () => { const t = ctx.currentTime; beep(t, 880); beep(t + 0.42, 660); beep(t + 1.0, 880); beep(t + 1.42, 660); };
  ring();
  const id = window.setInterval(ring, 3000);
  return () => { clearInterval(id); ctx.close().catch(() => {}); };
}
function ringMe(title: string, text: string) {
  if (calling || ringing || localStorage.getItem("ringMe") !== "1") return;
  ringing = { title, text };
  incoming.querySelector(".what")!.textContent = title;
  body.dataset.ringing = "";
  win.isVisible().then((v) => { if (!v) win.show(); }).catch(() => {});
  if (!expanded()) toggle();
  ringStop = ringtone();
  const missed = window.setTimeout(() => endRing(), 30000);
  const prev = ringStop;
  ringStop = () => { clearTimeout(missed); prev(); };
}
function endRing() {
  ringStop?.(); ringStop = null; ringing = null;
  delete body.dataset.ringing;
  if (!calling) input.focus();
}
incoming.querySelector(".c-decline")!.addEventListener("click", endRing);
incoming.querySelector(".c-answer")!.addEventListener("click", () => {
  const r = ringing;
  endRing();
  if (!r) return;
  setCall(true);
  const line = r.text ? `${r.title.replace(/^\W+\s*/, "")}. ${r.text}` : r.title.replace(/^\W+\s*/, "");
  callCaption("assistant", line);
  send({ type: "say", text: line });
});
async function vaStart(key: string, context: string) {
  try {
    vaStop = await startVoiceAgent(key, vaIds()!, context, (role, text) => {
      vaLines.push({ role, text });
      bubble(role, text, role === "user" ? "call" : undefined);
    }, () => { if (calling) setCall(false); });
  } catch (err) {
    bubble("assistant", `Voice Agents couldn't start the call (${(err as Error)?.message || err}).`);
    setCall(false);
  }
}

let openMic = false;
function setOpenMic(on: boolean) {
  openMic = on;
  localStorage.setItem("openMic", on ? "1" : "");
  if (on) body.dataset.openmic = ""; else delete body.dataset.openmic;
  const sw = document.getElementById("openmic-toggle") as HTMLInputElement | null;
  if (sw) sw.checked = on;
  mic.title = on ? "Voice mode: just talk (click to leave)" : "Click to talk · hold for voice mode";
  if (!calling) input.placeholder = on ? "Voice mode: just talk" : restingHint();
  if (on) { rec?.cancel(); rec = null; micLoop(); } else { rec?.cancel(); rec = null; delete body.dataset.listening; }
  ghostShape();
}

/* Voice mode in the pill: the pill turns into just the ghost, floating, listening and talking.
 * Click it to leave voice mode; ⌘. still opens the chat. */
const GHOST = { w: 240, h: 150 };
let ghostOn = false;
const ghost = document.createElement("div");
ghost.className = "voice-ghost";
ghost.innerHTML = `<div class="spirit">${$("#mode .ghost-mark").outerHTML}<span class="shadow"></span></div>` +
  `<div class="status"><span class="dot"></span><span class="what">Say something</span>` +
  `<button type="button" class="exit" title="Leave voice mode" aria-label="Leave voice mode">` +
  `<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div>`;
stage.appendChild(ghost);
ghost.querySelector(".exit")!.addEventListener("click", () => setOpenMic(false));
/** The line under the ghost: what it's doing right now. */
function ghostStatus() {
  const what = "talking" in body.dataset ? "Speaking"
    : "listening" in body.dataset ? "Listening"
    : "thinking" in body.dataset ? (input.placeholder.replace(/^● /, "") || "Working")
    : input.placeholder === "Transcribing…" ? "Got it…" : "Say something";
  ghost.querySelector(".what")!.textContent = what.length > 34 ? what.slice(0, 33) + "…" : what;
}
new MutationObserver(ghostStatus).observe(body, { attributes: true, attributeFilter: ["data-talking", "data-listening", "data-thinking"] });
new MutationObserver(ghostStatus).observe(input, { attributes: true, attributeFilter: ["placeholder"] });
function ghostShape() {
  const want = openMic && !expanded() && !calling;
  if (want === ghostOn) return;
  ghostOn = want;
  moving = moving.then(async () => {
    const r = await currentRect();
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    if (want) measureBar();
    body.dataset.jump = "";
    await frames(1);
    if (want) body.dataset.ghost = ""; else delete body.dataset.ghost;
    const size = want ? GHOST : PILL;
    ghostStatus();
    await jumpTo({ x: cx - size.w / 2, y: cy - size.h / 2, ...size });
    delete body.dataset.jump;
    (want ? ghost : form).animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }],
                                  { duration: 320, easing: "cubic-bezier(.3, 1.4, .5, 1)" });
    reportBox();
  }).catch(() => {});
}

async function micLoop() {
  while (openMic) {
    if (calling && callMuted) { await new Promise((r) => setTimeout(r, 200)); continue; }
    // It keeps listening while it talks, so "stop" or "faster" can cut in: echo cancellation takes its
    // own voice out of the mic (other audio dips meanwhile, as on a phone call), and the core drops
    // anything that still repeats the reply.
    let wav: Blob;
    try {
      wav = await new Promise<Blob>((resolve, reject) => {
        record(resolve, (rms) => body.style.setProperty("--level", String(Math.min(1, rms * 12))), false, true)
          .then((r) => { rec = r; body.dataset.listening = ""; }).catch(reject);
      });
    } catch (err) {
      if (calling) setCall(false);  // a call with no mic is just a screen saying "Your turn"
      else setOpenMic(false);
      say(`I can't use the microphone (${(err as Error)?.message || err}).`);
      return;
    }
    rec = null;
    if (!openMic) break;
    if (wav.size > 8000)  // more than a quarter second of sound
      send(calling  // on a call: everything said is for Sightgeist, in the chat, answered aloud
        ? { type: "audio", audio: await toBase64(wav), filename: "speech.wav", mode: "persistent", speak: true, open_mic: false, call: true }
        : { type: "audio", audio: await toBase64(wav), filename: "speech.wav", mode: mode(), speak: speaking(), open_mic: true });
  }
  delete body.dataset.listening;
}

window.addEventListener("keydown", (e) => {
  // Sightgeist is calling: Return answers, Esc declines
  if (ringing && (e.key === "Escape" || e.key === "Enter")) {
    e.preventDefault();
    incoming.querySelector<HTMLElement>(e.key === "Enter" ? ".c-answer" : ".c-decline")!.click();
    return;
  }
  if (e.key === "Escape" && rec) { rec.cancel(); rec = null; delete body.dataset.listening; return; }
  if (e.key === "Escape" && audio && !audio.paused) { audio.pause(); return; }
  if (e.key === "Escape" && !expanded()) emitTo("overlay", "clear");
  if (!recording && keys.matches(e, "chat")) { e.preventDefault(); toggle(); }
});
window.addEventListener("focus", () => input.focus());

/** Tell the overlay where we are, so notes are never placed under the pill or chat. */
async function reportBox() {
  const [p, sz, k] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor()]);
  const visible = await win.isVisible();
  emitTo("overlay", "pill", visible
    ? { x: p.x / k, y: p.y / k, w: sz.width / k, h: sz.height / k }
    : { x: -1, y: -1, w: 0, h: 0 });
}

// Rust sends "edge" after every snap, so this keeps the box up to date.
listen<"top" | "bottom">("edge", (e) => { body.dataset.edge = e.payload; reportBox(); });
// The user closed a mark with its ✕: let the core forget it.
listen<string>("closed", (e) => send({ type: "closed", id: e.payload }));
// A suggestion tapped on screen: run it as if typed in the pill.
listen<string>("try", (e) => {
  input.value = e.payload;
  form.requestSubmit();
});

input.focus();

/* Call voice: Bulbul (default) or Voice Agents with the agent's ids. Kept in this window's storage. */
{
  const voicePick = document.getElementById("voice-pick") as HTMLSelectElement;
  voicePick.value = localStorage.getItem("voice") || "shubh_enhi_ads";
  voicePick.addEventListener("change", () => {
    localStorage.setItem("voice", voicePick.value);
    if (send({ type: "voice", speaker: voicePick.value }))
      send({ type: "say", text: "Hi, this is how I'll sound." });
  });
  const engine = document.getElementById("call-engine") as HTMLSelectElement;
  const box = document.getElementById("va-ids") as HTMLElement;
  const f = { org_id: "va-org", workspace_id: "va-ws", app_id: "va-app" } as const;
  const saved = (() => { try { return JSON.parse(localStorage.getItem("vaIds") || "{}"); } catch { return {}; } })();
  engine.value = localStorage.getItem("callEngine") || "bulbul";
  box.hidden = engine.value !== "voice_agents";
  for (const [k, id] of Object.entries(f)) {
    const el = document.getElementById(id) as HTMLInputElement;
    el.value = saved[k] || "";
    el.addEventListener("change", () => {
      const ids: Record<string, string> = {};
      for (const [k2, id2] of Object.entries(f)) ids[k2] = (document.getElementById(id2) as HTMLInputElement).value.trim();
      localStorage.setItem("vaIds", JSON.stringify(ids));
    });
  }
  engine.addEventListener("change", () => { localStorage.setItem("callEngine", engine.value); box.hidden = engine.value !== "voice_agents"; });
}
document.getElementById("openmic-toggle")?.addEventListener("change", (e) => setOpenMic((e.target as HTMLInputElement).checked));
if (localStorage.getItem("openMic") === "1") setTimeout(() => setOpenMic(true), 1500);

/* ---------- the empty pill shows what it can do: a real task every few seconds ---------- */
const EXAMPLES = [
  "Play Für Elise on the piano", "Translate this page into Hindi", "Fill this form from my resume",
  "Open play2048.co and play it yourself", "Show me how to turn on dark mode", "Summarise this page in 3 lines",
  "Find the cheapest flight to Goa this weekend", "Play chess with me on chess.com", "Watch this video and tell me when the score changes",
  "Save that as my morning routine", "Read this PDF and fill the form",
];
let exampleAt = Math.floor(Math.random() * EXAMPLES.length);
const idlePill = () => !expanded() && !("thinking" in body.dataset) && !("listening" in body.dataset)
  && !input.value && (input.placeholder === "Control computer" || input.placeholder.startsWith("Try: "));
setInterval(() => {
  if (!idlePill()) return;
  exampleAt = (exampleAt + 1) % EXAMPLES.length;
  input.placeholder = `Try: ${EXAMPLES[exampleAt]}`;
}, 3500);
// Tab fills in the example shown, so it's one key to try it.
input.addEventListener("keydown", (e) => {
  if (e.key === "Tab" && !input.value && input.placeholder.startsWith("Try: ")) {
    e.preventDefault();
    input.value = input.placeholder.slice(5);
  }
});

// "What I can do": tapping a card tries it in the pill, and the tutorial waits for the answer like the pill step.
document.querySelectorAll<HTMLElement>("#page-tour [data-try]").forEach((b) => b.addEventListener("click", async () => {
  localStorage.setItem("tourWatch", "pill");
  tourGo("pill");
  await collapse();
  input.value = b.dataset.try!;
  form.requestSubmit();
}));

/* ---------- the ghost's eyes follow the mouse, or what Sightgeist is about to act on ---------- */
let lookAt: { x: number; y: number; until: number } | null = null;  // logical screen point
function lookTarget(x?: number, y?: number) { if (x != null && y != null) lookAt = { x, y, until: Date.now() + 2500 }; }
// Rust sends the mouse ("mouse", physical pixels) whenever it moves; the eyes are drawn once a
// frame, eased toward where they should look, so they glide instead of stepping.
let winAt = { x: 0, y: 0, k: 1 };
async function whereAmI() {
  try { const [p, k] = await Promise.all([win.outerPosition(), win.scaleFactor()]); winAt = { x: p.x / k, y: p.y / k, k }; } catch {}
}
whereAmI();
win.onMoved(whereAmI); win.onResized(whereAmI);
let mouse: [number, number] | null = null;
listen<[number, number]>("mouse", (e) => { mouse = e.payload; });
const eyeAt = new WeakMap<SVGSVGElement, { x: number; y: number }>();
function eyes() {
  let tx: number, ty: number;
  if (lookAt && Date.now() < lookAt.until) ({ x: tx, y: ty } = lookAt);
  else if (mouse) { tx = mouse[0] / winAt.k; ty = mouse[1] / winAt.k; }
  else return;
  for (const svg of document.querySelectorAll<SVGSVGElement>(".ghost-mark")) {
    const r = svg.getBoundingClientRect();
    if (!r.width) continue;
    const dx = tx - (winAt.x + r.left + r.width / 2), dy = ty - (winAt.y + r.top + r.height * 0.4);
    // The irises sit 3 right, 2 down of each eye's centre in the drawing: start from the centre,
    // then up to 3 units toward the target, so they never leave the white.
    const d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
    const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
    const now = eyeAt.get(svg) ?? want;
    const next = { x: now.x + (want.x - now.x) * 0.35, y: now.y + (want.y - now.y) * 0.35 };
    if (Math.abs(next.x - now.x) < 0.01 && Math.abs(next.y - now.y) < 0.01 && eyeAt.has(svg)) continue;
    eyeAt.set(svg, next);
    const t = `translate(${next.x.toFixed(2)} ${next.y.toFixed(2)})`;
    const c = svg.querySelectorAll("circle");
    [1, 2, 3, 5, 6, 7].forEach((i) => c[i]?.setAttribute("transform", t));
  }
}
(function frame() { eyes(); requestAnimationFrame(frame); })();
