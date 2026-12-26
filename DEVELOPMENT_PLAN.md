# Development plan — IITF Campus

Requirements trace from the master engineering brief. Status detail lives in PROGRESS.md.

| Brief section | Delivered in | State |
|---|---|---|
| 4 Architecture (web, mobile web, PWA, Flutter, backend, engine, evidence, tests, deploy) | `web/`, `mobile/`, `backend/`, Dockerfile, CI | done; deploy pending owner account |
| 5.1 Authentication and authorization | `apps/accounts`, `apps/core/permissions.py` | done |
| 5.2 Smart evidence capture | `apps/evidence`, `web/src/pages/Evidence.tsx`, mobile Capture | done (voice: browser-dependent) |
| 5.3 Evidence integrity | pipeline, reviews, revisions, audit | done |
| 5.4 Offline workflows | `/api/sync/`, `web/src/lib/offline.ts`, `mobile/lib/queue.dart` | done |
| 5.5 Environmental intelligence | `apps/operations/analytics.py`, Environment page | done (illustrative factors) |
| 5.6 Social intelligence | feedback, accessibility services, Social page | done |
| 5.7 Governance intelligence | `apps/esg`, Governance page | done |
| 5.8 Economic intelligence | `apps/finance/calc.py`, Finance page | done |
| 5.9 Asset intelligence | assets, QR, maintenance, device push | done |
| 5.10 Decision intelligence | `apps/decisions/optimizer.py`, Decision Studio | done |
| 5.11 Project execution | `apps/delivery`, Projects page | done |
| 5.12 Impact measurement | `apps/impact`, Impact page | done |
| 5.13 AI assistant | `apps/assistant` | done (rules); provider optional, untested |
| 6.1 Campus Explorer | Explorer page + layers API | done |
| 6.2 Campus Care | `apps/care`, Care page, mobile Report/Work | done |
| 6.3 IITF Engage | `apps/engage`, Engage page, mobile Missions | done |
| 6.4 MissionGuard | `ServiceRequirement`, optimizer floors, MissionGuard page | done |
| 8 Research Lab | `apps/research`, Research page | done |
| 9 UI/UX | design system, inspection script | done; screen-reader testing pending |
| 10 Security | see ARCHITECTURE.md §Request path | done |
| 11 Testing | TEST_REPORT.md | done except device/Docker items |
| 12 Deployment and portfolio | DEPLOYMENT.md, README, screenshots | prepared |

## Next iterations

1. Device testing of the Flutter app; widget tests for its screens.
2. Execute Docker Compose and GitHub Actions; fix any environment differences.
3. Strict TypeScript pass and typed API client.
4. Real-bill OCR dataset (with consent) and field-template layouts per utility.
5. Notification delivery by e-mail/SMS through a configured provider.
6. Multi-campus groups: roll-up across organizations without exposing private cases.
