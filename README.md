# IITF Campus

**Intelligent Institutional Transformation Framework** — evidence-aware sustainability decisions for schools, colleges and universities that protect the educational mission.

> Research and engineering extension of the team project for **SIH1372** (Smart India Hackathon 2023, Government of Jharkhand higher-education ESG challenge). The original hackathon result belongs to that team project; this repository is a new, independently developed implementation. The software described here has **not** won an award and has **not** been validated in a real institution.

**Project website:** https://iitf-campus.pages.dev/ — research summary, findings, screenshots and status. `https://iitf-campus.pages.dev/app/` is reserved for the working application and currently explains its status; it is not yet a live application. Sister project: [Post4Planet](https://post4planet.pages.dev/).

## Cloud edition (v0.3 preview)

A campus-first web app for free hosting lives in `cloud/` and is served at https://iitf-campus.pages.dev/app/ once uploaded. Its public form is a fictional demo that runs in your browser; a Supabase workspace appears only after an administrator connects one. See [CLOUD.md](CLOUD.md).

![Command Centre](docs/screenshots/01-command-centre.png)

## What it does

IITF Campus runs the whole improvement cycle in one place:

**Capture evidence → check it → understand problems → plan within real limits → approve → deliver → measure what actually changed.**

| Workspace | What people do there |
|---|---|
| Command Centre | Role-aware "what needs me today", with reasons and urgency |
| Campus Explorer | Interactive 2D campus plan with consumption, issue, maintenance, accessibility and protected-service layers |
| Evidence Hub | Photograph or upload bills and receipts; values are read with open-source OCR and confirmed side by side with the original; a different person verifies |
| Asset Registry | Assets with opaque QR tags, maintenance history and replacement dates |
| Environmental | Energy, water, waste, fuel and Scope 1–2 emissions with measured / estimated / unavailable shown separately |
| Social Impact · Governance | Access, safety, feedback (small groups suppressed), policies, risks, guided inspections, confidential grievances |
| Financial | Budgets, reservations, spend, NPV / payback / IRR calculator, life-cycle comparisons, expected vs actual |
| Campus Care | Photo-based problem reporting → routing → work order → repair evidence → independent verification → reporter feedback / reopen |
| MissionGuard | Minimum classroom, lab, library, water, sanitation, access and safety levels no plan may breach |
| Decision Studio | OR-Tools CP-SAT portfolio optimisation with budgets, staff, dependencies, alternatives, service floors, robust and multi-objective modes, explanations, sensitivity and infeasibility diagnosis |
| Project Portfolio | Approved plans become projects with reserved funds, Kanban tasks, milestones, comments, expenses, completion and verification |
| Student Sustainability | Clubs, missions, events, lessons and quizzes, student proposals, teacher-verified contributions, institution certificates — private by default |
| Impact Centre | Baselines, targets and observed outcomes kept separate from projections; comparison-area (difference-in-differences) estimates |
| Research Lab | Reproducible experiments with dataset provenance, parameters, reference checks and exports |
| Reports · Administration | Versioned evidence-linked reports (PDF / CSV / JSON), members, roles, jurisdictions, invitations, audit log |

A **Flutter app** gives students, teachers and maintenance staff a focused mobile experience: report problems with photos, submit missions, capture evidence, scan asset QR codes and work through repair orders, all with an SQLite offline queue. It now opens in the cloud edition (place-first: find or scan a room, then report, record or check; see [CLOUD.md](CLOUD.md#field-app-flutter-cloud-edition)).

## Try it locally

Requirements: Python 3.12+ (tested on 3.14), Node 22+ (tested on 24). Optional: Flutter 3.24+, Docker.

```bash
# Backend
python -m venv .venv && .venv/Scripts/pip install -r backend/requirements-dev.txt   # use .venv/bin on macOS/Linux
cp .env.example .env
cd backend && python manage.py migrate && python manage.py seed_demo && python manage.py runserver

# Web (another terminal)
cd web && npm ci && npm run dev    # http://localhost:5173
```

On the sign-in page, choose a role under **Explore the sample campus**. Everything in the sample workspace is fictional. The sample is available in development (`DJANGO_DEBUG=1`); in production it is off unless `DEMO_WORKSPACE_ENABLED=1`, and then read-only (see DEPLOYMENT.md). To start a real, empty workspace choose **Set up a workspace**.

Production-like stack: `docker compose up --build` (PostgreSQL + app on :8000). See [DEPLOYMENT.md](DEPLOYMENT.md).

## Tests

| Suite | Command | Result (27 Dec 2026) |
|---|---|---|
| Backend (pytest, SQLite) | `cd backend && pytest -o addopts=""` | 109 passed |
| Web unit (Vitest) | `cd web && npm test` | 14 passed |
| End-to-end (Playwright, desktop + mobile) | `cd web && npx playwright test` | 8 passed |
| Mobile (flutter test) | `cd mobile && flutter test` | 23 passed |
| GitHub Actions (PostgreSQL, research verifier, e2e, container integration, Flutter) | `.github/workflows/ci.yml` | all jobs green |
| Research reproduction | Research Lab or `pytest tests/test_research.py` | 39/39 reference checks match |

Details, including what was **not** verified, are in [TEST_REPORT.md](TEST_REPORT.md).

## Research

The SIH1372 Research 03 material is preserved in [`research/source`](research/source) and reproduced by the application: 13 public campus audit paybacks, the SCTCE 24-measure portfolio (5,763 feasible combinations; NPV-optimal package differs from shortest-payback-first by ₹80,909 of modelled NPV), and the canteen-lighting switching point (≈414 h/yr). See [RESEARCH.md](RESEARCH.md). These are computational results on transcribed public documents, not observed outcomes.

## Documentation

[PRODUCT_SPEC](PRODUCT_SPEC.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DEVELOPMENT_PLAN](DEVELOPMENT_PLAN.md) · [PROGRESS](PROGRESS.md) · [DECISIONS](DECISIONS.md) · [TEST_REPORT](TEST_REPORT.md) · [DEPLOYMENT](DEPLOYMENT.md) · [RESEARCH](RESEARCH.md) · [CHANGELOG](CHANGELOG.md) · [original product plan](docs/PRODUCT_PLAN.md)

## Screenshots

| | |
|---|---|
| ![Explorer](docs/screenshots/02-campus-explorer.png) | ![Decision Studio](docs/screenshots/04-decision-studio-plan.png) |
| ![Evidence OCR (dark)](docs/screenshots/03-evidence-ocr-confirmation-dark.png) | ![MissionGuard](docs/screenshots/05-missionguard.png) |
| ![Project Kanban](docs/screenshots/06-project-kanban.png) | ![Research Lab](docs/screenshots/07-research-lab.png) |

Mobile: [report a problem](docs/screenshots/09-mobile-report-problem.png) · [student portfolio](docs/screenshots/10-mobile-student-portfolio.png) · [student home](docs/screenshots/12-mobile-student-home.png)

## Honest boundaries

- Research software, not an accreditation, compliance or certification system.
- Emission factors shipped as defaults are **illustrative** and labelled as such until an institution verifies them.
- OCR suggestions are never treated as verified evidence; a person confirms and a different person verifies. File hashes show a file has not changed since upload; they do not prove a document is genuine.
- No institution has used or endorsed this software. No real-world savings are claimed.

## Licence

No licence has been chosen yet; until the author adds one, all rights are reserved. Research data in `research/source` consists of figures transcribed from public documents, which remain the property of their publishers.
