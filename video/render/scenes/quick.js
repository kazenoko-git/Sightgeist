/* 4b. Quick cuts: the same question in Bengali (a Mac, light, mail) and Marathi (Windows, dark,
 * a spreadsheet). Only the question: the people's lines, voiced. */
const BN = SG.voices["bn-q"], MR = SG.voices["mr-q"];
const A = { ask: .35 }, B = { start: 2.3, ask: 2.3 + .35 };
const DUR = B.start + 2.45;
let a, b, sgA, sgB, sub, cardA, cardB;

scene({
  dur: DUR,
  cues: [{ at: A.ask, file: BN.file }, { at: B.ask, file: MR.file }, { at: B.start, file: "sfx/whoosh.wav", gain: -24 }],
  build(root) {
    // Ananya, Kolkata: a Mac, light, her mail
    a = h("div", { style: { position: "absolute", inset: 0, filter: "saturate(1.08) sepia(.05)" } });
    a.append(wallpaper("peach"), macMenuBar({ app: "Chrome", menus: ["File", "Edit", "View", "History", "Bookmarks", "Profiles", "Tab", "Window", "Help"],
      clock: "Tue 29 Dec  10:24 AM", weather: "22°C", dark: false, tint: "rgba(255,255,255,.35)" }));
    const brA = chromeWindow({ x: 60, y: 44, w: W - 120, hh: H - 120, tabs: [{ title: "Inbox (5) – Mail", color: "#0b57d0", letter: "M" }, { title: "Durga Puja photos", color: "#e37400", letter: "P" }],
      url: "mail.example.com/inbox", profile: "A", profileColor: "#c2185b" });
    brA.body.append(mailApp([["Sourav Mitra", "পুজোর ছবিগুলো পাঠালাম", "সবাই খুব সুন্দর এসেছে", "10:02", true], ["Book club", "This month: Pather Panchali", "We meet Saturday at 5", "09:41", true],
      ["Electricity bill", "Your bill for December", "Amount due ₹1,240", "08:15", true], ["Ma", "রাতে ফোন করিস", "", "Yesterday", false], ["Travel desk", "Your trip to Darjeeling", "Tickets attached", "Yesterday", false]],
      { user: "A", userColor: "#c2185b", count: 5 }));
    a.append(brA);
    sgA = new Sightgeist(a, { x: W / 2 - 220, y: H - 86 - 62 });
    // Aditya, Pune: Windows, dark, a spreadsheet
    b = h("div", { style: { position: "absolute", inset: 0, filter: "hue-rotate(-8deg) saturate(1.05)" } });
    b.append(wallpaper("teal"));
    const brB = chromeWindow({ x: 0, y: 0, w: W, hh: H - 48, mac: false, dark: true, tabs: [{ title: "Shop sales – Dec", color: "#1e8e3e", letter: "S" }], url: "sheets.example.com/d/shop-sales-dec", profile: "A", profileColor: "#00897b" });
    brB.body.append(sheetApp({ dark: true, title: "Shop sales – Dec", cols: ["Date", "Item", "Qty", "Rate (₹)", "Total (₹)"],
      rows: [["01-12", "Notebooks", 40, 55, 2200], ["02-12", "Pens (box)", 12, 180, 2160], ["03-12", "Files", 25, 40, 1000], ["05-12", "Markers", 30, 35, 1050],
             ["08-12", "Diaries", 15, 220, 3300], ["10-12", "Calculators", 6, 450, 2700], ["12-12", "Notebooks", 55, 55, 3025], ["15-12", "Glue sticks", 50, 20, 1000]], sel: [4, 4] }));
    b.append(brB, winTaskbar({ dark: true, apps: ["files", "browser", "sightgeist"], activeApp: "browser", time: "18:47", date: "29-12-2026" }));
    sgB = new Sightgeist(b, { x: W / 2 - 220, y: H - 48 - 74 });
    root.append(a, b);
    sub = subtitles(root);
    cardA = nameCard(root, "Ananya", "Kolkata", "বাংলা", { dark: false });
    cardB = nameCard(root, "Aditya", "Pune", "मराठी");
  },
  at(t) {
    a.style.display = t < B.start ? "" : "none";
    b.style.display = t >= B.start ? "" : "none";
    cardA(t, 0, B.start);
    cardB(t, B.start, DUR);
    pillAsk(sgA, t, { mic: .1, ask: A.ask, askDur: BN.dur, think: 9, note: 99, talk: 99, talkEnd: 99, request: BN.text, keepText: 5 });
    pillAsk(sgB, t, { mic: B.start + .1, ask: B.ask, askDur: MR.dur, think: 99, note: 99, talk: 99, talkEnd: 99, request: MR.text, keepText: 5 });
    sgA.look(W / 2 + 200, 300); sgB.look(W / 2 - 300, 260);
    // a tilted close-up for her, a slow push for him
    a.style.transformOrigin = "50% 100%";
    a.style.transform = `perspective(1800px) rotateY(${-7 + t * .6}deg) rotateX(3deg) scale(${1.38 + t * .02}) translateY(${-10}px)`;
    camera(b, t, [[B.start, [1.3, W / 2 - 80, H - 260]], [DUR, [1.38, W / 2 - 80, H - 250]]]);
    sub(t, [[A.ask, A.ask + BN.dur + .3, BN.english], [B.ask, B.ask + MR.dur + .3, MR.english]]);
  },
});
