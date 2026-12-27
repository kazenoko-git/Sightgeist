/**
 * Everything the assistant can draw on the overlay. Positions are logical
 * screen pixels. Every mark has an id so it can be restyled or removed later.
 */

export interface Style {
  color?: string;       // text / stroke colour, any CSS colour
  background?: string;  // card background (notes, diagrams)
  size?: number;        // font size in px
  bold?: boolean;
  italic?: boolean;
}

interface Base { id: string; style?: Style }

/** A card with markdown-lite text (**bold**, *italic*, `code`, - lists). */
export interface NoteMark extends Base { kind: "note"; text: string; x?: number; y?: number; /** place next to this mark */ near?: string;
  /** tap-to-try suggestions under the text: tapping one runs it as a task */ choices?: string[] }
/** Bare text with no card, for labels next to things. */
export interface TextMark extends Base { kind: "text"; text: string; x: number; y: number }
/** A ring or box around a region, e.g. "click here". */
export interface HighlightMark extends Base { kind: "highlight"; shape?: "circle" | "box"; x: number; y: number; w: number; h: number }
/** An arrow from one point to another (or from a mark's edge, via `from`). */
export interface ArrowMark extends Base { kind: "arrow"; from?: string; x1?: number; y1?: number; x2: number; y2: number }
/** A Mermaid diagram rendered in a card. */
export interface DiagramMark extends Base { kind: "diagram"; code: string; x?: number; y?: number }

/**
 * A 2D drawing: SVG the model writes (shapes, paths, text). With card=false it
 * is drawn straight on the screen with no background.
 */
export interface DrawingMark extends Base { kind: "drawing"; svg: string; x?: number; y?: number; w?: number; h?: number; card?: boolean }

export type Mark = NoteMark | TextMark | HighlightMark | ArrowMark | DiagramMark | DrawingMark;

/** Change an existing mark: any fields given replace the old ones. */
export type MarkPatch = { id: string } & Partial<Omit<NoteMark, "kind">> & Partial<Omit<DiagramMark, "kind">> & { style?: Style };
