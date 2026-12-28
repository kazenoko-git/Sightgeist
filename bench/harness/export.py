"""Write the data the /benchmarks page shows, from one full run.

    python3 harness/export.py ../site/public/benchmarks.json results/full/all.jsonl results/full/freefall.jsonl

Keeps only numbers and our own task prompts: no model replies, no screens.
"""
import json, sys, glob, os
from score import summarise

AGENTS = {"sightgeist": "Sightgeist", "freefall": "Freefall"}
NAMES = {"deepseekv4.1-flash-1214": "DeepSeek V4.1 Flash 1214", "deepseekv4.1-flash-1017": "DeepSeek V4.1 Flash 1017",
         "glm5.3-flash": "GLM 5.3 Flash", "gemma4": "Gemma 4", "sarvam-105b": "Sarvam 105B"}
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def label(agent):
    kind, model = agent.split(":", 1)
    model = NAMES.get(model.split("@")[0], model)
    return model if kind == "sightgeist" else f"{AGENTS.get(kind, kind)} · {model}"


def main(dst, *srcs):
    rows = [json.loads(l) for src in srcs for l in open(src) if l.strip()]
    summary = summarise(rows)
    apps = {os.path.basename(os.path.dirname(f)): json.load(open(f))["name"] for f in glob.glob(f"{HERE}/apps/*/app.json")}
    tasks = [t for f in sorted(glob.glob(f"{HERE}/tasks/*.json")) for t in json.load(open(f))]
    models = sorted(summary, key=lambda a: -summary[a]["score"])
    res = {(r["agent"], r["id"]): r for r in rows}
    out = {
        "date": "2026-12-28",
        "models": [{"id": a, "agent": AGENTS.get(a.split(":")[0], a), "name": label(a), **{k: v for k, v in summary[a].items() if k != "click_offset"}}
                   for a in models],
        "tasks": [{"id": t["id"], "app": apps.get(t["app"], t["app"]), "tier": t["tier"], "steps": t["steps"], "prompt": t["prompt"],
                   "runs": [{"passed": r["passed"], "partial": r["partial"], "seconds": r["seconds"], "actions": r["n_actions"]}
                            if (r := res.get((a, t["id"]))) else None for a in models]}
                  for t in tasks],
    }
    json.dump(out, open(dst, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out['models'])} models, {len(out['tasks'])} tasks -> {dst} ({os.path.getsize(dst)} bytes)")


if __name__ == "__main__":
    main(sys.argv[1], *sys.argv[2:])
