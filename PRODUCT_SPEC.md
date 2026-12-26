# Product specification — IITF Campus

Derived from the original product plan ([docs/PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md)) and the master engineering brief. Status per capability is tracked in [PROGRESS.md](PROGRESS.md).

## Purpose

Help an institution decide what needs attention, what to fund, what to change without spending money, and how to show whether people benefited — **without compromising the educational service it exists to provide**.

Central rule: a plan may never silently trade away a protected educational service (classrooms, labs, library, drinking water, sanitation, access, safety, continuity) to improve a financial or environmental score. When money is short, the system shows the deficit instead.

## Users and what they see

| Role | Primary needs | Navigation |
|---|---|---|
| Student | Report problems, join verified missions, learn, propose ideas, private portfolio | Home, Evidence (own), Campus Care, Student Sustainability |
| Teacher | Supervise clubs, verify contributions, review proposals | + review queues |
| Maintenance worker | Work orders, repair evidence, asset QR lookup, maintenance logs | Home, Campus Care, Projects (tasks), Assets |
| Facility manager | Triage issues, routing, assets, readings, inspections | Operations and evidence workspaces |
| Sustainability officer | Evidence verification, indicators, planning, research | Most workspaces |
| Finance | Budgets, reservations, expenses, appraisal | Finance, Decisions (view), Reports |
| Principal / director | MissionGuard rules, approvals, certificates | Everything except administration |
| Auditor | Independent verification, audit log, research, reports | Read-mostly + verify |
| Administrator | Members, roles, jurisdictions, invitations, institution settings | Administration |

Capabilities are enforced on the server (`backend/apps/core/capabilities.py`); the web navigation only mirrors them.

## Functional scope

1. **Accounts and tenancy** — registration with institution creation, sign-in (session for web, expiring bearer tokens for mobile), invitations with one-time links, role and jurisdiction management, at least one administrator kept, account anonymisation, organization purge.
2. **Evidence** — camera or upload (JPG/PNG/WebP/PDF/CSV/XLSX, 15 MB), magic-byte validation, SHA-256 fingerprint, exact-duplicate detection, perceptual-hash similarity, image quality checks, user-directed crop/rotate, OCR (RapidOCR; PDF text layer or rendered pages), field extraction for electricity/water bills, fuel receipts, invoices and meter photos, unit/range/cross-field validation, side-by-side human confirmation with correction history, independent verification, private authorised download, soft delete and retention purge, optional consent-based location.
3. **Operations data** — indicators across environmental/social/governance/economic, meters with indices, readings with quality (measured/calculated/estimated/unavailable) and status, cross-record anomaly checks, spreadsheet import with preview/commit/undo, inbound-only device integration, emission factors with source and status.
4. **Assets** — registry with opaque QR tags (SVG), lookup that refuses URLs, maintenance history, replacement due dates, estimated energy.
5. **Environmental intelligence** — monthly pro-rated totals, verified and estimated shares, Scope 1/2 inventory with factor provenance, building intensity, flagged readings.
6. **Social and governance** — stakeholder feedback with small-group suppression, policies with review dates, risk register and heat map, guided inspections that raise work orders, confidential/anonymous grievances with tracking codes, audit findings.
7. **Finance** — budgets (restricted/eligible categories, expiry), transactional reservations, expenses with overrun alerts, NPV/payback/discounted payback/IRR/break-even, life-cycle cost comparison.
8. **MissionGuard** — protected service rules with source, approver, check and review dates, interim measures; pass/fail/unknown board.
9. **Decision Studio** — candidates (capital, multi-year profile, benefits, upkeep, adverse-case share, staff hours, energy/water/CO₂, social/governance scores, service effects, dependencies, exclusive groups, mandatory/locked), scenarios (budget, yearly budgets, staff, max projects, horizon, rate, objective, weights, benefit factor), CP-SAT solving with honest status, financial-only comparison, alternatives, per-project explanations, Pareto trade-off, budget and benefit sensitivity, switching points, infeasibility diagnosis with minimal conflicting constraints and minimum budget, frozen-input approval, conversion to a funded portfolio.
10. **Delivery** — portfolios, projects with projected snapshot, team, milestones, Kanban tasks with dependencies and cycle prevention, comments, expenses, evidence, completion with evidence, independent verification, reopening, calendar, overdue escalation to designated backups.
11. **Campus Care** — categories, routing rules, SLA by priority, assignment, start, resolution with after-photo, verification (journey check for access barriers), reporter rating, reopen, duplicates, confidential reporter, escalation, public timeline.
12. **Engage** — clubs and team membership (first names only to peers), missions with evidence rules, contributions verified by supervising teachers (verified hours ≤ claimed), events with capacity and attendance, lessons (English/Hindi) and server-graded quizzes, student proposals → teacher review → Decision Studio candidate (as an assumption), institution certificates citing verified work with a public check code, individual and team portfolios.
13. **Impact** — baselines (freezable), targets, outcomes with before/after, comparison area, uncertainty, observed savings, verification, negative results reopen projects; summary never mixes projection and observation.
14. **Research Lab** — questions, hypotheses, datasets with provenance and checksums, experiments with algorithm, baseline, parameters, methodology and limitations; runs record parameters, results, reference checks, provenance, code version and runtime; JSON/CSV export.
15. **Assistant** — grounded, permission-aware answers (anomalies, plan explanations, protected services, emissions, own tasks, evidence search, guidance in English/Hindi) with citations; optional provider may only rephrase; cannot act.
16. **Reports** — frozen snapshots, approval by someone other than the preparer, correction as a new linked version, PDF/CSV/JSON export.
17. **Offline** — web: IndexedDB queue and form drafts, automatic sync with backoff; mobile: SQLite queue; server: per-item idempotent `/api/sync/` with conflict reporting.

## Non-functional

Organization and jurisdiction isolation on every query; CSRF-protected sessions; hashed, expiring tokens; throttled credential and public endpoints; security headers; privacy-conscious logs (redacted credentials and e-mails, hashed IPs); WCAG-minded UI (keyboard, labels, table equivalents for charts, reduced motion, status never by colour alone); responsive from 360 px; light and dark themes; installable PWA; works without any paid AI service.
