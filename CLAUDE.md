# CLAUDE.md — working notes for this repository

IITF Campus: Django REST backend (`backend/`), React + Vite PWA (`web/`), Flutter app (`mobile/`), preserved research (`research/source`).
Start a session by reading `PROGRESS.md` (state and next steps) and `DECISIONS.md` (why things are the way they are).

## Commands

```bash
# Backend (venv at repo root: .venv)
cd backend
python manage.py migrate && python manage.py seed_demo [--reset]   # fictional sample workspace
python manage.py runserver                                          # :8000
pytest -o addopts=""                                                # 109 tests, ~15 min on Windows (real OCR + CP-SAT)
ruff check apps config
python manage.py run_maintenance                                    # escalations + retention purge

# Web
cd web
npm run dev            # :5173, proxies /api to :8000
npm run typecheck && npm test && npm run build
npx playwright test    # starts servers if not running; needs a seeded DB
node e2e/inspect.mjs <dir>   # screenshots + console/HTTP/overflow problems across roles and viewports

# Mobile
cd mobile && flutter analyze && flutter test && flutter build apk --debug
```

On Windows set `PYTHONIOENCODING=utf-8` when scripts print ₹ or ≥.

CI (`.github/workflows/ci.yml`): backend (PostgreSQL), research verifier, web, e2e, container integration (`deploy/ci_integration.sh`), Flutter.

## Rules that matter

- **Tenancy**: every model has `organization`; every viewset extends `apps.core.permissions.OrgScopedViewSet`; serializers extend `OrgSerializer`, which restricts related-object querysets to the caller's organization. Never query a tenant model without an organization filter.
- **Authorization** is by capability (`apps/core/capabilities.py`), never by role name in views. An action mapped to `None` in `capabilities` is open to any member and must do its own object-level check.
- **Segregation of duties**: submitter ≠ verifier (evidence, readings, outcomes), author ≠ approver (plans, reports), resolver ≠ verifier (Campus Care), owner/completer ≠ verifier (projects). Keep these checks.
- **Honesty in data**: missing is not zero (`quality="unavailable"` stores `NULL`); projections live only in `Project.projected`; observed values only in `Outcome`; illustrative emission factors stay labelled until verified.
- **Optimizer**: `apps/decisions/optimizer.py` is pure Python + CP-SAT. Report solver status truthfully (OPTIMAL vs FEASIBLE vs INFEASIBLE vs UNKNOWN). Plan inputs are frozen and hashed (`build_inputs`); approval refuses stale inputs. Numbers in the hash must go through `num()`.
- **Offline**: client UUIDs + `SyncReceipt` make retries idempotent. `/api/sync/` is per-item, never all-or-nothing.
- **QR codes** carry opaque tags only; never fetch URLs from codes or devices.
- Research reproductions must keep passing their reference checks (`tests/test_research.py`). Do not edit `research/source`.
- Do not commit `.env`, `backend/db.sqlite3`, `backend/private_storage/`, or real personal documents.
- Public sample workspace rules live in `apps/core/demo.py` (read-only by default outside DEBUG). Keep new privileged endpoints in its `PRIVILEGED` list.
- Offline queues (web `src/lib/offline.ts`, Flutter `lib/queue.dart`) are scoped by user, organisation and server; never send an item outside its scope.
