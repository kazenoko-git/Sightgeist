/** Connection to the Python core (ws://127.0.0.1:8765/ws), with auto-reconnect. */

export type CoreEvent =
  | { type: "status"; state: "thinking" | "idle" }
  | { type: "transcript"; text: string; language: string }
  | { type: "note"; note: import("./notes").Note }
  | { type: "remove"; id: string }
  | { type: "clear" }
  | { type: "speak"; audio: string; format: string }
  | { type: "error"; message: string };

const URL = "ws://127.0.0.1:8765/ws";

export function connectCore(onEvent: (e: CoreEvent) => void, onLink: (up: boolean) => void) {
  let socket: WebSocket | null = null;

  const open = () => {
    socket = new WebSocket(URL);
    socket.onopen = () => onLink(true);
    socket.onmessage = (m) => onEvent(JSON.parse(m.data));
    socket.onclose = () => { onLink(false); setTimeout(open, 1500); };
  };
  open();

  return (msg: object) => {
    if (socket?.readyState === WebSocket.OPEN) { socket.send(JSON.stringify(msg)); return true; }
    return false;
  };
}
