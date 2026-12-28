"""Summarise result files into one table per agent.

    uv run python harness/score.py results/*.jsonl            # prints a table
    uv run python harness/score.py results/*.jsonl --json out.json

Metrics (what the user asked to measure):
  1 time per action      mean seconds per action (model thinking + doing it)
  2 time per test        mean seconds per task
  3 complexity           tier 1-4 and the fewest actions a task needs; scores are weighted by tier
  4 ease                 extra actions over the optimum, steps used vs needed
  5 accuracy             pass rate, partial credit, invalid actions per task
  6 click precision      mean offset of pixel clicks from the target centre (0 = dead centre, 1 = edge)
  7 extras               false success claims, off-task tools, tokens, pixel misses
"""
import json, sys
from collections import defaultdict
from statistics import mean

WEIGHT = {1: 1, 2: 2, 3: 3, 4: 4}


def summarise(rows):
    by = defaultdict(list)
    for r in rows:
        by[r["agent"]].append(r)
    out = {}
    for agent, rs in by.items():
        acts = [r["sec_per_action"] for r in rs if r.get("sec_per_action")]
        prec = [r["precision"] for r in rs if r.get("precision") is not None]
        w = sum(WEIGHT[r["tier"]] for r in rs)
        out[agent] = {
            "tasks": len(rs),
            "pass_rate": round(sum(r["passed"] for r in rs) / len(rs), 3),
            "score": round(100 * sum(WEIGHT[r["tier"]] * r["partial"] for r in rs) / w, 1),  # tier-weighted, partial credit
            "by_tier": {t: f"{sum(r['passed'] for r in rs if r['tier'] == t)}/{sum(1 for r in rs if r['tier'] == t)}"
                        for t in sorted({r["tier"] for r in rs})},
            "sec_per_action": round(mean(acts), 2) if acts else None,
            "sec_per_task": round(mean(r["seconds"] for r in rs), 1),
            "extra_actions": round(mean(r["extra_actions"] for r in rs), 1),
            "invalid_per_task": round(mean(r["invalid"] for r in rs), 2),
            "click_offset": round(mean(prec), 2) if prec else None,
            "pixel_misses": sum(r["misses"] for r in rs),
            "false_success": sum(r["false_success"] for r in rs),
            "offtask": sum(r["offtask"] for r in rs),
            "tokens_per_task": round(mean(r.get("tokens", 0) for r in rs)),
            "errors": sum(1 for r in rs if r.get("error")),
        }
    return out


if __name__ == "__main__":
    files = [a for a in sys.argv[1:] if a.endswith(".jsonl")]
    rows = [json.loads(l) for f in files for l in open(f) if l.strip()]
    s = summarise(rows)
    if "--json" in sys.argv:
        open(sys.argv[sys.argv.index("--json") + 1], "w").write(json.dumps(s, indent=1))
    cols = ["score", "pass_rate", "by_tier", "sec_per_action", "sec_per_task", "extra_actions",
            "invalid_per_task", "click_offset", "false_success", "tokens_per_task", "errors"]
    print("agent".ljust(32) + "".join(c[:14].ljust(15) for c in cols))
    for a, m in sorted(s.items(), key=lambda kv: -kv[1]["score"]):
        print(a.ljust(32) + "".join(str(m[c])[:14].ljust(15) for c in cols))
