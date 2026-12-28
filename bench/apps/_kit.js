// Shared by every sandbox app. An app calls benchKit.register(slug, {state, load, setup}).
//   state(): a plain JSON object describing everything a task could check.
//   load(saved): restore from a saved state (the user switched apps and came back).
//   setup(cfg): put the app in a task's starting position (cfg comes from the task file).
// The kit saves state() to sessionStorage after every user action, so checks can see all apps.
(function () {
  const all = () => {
    const out = {};
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k.startsWith("bench:")) out[k.slice(6)] = JSON.parse(sessionStorage.getItem(k));
    }
    return out;
  };
  window.benchKit = {
    register(slug, app) {
      const save = () => { try { sessionStorage.setItem("bench:" + slug, JSON.stringify(app.state())); } catch (e) {} };
      const saved = sessionStorage.getItem("bench:" + slug);
      if (saved && app.load) app.load(JSON.parse(saved));
      for (const ev of ["click", "input", "change", "keyup", "pointerup", "drop", "wheel"])
        addEventListener(ev, () => setTimeout(save, 0), true);
      setInterval(save, 400);
      addEventListener("pagehide", save);
      window.bench = { slug, state: app.state, all: () => (save(), all()), save,
                       setup: (cfg) => { if (app.setup) app.setup(cfg || {}); save(); } };
      save();
    },
  };
})();
