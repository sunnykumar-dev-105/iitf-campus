# Test report — IITF Campus

Environment: Windows 11, Python 3.14.7, Node 24.15, Flutter 3.24.5 / Dart 3.5.4, Chromium (Playwright 1.66). Run on 26–27 December 2026. All numbers below are from actual runs.

## Summary

| Suite | Command | Result |
|---|---|---|
| Backend unit + integration (SQLite) | `cd backend && pytest -o addopts=""` | **74 passed** (≈190 s; includes real OCR and CP-SAT) |
| Backend lint | `ruff check apps config` | clean |
| Migrations complete | `manage.py makemigrations --check` | no changes |
| Web typecheck | `npm run typecheck` | clean |
| Web unit (Vitest) | `npm test` | **6 passed** |
| Web production build + PWA | `npm run build` | built; service worker generated |
| End-to-end (Playwright) | `npx playwright test` | **8 passed** (7 desktop, 1 mobile Pixel 7) |
| Visual/runtime inspection | `node e2e/inspect.mjs` | 22 page visits × 3 viewports (1440, 820, 390 px) × 5 roles: no console errors, no failed API calls, no horizontal overflow |
| Flutter analyze / test | `flutter analyze && flutter test` | clean · **4 passed** |
| Android build | `flutter build apk --debug` | built (`app-debug.apk`, 220 MB debug build) |
| Original research scripts | `python research/source/reproduce.py && crosscheck.py` | outputs byte-identical; 32 MILP objectives validated |

## Acceptance checklist (brief §11)

| # | Requirement | Test(s) | Result |
|---|---|---|---|
| 1 | Registration and login | `test_register_creates_institution…`, `test_login_logout…`, `test_mobile_token_login…`, e2e register | ✅ |
| 2 | Institution creation | onboarding test; defaults seeded | ✅ |
| 3 | Role-specific access | `test_role_specific_access`, e2e student navigation | ✅ |
| 4 | Cross-organization isolation | `test_cross_organization_isolation`, `test_site_link_must_be_same_org`, download test | ✅ |
| 5 | Data entry, editing, persistence | readings, version conflict, revisions | ✅ |
| 6 | Real OCR on sample documents | `test_real_ocr_extracts_bill_fields`, PDF test, e2e capture | ✅ (fictional generated bills) |
| 7 | OCR failure and manual correction | `test_ocr_failure_falls_back…`, correction test | ✅ |
| 8 | Duplicate evidence | exact + similar image tests | ✅ |
| 9 | Review and approval | evidence, outcome, report, plan segregation tests | ✅ |
| 10 | Dashboard calculations | pro-rating and emissions test | ✅ |
| 11 | Assets and QR | `test_assets_qr_lookup_and_unsafe_codes` | ✅ |
| 12 | Optimisation correctness | brute-force comparison, greedy counter-example, constraints, reproductions | ✅ |
| 13 | Infeasible inputs | minimal conflict + shortfall tests, boundary ₹1,84,999 / ₹1,85,000 | ✅ |
| 14 | Mandatory service protection | service floor test, plan run test | ✅ |
| 15 | Plan approval | stale-input refusal, author ≠ approver, conversion with reservation | ✅ |
| 16 | Project and task execution | Kanban dependency, cycle, completion evidence, verification, reopen | ✅ |
| 17 | Actual-outcome recording | outcome test; projection kept separate | ✅ |
| 18 | Report export | PDF/CSV/JSON test | ✅ |
| 19 | Mobile responsive workflows | inspection at 390 px; mobile e2e | ✅ (emulated viewports) |
| 20 | Offline capture and sync | sync API tests, Vitest queue, Playwright offline, Flutter queue tests | ✅ |
| 21 | Data recovery after reload | Playwright draft-restore test | ✅ |
| 22 | Error and failure states | upload validation, offline errors, permission errors | ✅ |
| 23 | API authorization | unauthenticated, capability and object-level tests | ✅ |
| 24 | Research reproduction | `test_research.py` (all reference checks) | ✅ 39/39 checks |
| 25 | Deployment configuration | Dockerfile, Compose, CI written | 🟡 not executed locally |

## Defects found by testing and fixed

- Actions mapped to "open to any member" fell back to the write capability (quiz attempts and others were refused).
- `?format=csv` collided with DRF's URL format override, breaking exports.
- Query invalidation matched keys exactly, so detail views did not refresh after actions.
- Plan input hash differed for equal decimals (`1000000` vs `1000000.00`), marking fresh plans stale.
- Mobile header overflowed at 390 px; grid cards could not shrink; research text overflowed.
- Sync indicator had no accessible name on phones; online state could stay stale after reconnecting.
- Demo reset failed on protected foreign keys (now an organization purge routine, also tested).
- Seeded "verified" project lacked evidence; now seeded through the same evidence flow.

## Not verified

- Physical Android device or emulator runs of the Flutter UI; camera and QR scanning on hardware.
- PWA installation on a phone; service-worker offline navigation in production build.
- `docker compose up` and the GitHub Actions workflow (Docker unavailable locally; CI not yet run on GitHub).
- OCR accuracy on real bills (only synthetic, fictional documents were used).
- Optional LLM assistant provider integration.
- Screen-reader testing (labels and roles were checked through Playwright's accessibility tree only).
- Load, backup-restore and long-running retention behaviour in production.

## Later fixes (27 December 2026)

- Jurisdiction-scoped users could not open their own evidence before linking a site (found while testing Post4Planet; regression test added, backend now 74 tests).
- Service levels and indicator values were shown as raw decimals.
