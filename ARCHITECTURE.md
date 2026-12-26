# Architecture — IITF Campus

One deployable application (Django serves the API and the built PWA) plus a Flutter client. No microservices: the load profile of an institution does not justify them (see DECISIONS.md).

```
┌────────────── Browser (PWA) ──────────────┐     ┌──── Flutter app (Android) ────┐
│ React 19 · TS · Tailwind 4 · Radix · cmdk │     │ http · sqflite queue · camera │
│ TanStack Query · ECharts · Motion · dnd-kit│     │ mobile_scanner (QR)           │
│ IndexedDB queue + drafts · service worker │     │ secure token storage          │
└──────────────┬────────────────────────────┘     └──────────────┬────────────────┘
               │ session + CSRF                    bearer token  │
               ▼                                                 ▼
┌────────────────────────── Django 6 + DRF (gunicorn) ──────────────────────────┐
│ core        tenancy, sites tree, audit, revisions, notifications, sync, search │
│ accounts    users, organizations, memberships, invitations, API tokens         │
│ evidence    upload validation → fingerprint → quality → OCR → extract → review │
│ operations  indicators, meters, readings, factors, assets, import, devices     │
│ esg         feedback, policies, risks, inspections, grievances, findings       │
│ finance     calc engine (Decimal), budgets, reservations                       │
│ decisions   MissionGuard rules, candidates, scenarios, plan runs, optimizer    │
│ delivery    portfolios, projects, tasks, milestones, comments, expenses        │
│ impact      baselines, targets, outcomes                                        │
│ care        issues, routing, events          engage   clubs … certificates     │
│ research    registry of executable experiments    assistant   reports          │
└───────┬───────────────────────────────┬───────────────────────────────────────┘
        ▼                               ▼
 PostgreSQL (prod) / SQLite (dev)   Private file storage (local volume or S3-compatible)
```

## Request path and security

1. Authentication: `BearerTokenAuthentication` (hashed, expiring `ApiToken`) or `CsrfSessionAuthentication`.
2. `resolve_membership` picks the membership for the `X-Organization` slug (or the only membership). A membership elsewhere grants nothing.
3. `OrgCapability` checks the view's `capabilities[action]` against `CAPABILITIES`.
4. `OrgScopedViewSet.get_queryset` filters by organization, then by jurisdiction (`scope_site.path` prefix), then by ownership where the role lacks a view-all capability.
5. `OrgSerializer` restricts every related-object field to the same organization.
6. Writes record an `AuditEvent`; updates create a `Revision` with field diffs and enforce optimistic `version` checks.

Evidence files are never served statically; `/api/evidence/{id}/download/` re-runs all checks and sets `no-store`, `nosniff` and a restrictive CSP.

## Key components

**Evidence pipeline** (`apps/evidence/pipeline.py`): extension allow-list + magic bytes, PIL verify, PDF encryption/page limits, SHA-256, Laplacian sharpness/brightness/contrast checks, pHash similarity (Hamming ≤ 8), RapidOCR (PP-OCR ONNX) with row grouping, PDF text layer or pypdfium2 rendering, regex field specs per document type with confidence, validation (period sanity, reading difference vs billed units, implied tariff, quantity × rate). OCR failure always yields blank fields for manual entry.

**Optimizer** (`apps/decisions/optimizer.py`): binary CP-SAT model with budget (total and per year), staff, project count, exclusive groups, dependencies, mandatory/locked, and service floors `baseline + Σ effects ≥ max(floor, baseline)`. Objectives: NPV, adverse NPV, robust (max of the minimum), energy, carbon, water, social, weighted, min-cost. Lexicographic tie-break (objective, then capital, then staff). Infeasibility: deletion filter over constraint groups → minimal conflicting set; minimum-cost solve → required budget and shortfall. Explanations force each decision the other way and re-solve. Pareto: epsilon-constraint. Sensitivity: budget and benefit sweeps plus bisection switching points. Money is scaled to paise for the solver; results are recomputed exactly with Decimal.

**Plan lifecycle**: `build_inputs` freezes every solver input with a SHA-256 hash (numbers canonicalised); approval recomputes the hash and refuses stale plans; conversion creates projects, milestones and budget reservations inside one transaction with `select_for_update` on the plan and budget.

**Offline sync**: clients send `{client_uuid, kind, payload}` items to `/api/sync/`. `SyncReceipt(organization, client_uuid)` is unique, so a retried item returns `duplicate` with the original id. Items route through the same serializers and permission checks as online requests. Conflicts (e.g. an inspection already submitted, or a changed `base_version`) are reported, not overwritten.

**Research engine** (`apps/research/algorithms.py`): each algorithm returns results, reference checks against `research/source`, and provenance (dataset checksums, seed, synthetic flag). Runs store code version (git SHA or `APP_VERSION`).

## Data model (abridged)

`Organization` ⟶ `Membership(roles[], scope_site)` ⟵ `User`. `Site` tree with materialised `path`. `EvidenceFile` ⟶ `ExtractedField`, `EvidenceReview`; `Reading` ⟶ `Indicator`, `Meter`, `EvidenceFile`, `ImportBatch`. `ServiceRequirement`; `Candidate` (M2M `depends_on`); `Scenario` ⟶ `PlanRun(inputs, inputs_hash, result)` ⟶ `Portfolio` ⟶ `Project` ⟶ `Task`, `Milestone`, `Expense`, `Outcome`, `BudgetReservation` ⟶ `Budget`. `Issue` ⟶ `IssueEvent`. Engage: `Club`, `ClubMembership`, `Mission`, `Contribution`, `Event`, `LearningModule`, `Quiz`, `StudentProposal`, `Certificate`. Research: `ResearchQuestion`, `Hypothesis`, `Dataset`, `Experiment`, `ExperimentRun`.

## Frontend

Route-level code splitting; one `Chart` component enforces the validated palette (light and dark), recessive axes, tooltips, legends only for ≥2 series, a table view and reduced-motion handling. `DataTable` renders a table on wide screens and cards on phones. Query invalidation is prefix-based (`useAct`). The service worker precaches the shell only; API responses are never cached.
