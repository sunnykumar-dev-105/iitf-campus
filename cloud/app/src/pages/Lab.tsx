import { useState } from 'react';
import { FlaskConical, Play } from 'lucide-react';
import { useData } from '../data/context';
import type { PlanInputs } from '../domain/planner';
import { Chip, Denied, PageHeader, Section, inr, num } from '../ui/ui';

type Repro = Awaited<ReturnType<typeof runResearch>>;
async function runResearch() {
  const m = await import('../research/research03');
  return m.reproduceAll();
}

interface CrossCase { name: string; objective: 'npv' | 'robust'; inputs: PlanInputs; reference_status: string; reference_ids?: string[]; reference_npv?: number; reference_npv_downside?: number }
interface CrossRow { name: string; reference: string; browser: string; ok: boolean; refScore: number | null; score: number | null; nodes: number; ms: number }

export default function Lab() {
  const { can } = useData();
  const [repro, setRepro] = useState<Repro | null>(null);
  const [rerr, setRerr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [cross, setCross] = useState<CrossRow[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [showFails, setShowFails] = useState(false);
  if (!can('research.run')) return <Denied what="The research lab is for researchers, facility managers and administrators." />;

  const reproduce = async () => {
    setRunning(true); setRerr(null);
    try { setRepro(await runResearch()); } catch (e) { setRerr(String((e as Error).message ?? e)); } finally { setRunning(false); }
  };
  const crossCheck = async () => {
    setRunning(true); setCross(null); setProgress(0);
    const [{ solve, evaluate }, fx] = await Promise.all([import('../domain/planner'), import('../domain/fixtures/reference_cases.json')]);
    const cases = (fx.default as { cases: CrossCase[] }).cases;
    const out: CrossRow[] = [];
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const r = solve(c.inputs, { objective: c.objective, timeLimitMs: 20000 });
      const score = (e: { npv: number; npv_downside: number }) => (c.objective === 'robust' ? Math.min(e.npv, e.npv_downside) : e.npv);
      let ok: boolean; let refScore: number | null = null;
      if (c.reference_status === 'INFEASIBLE') ok = r.status === 'infeasible';
      else { refScore = score(evaluate(c.inputs, c.reference_ids!)); ok = r.status === 'optimal' && Math.abs(score(r.evaluation!) - refScore) <= 1; }
      out.push({ name: c.name, reference: c.reference_status, browser: r.status, ok, refScore, score: r.evaluation ? score(r.evaluation) : null, nodes: r.nodes, ms: r.ms });
      if (i % 5 === 4) { setProgress(i + 1); await new Promise((res) => setTimeout(res, 0)); }
    }
    setCross(out); setRunning(false);
  };

  const okCells = repro?.checks.filter((c) => c.ok).length ?? 0;
  const tables = repro ? [...new Set(repro.checks.map((c) => c.table))] : [];
  return (
    <div className="fade-in">
      <PageHeader kicker="Research lab" title="Reproduce the evidence in this browser">
        The SIH1372 Research 03 fan-retrofit audit and portfolio study are re-computed here from the original input files and compared cell by cell with the committed results. The planner is checked against 120 cases solved by OR-Tools CP-SAT in the Python reference edition.
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Research 03 reproduction" aside={<button className="btn btn-primary btn-sm" disabled={running} onClick={reproduce}><Play className="size-4" aria-hidden />Run</button>}>
          {rerr && <p className="text-sm text-bad" role="alert">{rerr}</p>}
          {!repro ? <p className="text-sm text-muted">Runs the port of reproduce.py on inputs.csv and portfolio.csv (about a second).</p> : (
            <div className="space-y-3 text-sm">
              <p role="status"><Chip tone={okCells === repro.checks.length ? 'ok' : 'bad'}>{okCells} of {repro.checks.length} cells match</Chip> <span className="text-xs text-muted">in {repro.ms} ms</span></p>
              <table className="w-full text-xs"><thead><tr className="text-left text-muted"><th>Table</th><th className="text-right">Cells</th><th className="text-right">Differences</th></tr></thead><tbody>
                {tables.map((t) => { const rows = repro.checks.filter((c) => c.table === t); const bad = rows.filter((c) => !c.ok).length; return <tr key={t} className="border-t border-line"><td className="py-1">{t}.csv</td><td className="text-right num">{rows.length}</td><td className={`text-right num ${bad ? 'text-bad' : ''}`}>{bad}</td></tr>; })}
              </tbody></table>
              {okCells < repro.checks.length && <details open><summary>Differences (shown, never hidden)</summary><ul className="text-xs">{repro.checks.filter((c) => !c.ok).slice(0, 50).map((c, i) => <li key={i}>{c.table} {c.row} {c.field}: reference {c.reference}, computed {c.computed}</li>)}</ul></details>}
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Audit of printed paybacks">
                <table className="w-full min-w-[520px] text-xs num"><caption className="mb-1 text-left font-semibold">Printed vs recomputed payback (years)</caption>
                  <thead><tr className="text-left text-muted"><th>Case</th><th className="text-right">Printed</th><th className="text-right">Recomputed</th><th className="text-right">Gap</th><th className="text-right">10-yr NPV at 8%</th></tr></thead>
                  <tbody>{repro.audits.map((a) => <tr key={a.id} className="border-t border-line"><td className="py-1">{a.id}</td><td className="text-right">{num(a.printed_y, 2)}</td><td className="text-right">{num(a.calc_y, 2)}</td><td className={`text-right ${Math.abs(a.gap_pct) > 10 ? 'text-bad' : ''}`}>{num(a.gap_pct, 1)}%</td><td className="text-right">{inr(a.NPV10at8_INR)}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
          )}
        </Section>
        <Section title="Planner cross-check" aside={<button className="btn btn-primary btn-sm" disabled={running} onClick={crossCheck}><FlaskConical className="size-4" aria-hidden />Run 120 cases</button>}>
          {!cross ? <p className="text-sm text-muted" role="status">{running && progress ? `Solved ${progress} of 120…` : 'Solves each reference case with the browser branch-and-bound and compares status and objective (within ₹1, because CP-SAT works in paise).'}</p> : (
            <div className="space-y-2 text-sm">
              <p role="status"><Chip tone={cross.every((c) => c.ok) ? 'ok' : 'bad'}>{cross.filter((c) => c.ok).length} of {cross.length} agree</Chip> <span className="text-xs text-muted">{cross.filter((c) => c.reference === 'INFEASIBLE').length} infeasible cases · {num(cross.reduce((a, c) => a + c.ms, 0))} ms total</span></p>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showFails} onChange={(e) => setShowFails(e.target.checked)} />show only disagreements</label>
              <div className="max-h-80 overflow-auto" tabIndex={0} role="region" aria-label="Cross-check cases">
                <table className="w-full text-xs num"><thead><tr className="text-left text-muted"><th>Case</th><th>CP-SAT</th><th>Browser</th><th className="text-right">Objective</th><th className="text-right">Nodes</th></tr></thead>
                  <tbody>{cross.filter((c) => !showFails || !c.ok).map((c) => <tr key={c.name} className={`border-t border-line ${c.ok ? '' : 'text-bad'}`}><td className="py-1">{c.name}</td><td>{c.reference.toLowerCase()}</td><td>{c.browser}</td><td className="text-right">{c.score === null ? '—' : inr(c.score)}</td><td className="text-right">{num(c.nodes)}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
          )}
        </Section>
      </div>
      <p className="mt-4 text-xs text-muted">The Python/Django reference edition (OR-Tools CP-SAT) remains the authority for these methods. Nothing here is field-validated; the inputs are from the original student study.</p>
    </div>
  );
}
