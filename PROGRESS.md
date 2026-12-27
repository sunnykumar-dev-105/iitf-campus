# Progress — IITF Campus

Last updated: 27 December 2026. Legend: ✅ implemented and tested · 🟡 implemented, partially tested or limited · ⏳ pending · ⛔ blocked on external action.

## Cloud edition (28 December 2026)

| Area | Status | Evidence |
|---|---|---|
| Supabase schema, RLS, workflows | ✅ tested | 23 DB tests on PGlite and PostgreSQL 17, 7 mutations caught: https://github.com/sunnykumar-dev-105/iitf-campus/actions/runs/52146233172 |
| Campus-first web app at `/app/` with demo backend | ✅ tested | 146 unit tests, 27 browser journeys at 3 viewports in CI |
| Packaged for Cloudflare Pages | ✅ built | `cloud/pages/out` (not committed) |
| Uploaded to https://iitf-campus.pages.dev | ⛔ owner | re-upload `cloud/pages/out` (CLOUD.md step 4) |
| Database applied to Supabase project xtvilbiqtiillfgiwyis | ⛔ owner | CLOUD.md step 1 |
| Cloud sign-in against the real project | ⏳ unverified | needs steps 1–3 |
| Flutter field app, cloud edition (Phase 4) | ✅ tested | 21 flutter tests (widget journeys against a Supabase stand-in), analyze clean, debug APK builds; see CLOUD.md#field-app-flutter-cloud-edition |
| Field app on an emulator or phone | ⏳ unverified | camera, QR, ML Kit OCR, real sign-in |
| Physical-device testing | ⏳ pending | needs hardware |

## Release hardening (27 December 2026)

| Area | Status | Evidence |
|---|---|---|
| CI failures from the first push | ✅ fixed | all 6 jobs green: https://github.com/sunnykumar-dev-105/iitf-campus/actions/runs/52073321823 |
| Research reproduction (strict, cell for cell) | ✅ | CI `research` job |
| Offline queue isolation (web + Flutter) by user, organisation, server; recovery; photo dependency | ✅ | Vitest 14, flutter test 10, emulator check |
| Mobile offline start (profile and place cache) | ✅ | emulator check (found and fixed) |
| Public sample workspace guard | ✅ | `test_demo_security.py`; off by default, read-only when enabled |
| Security and integrity regression | ✅ | `test_integrity.py`, purge files test |
| OCR robustness on synthetic documents | ✅ behaviour only | `test_ocr_robustness.py`; no accuracy claim |
| Container integration incl. backup/restore | ✅ in CI | `deploy/ci_integration.sh` |
| Flutter analyze, test, debug APK in CI | ✅ | CI `mobile` job, APK artifact |
| UI audit at 3 viewports | ✅ | inspector incl. dead-control check; `docs/screenshots/audit/` |
| Physical device, PWA install on phone | ⏳ | owner or tester with hardware |
| Public deployment | ⛔ | needs the owner's choice of host and account (DEPLOYMENT.md) |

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
| M8 Deployment preparation | ✅ image verified in CI against PostgreSQL (persistence, backup/restore); not deployed |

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
| Docker / PostgreSQL | ✅ | CI backend tests on PostgreSQL; CI container integration job |
| Deployment to a public host | ⛔ | needs the owner's hosting account (see DEPLOYMENT.md) |
| Push to GitHub | ✅ | pushed to `main`; CI green |

## Known gaps and next steps

1. Test the Flutter app on a physical device (camera, QR, photo upload) and add widget tests for the main screens.
2. Run `docker compose up` on the chosen host (the image is verified in CI; Compose itself was not run locally because Docker is not installed here).
3. Replace illustrative emission factors with the current official values when an institution adopts the system.
4. E-mail delivery for invitations and notifications (currently in-app; invitation links are shared manually).
5. Optional: Celery worker for very large PDFs (current OCR is synchronous, ~1.7 s per page on the build machine).
6. Field study and reviewer experiment described in RESEARCH.md (requires real participants and approvals).

## Resume checklist

`git log --oneline` → read this file and DECISIONS.md → `cd backend && pytest -o addopts=""` → `cd web && npm test && npx playwright test`.
