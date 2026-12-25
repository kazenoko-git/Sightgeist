/** Shared shape of a note the assistant draws on the overlay. */
export interface Note {
  id?: string;
  text: string;
  /** Position in screen pixels (logical). Omitted = place automatically. */
  x?: number;
  y?: number;
  /** Auto-dismiss after this many ms. 0 = stay until cleared. */
  ttl?: number;
}
