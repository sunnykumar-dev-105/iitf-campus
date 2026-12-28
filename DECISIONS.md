# Decisions — IITF Campus

## Public access and release (28 December 2026)

- **Demo is the front door.** `/app/` and the phone app open or offer the fictional demo without an account. It never touches a real workspace (browser IndexedDB on the web, an in-memory workspace on the phone). Real workspaces keep authentication, RLS and roles unchanged.
- **Email verification stays on.** The built-in Supabase mailer cannot reach outside addresses, so the product says so and offers administrator-created accounts instead of weakening sign-up.
- **No advertised artifact that does not exist.** The website's Android button is driven by GitHub Releases at view time and only links a published, non-draft, non-prerelease APK; CI artifacts are never used as download links.
- **Release builds need the owner's key.** Gradle refuses a release build without one; debug signing for releases requires an explicit local opt-in, and the release workflow rejects debug-signed APKs. Keys stay outside Git.
- **One APK per ABI.** Split builds with code shrinking keep downloads near 28–39 MiB instead of one large universal APK.
- **Errors are for people, details for logs.** Research runs and sync return plain messages; stack traces go to the server log only.
- **`glob` override for `workbox-build`.** Fixes the npm audit findings without changing the PWA plugin or its precache output (file lists compared before and after).

## Cloud edition (v0.3)

- **Publishable key only; the database decides.** The browser never holds a privileged key. Every rule (scope, capability, segregation of duties) is enforced in RLS and SECURITY DEFINER functions with `search_path = ''`; the UI hides actions only for convenience.
- **Demo in the browser, not a public shared workspace.** A shared public database would invite abuse and anonymous admin actions. The demo mirrors the SQL rules in IndexedDB and is tested against the same scenarios.
- **Exact solver in the browser, exact check on the server.** Postgres cannot run CP-SAT on the free tier; the server re-evaluates the submitted selection on a hashed snapshot and records optimality only as the solver's claim.
- **Explicit Pages rewrites.** Pages applies `_redirects` even when a file exists, so client routes are listed one by one (parametric routes become a splat under their own prefix).
- **Field app talks to Supabase over plain HTTPS.** A small client (Auth, PostgREST, Storage) keeps the dependency list short, makes every request testable with a mock client and makes it obvious that only the publishable key is involved. The phone refuses secret and service-role keys outright.
- **On-device OCR on the phone.** ML Kit's Latin model runs on the device at no cost; like the web, its output is a suggestion copied only on request and confirmed by a person, then verified by someone else on the web.
- **Self-hosted OCR.** tesseract.js and its model are served from the same origin so no image goes to a third party; results are suggestions a person must confirm.

Each entry: decision · reason · consequence.

1. **One Django application serving API and PWA.** Institutional load is small; one container is the cheapest to host and operate. Consequence: no CORS, same-origin cookies, single deploy.
2. **SQLite for local development, PostgreSQL for production and CI.** PostgreSQL was not installed in the build environment. All queries avoid backend-specific JSON lookups (e.g. `roles__contains`) so both work; CI runs the suite on PostgreSQL.
3. **No PostGIS.** The campus plan uses layout rectangles and site paths; no spatial queries are needed. Revisit if multi-campus distance or catchment analysis is added.
4. **No Celery/Redis yet.** OCR takes ~1.7 s per image locally and runs inside the request; housekeeping runs from `manage.py run_maintenance` on a schedule (Compose `scheduler` service). Add a worker only when measured latency requires it.
5. **RapidOCR (PP-OCR via ONNX Runtime) instead of Tesseract.** Tesseract was not installed; RapidOCR installs from pip with bundled models, works offline, Apache-2.0. PDFs use the text layer first, then pypdfium2 rendering.
6. **OR-Tools CP-SAT for planning.** Exact for binary selection with side constraints; reproduces the published enumeration results (5,763 combinations, 307/61 in the sibling project). Money scaled to paise for integer coefficients; exact Decimal re-evaluation for reported numbers.
7. **Infeasibility explained with a deletion filter over constraint groups.** Gives a minimal conflicting set users can understand ("budget + access route + water") rather than a solver message.
8. **Frozen, hashed plan inputs.** Approval must refer to exactly what was solved. Numbers are canonicalised before hashing (a bug where `1000000` vs `1000000.00` looked different was found and fixed with a regression test).
9. **Capabilities, not roles, in code.** Small colleges let one person hold several roles; capabilities keep checks consistent. Membership `roles` is a list.
10. **Segregation of duties everywhere it affects trust** (evidence, readings, outcomes, plans, reports, repairs, projects, contributions).
11. **Missing is not zero.** `quality="unavailable"` stores `NULL`; totals report unavailable counts separately.
12. **Illustrative emission factors.** Defaults (grid 0.716 kgCO₂e/kWh, diesel 2.68 kgCO₂/L, petrol 2.31, LPG 2.98) are labelled "illustrative — verify" because the exact current official edition could not be confirmed offline. Institutions mark factors verified after checking.
13. **Session auth for web, hashed expiring bearer tokens for mobile.** Avoids storing session cookies in the Flutter app; tokens are revoked on logout and password change.
14. **Opaque QR tags.** Codes contain `IITF:<tag>`; lookup refuses URLs, so a malicious sticker cannot trigger requests.
15. **Assistant is deterministic by default.** Answers are assembled from records the caller can see; an optional provider may only rephrase that grounded context and receives no tools.
16. **Student privacy defaults.** No public profiles; peers see first names only; portfolios visible to the student and supervisors; certificate check pages show only what is printed on the certificate.
17. **Validated chart palette.** Five-slot categorical palettes for light and dark were checked with the dataviz validator (lightness band, chroma, CVD and normal-vision separation, contrast); a sixth slot failed and was dropped.
18. **TypeScript without `strict`.** Kept the default Vite settings plus `noUnused*`; API payloads are typed loosely (`any`) to keep velocity. A stricter pass is a reasonable follow-up.
19. **Flutter dependency pins for Flutter 3.24.5**: `connectivity_plus` 6.x (7.x needs a newer Flutter Gradle plugin); AGP 8.7.3, Gradle 8.10.2, Kotlin 2.0.21, compileSdk 36 (CameraX 1.5 requirements).
20. **No licence chosen.** Selecting a licence is the author's decision; the README says so.
21. **Shared engineering with Post4Planet.** The core (tenancy, evidence pipeline, optimizer, delivery, sync) was written here first and adapted for Post4Planet with attribution; the products keep separate domains, datasets, hypotheses and tests.

## Release hardening (27 December 2026)

22. **Strict research verification instead of `git diff`.** The original scripts run unchanged in a temporary copy. Every output cell must match the committed CSV exactly, with no numeric tolerance. CRLF and BOM differences are reported but do not fail, because they depend on checkout settings, not on the research. Committed evidence is restored to its original bytes.
23. **Offline items belong to a user, an organisation and a server.**
   - Items are never sent under another identity.
   - Items without an owner (from before this change) are kept and must be claimed explicitly.
   - A 401 stops syncing without deleting anything.
   - Records that depend on a photo wait for the server to acknowledge it, and are blocked if the photo is refused.
24. **Sample workspace: read-only by default, not disposable per visitor.**
   - Per-visitor workspaces would mean seeding (with OCR) on every visit.
   - A read-only shared sample plus a sandbox mode with limits and scheduled resets gives the same protection at a fraction of the cost.
   - The guard is middleware, so it covers every endpoint, including function views and bearer tokens.
25. **Organisation purge deletes files after commit.** Resets and deletions must not leave documents on disk. Deleting after commit means a rolled-back purge never loses files.
26. **Cache only what the field form needs.** The mobile app caches the signed-in profile and the place list, per server, organisation and user, so reporting works after an offline start. Nothing else is cached, and the cache is cleared on sign-out or session expiry.
27. **Container checks report through annotations.** GitHub job logs need sign-in to read, so `ci_integration.sh` reports failures and the application log tail as workflow annotations.

