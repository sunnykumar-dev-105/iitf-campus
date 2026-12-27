// Browser port of research/source/reproduce.py (SIH1372 Research 03), kept as close
// to the original as possible so its outputs can be compared row by row with the
// committed CSVs. Floating-point operations follow the original order.
import inputsCsv from '@research/inputs.csv?raw';
import portfolioCsv from '@research/portfolio.csv?raw';
import resultsCsv from '@research/results.csv?raw';
import portfoliosCsv from '@research/portfolios.csv?raw';
import challengeCsv from '@research/challenge.csv?raw';
import sensitivityCsv from '@research/sensitivity.csv?raw';

export type Row = Record<string, string>;

/** Minimal RFC 4180 CSV parser (quoted fields, embedded commas and newlines, BOM). */
export function parseCsv(text: string): Row[] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let field = '', row: string[] = [], q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

const num = (v: string) => (v === '' ? null : Number(v));

export interface AuditResult {
  id: string; printed_y: number; calc_y: number; gap_pct: number; table_kWh: number | null; table_gap_pct: number | null;
  direct_kWh: number | null; direct_y: number | null; min_effective_hours_y_7: number; min_INR_y_7: number;
  down25_y: number; up25_y: number; NPV10at8_INR: number; NPV10at8_down25_INR: number;
}

export function auditResults(inputs = parseCsv(inputsCsv)): AuditResult[] {
  return inputs.map((r) => {
    const [n, w, z, h, d, t, e, a, c, p, y] = ['fans', 'old_W', 'new_W', 'hours_period', 'use_factor', 'INR_per_kWh', 'kWh_period', 'INR_period', 'capital_INR', 'printed_payback', 'periods_per_year'].map((k) => num(r[k]));
    const py = p! / (r.pb_unit === 'm' ? 12 : 1);
    const pb = c! / (a! * y!);
    const kw = n! * (w! - z!) / 1000;
    const ek = h ? (r.table_kW_override ? Number(r.table_kW_override) * h : kw * h * d!) : null;
    const direct = h ? kw * h * d! : null;
    const eng = h ? c! / (direct! * t! * y!) : null;
    const ann = a! * y!;
    let npv = 0;
    for (let j = 1; j <= 10; j++) npv += ann / Math.pow(1.08, j);
    npv -= c!;
    return {
      id: r.id, printed_y: py, calc_y: pb, gap_pct: 100 * (pb / py - 1), table_kWh: ek, table_gap_pct: h ? 100 * (ek! / e! - 1) : null,
      direct_kWh: direct, direct_y: eng, min_effective_hours_y_7: c! / (7 * t! * kw), min_INR_y_7: c! / 7,
      down25_y: pb / 0.75, up25_y: pb / 1.25, NPV10at8_INR: npv, NPV10at8_down25_INR: (npv + c!) * 0.75 - c!,
    };
  });
}

export function screenStats(rows: AuditResult[], t: number) {
  return {
    screen_y: t, n: rows.length,
    printed: rows.filter((r) => r.printed_y <= t).length,
    base: rows.filter((r) => r.calc_y <= t).length,
    down25: rows.filter((r) => r.down25_y <= t).length,
    up25: rows.filter((r) => r.up25_y <= t).length,
    switch_down: rows.filter((r) => r.calc_y <= t && t < r.down25_y).length,
    switch_up: rows.filter((r) => r.up25_y <= t && t < r.calc_y).length,
  };
}

export interface Item { i: number; group: string; k: number; a: number; c: number }
export const portfolioItems = (): Item[] => parseCsv(portfolioCsv).map((r) => ({
  i: Number(r.item), group: r.type, k: Math.trunc(Number(r.kWh_year || 0)), a: Math.trunc(Number(r.INR_year)), c: Math.trunc(Number(r.cost_INR)),
}));

let PF = 0;
for (let j = 1; j <= 10; j++) PF += 1 / Math.pow(1.08, j);
export const pf = PF;

export interface PortfolioRow {
  limit_INR: number; max_items: number; include25: boolean; feasible: number; method: string;
  items: string; capital_INR: number; gross_INR_y: number; kWh_y_known: number; NPV_INR: number; case?: string;
}

/** Port of reproduce.py solve(limit, maximum, include25): exhaustive enumeration. */
export function solvePortfolio(opts: Item[], limit: number, maximum: number, include25: boolean): PortfolioRow[] {
  const pool = opts.filter((o) => (include25 || o.i !== 25) && o.c <= limit);
  const metrics = (items: Item[]) => {
    let cash = 0, cap = 0, kwh = 0;
    for (const o of items) cash += o.a;
    for (const o of items) cap += o.c;
    for (const o of items) kwh += o.k;
    return [cap, cash, kwh, pf * cash - cap] as const;
  };
  const greedy: Item[] = [];
  const sorted = [...pool].sort((x, y) => {
    const kx = x.a ? x.c / x.a : Infinity, ky = y.a ? y.c / y.a : Infinity;
    return kx - ky || x.i - y.i;
  });
  for (const o of sorted) if (greedy.length < maximum && metrics(greedy)[0] + o.c <= limit) greedy.push(o);
  const answers: Record<string, Item[]> = { payback_first: greedy };
  const order = ['payback_first'];
  let count = 0;
  const cols: [string, 1 | 2 | 3][] = [['gross', 1], ['energy', 2], ['NPV', 3]];
  const visit = (items: Item[]) => {
    count++;
    const m = metrics(items);
    for (const [name, col] of cols) {
      if (name === 'energy' && include25) continue;
      if (!(name in answers)) { answers[name] = items; order.push(name); continue; }
      const cur = metrics(answers[name]);
      if (m[col] > cur[col] || (m[col] === cur[col] && -m[0] > -cur[0])) answers[name] = items;
    }
  };
  const feasible = (start: number, items: Item[], left: number) => {
    visit(items);
    if (items.length >= maximum) return;
    for (let j = start; j < pool.length; j++) {
      const opt = pool[j];
      if (opt.c <= left) feasible(j + 1, [...items, opt], left - opt.c);
    }
  };
  feasible(0, [], limit);
  return order.map((method) => {
    const [cap, cash, kwh, value] = metrics(answers[method]);
    return {
      limit_INR: limit, max_items: maximum, include25, feasible: count, method,
      items: answers[method].map((o) => o.i).sort((x, y) => x - y).join(' '),
      capital_INR: cap, gross_INR_y: cash, kWh_y_known: kwh, NPV_INR: value,
    };
  });
}

export function portfoliosTable(): PortfolioRow[] {
  const opts = portfolioItems();
  const out: PortfolioRow[] = [];
  for (const b of [100000, 200000, 300000]) for (const m of [4, 24]) out.push(...solvePortfolio(opts, b, m, false));
  out.push(...solvePortfolio(opts, 200000, 4, true));
  return out;
}

export function challengeTable(): PortfolioRow[] {
  const opts0 = portfolioItems();
  const out: PortfolioRow[] = solvePortfolio(opts0, 166800, 4, false).map((r) => ({ ...r, case: 'matched budget' }));
  for (const factor of [0.75, 0.5, 0]) {
    const opts = opts0.map((o) => (o.i === 14 ? { ...o, k: o.k * factor, a: o.a * factor } : o));
    out.push(...solvePortfolio(opts, 200000, 4, false).map((r) => ({ ...r, case: `item14 x ${factor === 0 ? '0' : factor}` })));
  }
  return out;
}

export interface Comparison { table: string; row: string; field: string; reference: string; computed: string; ok: boolean }

/** Compare computed values with a committed CSV (values were rounded to 7 decimals there). */
export function compare(table: string, reference: Row[], computed: Record<string, unknown>[], key: (r: Row, i: number) => string): Comparison[] {
  const out: Comparison[] = [];
  reference.forEach((ref, i) => {
    const got = computed[i] ?? {};
    for (const field of Object.keys(ref)) {
      const rv = ref[field];
      const cv = (got as Record<string, unknown>)[field];
      let ok: boolean, shown: string;
      if (cv === null || cv === undefined) { ok = rv === ''; shown = ''; }
      else if (typeof cv === 'number') {
        const r = Number(rv);
        shown = String(Math.round(cv * 1e7) / 1e7);
        ok = rv !== '' && Math.abs(cv - r) <= 5e-7 * Math.max(1, Math.abs(r));
      } else if (typeof cv === 'boolean') { shown = cv ? 'True' : 'False'; ok = shown === rv; }
      else { shown = String(cv); ok = shown === rv; }
      out.push({ table, row: key(ref, i), field, reference: rv, computed: shown, ok });
    }
  });
  return out;
}

export function reproduceAll() {
  const t0 = performance.now();
  const audits = auditResults();
  const checks = [
    ...compare('results', parseCsv(resultsCsv), audits as unknown as Record<string, unknown>[], (r) => r.id),
    ...compare('sensitivity', parseCsv(sensitivityCsv), [3, 5, 7, 8, 10, 15, 20].map((t) => screenStats(audits, t)), (r) => `screen ${r.screen_y} y`),
    ...compare('portfolios', parseCsv(portfoliosCsv), portfoliosTable() as unknown as Record<string, unknown>[], (r) => `${r.limit_INR}/${r.max_items}/${r.include25}/${r.method}`),
    ...compare('challenge', parseCsv(challengeCsv), challengeTable() as unknown as Record<string, unknown>[], (r) => `${r.case}/${r.method}`),
  ];
  return { audits, checks, ms: Math.round(performance.now() - t0) };
}
