import katex from "katex";
import "katex/dist/katex.min.css";

/** HTML-escape. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Render LaTeX with KaTeX; on bad input show the source instead of failing. */
const tex = (src: string, display: boolean) =>
  katex.renderToString(src, { displayMode: display, throwOnError: false, output: "html", strict: "ignore" });

/**
 * Tiny, safe markdown: **bold**, *italic*, `code`, "- " lists,
 * [text]{red} or [text]{#ff8a3d} for coloured text, ==text== for a highlighter mark, plus math:
 * $$...$$ (or \[...\]) on its own lines, $...$ (or \(...\)) inline.
 * Math is pulled out first so the markdown rules never touch it; everything
 * else is escaped before any HTML is added.
 */
export function md(text: string): string {
  const math: string[] = [];
  const stash = (html: string) => `\u0000${math.push(html) - 1}\u0000`;

  let src = text
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => `\n${stash(`<div class="math">${tex(a ?? b, true)}</div>`)}\n`)
    .replace(/\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d)/g, (_, a, b) => stash(tex(a ?? b, false)));

  const inline = (l: string) => esc(l)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    // colour only from a safe set of characters, so it can't break out of style=""
    .replace(/\[([^\]]+)\]\{(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})\}/g, '<span style="color:$2">$1</span>')
    .replace(/==([^=]+)==/g, "<mark>$1</mark>");

  let html = "", list = false;
  for (const line of src.split("\n")) {
    const item = /^\s*[-•]\s+(.*)/.exec(line);
    if (item) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(item[1])}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    if (!line.trim()) continue;
    html += /^\u0000\d+\u0000$/.test(line.trim()) ? line.trim() : `<p>${inline(line)}</p>`;
  }
  html += list ? "</ul>" : "";
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => math[+i]);
}
