"""Acceptance 24: research experiment reproduction through the Research Lab API."""
import pytest

from apps.research.algorithms import REGISTRY


@pytest.mark.parametrize("algo", ["iitf.payback_reproduction", "iitf.f05_portfolio", "iitf.f05_crossover", "iitf.missionguard_example"])
def test_reproductions_pass_all_reference_checks(algo, db):
    fn, _, defaults = REGISTRY[algo]
    out = fn(**defaults)
    assert out["checks"], "reproductions must compare against reference values"
    failed = [c for c in out["checks"] if not c["pass"]]
    assert not failed, failed


def test_f05_reference_values():
    out = REGISTRY["iitf.f05_portfolio"][0](limit_inr=200000, max_items=4, objective="npv")["results"]
    assert out["feasible_combinations"] == 5763
    assert out["optimal"]["items"] == ["1", "2", "14", "20"]
    assert out["payback_first"]["items"] == ["1", "2", "3", "17"]
    assert round(out["optimal"]["npv"] - out["payback_first"]["npv"]) == 80909


def test_matched_budget_methods_agree():
    out = REGISTRY["iitf.f05_portfolio"][0](limit_inr=166800, max_items=4, objective="npv", count=False)["results"]
    assert out["optimal"]["items"] == out["payback_first"]["items"] == ["1", "2", "3", "17"]


def test_sync_simulation_idempotency_prevents_duplicates():
    out = REGISTRY["sync.reliability"][0](records=300, failure_rate=0.4)["results"]
    assert out["idempotent"]["duplicates"] == 0
    assert out["naive"]["duplicates"] > 0


def test_ocr_accuracy_experiment_runs_on_clean_and_degraded(db):
    out = REGISTRY["ocr.field_accuracy"][0](documents=2, seed=3, levels=(0, 2))["results"]
    assert out["levels"]["0"]["field_accuracy"] >= 0.9
    assert out["levels"]["2"]["field_accuracy"] is not None


def test_research_lab_api_runs_and_exports(campus):
    so = campus["sustainability_officer"]
    exps = so.get("/api/research/experiments/").json()["results"]
    exp = next(e for e in exps if e["algorithm"] == "iitf.payback_reproduction")
    run = so.post(f"/api/research/experiments/{exp['id']}/run/").json()
    assert run["status"] == "ok" and all(c["pass"] for c in run["checks"])
    assert run["provenance"]["datasets"]["inputs"]
    param = so.post(f"/api/research/experiments/{exp['id']}/run/", {"parameters": {"screen_years": 10}}).json()
    assert param["results"]["summary"]["pass_screen"] == 8
    csv = so.get(f"/api/research/runs/{run['id']}/export/?format=csv")
    assert csv.status_code == 200 and b"check,expected,got,pass" in csv.content
    assert campus["student"].get("/api/research/experiments/").status_code == 403
