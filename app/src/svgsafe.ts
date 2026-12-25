/**
 * Clean model-written SVG before it touches the overlay: only drawing
 * elements and presentation attributes survive. No scripts, no event
 * handlers, no external links, no foreignObject.
 */

const TAGS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "defs", "marker", "lineargradient", "radialgradient", "stop", "title", "use",
]);

const ATTRS = new Set([
  "viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "d", "points", "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width",
  "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity",
  "font-size", "font-weight", "font-family", "font-style", "text-anchor", "dominant-baseline",
  "id", "offset", "stop-color", "stop-opacity", "marker-start", "marker-mid", "marker-end",
  "markerwidth", "markerheight", "refx", "refy", "orient", "markerunits", "gradientunits",
  "gradienttransform", "fx", "fy", "dx", "dy", "preserveaspectratio", "href", "xlink:href",
]);

const SAFE_URL = /^\s*url\(#[\w-]+\)\s*$/; // fill="url(#grad)" only

export function sanitizeSvg(code: string): SVGSVGElement | null {
  // The model often leaves out xmlns. Parsed as XML without it, <svg> is just
  // an unknown element: nothing renders, and SVG APIs like viewBox are missing.
  let src = code.trim();
  if (/^<svg\b/i.test(src) && !/^<svg\b[^>]*\sxmlns\s*=/i.test(src)) {
    src = src.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const doc = new DOMParser().parseFromString(src, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;

  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      if (!TAGS.has(child.nodeName.toLowerCase())) { child.remove(); continue; }
      walk(child);
    }
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase(), value = a.value;
      const ok = ATTRS.has(name)
        && !/javascript:|data:|expression\(/i.test(value)
        && (!value.includes("url(") || SAFE_URL.test(value))
        && (!name.endsWith("href") || value.startsWith("#"));
      if (!ok) el.removeAttribute(a.name);
    }
  };
  walk(root);
  return document.importNode(root, true) as unknown as SVGSVGElement;
}
