# Changelog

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
