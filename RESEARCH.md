# Research — IITF Campus

## Background

SIH1372 (Smart India Hackathon 2023, Government of Jharkhand) asked for a higher-education ESG solution. The earlier team project explored campus ESG engagement (historical repository: *ESG / Harit Parisar*). This repository is an independent research extension. Its question:

> How can an institution choose and verify environmentally, socially and economically responsible improvements within real constraints, while protecting the services and educational outcomes for which it exists?

## Preserved source material

[`research/source`](research/source) holds SIH1372 Research 03 unchanged: 13 public campus fan-replacement audit cases (`inputs.csv`), the SCTCE executive-summary portfolio (`portfolio.csv`), reference outputs, the search log, references and field-study templates. `reproduce.py` regenerates the outputs byte-identically and `crosscheck.py` validates 32 optimum objectives with SciPy MILP (re-run on 26 Dec 2026).

## Experiments implemented in the Research Lab

| Experiment | Algorithm | Reference checks | Result |
|---|---|---|---|
| Reproduce 13 audit paybacks | Decimal recomputation of simple payback, 10-yr NPV at 8%, ±25% benefit sensitivity | 29 | 29/29 match. 6 of 13 pass a 7-year screen; 2 of those fail with 25% lower benefit; F10 resale threshold ₹354 per fan |
| SCTCE portfolio (₹2 lakh, 4 jobs) | CP-SAT vs shortest-payback-first | 4 | 4/4 match. 5,763 feasible combinations; optimum {1, 2, 14, 20}, NPV ₹11,40,410 vs ₹10,59,501 (+₹80,909 modelled) |
| Matched budget (₹1,66,800) | same | — | both methods choose {1, 2, 3, 17} (test) |
| Canteen-lighting switching point | bisection on realised share of item 14 | 2 | 2/2 match. Crossover at 62.49% of projected saving ≈ 414 h/yr |
| MissionGuard ₹10 lakh example (fictional) | CP-SAT with service floors | 4 | 4/4. Plan = access route + lab repair + water + lighting, ₹9.4 lakh; ₹7 lakh is infeasible with a ₹30,000 shortfall |
| OCR field accuracy (synthetic) | RapidOCR + rule-based extraction on generated fictional bills, 12 per level, seed 7 | — | Field accuracy: clean 97.2% (2 consumer-number errors, both flagged uncertain); slight rotation 100%; rotation + blur 100%; rotation + heavy noise + blur 100%. ≈1.7 s per document |
| Offline sync reliability (simulation) | queue protocol over a link with 30% failure (half lost requests, half lost acknowledgements), 500 records | — | Idempotent: 0 duplicates, 0 lost. Naive retry: 81 duplicate rows |
| Budget sweep | planner on the workspace's own candidates | — | live data; varies by workspace |

### How to read these results

- Reproductions confirm the **arithmetic and optimisation** given the transcribed inputs. They do not validate the original authors' assumptions (hours of use, tariffs, prices), which require second-reader verification against the source PDFs.
- The OCR experiment uses clean, computer-rendered fictional bills. It shows the pipeline works and that uncertain fields are flagged; it says **nothing** about accuracy on real, crumpled, multi-column utility bills. A consented, labelled real-bill dataset is needed.
- The sync experiment simulates the protocol; the API's idempotency is separately verified by integration tests.

## Hypotheses

| Hypothesis | Status |
|---|---|
| Under the same capital ceiling, NPV-optimal selection yields higher modelled NPV than shortest-payback-first | Supported on the SCTCE case (modelled, not observed) |
| Explicit service floors change which projects are funded and expose the cost of protection | Supported in the fictional worked example and sample workspace |
| An evidence-linked decision workflow improves appropriate actions compared with a competent checklist | **Untested** — requires the planned reviewer study |

## Planned evaluation (not yet conducted)

From the original research design: 12 reviewers in six matched pairs reviewing 12 fresh cases each, with independently prepared reference answers and blinded scoring; outcome measures are correct actions with valid reasons, unsupported approvals, needless deferrals, critical misses and time cost. A separate, permissioned site study would track delivery and measured outcomes. Field templates are in `research/source/field_materials.html`. No participant data exists in this repository.

## Methods in the product

- Finance: constant real annual benefits, end-of-year cash flows, capital at t = 0, Decimal arithmetic; payback reported as "none" when net benefit ≤ 0.
- Emissions: activity × factor, gross, Scope 1/2, no offsets; avoided emissions from projects are reported separately as projections.
- Impact: before/after change and, where a comparable area exists, difference-in-differences (assumes parallel trends); uncertainty recorded by the measurer.
- Anomalies: median/MAD robust z-score (> 3.5) on daily rates against the same site's history, plus overlap and unit checks.

## Limitations

Purposive sample of public audits; synthetic OCR documents; fictional sample workspace; illustrative emission factors; no field validation; no claim of novelty beyond the stated comparisons; no real savings or adoption claimed.
