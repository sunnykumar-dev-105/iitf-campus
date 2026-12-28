"""Executable research algorithms. Each returns {"results": ..., "checks": [...], "provenance": ...}.

`checks` compare outputs with the reference values published in research/source. A failed check is reported,
not hidden. Synthetic experiments are labelled as such in their provenance.
"""
from __future__ import annotations

import csv
import hashlib
import random
import statistics
import time
from decimal import Decimal
from pathlib import Path

from django.conf import settings

from apps.decisions import optimizer as opt
from apps.finance.calc import annuity_factor, money

D = Decimal
SOURCE = Path(getattr(settings, "RESEARCH_SOURCE", settings.REPO_DIR / "research" / "source"))



class RunInputError(ValueError):
    """A problem with the run's parameters that the person running it can fix. Its message is shown to them."""

def _read(name):
    with open(SOURCE / f"{name}.csv", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def checksum(name):
    return hashlib.sha256((SOURCE / f"{name}.csv").read_bytes()).hexdigest()[:16]


def _check(label, got, expected, tol=1e-6):
    ok = abs(float(got) - float(expected)) <= tol * max(1, abs(float(expected))) if isinstance(expected, (int, float, Decimal)) else got == expected
    return {"check": label, "expected": expected, "got": got, "pass": bool(ok)}


def payback_reproduction(screen_years=7, benefit_change=0.25, **_):
    """SIH1372 Research 03: recompute simple payback, NPV and sensitivity for 13 public audit cases."""
    rows, ref = _read("inputs"), {r["id"]: r for r in _read("results")}
    out, checks = [], []
    pf = annuity_factor(D("0.08"), 10)
    for r in rows:
        cap, period_inr, ppy = D(r["capital_INR"]), D(r["INR_period"]), D(r["periods_per_year"])
        annual = period_inr * ppy
        pb = cap / annual
        printed = D(r["printed_payback"]) / (12 if r["pb_unit"] == "m" else 1)
        npv = pf * annual - cap
        bc = D(str(benefit_change))
        out.append({"id": r["id"], "institution": r["institution"], "state": r["state"], "printed_y": float(printed), "calc_y": float(pb),
                    "gap_pct": float(100 * (pb / printed - 1)), "npv10_8pct": float(npv), "down_y": float(pb / (1 - bc)), "up_y": float(pb / (1 + bc)),
                    "passes_screen": pb <= screen_years, "fails_if_down": pb <= screen_years < pb / (1 - bc)})
        checks.append(_check(f"{r['id']} payback", round(float(pb), 6), round(float(ref[r["id"]]["calc_y"]), 6), 1e-6))
        checks.append(_check(f"{r['id']} NPV", round(float(npv), 2), round(float(ref[r["id"]]["NPV10at8_INR"]), 2), 1e-6))
    summary = {"n": len(out), "pass_screen": sum(o["passes_screen"] for o in out), "switch_down": sum(o["fails_if_down"] for o in out),
               "median_payback": statistics.median(o["calc_y"] for o in out)}
    if screen_years == 7 and abs(benefit_change - 0.25) < 1e-9:
        checks.append(_check("6 proposals pass a 7-year screen", summary["pass_screen"], 6))
        checks.append(_check("2 of them fail with 25% lower benefit", summary["switch_down"], 2))
        checks.append(_check("F10 resale threshold per fan (₹)", float((D(90000) - 7 * D(11340)) / 30), 354.0))
    return {"results": {"cases": out, "summary": summary}, "checks": checks,
            "provenance": {"datasets": {"inputs": checksum("inputs"), "results": checksum("results")}, "synthetic": False,
                           "note": "Values transcribed from public audit PDFs; assumptions need independent verification."}}


def _f05_options(include25=False, scale14=1.0):
    rows = _read("portfolio")
    opts = []
    for r in rows:
        if r["item"] == "25" and not include25:
            continue
        f = D(str(scale14)) if r["item"] == "14" else D(1)
        opts.append(opt.Option(r["item"], f"{r['type']} {r['item']}", D(r["cost_INR"]), 0, D(r["INR_year"]) * f, kwh=D(r["kWh_year"] or 0) * f, category=r["type"]))
    return opts


def f05_portfolio(limit_inr=200000, max_items=4, objective="npv", include25=False, count=True, **_):
    """SIH1372 Research 03: SCTCE (Kerala) 24-measure portfolio under a fictional capital ceiling, solved with CP-SAT."""
    p = opt.Problem(_f05_options(include25), budget=D(str(limit_inr)), max_projects=int(max_items), years=10, rate=D("0.08"), objective=objective)
    t = time.perf_counter()
    status, ids = opt._solve(p)
    m = opt.evaluate(p, ids)
    greedy, spent = [], D(0)
    for o in sorted(p.options, key=lambda o: (o.capital / o.annual_benefit if o.annual_benefit else D("inf"), int(o.id))):
        if len(greedy) < int(max_items) and spent + o.capital <= D(str(limit_inr)):
            greedy.append(o.id)
            spent += o.capital
    g = opt.evaluate(p, greedy)
    res = {"status": status, "solver_ms": round(1000 * (time.perf_counter() - t)), "optimal": {"items": sorted(ids, key=int), "capital": float(m.capital),
           "gross_inr_y": float(m.base_net), "kwh_y": float(m.kwh), "npv": float(m.npv)},
           "payback_first": {"items": sorted(greedy, key=int), "capital": float(g.capital), "gross_inr_y": float(g.base_net), "npv": float(g.npv)}}
    if count:
        res["feasible_combinations"] = opt.count_feasible(p)["count"]
    checks = []
    ref = [r for r in _read("portfolios") if int(r["limit_INR"]) == int(limit_inr) and int(r["max_items"]) == int(max_items) and r["include25"] == str(bool(include25))]
    method = {"npv": "NPV", "energy": "energy", "gross": "gross"}.get(objective)
    for r in ref:
        if r["method"] == method:
            checks.append(_check("optimal package", " ".join(res["optimal"]["items"]), r["items"]))
            checks.append(_check("optimal NPV", round(res["optimal"]["npv"], 2), round(float(r["NPV_INR"]), 2), 1e-6))
            if count:
                checks.append(_check("feasible combinations", res["feasible_combinations"], int(r["feasible"])))
        if r["method"] == "payback_first":
            checks.append(_check("payback-first package", " ".join(res["payback_first"]["items"]), r["items"]))
    return {"results": res, "checks": checks, "provenance": {"datasets": {"portfolio": checksum("portfolio"), "portfolios": checksum("portfolios")},
                                                               "synthetic": False, "note": "Capital ceiling is fictional; savings are the audit's projections."}}


def f05_crossover(limit_inr=200000, max_items=4, **_):
    """Where does item 14 (canteen lighting) stop belonging in the NPV-optimal package? Bisection on realised share."""
    lo, hi = D(0), D(1)
    base = opt._solve(opt.Problem(_f05_options(), budget=D(str(limit_inr)), max_projects=int(max_items), years=10, rate=D("0.08")))[1]
    for _ in range(30):
        mid = (lo + hi) / 2
        ids = opt._solve(opt.Problem(_f05_options(scale14=mid), budget=D(str(limit_inr)), max_projects=int(max_items), years=10, rate=D("0.08")))[1]
        if "14" in ids:
            hi = mid
        else:
            lo = mid
    hours = hi * 663  # The audit's implied operating hours for item 14 scale linearly with realised saving.
    ref = {r["metric"]: float(r["amount"]) for r in _read("case_checks") if r["source"] == "F05"}
    checks = [_check("crossover share", round(float(hi), 4), round(ref["item14 crossover"], 4), 2e-4),
              _check("crossover hours/year", round(float(hours), 1), round(ref["item14 crossover scaling"], 1), 1e-3)]
    return {"results": {"base_items": sorted(base, key=int), "crossover_share": float(hi), "crossover_hours": float(hours),
                        "interpretation": "Below this share of the projected canteen-lighting saving, a different package has higher modelled NPV."},
            "checks": checks, "provenance": {"datasets": {"portfolio": checksum("portfolio"), "case_checks": checksum("case_checks")}, "synthetic": False}}


def missionguard_example(budget=1000000, max_jobs=4, **_):
    """The product plan's fictional ₹10 lakh worked example, solved with service floors."""
    rules = [opt.ServiceRule("access", "Accessible route to required lab", D(0), D(1)),
             opt.ServiceRule("lab", "Practical sessions delivered (%)", D(85), D(95)),
             opt.ServiceRule("water", "Hostel water service hours/day", D(14), D(18))]
    options = [opt.Option("ACCESS", "Accessible lab route", D(320000), 1, D(0), social=5, service={"access": D(1)}),
               opt.Option("LAB", "Repair lab equipment", D(130000), 1, D(0), social=4, service={"lab": D(12)}),
               opt.Option("WATER", "Repair water supply", D(280000), 1, D(36000), water=D(1800), social=4, service={"water": D(6)}),
               opt.Option("LIGHT", "Improve lighting", D(210000), 1, D(62000), kwh=D(6200), co2_kg=D(4440)),
               opt.Option("SOLAR", "Add solar generation", D(520000), 1, D(98000), kwh=D(14000), co2_kg=D(10024)),
               opt.Option("SKIPACCESS", "Defer access work, keep lab closed", D(0), 0, D(0), service={"lab": D(-10)})]
    p = opt.Problem(options, rules, budget=D(str(budget)), max_projects=int(max_jobs), years=10, rate=D("0.08"))
    result = opt.optimise(p, with_pareto=False, with_sensitivity=False)
    low = opt.Problem(options, rules, budget=D(700000), max_projects=int(max_jobs), years=10, rate=D("0.08"))
    low_status, _ = opt._solve(low)
    diag = opt.diagnose(low) if low_status == "INFEASIBLE" else {}
    checks = []
    if int(budget) == 1000000:
        checks.append(_check("plan", result.get("plan", {}).get("ids"), ["ACCESS", "LAB", "LIGHT", "WATER"]))
        checks.append(_check("planned cost (₹)", float(result["plan"]["capital"]), 940000.0))
        checks.append(_check("₹7 lakh is infeasible", low_status, "INFEASIBLE"))
        checks.append(_check("shortfall at ₹7 lakh (₹)", float(diag.get("budget_shortfall", 0)), 30000.0))
    return {"results": {"plan": result, "at_7_lakh": {"status": low_status, "diagnosis": diag}}, "checks": checks,
            "provenance": {"synthetic": True, "note": "Fictional amounts from the product plan; service effects are illustrative."}}


# ---------------------------------------------------------------- new measurements on synthetic documents


def _render_bill(rng, idx, degrade):
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    units = rng.randint(800, 25000)
    rate = round(rng.uniform(6.5, 11.5), 2)
    amount = round(units * rate, 2)
    m = rng.randint(1, 11)
    start, end = f"01-{m:02d}-2026", f"{28 if m == 2 else 30:02d}-{m:02d}-2026"
    consumer = f"{rng.randint(10, 99)}{rng.randint(1000000, 9999999)}"
    prev = rng.randint(10000, 90000)
    lines = [("SAMPLE ELECTRICITY BILL - FICTIONAL", None), (f"Consumer No: {consumer}", None), (f"Billing Period: {start} to {end}", None),
             (f"Previous Reading: {prev}", None), (f"Current Reading: {prev + units}", None), (f"Units Consumed: {units:,} kWh", None),
             (f"Amount Payable: Rs {amount:,.2f}", None)]
    img = Image.new("RGB", (1000, 640), "white")
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 30)
    except OSError:
        try:
            font = ImageFont.truetype("arial.ttf", 30)
        except OSError:
            font = ImageFont.load_default(size=30)
    for i, (t, _) in enumerate(lines):
        d.text((40 + rng.randint(0, 20), 40 + i * 78), t, fill=(20, 20, 20), font=font)
    if degrade >= 1:
        img = img.rotate(rng.uniform(-2.5, 2.5), expand=False, fillcolor="white")
    if degrade >= 2:
        img = img.filter(ImageFilter.GaussianBlur(1.2))
    if degrade >= 3:
        import numpy as np

        arr = np.asarray(img).astype("int16")
        arr = arr + np.random.default_rng(idx).normal(0, 28, arr.shape).astype("int16")
        img = Image.fromarray(arr.clip(0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1.6))
    truth = {"consumer_number": consumer, "period": f"2026-{m:02d}-01/2026-{m:02d}-{28 if m == 2 else 30:02d}", "units": str(D(units)),
             "amount": str(D(f"{amount:.2f}")), "previous_reading": str(D(prev)), "current_reading": str(D(prev + units))}
    return img, truth


def ocr_field_accuracy(documents=12, seed=7, levels=(0, 1, 2, 3), **_):
    """Field-level OCR extraction accuracy on generated fictional bills at four degradation levels.

    This measures the implemented pipeline on synthetic images. It does not estimate accuracy on real bills.
    """
    from apps.evidence import pipeline

    rng = random.Random(int(seed))
    per_level = {}
    for level in levels:
        correct, total, uncertain_wrong, wrong_marked_certain, times = {}, {}, 0, 0, []
        for i in range(int(documents)):
            img, truth = _render_bill(rng, i, int(level))
            t = time.perf_counter()
            fields = pipeline.validate_fields("electricity_bill", pipeline.extract_fields("electricity_bill", pipeline.ocr_image(img)))
            times.append(time.perf_counter() - t)
            for f in fields:
                total[f.key] = total.get(f.key, 0) + 1
                ok = f.value == truth.get(f.key)
                correct[f.key] = correct.get(f.key, 0) + ok
                if not ok and f.uncertain:
                    uncertain_wrong += 1
                if not ok and not f.uncertain:
                    wrong_marked_certain += 1
        n = sum(total.values())
        errors = n - sum(correct.values())
        per_level[str(level)] = {"field_accuracy": round(sum(correct.values()) / n, 4) if n else None,
                                 "by_field": {k: round(correct[k] / total[k], 3) for k in total},
                                 "errors": errors, "errors_flagged_uncertain": uncertain_wrong, "errors_not_flagged": wrong_marked_certain,
                                 "median_seconds_per_document": round(statistics.median(times), 3) if times else None}
    return {"results": {"levels": per_level, "documents_per_level": int(documents),
                        "level_meaning": {"0": "clean", "1": "slight rotation", "2": "rotation + blur", "3": "rotation + heavy noise + blur"}},
            "checks": [], "provenance": {"synthetic": True, "seed": int(seed), "engine": "RapidOCR (PP-OCR ONNX) + rule-based field extraction",
                                         "note": "Synthetic, fictional bills rendered in code. Real-bill accuracy requires a consented, labelled dataset."}}


def sync_reliability(records=500, failure_rate=0.3, max_retries=6, seed=11, **_):
    """Simulates an offline queue over an unreliable link, comparing idempotent (client UUID) and naive submission.

    Failures are split between lost requests and lost acknowledgements (the server stored it, the client never heard).
    """
    rng = random.Random(int(seed))

    def run(idempotent):
        stored, receipts, lost, attempts = [], set(), 0, 0
        for rid in range(int(records)):
            delivered = False
            for _ in range(int(max_retries)):
                attempts += 1
                if rng.random() < failure_rate / 2:
                    continue  # request lost
                if not (idempotent and rid in receipts):
                    stored.append(rid)
                    receipts.add(rid)
                if rng.random() < failure_rate / 2:
                    continue  # acknowledgement lost, so the client retries
                delivered = True
                break
            if not delivered and rid not in receipts:
                lost += 1
        dup = len(stored) - len(set(stored))
        return {"stored_rows": len(stored), "duplicates": dup, "never_stored": lost, "attempts": attempts}

    return {"results": {"idempotent": run(True), "naive": run(False), "records": int(records), "failure_rate": failure_rate},
            "checks": [], "provenance": {"synthetic": True, "seed": int(seed),
                                         "note": "Simulation of the queue protocol; the API's SyncReceipt behaviour is separately covered by integration tests."}}


def org_portfolio(organization=None, budgets="", **_):
    """Runs the planner on this institution's own ready candidates across several budgets (live data)."""
    from apps.decisions.models import Scenario
    from apps.decisions.views import build_inputs, problem_from_inputs

    levels = []
    for b in str(budgets or "").split(","):
        b = b.strip().replace("_", "")
        if not b:
            continue
        try:
            level = D(b)
        except ArithmeticError:
            level = None
        if level is None or not level.is_finite() or level < 0:
            raise RunInputError(f"Budgets must be non-negative numbers separated by commas, for example 100000,250000 (got {b[:20]!r}).")
        levels.append(level)
    sc = Scenario(organization=organization, name="research sweep", horizon_years=10, discount_rate=D("0.08"))
    inputs, digest = build_inputs(sc)
    if not inputs["options"]:
        return {"results": {"message": "No ready candidates in this workspace."}, "checks": [], "provenance": {"synthetic": False}}
    p = problem_from_inputs(inputs)
    base = sum((o.capital for o in p.options), D(0))
    levels = levels or [money(base * f) for f in (D("0.25"), D("0.5"), D("0.75"), D(1))]
    rows = []
    for b in levels:
        p.budget = b
        st, ids = opt._solve(p)
        if ids is None:
            d = opt.diagnose(p)
            rows.append({"budget": float(b), "status": st, "shortfall": float(d.get("budget_shortfall", 0) or 0)})
        else:
            m = opt.evaluate(p, ids)
            rows.append({"budget": float(b), "status": st, "projects": len(ids), "npv": float(m.npv), "co2_kg": float(m.co2_kg), "gaps": list(m.gaps)})
    return {"results": {"sweep": rows, "inputs_hash": digest}, "checks": [], "provenance": {"synthetic": False, "note": "Live workspace data; estimates as entered."}}


REGISTRY = {
    "iitf.payback_reproduction": (payback_reproduction, "Reproduce 13 public audit paybacks, NPVs and sensitivity", {"screen_years": 7, "benefit_change": 0.25}),
    "iitf.f05_portfolio": (f05_portfolio, "SCTCE 24-measure portfolio: CP-SAT vs payback-first", {"limit_inr": 200000, "max_items": 4, "objective": "npv"}),
    "iitf.f05_crossover": (f05_crossover, "Canteen-lighting switching point", {"limit_inr": 200000, "max_items": 4}),
    "iitf.missionguard_example": (missionguard_example, "₹10 lakh worked example with protected services", {"budget": 1000000, "max_jobs": 4}),
    "ocr.field_accuracy": (ocr_field_accuracy, "OCR field extraction accuracy on synthetic bills", {"documents": 12, "seed": 7}),
    "sync.reliability": (sync_reliability, "Offline sync: idempotent vs naive retries (simulation)", {"records": 500, "failure_rate": 0.3}),
    "org.portfolio_sweep": (org_portfolio, "Budget sweep on this workspace's candidates", {"budgets": ""}),
}
