// Turns the page into the same element list Sightgeist gets from macOS Accessibility:
//   #12 button "Send" (840,610,90,32)
// Every listed element gets data-bid so the harness can find it again.
// asList: return the elements as objects instead (the Freefall adapter's ax.elements).
(asList) => {
  const W = innerWidth, H = innerHeight;
  const ROLES = { A: "link", BUTTON: "button", INPUT: "textfield", TEXTAREA: "textarea", SELECT: "popupbutton",
                  H1: "heading", H2: "heading", H3: "heading", H4: "heading", IMG: "image", CANVAS: "canvas", LABEL: "text" };
  const lines = [], list = [];
  let n = 0;
  document.querySelectorAll("[data-bid]").forEach((e) => e.removeAttribute("data-bid"));
  const visible = (e, r) => {
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > H || r.left > W) return false;
    const st = getComputedStyle(e);
    return st.visibility !== "hidden" && st.display !== "none" && +st.opacity > 0.05;
  };
  const ownText = (e) => [...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" ").replace(/\s+/g, " ").trim();
  const interactive = "button,a[href],input,textarea,select,[role],[contenteditable=true],[data-bench],canvas,img,[tabindex]:not([tabindex='-1'])";
  for (const e of document.body.querySelectorAll("*")) {
    if (e.closest("[aria-hidden=true]")) continue;
    const r = e.getBoundingClientRect();
    if (!visible(e, r)) continue;
    const isAct = e.matches(interactive);
    const text = ownText(e);
    if (!isAct && !text) continue;
    if (!isAct && e.parentElement && e.parentElement.closest(interactive)) continue; // text inside a button: the button says it
    let role = e.getAttribute("role") || ROLES[e.tagName] || (isAct ? "group" : "text");
    if (e.tagName === "INPUT") {
      const t = e.type;
      role = t === "checkbox" ? "checkbox" : t === "radio" ? "radiobutton" : t === "range" ? "slider" : t === "button" || t === "submit" ? "button" : "textfield";
    }
    let label = e.getAttribute("aria-label") || e.getAttribute("title") || e.getAttribute("alt") ||
                (isAct ? (e.innerText || "").replace(/\s+/g, " ").trim() : text) || e.getAttribute("placeholder") || "";
    let value = "";
    if (e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.tagName === "SELECT") {
      value = e.type === "checkbox" || e.type === "radio" ? (e.checked ? "on" : "off") :
              e.tagName === "SELECT" ? (e.options[e.selectedIndex]?.text || "") : e.value;
      if (!e.getAttribute("aria-label") && e.placeholder && !value) label = e.placeholder;
    } else if (e.getAttribute("aria-checked")) value = e.getAttribute("aria-checked") === "true" ? "on" : "off";
    else if (e.getAttribute("aria-selected") === "true") value = "selected";
    else if (e.getAttribute("aria-valuenow")) value = e.getAttribute("aria-valuenow");
    if (!label && !value && !isAct) continue;
    n += 1;
    e.setAttribute("data-bid", n);
    const flat = (x) => String(x).replace(/\s*\n\s*/g, " ⏎ ");
    const text70 = flat(label || "").slice(0, 70);
    const val = value && value !== label ? ` ="${flat(value).slice(0, 60)}"` : "";
    list.push({ n, role, label: flat(label || "").slice(0, 120), value: value && value !== label ? flat(value).slice(0, 120) : "",
                x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
    lines.push(`#${n} ${role} "${text70}"${val} (${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)})`);
    if (n >= 400) break;
  }
  if (asList) return { app: document.title, elements: list };
  return `App: ${document.title}\n` + lines.join("\n");
}
