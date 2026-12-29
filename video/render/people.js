/* The people's screens for the second cut, shared by the asks and answers scenes. Each builder
 * returns a full-frame layer with its own pill, overlay and mouse. The content of each screen
 * is the page Sightgeist really saw in its run (video/pages/*.html), dressed as the real app. */

function docsPage() {
  const app = h("div", { style: { position: "absolute", inset: 0, background: "#f9fbfd", display: "flex", flexDirection: "column", font: `14px ${WFONT}`, color: "#1f1f1f" } });
  const head = h("div", { style: { display: "flex", alignItems: "center", gap: "12px", padding: "8px 16px 4px" } });
  head.innerHTML = `<svg width="26" height="34" viewBox="0 0 26 34"><path d="M2 0h15l9 9v23a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="#3d7be0"/><path d="M17 0v9h9" fill="#a9c6f5"/><path d="M6 16h14M6 20h14M6 24h9" stroke="#fff" stroke-width="2"/></svg>
    <div><div style="font-size:18px">Q3 Regional Sales Review</div>
    <div style="display:flex;gap:14px;color:#444;font-size:14px;margin-top:2px"><span>File</span><span>Edit</span><span>View</span><span>Insert</span><span>Format</span><span>Tools</span><span>Help</span></div></div>
    <span style="flex:1"></span><span style="color:#666;font-size:13px">Page 1 of 23</span>
    <span style="background:#c2e7ff;color:#001d35;border-radius:18px;padding:9px 22px;font-weight:600;font-size:14px">Share</span>
    <span style="width:32px;height:32px;border-radius:50%;background:#f2994a;color:#fff;display:grid;place-items:center;font-weight:600">R</span>`;
  const tools = h("div", { style: { margin: "6px 16px 0", height: "40px", borderRadius: "20px", background: "#edf2fa", display: "flex", alignItems: "center",
    gap: "18px", padding: "0 18px", color: "#444", fontSize: "13.5px" } });
  tools.innerHTML = `<span>↶</span><span>↷</span><span>100%</span><span style="opacity:.3">|</span><span>Normal text</span><span style="opacity:.3">|</span><span>Georgia</span><span>– 11 +</span><span style="opacity:.3">|</span><b>B</b><i>I</i><u>U</u><span>A</span>`;
  const canvas = h("div", { style: { flex: 1, overflow: "hidden", position: "relative", marginTop: "8px" } });
  const page = h("div", { style: { width: "816px", margin: "14px auto 0", background: "#fff", padding: "64px 96px", minHeight: "1200px",
    boxShadow: "0 1px 3px rgba(60,64,67,.3)", font: "15px/1.7 Georgia, 'Times New Roman', serif", color: "#222" } });
  // pages/rohan-doc.html's text, as Sightgeist saw it
  page.innerHTML = `<h1 style="font-size:28px;margin:0 0 4px;font-weight:400">Q3 Regional Sales Review</h1><p style="margin:0"><i>Prepared for the leadership offsite, 23 pages</i></p>
  <h2 style="font-size:19px;margin:26px 0 6px;font-weight:600">1. Summary</h2><p style="margin:0">Revenue across the four regions grew 14% quarter on quarter, led by the South, where the new distributor network added 212 retail points. The North missed its target by 6% after two delayed product launches. Margins held at 31% despite higher freight costs in August.</p>
  <h2 style="font-size:19px;margin:26px 0 6px;font-weight:600">2. North</h2><p style="margin:0">The North closed at ₹48.2 crore against a target of ₹51.3 crore. The shortfall traces to the delayed launch of the Aero line, which moved from July to late September, and to a three-week stock-out in Lucknow and Kanpur. Repeat orders from existing dealers rose 9%.</p>
  <h2 style="font-size:19px;margin:26px 0 6px;font-weight:600">3. South</h2><p style="margin:0">The South closed at ₹61.7 crore, 18% above target. Chennai and Bengaluru together contributed 58% of the region's revenue. The distributor pilot in Coimbatore and Madurai is being extended to Kochi and Vizag in Q4.</p>`;
  canvas.append(page);
  app.append(head, tools, canvas);
  return app;
}

/** Rohan, Delhi: Windows 11 dark; Chrome with his report in the first tab, Sightgeist's site in front */
function rohanScreen(time = "2:38 PM") {
  const L = h("div", { style: { position: "absolute", inset: 0, overflow: "hidden" } });
  L.append(wallpaper("bloomDark"));
  const br = chrome11({ tabs: [{ title: "Q3 Regional Sales Review - Docs", color: "#3d7be0", letter: "D" }, { title: "Sightgeist — sees your screen, acts on it, draws the answer", icon: `<img src="/app/src-tauri/icons/32x32.png" width="16" height="16">` }], active: 1, url: "sightgeist.wingit.tech" });
  const site = h("img", { src: "/video/build/site.png", style: { position: "absolute", left: 0, top: 0, width: W + "px" } });
  const doc = docsPage();
  doc.style.display = "none";
  br.body.append(site, doc);
  L.append(br);
  const tb = taskbar11({ apps: ["taskview", "files", "browser", "store", "sightgeist"], running: ["browser", "sightgeist"], active: "browser", time });
  L.append(tb);
  const sg = new Sightgeist(L, { x: W / 2 - 220, y: H - 48 - 82 });
  const ov = new Overlay(L);
  const mouse = new Mouse(L, true);
  /** bring the report's tab to the front (what the ghost's click on it did) */
  const docs = (front) => { br.select(front ? 0 : 1); site.style.display = front ? "none" : ""; doc.style.display = front ? "" : "none"; br.typeUrl(front ? "docs.example.com/d/q3-regional-sales-review" : "sightgeist.wingit.tech"); };
  return { L, br, sg, ov, mouse, tb, docs };
}

function vscodeMac() {
  const win = h("div", { style: { position: "absolute", left: 0, top: "28px", width: W + "px", height: H - 28 + "px", background: "#181818", color: "#cccccc",
    display: "grid", gridTemplateColumns: "48px 230px 1fr", gridTemplateRows: "36px 1fr 22px", font: "13px -apple-system, sans-serif", zIndex: 10 } });
  const act = ["M3 4h7l2 2h9v13H3z", "M10 10a6 6 0 1 0 0 .1M15 15l6 6", "M6 3v12M18 9v12M6 15a3 3 0 1 0 0 .1M18 9a3 3 0 1 0 0-.1M6 9c0 4 12 0 12 6", "M5 3l14 9-14 9z"];
  win.innerHTML = `
    <div style="grid-column:1/4;display:flex;align-items:center;justify-content:center;background:#1f1f1f;border-bottom:1px solid #2b2b2b">
      <div style="width:520px;height:24px;border-radius:6px;background:#2a2a2a;border:1px solid #3c3c3c;display:flex;align-items:center;gap:8px;padding:0 10px;color:#9d9d9d">${ICON.search}<span>portfolio</span></div></div>
    <div style="background:#181818;border-right:1px solid #2b2b2b;display:flex;flex-direction:column;align-items:center;gap:22px;padding-top:12px">
      ${act.map((d, i) => `<svg width="24" height="24" viewBox="0 0 24 24" style="opacity:${i ? .5 : .95}"><path d="${d}" fill="none" stroke="#ccc" stroke-width="1.5" stroke-linejoin="round"/></svg>`).join("")}</div>
    <div style="background:#181818;border-right:1px solid #2b2b2b;padding:10px 0">
      <div style="padding:0 18px 10px;font-size:11px;letter-spacing:.06em;color:#bbb">EXPLORER</div>
      <div style="padding:2px 12px;font-weight:700;font-size:11.5px">⌄ PORTFOLIO</div>
      ${["build", "node_modules", "index.html", "style.css", "script.js", "package.json", "vite.config.js"].map((f, i) =>
        `<div style="padding:3px 0 3px 30px;${f === "vite.config.js" ? "background:#37373d;color:#fff" : ""}">${i < 2 ? "› " : ""}${f}</div>`).join("")}</div>
    <div style="display:grid;grid-template-rows:35px 1fr 390px;min-width:0">
      <div style="display:flex;background:#181818;border-bottom:1px solid #2b2b2b">
        <div style="padding:0 16px;display:flex;align-items:center;color:#9d9d9d;border-right:1px solid #2b2b2b">package.json</div>
        <div style="padding:0 16px;display:flex;align-items:center;gap:8px;background:#1f1f1f;color:#fff;border-top:1px solid #0078d4;border-right:1px solid #2b2b2b"><span style="color:#cbcb41">JS</span> vite.config.js ×</div></div>
      <div style="background:#1f1f1f;padding:10px 0;font:14px/22px Menlo, monospace">
        ${[`<span style="color:#c586c0">import</span> { defineConfig } <span style="color:#c586c0">from</span> <span style="color:#ce9178">'vite'</span>`, "",
           `<span style="color:#c586c0">export default</span> <span style="color:#dcdcaa">defineConfig</span>({`, `&nbsp;&nbsp;build: { outDir: <span style="color:#ce9178">'build'</span> },`, `})`]
          .map((l, i) => `<div><span style="display:inline-block;width:54px;text-align:right;padding-right:22px;color:#6e7681">${i + 1}</span>${l}</div>`).join("")}</div>
      <div style="background:#181818;border-top:1px solid #2b2b2b;display:flex;flex-direction:column">
        <div style="display:flex;gap:22px;padding:8px 16px;font-size:11px;letter-spacing:.04em;color:#9d9d9d"><span>PROBLEMS</span><span>OUTPUT</span><span>DEBUG CONSOLE</span><span style="color:#fff;border-bottom:1px solid #fff;padding-bottom:4px">TERMINAL</span><span>PORTS</span></div>
        <pre style="margin:0;padding:4px 16px;font:13px/1.5 Menlo, monospace;color:#cccccc;white-space:pre">meena@MacBook-Air portfolio % npm run deploy

> portfolio@1.0.0 deploy
> npm run build && npx wrangler pages deploy dist

vite v8.4.6 building for production...
✓ 14 modules transformed.
build/index.html   0.46 kB
<span style="color:#f48771">✘ [ERROR] The directory specified by the "dist" argument does not exist:
  /Users/meena/portfolio/dist</span>
meena@MacBook-Air portfolio % </pre></div></div>
    <div style="grid-column:1/4;background:#181818;border-top:1px solid #2b2b2b;display:flex;align-items:center;gap:16px;padding:0 10px;font-size:12px;color:#9d9d9d">
      <span>⎇ main</span><span>⊗ 0 ⚠ 0</span><span style="flex:1"></span><span>Ln 4, Col 32</span><span>Spaces: 2</span><span>UTF-8</span><span>JavaScript</span></div>`;
  return win;
}
/** Meena, Chennai: a Mac in dark mode, VS Code with a failed deploy (out/meena's screen) */
function meenaScreen() {
  const L = h("div", { style: { position: "absolute", inset: 0, overflow: "hidden" } });
  L.append(wallpaper("dusk"), macMenuBar({ app: "Code", menus: ["File", "Edit", "Selection", "View", "Go", "Run", "Terminal", "Window", "Help"],
    clock: "Tue 29 Dec  9:41 PM", weather: "26°C", tint: "rgba(20,20,24,.9)" }), vscodeMac());
  const sg = new Sightgeist(L, { x: W / 2 - 220, y: H - 48 - 82 });
  const ov = new Overlay(L);
  const mouse = new Mouse(L);
  return { L, sg, ov, mouse };
}
/** Ananya, Kolkata: a Mac, light, her mail (pages/mail-bn.html) */
function ananyaScreen() {
  const L = h("div", { style: { position: "absolute", inset: 0, overflow: "hidden" } });
  L.append(wallpaper("peach"), macMenuBar({ app: "Chrome", menus: ["File", "Edit", "View", "History", "Bookmarks", "Profiles", "Tab", "Window", "Help"],
    clock: "Tue 29 Dec  10:24 AM", weather: "22°C", dark: false, tint: "rgba(255,255,255,.35)" }));
  const br = chromeWindow({ x: 60, y: 44, w: W - 120, hh: H - 120, tabs: [{ title: "Inbox (5) – Mail", color: "#0b57d0", letter: "M" }],
    url: "mail.example.com/inbox", profile: "A", profileColor: "#c2185b" });
  br.body.append(mailApp([["Sourav Mitra", "পুজোর ছবিগুলো পাঠালাম", "সবাই খুব সুন্দর এসেছে", "10:02", true], ["Book club", "This month: Pather Panchali", "We meet Saturday at 5", "09:41", true],
    ["Electricity bill", "Your bill for December", "Amount due ₹1,240, due 5 Jan", "08:15", true], ["Ma", "রাতে ফোন করিস", "", "Yesterday", false], ["Travel desk", "Your trip to Darjeeling", "Tickets attached", "Yesterday", false]],
    { user: "A", userColor: "#c2185b", count: 5 }));
  L.append(br);
  const sg = new Sightgeist(L, { x: W / 2 - 220, y: H - 48 - 82 });
  const ov = new Overlay(L);
  const mouse = new Mouse(L);
  return { L, sg, ov, mouse };
}
/** Aditya, Pune: Windows 11 dark, his shop's sales sheet (pages/sheet-mr.html) */
function adityaScreen() {
  const L = h("div", { style: { position: "absolute", inset: 0, overflow: "hidden" } });
  L.append(wallpaper("teal"));
  const br = chrome11({ tabs: [{ title: "Shop sales – Dec", color: "#1e8e3e", letter: "S" }], url: "sheets.example.com/d/shop-sales-dec" });
  br.body.append(sheetApp({ dark: true, title: "Shop sales – Dec", cols: ["Date", "Item", "Qty", "Rate (₹)", "Total (₹)"],
    rows: [["01-12", "Notebooks", 40, 55, 2200], ["02-12", "Pens (box)", 12, 180, 2160], ["03-12", "Files", 25, 40, 1000], ["05-12", "Markers", 30, 35, 1050],
           ["08-12", "Diaries", 15, 220, 3300], ["10-12", "Calculators", 6, 450, 2700], ["12-12", "Notebooks", 55, 55, 3025], ["15-12", "Glue sticks", 50, 20, 1000]], sel: [4, 4] }));
  L.append(br, taskbar11({ apps: ["taskview", "files", "browser", "sightgeist"], running: ["browser", "sightgeist"], active: "browser", time: "6:47 PM" }));
  const sg = new Sightgeist(L, { x: W / 2 - 220, y: H - 48 - 82 });
  const ov = new Overlay(L);
  const mouse = new Mouse(L, true);
  return { L, sg, ov, mouse };
}
/** where the pill's mic button is, for a person's mouse */
function micOf(sg) {
  const m = sg.root.querySelector("#mic").getBoundingClientRect();
  return [m.left + m.width / 2, m.top + m.height / 2];
}
