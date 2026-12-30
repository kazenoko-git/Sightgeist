/** Connection to the Python core (ws://127.0.0.1:8765/ws), with auto-reconnect. */
import { invoke } from "@tauri-apps/api/core";

export type CoreEvent =
  | { type: "status"; state: "thinking" | "idle" }
  | { type: "transcript"; text: string; language: string }
  | { type: "reply"; text: string; after_tools: boolean; spoken: boolean; shown: boolean; background?: boolean }
  | { type: "history"; messages: unknown[] }
  | { type: "va_start"; key: string; context: string }
  | { type: "background"; state: "running" | "done"; title: string; files?: string[] }
  | { type: "draw"; mark: import("./marks").Mark }
  | { type: "update"; patch: import("./marks").MarkPatch }
  | { type: "remove"; id: string }
  | { type: "clear" }
  | { type: "ink"; visible: boolean }
  | { type: "cursor"; x?: number; y?: number; label: string; click?: boolean }
  | { type: "speak"; audio: string; format: string; queue?: boolean; last?: boolean }
  | { type: "need_key" }
  | { type: "key_saved" }
  | { type: "key_rejected" }
  | { type: "settings"; [k: string]: unknown }
  | { type: "connections"; [k: string]: unknown }
  | { type: "connect_code"; [k: string]: unknown }
  | { type: "account"; [k: string]: unknown }
  | { type: "task"; title: string }
  | { type: "queued"; text: string }
  | { type: "folders"; ok: Record<string, boolean> }
  | { type: "cloud_message"; role: "user" | "assistant"; text: string; device?: string }
  | { type: "dictated"; [k: string]: unknown }
  | { type: "stopped"; [k: string]: unknown }
  | { type: "steps"; steps: string[]; at: number }
  | { type: "meeting_status"; id: string; text: string; error?: boolean }
  | { type: "meeting_notes"; id: string; text: string; path: string; minutes: number }
  | { type: "engine"; id: string; moves?: string[]; fen?: string; ms?: number; skill?: number }
  | { type: "nudge"; id: string; kind: string; title: string; text: string; urgent?: boolean; quiet?: boolean;
      actions: { label: string; prompt?: string; url?: string }[] }
  | { type: "error"; message: string };

const URL = "ws://127.0.0.1:8765/ws";
// The app's per-launch secret: the core refuses a socket without it (any web page could connect otherwise).
const token = invoke<string>("core_token").catch(() => "");

export function connectCore(onEvent: (e: CoreEvent) => void, onLink: (up: boolean, send: (m: object) => boolean) => void) {
  let socket: WebSocket | null = null;

  const open = async () => {
    socket = new WebSocket(`${URL}?token=${encodeURIComponent(await token)}`);
    socket.onopen = () => onLink(true, send);
    socket.onmessage = (m) => onEvent(JSON.parse(m.data));
    socket.onclose = () => { onLink(false, send); setTimeout(open, 1500); };
  };
  const send = (msg: object) => {
    if (socket?.readyState === WebSocket.OPEN) { socket.send(JSON.stringify(msg)); return true; }
    return false;
  };
  open();
  return send;
}
