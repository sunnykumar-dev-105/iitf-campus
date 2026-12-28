# Changelog

## 0.3.0 preview — 28 December 2026 (on `dev/0.3`; not released)

- **Fixed.** Django Research Lab budget sweep raised `ValueError` on an unsaved scenario; run and sync failures no longer show internals; website and README screenshots that showed errors were replaced; Android camera refusal is explained; the phone demo opens offline.
- **Added.** Demo-first entry on web and phone, `/app/?signin`, plain email-limit notes, install links and per-browser install help, GitHub-Releases-driven Android download, split-per-ABI release builds with a signing guard, release workflow (`android-v*` tags).
- **Security.** npm audit clean (glob override); website CSP allows only `https://api.github.com` for release lookups.

## 0.2.0 — 27 December 2026 (release hardening; not deployed)

- **Fixed.**
  - CI failures from the first push.
  - Cross-tenant plan owner.
  - Unvalidated optimizer inputs.
  - Missing jurisdiction checks on meters.
  - Server errors on malformed input.
  - Orphaned files after organisation purge.
  - Sample seeding behind production hosts.
  - Mobile offline start-up.
- **Security.**
  - Sample workspace off by default and read-only when enabled.
  - Sandbox limits, short sessions and scheduled reset.
  - Sample and real accounts kept apart.
- **Offline.** Web and Flutter queues are isolated by user, organisation and server, with interrupted-sync recovery, session-expiry handling and photo-before-record ordering.
- **CI.**
  - Strict research verifier.
  - Container integration job, including backup/restore.
  - Flutter analyze, test and debug APK job.
  - Jobs run independently, so all of them report.
- **Tests.** Backend 105; Vitest 14; Playwright 8; Flutter 10. New suites cover the sample-workspace guard, integrity and synthetic OCR robustness.
- **Docs.** DEPLOYMENT.md rewritten (environment, sample policy, HTTPS, resources, health, backup and restore, mobile install and signing); UI audit and emulator screenshots added.

## 0.1.0 — 27 December 2026

First working release of the research extension (not deployed).

- Backend: multi-tenant Django REST API with capability-based roles, jurisdictions, invitations, audit trail and revisions.
- Evidence: validated uploads, fingerprints, duplicate and similarity detection, quality checks, RapidOCR extraction for bills/receipts/meters/PDFs, side-by-side confirmation, independent verification, retention.
- Operations: indicators, meters, readings with data-quality states, anomaly checks, spreadsheet import with undo, inbound device integration, emissions with factor provenance, assets with QR.
- Decisions: MissionGuard service floors; CP-SAT planner with explanations, alternatives, Pareto trade-offs, sensitivity, switching points and infeasibility diagnosis; frozen-input approval; conversion to funded portfolios.
- Delivery, Campus Care, Engage, Impact, Governance, Social, Finance, Reports and Research Lab workspaces.
- Web PWA with 16 workspaces, offline queue and drafts, command palette, grounded assistant, light/dark themes.
- Flutter app for students, teachers and maintenance staff with SQLite offline queue.
- Tests: 74 backend, 6 web unit, 8 end-to-end, 4 Flutter; research reproductions 39/39 reference checks.
- Docker, Compose (PostgreSQL + scheduler) and GitHub Actions CI configuration.
