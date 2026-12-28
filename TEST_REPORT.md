# Test report — IITF Campus

## Public access and release pass (28 December 2026)

All numbers from actual local runs on Windows 11 (Python 3.14, Node 24, Flutter 3.24.5).

| Suite | Result |
|---|---|
| Backend (pytest, SQLite) | **109 passed**, including 4 new budget-sweep and error-message regression tests |
| Cloud app Vitest | **146 passed** |
| Cloud app Playwright (phone, tablet, desktop; axe) | **33 passed**, including demo-first entry, sign-in email-limit text, and the website's download states (no release / published release) |
| Flutter (`flutter analyze`, `flutter test`) | clean, **23 passed**, including the on-phone demo and the camera-refusal message |
| npm audit (`web`, `cloud/app`) | 0 vulnerabilities (previously 4 moderate via `workbox-build` → `glob`) |
| Release APKs (`node tool/build_apks.mjs`) | arm64-v8a 36.0 MiB (37,778,404 B), armeabi-v7a 27.9 MiB (29,224,534 B), x86_64 38.6 MiB (40,465,375 B) |

**Emulator (performed):** Pixel 9 Pro image, API 35, x86_64 release APK with the live Supabase preset, debug-signed locally with `ALLOW_DEBUG_SIGNING=1` (not a release). Live sign-in with an unknown address was refused with a plain message. In the on-phone demo as Priya: camera photo, offline capture, queue kept across restart, automatic sync on reconnect. Two defects found and fixed there: silent camera refusal; demo would not open offline. See CLOUD.md for details.

**Not verified:** physical phone, a real account signing in to the live project, real QR decoding, a signed release, and the live website (it serves the earlier package until re-upload). CI for this commit: see the Actions page for `dev/0.3`.

## Cloud edition (28 December 2026, commit ad2123d)

CI run: https://github.com/sunnykumar-dev-105/iitf-campus/actions/runs/52146233172 — all jobs green, including `cloud-db` (PGlite and PostgreSQL 17, 23 tests; 7 mutations caught) and `cloud-app` (typecheck, 146 unit tests, build, Pages package, 27 Playwright journeys at phone, tablet and desktop widths with axe and real in-browser OCR). Flutter field app (local, Flutter 3.24.5): `flutter analyze` clean, **21 passed** (10 existing queue tests plus 11 new: campus tree and roll-up, reading rules (missing ≠ zero, 92-day limit), bill OCR parity, key and tag checks, photo-before-record ordering and idempotent retry, duplicate reading → "already recorded", student reading refused by the server, and four widget journeys (student private report with photo, student mission submission, staff meter reading with OCR confirmation plus offline/online repair, finance role navigation)), `flutter build apk --debug` succeeds. Not covered: the real Supabase project (not yet configured), physical devices, and an emulator run of the cloud edition.

Environment: Windows 11, Python 3.14.7, Node 24.15, Flutter 3.24.5 / Dart 3.5.4, Chromium (Playwright 1.66). Run on 26–27 December 2026. All numbers below are from actual runs.


## Release hardening run (27 December 2026) — current

All numbers below come from actual runs. The tables further down record the earlier initial build and are kept for history.

| Suite | Where | Result |
|---|---|---|
| Backend unit + integration | local SQLite and GitHub Actions on PostgreSQL 17 | **105 passed**, 0 skipped (previously 74) |
| Lint, migrations | local and CI (`ruff check apps config tests`, `makemigrations --check`) | clean, no changes |
| Original research | CI `research` job | `python research/verify_reproduction.py --require-crosscheck`: 5 output CSVs identical cell for cell; 32 MILP objectives cross-checked; committed evidence unchanged |
| Web typecheck, Vitest, build | local and CI | clean, **14 passed**, built |
| End-to-end (Playwright, Chromium) | local and CI | **8 passed (7 desktop, 1 mobile)** |
| Container integration | CI `docker` job (`deploy/ci_integration.sh`) | image build, Postgres, migrate, seed, health, SPA and assets, anonymous refusal, registration, token auth, APIs, evidence upload/download, read-only sample, restart persistence, `pg_dump`/`pg_restore` round trip, no tracebacks: **pass** |
| Flutter | local and CI `mobile` job | `flutter analyze` clean, **10 passed**, debug APK built (CI artifact) |
| UI inspection | local, `node web/e2e/inspect.mjs` | 22 page visits × 3 viewports × 5 roles: no console errors, failed API calls, overflow, unnamed controls or buttons without handlers |
| Android emulator | local, Pixel 9 Pro API 35 | see below |

CI run with every job green: https://github.com/sunnykumar-dev-105/iitf-campus/actions/runs/52073321823 (commit before the documentation update).

### Emulator check (performed)

On a local Android emulator (Pixel 9 Pro image, API 35, `org.iitfcampus.iitf_campus` debug build) against the local backend at `10.0.2.2:8000`:

1. Signed into the sample workspace from the app.
2. Force-stopped the app and turned off Wi-Fi and mobile data.
3. Relaunched the app.
4. Filed a report offline and saw "Saved on this phone".
5. Reconnected.

The item synced once, and the server record has the expected reporter and place. Screenshots are in `docs/screenshots/emulator/`.

This run found two defects, both now fixed:

- Starting offline sent the user back to sign-in.
- The place list was empty unless it had been loaded online.

Not exercised on the emulator: camera capture, QR scanning and photo upload. Nothing was tested on a physical device.

### Defects found and fixed in this round

- CI: 5 research CSVs reported as changed by `git diff` (CRLF stored as LF in the index; not a numeric change).
- Offline queues (web and Flutter) were not bound to user, organisation or server. A queued item could be sent under a different account after an account switch. Items stuck in "syncing" never recovered. Records that depend on a photo could be sent before the photo was accepted.
- Public sample sessions could change administration settings, invite people, upload without limits and use the demo login for a real member.
- Plan conversion accepted an `owner` user id from another organisation (cross-tenant reference).
- Malformed optimizer inputs were accepted. Non-numeric weights caused server errors, and negative capital, zero lifetime and dependency cycles were allowed.
- Device keys and evidence confirmation did not check the meter's jurisdiction. Plan rejection and budget edits did not lock rows.
- Re-reading evidence with a non-numeric rotation caused a server error.
- Organisation purge (sample reset) left stored files on disk.
- `seed_demo` produced a sample with no evidence behind production `ALLOWED_HOSTS` (found by the container job).
- Mobile app: the two offline start-up defects above.

### New tests in this round

- `test_demo_security.py`: 12 tests covering production defaults, read-only mode, tokens, session expiry, sandbox limits, cross-workspace access, invitations and scheduled reset.
- `test_integrity.py`: 9 tests covering cross-tenant owner, double conversion, candidate and scenario validation, dependency cycles, meter jurisdiction, token expiry, audit immutability and secret exposure.
- `test_ocr_robustness.py`: 9 tests on synthetic documents: low contrast, blur, rotation, speckle, inconsistent values, reversed periods, missing fields, receipt arithmetic, and no reading created before confirmation.
  - These measure behaviour, not accuracy. **No OCR accuracy figure is claimed**; all documents are generated and fictional.
- Organisation purge deletes stored files.
- Web offline: 13 queue tests. Flutter: 10 queue tests (isolation, migration, dependency on photos, recovery, session expiry).

### Still not verified

- Physical Android device; camera, QR and photo upload on the emulator; PWA installation on a phone.
- OCR accuracy on real bills (not measured; synthetic documents only).
- Optional LLM assistant provider.
- Screen-reader testing.
- Load testing; long-running retention and reset behaviour on a real host.
- Restore on the owner's hosting platform (only exercised inside CI).
- Any public deployment (none made).

## Initial build run (history)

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
| 25 | Deployment configuration | CI container job: build, Postgres, persistence, backup/restore | ✅ in CI; not deployed |

## Defects found by testing and fixed

- Actions mapped to "open to any member" fell back to the write capability (quiz attempts and others were refused).
- `?format=csv` collided with DRF's URL format override, breaking exports.
- Query invalidation matched keys exactly, so detail views did not refresh after actions.
- Plan input hash differed for equal decimals (`1000000` vs `1000000.00`), marking fresh plans stale.
- Mobile header overflowed at 390 px; grid cards could not shrink; research text overflowed.
- Sync indicator had no accessible name on phones; online state could stay stale after reconnecting.
- Demo reset failed on protected foreign keys (now an organization purge routine, also tested).
- Seeded "verified" project lacked evidence; now seeded through the same evidence flow.

## Not verified (initial build; see the current section above)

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
