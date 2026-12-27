"""Generate planner cross-validation cases with the reference CP-SAT optimizer.

Run from the repository root with the backend virtualenv:
    .venv/Scripts/python cloud/app/scripts/reference_cases.py
Writes cloud/app/src/domain/fixtures/reference_cases.json. The browser planner test
re-solves every case and must reach the same optimal objective (and the same
selection when the optimum is unique) and the same infeasibility verdicts.
"""
import json
import random
import sys
from decimal import Decimal as D
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend"))
from apps.decisions.optimizer import Option, Problem, ServiceRule, _solve, evaluate  # noqa: E402

rng = random.Random(1372)
cases = []
for n in range(60):
    k = rng.randint(4, 16)
    rules = [ServiceRule(id=f"r{j}", name=f"Service {j}", baseline=D(rng.choice([0, 0, 1])), floor=D(rng.choice([1, 2])))
             for j in range(rng.randint(0, 2))]
    opts = []
    for i in range(k):
        cap = rng.randint(2, 60) * 5000
        opts.append(Option(
            id=f"o{i:02d}", name=f"Measure {i}", capital=D(cap), staff=rng.randint(0, 40),
            annual_benefit=D(rng.randint(0, 30) * 1000 + rng.randint(0, 999)), annual_om=D(rng.randint(0, 3) * 500),
            downside_factor=D(str(rng.choice([0.5, 0.7, 0.75, 0.9, 1]))),
            group=rng.choice(["", "", "", "g1", "g2"]),
            mandatory=rng.random() < 0.06,
            service={r.id: rng.choice([1, 1, 2]) for r in rules if rng.random() < 0.3},
        ))
    for o in opts:
        if rng.random() < 0.12:
            other = rng.choice(opts)
            if other.id != o.id and not other.depends_on:
                o.depends_on = [other.id]
    total = sum(o.capital for o in opts)
    p = Problem(options=opts, rules=rules, budget=D(int(float(total) * rng.uniform(0.15, 0.7))),
                staff_hours=rng.choice([None, 60, 120]), max_projects=rng.choice([None, None, 3, 5]),
                years=rng.choice([8, 10, 15]), rate=D(str(rng.choice([0.06, 0.08, 0.1]))), time_limit=20)
    for objective in ("npv", "robust"):
        status, ids = _solve(p, objective=objective)
        entry = {
            "name": f"case{n:02d}-{objective}", "objective": objective,
            "inputs": {
                "scenario": {"budget": float(p.budget), "staff_hours": p.staff_hours, "max_projects": p.max_projects,
                             "rate": float(p.rate), "years": p.years, "benefit_factor": 1, "include_service_rules": True},
                "options": [{"id": o.id, "title": o.name, "capital": float(o.capital), "annual_benefit": float(o.annual_benefit),
                             "annual_om": float(o.annual_om), "downside_factor": float(o.downside_factor), "staff": o.staff,
                             "group": o.group or "", "mandatory": o.mandatory, "depends_on": o.depends_on,
                             "service": {kk: float(v) for kk, v in o.service.items()}} for o in opts],
                "rules": [{"id": r.id, "name": r.name, "baseline": float(r.baseline), "floor": float(r.floor)} for r in rules],
            },
            "reference_status": status,
        }
        if ids is not None:
            m = evaluate(p, ids)
            entry["reference_ids"] = ids
            entry["reference_npv"] = float(round(m.npv, 2))
            entry["reference_npv_downside"] = float(round(m.npv_downside, 2))
        cases.append(entry)

out = ROOT / "cloud/app/src/domain/fixtures/reference_cases.json"
out.write_text(json.dumps({"generator": "cloud/app/scripts/reference_cases.py", "solver": "OR-Tools CP-SAT (backend/apps/decisions/optimizer.py)",
                           "seed": 1372, "cases": cases}, indent=1))
print(len(cases), "cases;", sum(c["reference_status"] == "OPTIMAL" for c in cases), "optimal;",
      sum(c["reference_status"] == "INFEASIBLE" for c in cases), "infeasible")
