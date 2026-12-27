"""Create the public sample workspace: a fictional college with clearly synthetic data.

Every figure is generated here. Workflows (OCR, planning, approval, conversion) run through the real engines.
Usage: python manage.py seed_demo [--reset] [--no-ocr]
"""
import io
import random
from datetime import date, timedelta
from decimal import Decimal as D

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Membership, Organization, User
from apps.core.models import Site

DEMO_NAME = "Greenfield Institute of Technology (Fictional sample)"

PEOPLE = [
    ("director", "Meera Iyer (demo director)", "director@demo.iitf.local", ["director"]),
    ("admin", "Kabir Sen (demo administrator)", "admin@demo.iitf.local", ["admin"]),
    ("sustainability_officer", "Nisha Rao (demo sustainability officer)", "sustainability@demo.iitf.local", ["sustainability_officer"]),
    ("facility_manager", "Arjun Das (demo facility manager)", "facilities@demo.iitf.local", ["facility_manager"]),
    ("finance", "Farah Khan (demo finance)", "finance@demo.iitf.local", ["finance"]),
    ("teacher", "Dr. Vikram Joshi (demo teacher)", "teacher@demo.iitf.local", ["teacher"]),
    ("student", "Ananya (demo student)", "student@demo.iitf.local", ["student"]),
    ("student2", "Rohan (demo student)", "student2@demo.iitf.local", ["student"]),
    ("auditor", "Leela Menon (demo auditor)", "auditor@demo.iitf.local", ["auditor"]),
    ("maintenance", "Suresh (demo maintenance)", "maintenance@demo.iitf.local", ["maintenance"]),
    ("staff", "Grace (demo staff)", "staff@demo.iitf.local", ["staff"]),
]

# Plan coordinates: 1000 x 640 units.
BUILDINGS = [
    ("ACAD", "Academic Block A", "building", {"x": 60, "y": 60, "w": 260, "h": 150}, 5200, 900, True),
    ("SCI", "Science Block", "building", {"x": 360, "y": 60, "w": 220, "h": 150}, 3800, 420, False),
    ("LIB", "Central Library", "library", {"x": 620, "y": 60, "w": 160, "h": 120}, 1900, 300, True),
    ("ADMIN", "Administration", "office", {"x": 820, "y": 60, "w": 130, "h": 110}, 1100, 80, True),
    ("HOSTB", "Hostel North", "hostel", {"x": 60, "y": 300, "w": 220, "h": 140}, 4300, 320, False),
    ("HOSTG", "Hostel South", "hostel", {"x": 320, "y": 300, "w": 220, "h": 140}, 4100, 300, True),
    ("CANT", "Canteen", "building", {"x": 580, "y": 300, "w": 150, "h": 100}, 700, 250, True),
    ("PUMP", "Pump House", "utility", {"x": 770, "y": 300, "w": 90, "h": 70}, 80, None, None),
    ("GRND", "Sports Ground", "outdoor", {"x": 600, "y": 450, "w": 340, "h": 160}, None, None, None),
]
ROOMS = [
    ("ACAD", "ACAD-101", "Classroom 101", "classroom", 60), ("ACAD", "ACAD-102", "Classroom 102", "classroom", 60),
    ("ACAD", "ACAD-201", "Seminar Hall", "classroom", 150), ("SCI", "SCI-LAB1", "Physics Lab", "laboratory", 40),
    ("SCI", "SCI-LAB2", "Chemistry Lab (first floor)", "laboratory", 36), ("SCI", "SCI-CSE", "Computer Lab", "laboratory", 60),
    ("LIB", "LIB-READ", "Reading Hall", "library", 200), ("HOSTB", "HOSTB-WASH", "North Hostel Washrooms", "utility", None),
]


class Command(BaseCommand):
    help = "Seed the fictional public sample workspace."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true")
        parser.add_argument("--no-ocr", action="store_true", help="Skip OCR on sample bills (faster)")

    def handle(self, *args, **opts):
        existing = Organization.objects.filter(is_demo=True)
        if existing.exists() and not opts["reset"]:
            self.stdout.write("Sample workspace already exists. Use --reset to rebuild.")
            return
        from apps.core.purge import purge_organization

        for org in existing:
            purge_organization(org)
        User.objects.filter(email__endswith="@demo.iitf.local").delete()
        self.rng = random.Random(2026)
        with transaction.atomic():
            self.build(opts["no_ocr"])
        self.stdout.write(self.style.SUCCESS(f"Seeded '{DEMO_NAME}'."))

    # ------------------------------------------------------------------
    def build(self, no_ocr):
        from apps.operations.analytics import seed_defaults
        from apps.research.views import ensure_research_workspace

        org = Organization.objects.create(name=DEMO_NAME, kind="college", state="Fictional", is_demo=True,
                                          settings={"banner": "All people, places and figures in this workspace are fictional."})
        self.org = org
        self.u = {}
        for key, name, email, _roles in PEOPLE:
            user = User.objects.create_user(email, None, display_name=name)
            user.set_unusable_password()
            user.save()
            self.u[key] = user
        for key, name, _email, roles in PEOPLE:
            Membership.objects.create(user=self.u[key], organization=org, roles=roles, title=name.split("(")[1].rstrip(")") if "(" in name else "",
                                      backup=self.u["facility_manager"] if key == "maintenance" else None)
        seed_defaults(org, self.u["admin"])
        self.sites()
        self.meters_and_readings()
        self.assets()
        self.services()
        self.finance()
        self.candidates_and_plan()
        self.care()
        self.engage()
        self.esg()
        if not no_ocr:
            self.evidence()
        ensure_research_workspace(org, self.u["sustainability_officer"])

    def site(self, code):
        return Site.objects.get(organization=self.org, code=code)

    def sites(self):
        root = Site.objects.create(organization=self.org, kind="campus", name="Greenfield main campus", code="MAIN",
                                   layout={"x": 0, "y": 0, "w": 1000, "h": 640}, created_by=self.u["admin"])
        for code, name, kind, layout, area, cap, acc in BUILDINGS:
            Site.objects.create(organization=self.org, parent=root, kind=kind, name=name, code=code, layout=layout, area_m2=area,
                                capacity=cap, is_accessible=acc, created_by=self.u["admin"])
        for parent, code, name, kind, cap in ROOMS:
            Site.objects.create(organization=self.org, parent=self.site(parent), kind=kind, name=name, code=code, capacity=cap,
                                is_accessible=code != "SCI-LAB2", created_by=self.u["admin"])
        for code, name in [("DEPT-PHY", "Physics Department"), ("DEPT-CHEM", "Chemistry Department"), ("DEPT-CSE", "Computer Science Department"), ("DEPT-EST", "Estates & Maintenance")]:
            Site.objects.create(organization=self.org, parent=root, kind="department", name=name, code=code, created_by=self.u["admin"])

    def meters_and_readings(self):
        from apps.operations.models import Indicator, Meter, Reading

        elec = Indicator.objects.get(organization=self.org, code="ENV.ELEC.GRID")
        water = Indicator.objects.get(organization=self.org, code="ENV.WATER.SUPPLY")
        solar = Indicator.objects.get(organization=self.org, code="ENV.ELEC.SOLAR")
        diesel = Indicator.objects.get(organization=self.org, code="ENV.FUEL.DIESEL")
        waste = Indicator.objects.get(organization=self.org, code="ENV.WASTE.TOTAL")
        diverted = Indicator.objects.get(organization=self.org, code="ENV.WASTE.DIVERTED")
        base_kwh = {"ACAD": 9000, "SCI": 11500, "LIB": 4200, "ADMIN": 2600, "HOSTB": 10500, "HOSTG": 9800, "CANT": 3900, "PUMP": 2100}
        today = timezone.localdate()
        first = (today.replace(day=1) - timedelta(days=720)).replace(day=1)
        months = []
        cur = first
        while cur < today.replace(day=1):
            nxt = (cur + timedelta(days=32)).replace(day=1)
            months.append((cur, nxt - timedelta(days=1)))
            cur = nxt
        readings = []
        for code, base in base_kwh.items():
            s = self.site(code)
            m = Meter.objects.create(organization=self.org, site=s, kind="electricity", identifier=f"GF-E-{code}", unit="kWh", indicator=elec)
            for i, (a, b) in enumerate(months):
                season = 1 + 0.28 * (a.month in (4, 5, 6)) - 0.12 * (a.month in (12, 1)) - (0.35 if code.startswith("HOST") and a.month in (5, 6, 12) else 0)
                v = D(round(base * season * self.rng.uniform(0.93, 1.07)))
                quality, status = ("measured", "verified" if i < len(months) - 3 else "confirmed")
                if code == "PUMP" and i % 5 == 0:
                    quality = "estimated"
                if code == "CANT" and i == len(months) - 7:
                    quality, v = "unavailable", None
                if code == "SCI" and i == len(months) - 2:
                    v = D(base * 2.9)  # A deliberate anomaly for the demo: an overnight load left running.
                readings.append(Reading(organization=self.org, site=s, indicator=elec, meter=m, period_start=a, period_end=b, value=v, unit="kWh",
                                        cost=(v * D("8.9")).quantize(D("1")) if v else None, quality=quality, status=status, source="import",
                                        created_by=self.u["sustainability_officer"], verified_by=self.u["auditor"] if status == "verified" else None))
        wm = Meter.objects.create(organization=self.org, site=self.site("PUMP"), kind="water", identifier="GF-W-BULK", unit="kL", indicator=water)
        sm = Meter.objects.create(organization=self.org, site=self.site("LIB"), kind="solar", identifier="GF-S-LIB", unit="kWh", indicator=solar)
        for i, (a, b) in enumerate(months):
            readings.append(Reading(organization=self.org, site=self.site("PUMP"), indicator=water, meter=wm, period_start=a, period_end=b,
                                    value=D(round(5200 * self.rng.uniform(0.9, 1.12) * (1.15 if a.month in (4, 5) else 1))), unit="kL",
                                    cost=D(round(5200 * 22)), quality="measured", status="verified", source="import", created_by=self.u["facility_manager"]))
            readings.append(Reading(organization=self.org, site=self.site("LIB"), indicator=solar, meter=sm, period_start=a, period_end=b,
                                    value=D(round(1450 * (1.2 if a.month in (3, 4, 5) else 0.85 if a.month in (7, 8) else 1) * self.rng.uniform(0.9, 1.05))),
                                    unit="kWh", quality="measured", status="verified", source="device", created_by=self.u["facility_manager"]))
            readings.append(Reading(organization=self.org, site=self.site("ADMIN"), indicator=diesel, period_start=a, period_end=b,
                                    value=D(round(180 * self.rng.uniform(0.5, 1.6))), unit="L", cost=D(round(180 * 92)), quality="measured",
                                    status="confirmed", source="manual", created_by=self.u["facility_manager"]))
            readings.append(Reading(organization=self.org, site=self.site("MAIN"), indicator=waste, period_start=a, period_end=b,
                                    value=D(round(3100 * self.rng.uniform(0.9, 1.1))), unit="kg", quality="measured", status="confirmed", source="manual",
                                    created_by=self.u["facility_manager"]))
            readings.append(Reading(organization=self.org, site=self.site("MAIN"), indicator=diverted, period_start=a, period_end=b,
                                    value=D(round(3100 * (0.22 + 0.012 * i) * self.rng.uniform(0.9, 1.1))), unit="kg", quality="estimated",
                                    status="confirmed", source="manual", created_by=self.u["facility_manager"]))
        for r in readings:
            r.row_key = r.compute_row_key()
        Reading.objects.bulk_create(readings)
        from apps.operations.analytics import check_reading

        last = Reading.objects.filter(organization=self.org, site=self.site("SCI"), indicator=elec).order_by("-period_end")[1]
        last.flags = check_reading(last)
        last.save()

    def assets(self):
        from apps.operations.models import Asset, MaintenanceRecord

        spec = [("ACAD-101", "fan", "Ceiling fans (60 W)", 12, 60, 7, 2014), ("ACAD-102", "fan", "Ceiling fans (60 W)", 12, 60, 7, 2014),
                ("ACAD-201", "lighting", "Fluorescent tube lights", 40, 40, 6, 2012), ("SCI-LAB1", "lab_equipment", "Spectrometer", 1, 350, 3, 2018),
                ("SCI-LAB2", "lab_equipment", "Fume hood", 2, 750, 4, 2016), ("SCI-CSE", "it", "Desktop computers", 60, 120, 6, 2020),
                ("LIB-READ", "lighting", "LED panels", 48, 36, 10, 2023), ("LIB", "solar", "Rooftop solar array 12 kWp", 1, None, None, 2022),
                ("HOSTB-WASH", "water_fixture", "Washroom taps", 24, None, None, 2010), ("HOSTB", "pump", "Overhead tank pump", 1, 3700, 5, 2011),
                ("HOSTG", "hvac", "Room coolers", 30, 180, 6, 2019), ("CANT", "lighting", "Canteen tube lights", 44, 40, 9, 2013),
                ("PUMP", "pump", "Borewell pump 7.5 HP", 1, 5600, 6, 2009), ("ADMIN", "generator", "Diesel generator 62.5 kVA", 1, None, None, 2015),
                ("ACAD", "accessibility", "Wheelchair ramp, main entrance", 1, None, None, 2021)]
        self.asset_objs = {}
        for i, (site, cat, name, qty, w, hrs, year) in enumerate(spec):
            a = Asset.objects.create(organization=self.org, site=self.site(site), category=cat, name=name, quantity=qty, rated_power_w=w, daily_hours=hrs,
                                     install_date=date(year, 6, 1), expected_life_years={"fan": 12, "lighting": 10, "pump": 15, "it": 6, "hvac": 10}.get(cat, 15),
                                     purchase_cost=D(self.rng.randint(5, 400) * 1000), essential=cat in ("lab_equipment", "pump", "accessibility"),
                                     status="faulty" if name == "Fume hood" else "active", created_by=self.u["facility_manager"], tag=f"GF-{i + 1:04d}")
            self.asset_objs[name] = a
            if cat in ("pump", "generator", "lab_equipment"):
                MaintenanceRecord.objects.create(organization=self.org, asset=a, date=timezone.localdate() - timedelta(days=self.rng.randint(20, 300)),
                                                 kind="preventive", description="Scheduled service and inspection.", cost=D(self.rng.randint(2, 12) * 1000),
                                                 created_by=self.u["maintenance"])

    def services(self):
        from apps.decisions.models import ServiceRequirement as SR

        today = timezone.localdate()
        common = dict(organization=self.org, created_by=self.u["director"], approved_by=self.u["director"], last_checked=today - timedelta(days=12), review_date=today + timedelta(days=170))
        self.sr = {
            "access": SR.objects.create(site=self.site("SCI-LAB2"), category="accessibility", name="Accessible route to Chemistry Lab", metric="Step-free route available (1 = yes)",
                                        unit="route", baseline_value=0, floor_value=1, source="Academic council resolution AC/2026/14 (fictional)",
                                        interim_measure="Practicals for affected students moved to Physics Lab on Tuesdays.", **common),
            "lab": SR.objects.create(site=self.site("SCI"), category="laboratory", name="Practical sessions delivered", metric="Delivered / scheduled practical sessions",
                                     unit="%", baseline_value=85, floor_value=95, source="Department timetable (fictional)", **common),
            "water": SR.objects.create(site=self.site("HOSTB"), category="drinking_water", name="Hostel North water supply", metric="Hours per day with running water",
                                       unit="h/day", baseline_value=14, floor_value=18, source="Hostel committee standard (fictional)", **common),
            "class": SR.objects.create(site=self.site("ACAD"), category="classroom", name="Classrooms available for timetable", metric="Usable classrooms",
                                       unit="rooms", baseline_value=42, floor_value=40, source="Timetable office (fictional)", **common),
            "library": SR.objects.create(site=self.site("LIB"), category="library", name="Library opening hours", metric="Hours open per weekday",
                                         unit="h/day", baseline_value=12, floor_value=10, source="Library rules (fictional)", **common),
            "sanitation": SR.objects.create(site=self.site("HOSTB-WASH"), category="sanitation", name="Working washrooms, Hostel North", metric="Functional washroom units",
                                            unit="units", baseline_value=None, floor_value=20, source="Hostel committee standard (fictional)", **common),
        }

    def finance(self):
        from apps.finance.models import Budget

        today = timezone.localdate()
        self.budget = Budget.objects.create(organization=self.org, name="Unrestricted capital FY 2026-27", fiscal_year="2026-27", fund_source="Institution reserves",
                                            amount=D(1200000), created_by=self.u["finance"])
        Budget.objects.create(organization=self.org, name="Green campus grant (restricted)", fiscal_year="2026-27", fund_source="Fictional state grant",
                              amount=D(500000), restricted=True, eligible_categories=["energy", "renewable"], expires_on=today + timedelta(days=45), created_by=self.u["finance"])
        Budget.objects.create(organization=self.org, name="Maintenance operating budget", fiscal_year="2026-27", kind="opex", amount=D(800000), created_by=self.u["finance"])

    def candidates_and_plan(self):
        from apps.decisions.models import Candidate, Scenario
        from apps.decisions.views import build_inputs, jsonable, problem_from_inputs
        from apps.decisions import optimizer as opt
        from apps.decisions.models import PlanRun

        so = self.u["sustainability_officer"]
        mk = lambda **kw: Candidate.objects.create(organization=self.org, created_by=so, **kw)  # noqa: E731
        sr = self.sr
        c = {}
        c["access"] = mk(title="Step-free route to Chemistry Lab", site=self.site("SCI-LAB2"), category="accessibility", capital_cost=320000, staff_hours=60,
                         social_score=8, service_effects={str(sr["access"].id): "1"}, evidence_status="documented", description="Ramp, handrails and door widening; quote on file.")
        c["lab"] = mk(title="Repair fume hood and spectrometer", site=self.site("SCI"), category="equipment", capital_cost=130000, staff_hours=24, social_score=6,
                      service_effects={str(sr["lab"].id): "12"}, evidence_status="documented")
        c["water"] = mk(title="Replace hostel rising main and pump controls", site=self.site("HOSTB"), category="water", capital_cost=280000, annual_benefit=36000,
                        water_kl_year=1800, staff_hours=48, social_score=6, service_effects={str(sr["water"].id): "6"}, evidence_status="documented")
        c["led"] = mk(title="LED retrofit, Academic Block and canteen", site=self.site("ACAD"), category="energy", capital_cost=210000, annual_benefit=62000, annual_om=2000,
                      energy_kwh_year=6900, staff_hours=40, downside_factor="0.7", evidence_status="estimated", lifetime_years=10)
        c["sensors"] = mk(title="Occupancy sensors (after LED retrofit)", site=self.site("ACAD"), category="energy", capital_cost=95000, annual_benefit=14500,
                          energy_kwh_year=1600, staff_hours=16, downside_factor="0.5", evidence_status="assumed")
        c["sensors"].depends_on.set([c["led"]])
        c["fan_now"] = mk(title="Replace 24 classroom fans with BLDC now", site=self.site("ACAD"), category="energy", exclusive_group="acad-fans", capital_cost=86400,
                          annual_benefit=18000, energy_kwh_year=2020, staff_hours=12, downside_factor="0.8", evidence_status="estimated")
        c["fan_fail"] = mk(title="Replace classroom fans at failure", site=self.site("ACAD"), category="energy", exclusive_group="acad-fans", capital_cost=21600,
                           annual_benefit=4500, energy_kwh_year=505, staff_hours=4, downside_factor="0.8", evidence_status="estimated")
        c["solar"] = mk(title="Add 25 kWp solar, Hostel South", site=self.site("HOSTG"), category="renewable", capital_cost=520000, annual_benefit=98000, annual_om=6000,
                        energy_kwh_year=34000, staff_hours=70, downside_factor="0.75", evidence_status="estimated", lifetime_years=20)
        c["cut_lab"] = mk(title="Close Science Block labs on Saturdays", site=self.site("SCI"), category="energy", capital_cost=0, annual_benefit=21000,
                          energy_kwh_year=2400, staff_hours=2, service_effects={str(sr["lab"].id): "-6"}, evidence_status="estimated",
                          description="Saves energy but cuts practical sessions below the protected floor.")
        c["taps"] = mk(title="Fix leaking washroom taps, Hostel North", site=self.site("HOSTB-WASH"), category="water", capital_cost=18000, annual_benefit=9000,
                       water_kl_year=420, staff_hours=10, evidence_status="documented", social_score=2)
        self.cands = c
        scenario = Scenario.objects.create(organization=self.org, created_by=so, name="FY 2026-27 capital plan", budget=D(1000000), staff_hours=300,
                                           max_projects=6, horizon_years=10, discount_rate=D("0.08"), objective="npv",
                                           description="Protected services first, then best modelled NPV within ₹10 lakh.")
        Scenario.objects.create(organization=self.org, created_by=so, name="Tight budget (₹7 lakh)", budget=D(700000), staff_hours=300, max_projects=6,
                                objective="npv", description="Tests whether protected work still fits.")
        inputs, digest = build_inputs(scenario)
        result = opt.optimise(problem_from_inputs(inputs), count=True)
        run = PlanRun.objects.create(organization=self.org, created_by=so, scenario=scenario, inputs=inputs, inputs_hash=digest, result=jsonable(result),
                                     solver_status=result["status"], status="converted", submitted_by=so, decided_by=self.u["director"],
                                     decided_at=timezone.now() - timedelta(days=40), decision_note="Approved with protected access, lab and water work first.")
        self.deliver(run)

    def deliver(self, run):
        from apps.delivery.models import Expense, Milestone, Portfolio, Project, Task
        from apps.finance.models import BudgetReservation
        from apps.impact.models import Outcome
        from apps.operations.models import Indicator

        today = timezone.localdate()
        port = Portfolio.objects.create(organization=self.org, name="FY 2026-27 capital plan portfolio", fiscal_year="2026-27", plan_run=run, created_by=self.u["director"])
        ids = run.result["plan"]["ids"]
        fm, mw, so = self.u["facility_manager"], self.u["maintenance"], self.u["sustainability_officer"]
        projects = {}
        for o in run.inputs["options"]:
            if o["id"] not in ids:
                continue
            cand = next(c for c in self.cands.values() if str(c.id) == o["id"])
            p = Project.objects.create(organization=self.org, portfolio=port, candidate=cand, site=cand.site, title=o["name"], category=o["category"],
                                       owner=fm, status="in_progress", budget_amount=D(o["capital"]), start_date=today - timedelta(days=35),
                                       due_date=today + timedelta(days=60), created_by=self.u["director"],
                                       projected={k: o[k] for k in ("capital", "annual_benefit", "annual_om", "kwh", "co2_kg", "water", "service")})
            p.team.set([fm, mw, so])
            BudgetReservation.objects.create(organization=self.org, budget=self.budget, project=p, amount=D(o["capital"]), status="committed", created_by=self.u["finance"])
            Milestone.objects.create(organization=self.org, project=p, title="Handover and first use confirmed", due_date=today + timedelta(days=55))
            projects[cand.title] = p
        for p in projects.values():
            t1 = Task.objects.create(organization=self.org, project=p, title="Obtain final quotation", assignee=self.u["finance"], status="done", due_date=today - timedelta(days=20), completed_at=timezone.now() - timedelta(days=21))
            t2 = Task.objects.create(organization=self.org, project=p, title="Schedule works outside teaching hours", assignee=fm, status="doing", due_date=today + timedelta(days=5))
            t3 = Task.objects.create(organization=self.org, project=p, title="Install and test", assignee=mw, status="todo", due_date=today + timedelta(days=30))
            t2.depends_on.set([t1])
            t3.depends_on.set([t2])
            Expense.objects.create(organization=self.org, project=p, amount=(p.budget_amount * D("0.4")).quantize(D("1")), date=today - timedelta(days=15),
                                   vendor="Fictional Supplies Pvt Ltd", description="Advance against purchase order", created_by=self.u["finance"],
                                   reservation=p.reservations.first())
        overdue = Task.objects.filter(project__in=projects.values(), title="Schedule works outside teaching hours").first()
        if overdue:
            overdue.due_date = today - timedelta(days=3)
            overdue.save()
        led = projects.get("LED retrofit, Academic Block and canteen")
        if led:
            led.tasks.update(status="done", completed_at=timezone.now() - timedelta(days=10))
            led.status, led.completed_by, led.completed_at = "verified", fm, timezone.now() - timedelta(days=9)
            led.completion_note = "180 LED fittings installed; 6 tubes retained in the store room as spares."
            led.verified_by, led.verified_at = self.u["auditor"], timezone.now() - timedelta(days=7)
            led.verification_note = "Checked installed count against invoice; lux readings at darkest desks recorded."
            led.save()
            elec = Indicator.objects.get(organization=self.org, code="ENV.ELEC.GRID")
            Outcome.objects.create(organization=self.org, project=led, indicator=elec, metric="Grid electricity, upgraded wing vs comparable wing", unit="kWh/month",
                                   before_value=1000, after_value=800, comparison_before=1000, comparison_after=900, before_period="Jul-Sep 2026",
                                   after_period="Oct-Dec 2026", uncertainty_pct=15, financial_saving=D(10680), status="measured",
                                   method="Difference-in-differences against an unchanged comparable wing; fictional readings.", created_by=so)
        water = projects.get("Replace hostel rising main and pump controls")
        if water:
            water.tasks.update(status="done", completed_at=timezone.now() - timedelta(days=2))
            water.status, water.completed_by, water.completed_at = "completed", fm, timezone.now() - timedelta(days=1)
            water.completion_note = "Rising main replaced; pump controller installed. Awaiting a week of supply-hour logs."
            water.save()

    def care(self):
        from apps.care.models import Issue, IssueEvent, RoutingRule

        RoutingRule.objects.create(organization=self.org, category="water_leak", assignee=self.u["maintenance"], department=self.site("DEPT-EST"), default_priority="high")
        RoutingRule.objects.create(organization=self.org, category="energy_waste", assignee=self.u["maintenance"], department=self.site("DEPT-EST"))
        RoutingRule.objects.create(organization=self.org, category="accessibility", assignee=self.u["facility_manager"], default_priority="high")
        now = timezone.now()
        data = [
            ("student", "HOSTB-WASH", "water_leak", "Tap leaking continuously in washroom 3", "assigned", "high", 30),
            ("student2", "ACAD-102", "energy_waste", "Fans and lights left on after evening class", "resolved", "normal", 80),
            ("staff", "CANT", "sanitation", "Drain blocked near canteen wash area", "verified", "normal", 200),
            ("student", "SCI-LAB2", "accessibility", "No step-free way to reach the Chemistry Lab", "assigned", "high", 400),
            ("teacher", "SCI-LAB1", "damaged_equipment", "Spectrometer display flickering", "in_progress", "normal", 50),
            ("student2", "GRND", "unsafe", "Loose drain cover on the path to the ground", "reported", "critical", 2),
        ]
        for i, (who, site, cat, title, status, prio, hours_ago) in enumerate(data):
            created = now - timedelta(hours=hours_ago)
            assignee = self.u["maintenance"] if cat not in ("accessibility",) else self.u["facility_manager"]
            iss = Issue(organization=self.org, created_by=self.u[who], site=self.site(site), category=cat, title=title, priority=prio, status=status,
                        reference=f"CC-DEMO-{i + 1:03d}", assignee=None if status == "reported" else assignee)
            iss.created_at = created
            iss.set_due()
            if status in ("resolved", "verified"):
                iss.resolved_by, iss.resolved_at, iss.resolution_note = self.u["maintenance"], created + timedelta(hours=20), "Fixed and tested."
            if status == "verified":
                iss.verified_by, iss.verified_at, iss.reporter_rating = self.u["facility_manager"], created + timedelta(hours=30), 4
            if cat == "accessibility":
                iss.interim_measure = "Practicals moved to Physics Lab for affected students until the ramp is built."
                iss.service_requirement = self.sr["access"]
            iss.save()
            Issue.objects.filter(pk=iss.pk).update(created_at=created)
            IssueEvent.objects.create(issue=iss, actor=self.u[who], kind="reported", note="Reported with photo.", at=created)
            if iss.assignee:
                IssueEvent.objects.create(issue=iss, kind="assigned", note=f"Routed to {iss.assignee.display_name}.", at=created + timedelta(minutes=1))

    def engage(self):
        from apps.engage.models import Certificate, Club, ClubMembership, Contribution, Event, LearningModule, Mission, Quiz, StudentProposal

        club = Club.objects.create(organization=self.org, name="Greenfield Eco Club", description="Student sustainability club (fictional).",
                                   supervisor=self.u["teacher"], created_by=self.u["teacher"])
        ClubMembership.objects.create(club=club, user=self.u["student"], role="lead")
        ClubMembership.objects.create(club=club, user=self.u["student2"])
        Club.objects.create(organization=self.org, name="Water Watch Team", description="Finds and reports leaks.", supervisor=self.u["teacher"], created_by=self.u["teacher"])
        m1 = Mission.objects.create(organization=self.org, club=club, title="Switch-off audit", description="After the last class, record rooms with lights or fans left on.",
                                    category="energy", evidence_required="photo", estimated_hours=1, impact_unit="rooms audited", created_by=self.u["teacher"])
        m2 = Mission.objects.create(organization=self.org, club=club, title="Waste segregation week", description="Help the canteen separate wet and dry waste for five days.",
                                    category="waste", evidence_required="none", estimated_hours=5, impact_unit="kg segregated", created_by=self.u["teacher"])
        Mission.objects.create(organization=self.org, title="Leak hunt", description="Find dripping taps and report them through Campus Care.", category="water",
                               evidence_required="photo", estimated_hours=1, impact_unit="leaks reported", created_by=self.u["teacher"])
        c1 = Contribution.objects.create(organization=self.org, mission=m2, club=club, created_by=self.u["student"], description="Helped segregate canteen waste Mon-Fri.",
                                         hours=D(5), impact_value=D(64), impact_unit="kg segregated", status="verified", verified_hours=D(4.5),
                                         verified_by=self.u["teacher"], verified_at=timezone.now() - timedelta(days=12), note="Attendance confirmed by canteen supervisor.")
        Contribution.objects.create(organization=self.org, mission=m1, club=club, created_by=self.u["student2"], description="Audited 14 rooms in Academic Block.",
                                    hours=D(1.5), impact_value=D(14), impact_unit="rooms audited", status="submitted")
        cert = Certificate.objects.create(organization=self.org, recipient=self.u["student"], title="Waste segregation volunteer", issued_by=self.u["director"],
                                          verified_hours=D(4.5), created_by=self.u["director"], code="GFDEMO000001")
        cert.contributions.set([c1])
        now = timezone.now()
        Event.objects.create(organization=self.org, club=club, title="Campus energy walk", site=self.site("ACAD"), starts_at=now + timedelta(days=6),
                             ends_at=now + timedelta(days=6, hours=2), capacity=30, created_by=self.u["teacher"])
        mod = LearningModule.objects.create(organization=self.org, title="Reading an electricity bill", summary="Units, tariffs and what the numbers mean.", order=1,
                                            body="## Units and kWh\nA **kWh** is one kilowatt used for one hour.\n\n## Why the period matters\nBills cover different numbers of days. Compare **kWh per day**, not totals.\n\n## Estimated readings\nIf a bill says *estimated*, the meter was not read. Record it as estimated.",
                                            body_hi="## यूनिट और kWh\nएक kWh का अर्थ है एक किलोवाट एक घंटे तक उपयोग।", created_by=self.u["teacher"])
        Quiz.objects.create(organization=self.org, module=mod, created_by=self.u["teacher"], questions=[
            {"q": "A 60 W fan running for 10 hours uses…", "options": ["0.6 kWh", "6 kWh", "60 kWh"], "answer": 0, "explain": "60 W × 10 h = 600 Wh = 0.6 kWh."},
            {"q": "Two bills cover 28 and 31 days. What should you compare?", "options": ["Total kWh", "kWh per day", "Amount payable"], "answer": 1, "explain": "Normalise by days."},
            {"q": "A bill marked 'estimated' should be recorded as…", "options": ["Measured", "Estimated", "Zero"], "answer": 1, "explain": "Never record an estimate as measured."}])
        LearningModule.objects.create(organization=self.org, title="Water: where does it go?", order=2, summary="Supply, storage and leaks.",
                                      body="## Water balance\nWater supplied minus water accounted for is the *unexplained* balance. It is not automatically a leak.", created_by=self.u["teacher"])
        StudentProposal.objects.create(organization=self.org, club=club, site=self.site("CANT"), created_by=self.u["student"], title="Compost unit for canteen food waste",
                                       problem="About 40 kg of food waste leaves campus each day.", proposed_action="Install a 500 L composter managed by the Eco Club.",
                                       estimated_cost=D(45000), expected_benefit="Compost for campus gardens; less waste collected.", status="submitted")

    def esg(self):
        from apps.esg.models import AuditFinding, Feedback, Grievance, Inspection, InspectionTemplate, Policy, Risk

        today = timezone.localdate()
        for i in range(24):
            Feedback.objects.create(organization=self.org, site=self.site(self.rng.choice(["LIB", "CANT", "HOSTB", "ACAD"])), topic=self.rng.choice(["service", "comfort", "safety", "accessibility"]),
                                    stakeholder=self.rng.choice(["student", "student", "staff"]), rating=self.rng.choice([2, 3, 3, 4, 4, 4, 5]), anonymous=i % 3 == 0,
                                    created_by=None if i % 3 == 0 else self.u["student"])
        for title, area, due in [("Energy conservation policy", "energy", 200), ("Accessible campus policy", "accessibility", -10), ("Water management policy", "water", 90),
                                 ("Green procurement guideline", "procurement", 300)]:
            Policy.objects.create(organization=self.org, title=title, area=area, owner=self.u["sustainability_officer"], effective_from=today - timedelta(days=400),
                                  review_due=today + timedelta(days=due), summary="Fictional sample policy.", created_by=self.u["admin"])
        for title, cat, lk, im in [("Hostel water outage during exams", "service", 4, 4), ("Chemistry lab inaccessible to wheelchair users", "compliance", 5, 4),
                                   ("Diesel price volatility", "financial", 3, 2), ("Electrical overload in Science Block", "safety", 2, 5),
                                   ("Grant funds lapse unused", "financial", 3, 3)]:
            Risk.objects.create(organization=self.org, title=title, category=cat, likelihood=lk, impact=im, owner=self.u["facility_manager"], created_by=self.u["admin"])
        acc = InspectionTemplate.objects.create(organization=self.org, name="Accessible route check", area="accessibility", created_by=self.u["admin"], items=[
            {"key": "entrance", "label": "Step-free entrance", "type": "yes_no", "required": True},
            {"key": "ramp_slope", "label": "Ramp slope gentle enough to use unaided", "type": "yes_no", "required": True},
            {"key": "door_width", "label": "Doors at least 900 mm wide", "type": "yes_no", "required": True},
            {"key": "washroom", "label": "Accessible washroom reachable", "type": "yes_no", "required": False},
            {"key": "notes", "label": "Notes", "type": "text", "required": False}])
        InspectionTemplate.objects.create(organization=self.org, name="Fire safety walk", area="safety", created_by=self.u["admin"], items=[
            {"key": "extinguishers", "label": "Extinguishers in date", "type": "yes_no", "required": True},
            {"key": "exits", "label": "Exits clear", "type": "yes_no", "required": True},
            {"key": "signage", "label": "Exit signage lit", "type": "yes_no", "required": True}])
        Inspection.objects.create(organization=self.org, template=acc, site=self.site("SCI"), inspector=self.u["facility_manager"], scheduled_for=today - timedelta(days=20),
                                  completed_at=timezone.now() - timedelta(days=20), results={"entrance": True, "ramp_slope": False, "door_width": False},
                                  score_pct=33, findings=[{"key": "ramp_slope", "label": "Ramp slope gentle enough to use unaided"}, {"key": "door_width", "label": "Doors at least 900 mm wide"}],
                                  created_by=self.u["facility_manager"])
        Inspection.objects.create(organization=self.org, template=acc, site=self.site("LIB"), inspector=self.u["facility_manager"], scheduled_for=today + timedelta(days=4), created_by=self.u["admin"])
        Grievance.objects.create(organization=self.org, category="accessibility", description="Fictional sample: lab practicals repeatedly rescheduled for a student with a mobility impairment.",
                                 anonymous=True, status="investigating", handler=self.u["director"])
        AuditFinding.objects.create(organization=self.org, title="Diesel readings lack receipts for 3 months", area="evidence", severity="medium",
                                    description="Generator diesel entries for three months have no linked receipts.", owner=self.u["facility_manager"],
                                    due_date=today + timedelta(days=30), created_by=self.u["auditor"])

    def evidence(self):
        """Generate three fictional bill images and push them through the real OCR pipeline."""
        from PIL import Image, ImageDraw, ImageFont
        from rest_framework.test import APIClient

        def bill(lines):
            img = Image.new("RGB", (1000, 560), "white")
            d = ImageDraw.Draw(img)
            try:
                font = ImageFont.truetype("DejaVuSans.ttf", 30)
            except OSError:
                try:
                    font = ImageFont.truetype("arial.ttf", 30)
                except OSError:
                    font = ImageFont.load_default(size=30)
            for i, t in enumerate(lines):
                d.text((40, 36 + i * 72), t, fill=(25, 25, 25), font=font)
            buf = io.BytesIO()
            img.save(buf, "PNG")
            return buf.getvalue()

        today = timezone.localdate()
        m = (today.replace(day=1) - timedelta(days=1))
        start = m.replace(day=1)
        # Seed uploads go through the real API. Use a host the deployment accepts, so this also works when
        # ALLOWED_HOSTS does not include Django's default "testserver".
        from django.conf import settings
        hosts = [h.lstrip(".") for h in settings.ALLOWED_HOSTS if h and h != "*"]
        client = APIClient(HTTP_HOST=hosts[0] if hosts else "localhost")
        so, au = self.u["sustainability_officer"], self.u["auditor"]
        docs = [
            ("electricity_bill", "LIB", ["SAMPLE POWER UTILITY - FICTIONAL BILL", "Consumer No: 7740012345", f"Billing Period: {start:%d-%m-%Y} to {m:%d-%m-%Y}",
                                         "Previous Reading: 41250", "Current Reading: 45460", "Units Consumed: 4,210 kWh", "Amount Payable: Rs 37,469.00"], "verify"),
            ("water_bill", "PUMP", ["SAMPLE WATER BOARD - FICTIONAL", "Connection No: WB-55120", f"Period: {start:%d-%m-%Y} to {m:%d-%m-%Y}",
                                    "Consumption: 5,140 kL", "Amount Payable: Rs 1,13,080.00"], "confirm"),
            ("fuel_receipt", "ADMIN", ["FICTIONAL FUEL STATION", f"Date: {today - timedelta(days=4):%d-%m-%Y}", "Product: Diesel", "Qty: 120.00 L",
                                       "Rate: 91.50", "Amount: 10980.00"], "extract"),
        ]
        from apps.evidence.models import EvidenceFile

        for kind, site, lines, stage in docs:
            client.force_authenticate(so)
            up = SimpleUploadedFile(f"sample-{kind}.png", bill(lines), content_type="image/png")
            r = client.post("/api/evidence/", {"file": up, "kind": kind, "site": self.site(site).id, "title": f"Sample {kind.replace('_', ' ')} (fictional)"},
                            HTTP_X_ORGANIZATION=self.org.slug, format="multipart")
            if r.status_code != 201:
                self.stdout.write(self.style.WARNING(f"Evidence upload failed: {r.status_code} {r.content[:200]}"))
                continue
            ev = r.json()
            if stage in ("confirm", "verify"):
                fields = {f["key"]: f["value"] for f in ev["fields_extracted"]}
                if kind == "water_bill" and not fields.get("period"):
                    fields["period"] = f"{start.isoformat()}/{m.isoformat()}"
                rr = client.post(f"/api/evidence/{ev['id']}/confirm/", {"fields": fields, "site": self.site(site).id}, HTTP_X_ORGANIZATION=self.org.slug, format="json")
                if rr.status_code != 200:
                    self.stdout.write(self.style.WARNING(f"Confirm failed: {rr.content[:300]}"))
                    continue
            if stage == "verify":
                client.force_authenticate(au)
                client.post(f"/api/evidence/{ev['id']}/review/", {"decision": "verify", "note": "Matched against the original bill."}, HTTP_X_ORGANIZATION=self.org.slug, format="json")
        # The verified LED project must carry the evidence its verification relied on (the app enforces this for real users).
        from apps.core.models import AuditEvent
        from apps.delivery.models import Project

        led = Project.objects.filter(organization=self.org, status="verified").first()
        photo = SimpleUploadedFile("led-handover-sample.png", bill(["HANDOVER NOTE - FICTIONAL", "180 LED fittings installed", "Academic Block A and canteen", "Checked by facilities team"]), content_type="image/png")
        client.force_authenticate(self.u["facility_manager"])
        r = client.post("/api/evidence/", {"file": photo, "kind": "after_photo", "title": "LED handover note (fictional)", "site": self.site("ACAD").id},
                        HTTP_X_ORGANIZATION=self.org.slug, format="multipart")
        if led and r.status_code == 201:
            ev = EvidenceFile.objects.get(pk=r.json()["id"])
            led.evidence.add(ev)
            led.outcomes.first() and led.outcomes.first().evidence.add(ev)
            for action, who, days in [("project.in_progress", "facility_manager", 35), ("project.completed", "facility_manager", 9), ("project.verified", "auditor", 7)]:
                AuditEvent.objects.create(organization=self.org, actor=self.u[who], action=action, object_type="project", object_id=str(led.pk),
                                          summary=led.title, at=timezone.now() - timedelta(days=days))
        self.stdout.write(f"Evidence items: {EvidenceFile.objects.filter(organization=self.org).count()}")
