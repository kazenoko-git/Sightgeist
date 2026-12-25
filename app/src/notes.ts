/** Shared shape of a note the assistant draws on the overlay. */
export interface Note {
  /** Reuse an id to replace a note; also used to remove it later. */
  id?: string;
  text: string;
  /**
   * Position in logical screen pixels. The core picks a spot that does not
   * cover anything the assistant needs to see (empty space from AX/OCR boxes).
   * Omitted = placed automatically.
   */
  x?: number;
  y?: number;
}
