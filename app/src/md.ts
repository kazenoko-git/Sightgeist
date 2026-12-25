/** HTML-escape. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Tiny, safe markdown: escape first, then **bold**, *italic*, `code`, "- " lists. */
export function md(text: string): string {
  const inline = (l: string) => esc(l)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<i>$1</i>");
  let html = "", list = false;
  for (const line of text.split("\n")) {
    const item = /^\s*[-•]\s+(.*)/.exec(line);
    if (item) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(item[1])}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    html += line.trim() ? `<p>${inline(line)}</p>` : "";
  }
  return html + (list ? "</ul>" : "");
}
