# Progress — IITF Campus

Last updated: 27 December 2026. Legend: ✅ implemented and tested · 🟡 implemented, partially tested or limited · ⏳ pending · ⛔ blocked on external action.

## Milestones

| Milestone | Status |
|---|---|
| M0 Inspect sources, specs | ✅ research reproduced byte-identically; specs written |
| M1 Architecture, database, auth, design system | ✅ |
| M2 Evidence capture, validation, verification | ✅ |
| M3 ESG and operational workspaces | ✅ |
| M4 Research and decision intelligence | ✅ |
| M5 Execution, projects, tasks, impact | ✅ |
| M6 Student and mobile experiences | ✅ web + Flutter (Android debug APK built; not run on a physical device) |
| M7 Integration, UX refinement, tests | ✅ automated inspection at 3 viewports × 5 roles; e2e passing |
| M8 Deployment preparation | 🟡 Dockerfile/Compose/CI written; Docker build not run locally (Docker not installed); not deployed |

## Capability inventory

| Capability | Status | Evidence |
|---|---|---|
| Registration, institution onboarding, login/logout, mobile tokens | ✅ | `test_auth_and_isolation.py`, e2e "registers a new institution" |
| Invitations, role and jurisdiction management, last-admin guard | ✅ | tests |
| Cross-organization isolation, jurisdiction scoping | ✅ | tests (read, list, link, header spoofing, download) |
| Account anonymisation, organization purge, evidence retention purge | ✅ | tests |
| Evidence upload validation, fingerprint, duplicate + similarity detection | ✅ | `test_evidence.py` |
| Real OCR on images and PDFs, extraction, validation, manual fallback | ✅ | tests use real RapidOCR; e2e capture flow |
| Human confirmation with correction history; independent verification | ✅ | tests + e2e |
| Crop/rotate re-read, voice-assisted entry (Web Speech API) | 🟡 | implemented; voice depends on browser support and was not automatically tested |
| Readings, quality states, anomaly flags, import preview/commit/undo, device push | ✅ | tests |
| Emissions inventory with factor provenance | ✅ | tests; default factors illustrative |
| Assets, QR SVG, safe lookup, maintenance | ✅ | tests |
| Feedback (k=5 suppression), policies, risks, inspections → work orders, grievances | ✅ | tests (inspection submit path via UI only) |
| Budgets, reservations, expenses, overruns, finance calculators | ✅ | tests |
| MissionGuard rules and board | ✅ | tests + UI |
| CP-SAT optimisation, explanations, Pareto, sensitivity, infeasibility diagnosis | ✅ | optimizer unit tests (incl. brute-force comparison), research reproductions |
| Plan submit/approve/reject, stale-input refusal, conversion with reservations | ✅ | tests |
| Projects, Kanban with dependencies, comments, expenses, completion, verification, reopen, calendar, escalation | ✅ | tests + UI |
| Campus Care full cycle incl. accessibility journey check | ✅ | tests + e2e |
| Engage: clubs, missions, contributions, quizzes, proposals, certificates, portfolios | ✅ | tests |
| Impact: baselines, targets, outcomes, DiD, negative results reopen | ✅ | tests |
| Research Lab with reproducible runs and exports | ✅ | tests + e2e |
| Reports with approval, correction versions, PDF/CSV/JSON | ✅ | tests |
| Assistant (grounded rules, permission-aware, EN/HI guidance) | ✅ | tests; optional LLM provider path untested (no provider configured) |
| Web offline queue, drafts, auto-sync | ✅ | Vitest + Playwright offline e2e |
| Flutter app: login, report, capture, missions, work orders, QR, sync queue | 🟡 | `flutter test` (queue/sync logic) passes, APK builds; UI not exercised on a device or emulator |
| PWA installability | 🟡 | manifest + service worker generated; install not tested on a phone |
| Docker / PostgreSQL | 🟡 | CI runs tests on PostgreSQL; local Docker build not verified |
| Deployment to a public host | ⛔ | needs the owner's hosting account (see DEPLOYMENT.md) |
| Push to GitHub | ⛔/🟡 | see final handoff; `gh` was not authenticated in the build environment |

## Known gaps and next steps

1. Run the Flutter app on an emulator/device and add widget tests for the main screens.
2. Verify `docker compose up` and the CI workflow on GitHub.
3. Replace illustrative emission factors with the current official values when an institution adopts the system.
4. E-mail delivery for invitations and notifications (currently in-app; invitation links are shared manually).
5. Optional: Celery worker for very large PDFs (current OCR is synchronous, ~1.7 s per page on the build machine).
6. Field study and reviewer experiment described in RESEARCH.md (requires real participants and approvals).

## Resume checklist

`git log --oneline` → read this file and DECISIONS.md → `cd backend && pytest -o addopts=""` → `cd web && npm test && npx playwright test`.
