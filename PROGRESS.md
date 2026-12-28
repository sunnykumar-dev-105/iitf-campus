# Progress — IITF Campus

Last updated: 28 December 2026. Legend: ✅ implemented and tested · 🟡 implemented, partially tested or limited · ⏳ pending · ⛔ blocked on external action.

## Public access and release pass (28 December 2026)

| Area | Status | Evidence |
|---|---|---|
| Research Lab budget sweep (Django) no longer fails on an unsaved scenario | ✅ tested | 4 regression tests in `backend/tests/test_research.py`; 109 backend tests pass |
| Run failures and sync errors show plain messages, details only in the server log | ✅ tested | `test_failed_runs_show_a_plain_message_not_internals` |
| Demo opens first on `/app/`; sign-in at `/app/?signin`; email limits explained | ✅ tested | Playwright journeys |
| Website: Launch, Install (per browser), Download Android App from GitHub Releases only | ✅ tested | Playwright with mocked empty and published release lists |
| Website screenshots replaced with current, successful captures | ✅ | `cloud/app/e2e/site-shots.mjs` refuses error pages; `docs/screenshots/07-research-lab.png` replaced |
| On-phone demo, camera refusal message, demo opens offline (Flutter) | ✅ tested | 23 flutter tests + emulator |
| Release APKs split per ABI, code shrinking, signing guard | ✅ built | arm64-v8a 36.0 MiB (37,778,404 B), armeabi-v7a 27.9 MiB (29,224,534 B), x86_64 38.6 MiB (40,465,375 B) |
| npm audit (web, cloud app) | ✅ 0 vulnerabilities | `glob` override for `workbox-build` |
| Signed Android release on GitHub | ⛔ owner | signing key and repository secrets (`mobile/RELEASING.md`) |
| Re-upload of `cloud/pages/out` | ⛔ owner | CLOUD.md step 4 |
| Mail service (SMTP) for self sign-up | ⛔ owner decision | CLOUD.md step 2 |
| Real-account sign-in, physical phone, real QR decode | ⏳ unverified | |

## Cloud edition (28 December 2026)

| Area | Status | Evidence |
|---|---|---|
| Supabase schema, RLS, workflows | ✅ tested | 23 DB tests on PGlite and PostgreSQL 17, 7 mutations caught: https://github.com/sunnykumar-dev-105/iitf-campus/actions/runs/52146233172 |
| Campus-first web app at `/app/` with demo backend | ✅ tested | 146 unit tests, 27 browser journeys at 3 viewports in CI |
| Packaged for Cloudflare Pages | ✅ built | `cloud/pages/out` (not committed) |
| Uploaded to https://iitf-campus.pages.dev | ⛔ owner | re-upload `cloud/pages/out` (CLOUD.md step 4) |
| Database applied to Supabase project xtvilbiqtiillfgiwyis | ✅ checked | anonymous reads refused (42501), email confirmation on, probed with the publishable key on 28 December 2026 |
| Cloud sign-in against the real project | ⏳ unverified | needs steps 1–3 |
| Flutter field app, cloud edition (Phase 4) | ✅ tested | 21 flutter tests (widget journeys against a Supabase stand-in), analyze clean, debug APK builds; see CLOUD.md#field-app-flutter-cloud-edition |
| Field app on an emulator | ✅ performed | release build, Pixel 9 Pro API 35: demo, camera, offline queue and sync, permission refusal; see TEST_REPORT.md |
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
