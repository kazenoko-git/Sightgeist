import { register, unregister } from "@tauri-apps/plugin-global-shortcut";

/**
 * The keyboard shortcuts, changeable in Settings. Each is stored as an accelerator like
 * "Alt+Escape" (modifiers + the key's KeyboardEvent.code), which the global-shortcut plugin reads
 * as is. "chat" only works while Sightgeist's window has the keyboard: a global ⌘. would take
 * Cancel away from every other app's dialogs.
 */
export type ShortcutId = "chat" | "stop" | "dictate";
type Def = { label: string; sub: string; global: boolean; def: string };

const isMac = navigator.userAgent.includes("Mac");
export const DEFS: Record<ShortcutId, Def> = {
  chat: { label: "Open and close the chat", sub: "While Sightgeist's window is in front.", global: false,
          def: isMac ? "Command+Period" : "Control+Period" },
  stop: { label: "Stop what Sightgeist is doing", sub: "Works in any app, mid-task.", global: true, def: "Alt+Escape" },
  dictate: { label: "Hold to dictate", sub: "Hold it in any app, speak, let go: it types what you said.", global: true,
             def: "Alt+Space" },
};

const saved = (): Partial<Record<ShortcutId, string>> => {
  try { return JSON.parse(localStorage.getItem("shortcuts") || "{}"); } catch { return {}; }
};
export const shortcut = (id: ShortcutId) => saved()[id] || DEFS[id].def;

const MODS = ["Command", "Control", "Alt", "Shift"] as const;
/** "Alt+Escape" → "⌥ Esc" on a Mac, "Alt + Esc" on Windows. */
export function pretty(acc: string): string {
  const sym: Record<string, string> = isMac
    ? { Command: "⌘", Control: "⌃", Alt: "⌥", Shift: "⇧" }
    : { Command: "Win", Control: "Ctrl", Alt: "Alt", Shift: "Shift" };
  return acc.split("+").map((p) => sym[p] ?? keyName(p)).join(isMac ? " " : " + ");
}
function keyName(code: string): string {
  const names: Record<string, string> = { Escape: "Esc", Period: ".", Comma: ",", Slash: "/", Backslash: "\\",
    Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`",
    Space: "Space", Enter: "Return", Backspace: "Delete", Tab: "Tab",
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  return names[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "");
}

/** The accelerator a key press makes, or null while only modifiers are down. */
export function fromEvent(e: KeyboardEvent): string | null {
  if (["Meta", "Control", "Alt", "Shift", "OS"].includes(e.key)) return null;
  const on = { Command: e.metaKey, Control: e.ctrlKey, Alt: e.altKey, Shift: e.shiftKey };
  return [...MODS.filter((m) => on[m]), e.code].join("+");
}
export const matches = (e: KeyboardEvent, id: ShortcutId) => fromEvent(e) === shortcut(id);

type Handler = (pressed: boolean) => void;
const handlers: Partial<Record<ShortcutId, Handler>> = {};

async function bind(id: ShortcutId, acc: string) {
  const h = handlers[id];
  if (h) await register(acc, (e) => h(e.state === "Pressed"));
}
/** Register a global shortcut's action (stop, dictate). */
export function on(id: ShortcutId, handler: Handler) {
  handlers[id] = handler;
  if (DEFS[id].global) bind(id, shortcut(id)).catch((err) => console.warn(`${id} shortcut unavailable`, err));
}

/** Change a shortcut. Throws (and keeps the old one) if another app already has those keys. */
export async function change(id: ShortcutId, acc: string | null) {
  const next = acc ?? DEFS[id].def;
  const old = shortcut(id);
  if (next === old) return;
  const clash = (Object.keys(DEFS) as ShortcutId[]).find((o) => o !== id && shortcut(o) === next);
  if (clash) throw new Error(`that's already "${DEFS[clash].label}"`);
  if (DEFS[id].global) {
    await unregister(old).catch(() => {});
    try { await bind(id, next); } catch (err) {
      await bind(id, old).catch(() => {});
      throw new Error("another app already uses those keys");
    }
  }
  const s = saved();
  if (acc) s[id] = acc; else delete s[id];
  localStorage.setItem("shortcuts", JSON.stringify(s));
}
