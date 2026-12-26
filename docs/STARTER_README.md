# IITF Campus — Evidence-aware institutional transformation

Research and engineering extension of SIH1372, a Smart India Hackathon 2023 higher-education ESG challenge from the Government of Jharkhand.

**Status (26 December 2026):** exploratory research on public campus energy audits, reproducible calculations, a proposed evaluation protocol and an application specification. Full application development has not started. No verified field impact or deployment is claimed.

## Question
How can an institution choose and verify environmentally, socially and economically responsible improvements within real constraints, while protecting the services and educational outcomes for which it exists?

## Research record

- [Product direction and proposed implementation](docs/PRODUCT_PLAN.md)
- [Research results and interpretation](docs/RESEARCH_SUMMARY.md)
- [Dataset and replication guide](research/README.txt)
- [Source register](research/references.csv)
- [13 selected public audit cases](research/inputs.csv)
- [Portfolio experiment](research/portfolio.csv) and [computed results](research/portfolios.csv)
- [Field evaluation materials](research/field_materials.html)

## Reproduce

Python 3.9+ (standard library for the primary calculation).

```bash
python research/reproduce.py
```

Optional independent portfolio formulation using NumPy and SciPy.

```bash
python -m pip install numpy scipy
python research/crosscheck.py
```

These are document-analysis and computational results. Original source figures, assumptions and source references are included. No institution has endorsed the new work.

## Next release

Build a persistent workflow covering site and service setup, evidence intake and validation, alternative appraisal, constrained planning, approval, delivery and measured results. Extend to the complete scope in the product plan. Independent validation and field adoption remain separate milestones.
