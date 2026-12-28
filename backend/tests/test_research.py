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


def _ready(org, title, capital, benefit, status="ready", **kw):
    from apps.decisions.models import Candidate

    return Candidate.objects.create(organization=org, title=title, capital_cost=capital, annual_benefit=benefit, status=status, **kw)


def _sweep(actor):
    exps = actor.get("/api/research/experiments/").json()["results"]
    return next(e for e in exps if e["algorithm"] == "org.portfolio_sweep")


def test_budget_sweep_runs_on_workspace_candidates(campus):
    """Regression: the sweep builds an unsaved Scenario; reading its many-to-many relation raised ValueError."""
    org, so = campus["org"], campus["sustainability_officer"]
    _ready(org, "LED retrofit", 100000, 30000)
    _ready(org, "Pump VFD", 200000, 45000)
    _ready(org, "Draft idea", 50000, 90000, status="draft")
    run = so.post(f"/api/research/experiments/{_sweep(so)['id']}/run/").json()
    assert run["status"] == "ok", run["error"]
    rows = run["results"]["sweep"]
    assert [r["budget"] for r in rows] == [75000.0, 150000.0, 225000.0, 300000.0]
    assert [r.get("projects", 0) for r in rows] == [0, 1, 1, 2]  # draft candidates are never planned
    assert len(run["results"]["inputs_hash"]) == 64
    explicit = so.post(f"/api/research/experiments/{_sweep(so)['id']}/run/", {"parameters": {"budgets": "100000, 300000"}}).json()
    assert [r["budget"] for r in explicit["results"]["sweep"]] == [100000.0, 300000.0]


def test_budget_sweep_with_no_candidates_says_so(campus):
    so = campus["sustainability_officer"]
    run = so.post(f"/api/research/experiments/{_sweep(so)['id']}/run/").json()
    assert run["status"] == "ok"
    assert run["results"] == {"message": "No ready candidates in this workspace."}


def test_saved_scenario_still_uses_only_its_chosen_candidates(campus):
    from apps.decisions.models import Scenario
    from apps.decisions.views import build_inputs

    org = campus["org"]
    a, b = _ready(org, "A", 1000, 300), _ready(org, "B", 2000, 500)
    unsaved, _ = build_inputs(Scenario(organization=org, name="tmp"))
    assert {o["name"] for o in unsaved["options"]} == {"A", "B"}
    sc = Scenario.objects.create(organization=org, name="Only B")
    sc.candidates.set([b])
    chosen, _ = build_inputs(sc)
    assert [o["name"] for o in chosen["options"]] == ["B"]
    assert a.pk


def test_failed_runs_show_a_plain_message_not_internals(campus, monkeypatch):
    from apps.research import algorithms

    so = campus["sustainability_officer"]
    exp = _sweep(so)
    bad = so.post(f"/api/research/experiments/{exp['id']}/run/", {"parameters": {"budgets": "1e5, lots"}}).json()
    assert bad["status"] == "failed"
    assert bad["error"].startswith("Budgets must be non-negative numbers") and "'lots'" in bad["error"]

    def boom(**_):
        raise ValueError('"<Scenario: x>" needs to have a value for field "id" at C:\\srv\\app\\apps\\decisions\\views.py')

    monkeypatch.setitem(algorithms.REGISTRY, "org.portfolio_sweep", (boom, "x", {}))
    out = so.post(f"/api/research/experiments/{exp['id']}/run/").json()
    assert out["status"] == "failed"
    for leak in ("ValueError", "Traceback", "views.py", "Scenario", "C:\\"):
        assert leak not in out["error"]
    assert "internal error" in out["error"]
