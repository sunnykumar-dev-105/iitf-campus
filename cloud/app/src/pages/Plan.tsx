import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Calculator, Plus, Send } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import type { Candidate, Scenario } from '../data/types';
import { budgetSweep, diagnose, evaluate, solve, switchingPoint, annuityFactor, netBenefit, type PlanInputs, type SolveResult } from '../domain/planner';
import { fromDbSnapshot } from '../domain/snapshot';
import { Basis, Chip, Denied, Empty, ErrorState, Field, Loading, PageHeader, Section, Sheet, inr, num, when } from '../ui/ui';

interface Run { inputs: PlanInputs; hash: string; result: SolveResult; paybackFirst: ReturnType<typeof evaluate>; financialOnly: SolveResult; at: number }

/** "Shortest payback first" within the budget, ignoring protected services (the common rule of thumb). */
function paybackFirst(inputs: PlanInputs) {
  const sc = inputs.scenario;
  const order = [...inputs.options].map((o) => ({ o, net: netBenefit(o, sc.benefit_factor) })).sort((a, b) => (a.net > 0 ? a.o.capital / a.net : Infinity) - (b.net > 0 ? b.o.capital / b.net : Infinity));
  const chosen: string[] = []; let cap = 0; let staff = 0; const groups = new Set<string>();
  for (const { o, net } of order) {
    if (net <= 0) continue;
    if (sc.budget !== null && cap + o.capital > sc.budget) continue;
    if (sc.staff_hours !== null && staff + o.staff > sc.staff_hours) continue;
    if (o.group && groups.has(o.group)) continue;
    if (sc.max_projects !== null && chosen.length >= sc.max_projects) break;
    chosen.push(o.id); cap += o.capital; staff += o.staff; if (o.group) groups.add(o.group);
  }
  return evaluate(inputs, chosen);
}

export default function Plan() {
  const { backend, can } = useData();
  const scenarios = useTable('scenarios');
  const candidates = useTable('candidates');
  const services = useTable('service_requirements');
  const plans = useTable('plans');
  const names = useNames();
  const { run, busy } = useAction();
  const [scenarioId, setScenarioId] = useState('');
  const [runState, setRun] = useState<Run | null>(null);
  const [adding, setAdding] = useState(false);
  const [solving, setSolving] = useState(false);
  const scenario = scenarios.rows.find((s) => s.id === scenarioId) ?? scenarios.rows[0];

  if (!can('plan.create') && !can('plan.approve')) return <Denied what="The Decision Studio is for facility managers, administrators and researchers. Finance officers decide on submitted plans under Approvals." />;
  if (scenarios.loading || candidates.loading) return <Loading />;
  if (scenarios.error || candidates.error) return <ErrorState message={(scenarios.error || candidates.error)!} />;
  if (!scenario) return <Empty title="No scenarios yet">Create a scenario with a budget to start planning.</Empty>;

  const solveNow = async () => {
    setSolving(true);
    try {
      const snap = (await backend.rpc('planning_snapshot', { p_scenario: scenario.id })) as { inputs: unknown; hash: string };
      const inputs = backend.mode === 'cloud' ? fromDbSnapshot(snap.inputs as Record<string, unknown>) : (snap.inputs as PlanInputs);
      await new Promise((r) => setTimeout(r, 0));
      const result = solve(inputs, { timeLimitMs: 8000 });
      const financialOnly = solve({ ...inputs, rules: [] }, { timeLimitMs: 4000 });
      setRun({ inputs, hash: snap.hash, result, paybackFirst: paybackFirst(inputs), financialOnly, at: Date.now() });
    } catch (e) {
      setRun(null);
      throw e;
    } finally { setSolving(false); }
  };

  return (
    <div className="fade-in">
      <PageHeader kicker="Decision studio" title="Choose improvements that protect teaching, labs and access">
        Your browser finds the best package exactly; the server then re-checks every constraint and the NPV before anyone can approve it. All amounts in the demo are fictional.
      </PageHeader>
      <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
        <div className="space-y-4">
          <Section title="Scenario">
            <Field label="Scenario" htmlFor="sc"><select id="sc" className="input" value={scenario.id} onChange={(e) => { setScenarioId(e.target.value); setRun(null); }}>{scenarios.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <ScenarioEditor key={scenario.id} scenario={scenario} editable={can('plan.create')} onChanged={() => setRun(null)} />
          </Section>
          <Section title="Candidate measures" aside={can('plan.create') && <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Add</button>}>
            <CandidateList candidates={candidates.rows} services={services.rows.map((s) => ({ id: s.id, name: s.name }))} editable={can('plan.create')} onChanged={() => setRun(null)} />
          </Section>
        </div>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" disabled={solving || !can('plan.create')} onClick={() => run(solveNow)}><Calculator className="size-4" aria-hidden />{solving ? 'Solving…' : 'Find the best plan'}</button>
            {runState && <span className="text-xs text-muted">Solved on the server's input snapshot {runState.hash.slice(0, 10)}… at {new Date(runState.at).toLocaleTimeString('en-IN')}</span>}
          </div>
          {runState ? <Result run={runState} scenario={scenario} onSubmit={(r) => run(async () => {
            await backend.rpc('submit_plan', { p_scenario: scenario.id, p_selected: r.result.ids, p_inputs_hash: r.hash, p_solver: 'browser branch-and-bound v1', p_solver_status: r.result.status === 'optimal' ? 'optimal' : 'feasible', p_claimed_npv: r.result.evaluation!.npv });
            setRun(null);
          }, 'Submitted. The server re-checked the plan; a finance officer can now decide.')} busy={busy} canSubmit={can('plan.create')} />
            : <Empty title="No plan yet">Adjust the scenario or measures, then find the best plan. The result explains every choice and shows what protecting services costs.</Empty>}
          <Section title="Submitted plans">
            {plans.rows.length === 0 ? <p className="text-sm text-muted">None yet.</p> : (
              <ul className="divide-y divide-line text-sm">
                {plans.rows.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{scenarios.rows.find((s) => s.id === p.scenario_id)?.name} · {p.selected.length} measures · {inr(p.capital, { compact: true })} · NPV {inr(p.npv, { compact: true })}</span>
                    <span className="flex items-center gap-2 text-xs text-muted">{names(p.submitted_by)} · {when(p.created_at)}<Chip tone={p.status === 'approved' ? 'ok' : p.status === 'rejected' ? 'bad' : 'warn'}>{p.status}</Chip></span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a candidate measure"><CandidateForm services={services.rows.map((s) => ({ id: s.id, name: s.name, unit: s.unit }))} onDone={() => { setAdding(false); setRun(null); }} /></Sheet>
    </div>
  );
}

function ScenarioEditor({ scenario, editable, onChanged }: { scenario: Scenario; editable: boolean; onChanged: () => void }) {
  const { backend } = useData();
  const { run, busy } = useAction();
  const [s, setS] = useState({ budget: scenario.budget ?? 0, staff: scenario.staff_hours ?? 0, years: scenario.years, rate: Number(scenario.discount_rate) * 100, bf: Number(scenario.benefit_factor) * 100, rules: scenario.include_service_rules });
  const dirty = s.budget !== (scenario.budget ?? 0) || s.staff !== (scenario.staff_hours ?? 0) || s.years !== scenario.years || Math.abs(s.rate - Number(scenario.discount_rate) * 100) > 1e-9 || Math.abs(s.bf - Number(scenario.benefit_factor) * 100) > 1e-9 || s.rules !== scenario.include_service_rules;
  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      <Field label="Capital budget (₹)" htmlFor="s-b"><input id="s-b" type="number" min={0} step={10000} className="input num" disabled={!editable} value={s.budget} onChange={(e) => setS({ ...s, budget: Number(e.target.value) })} /></Field>
      <Field label="Staff hours" htmlFor="s-s"><input id="s-s" type="number" min={0} className="input num" disabled={!editable} value={s.staff} onChange={(e) => setS({ ...s, staff: Number(e.target.value) })} /></Field>
      <Field label="Years" htmlFor="s-y"><input id="s-y" type="number" min={1} max={60} className="input num" disabled={!editable} value={s.years} onChange={(e) => setS({ ...s, years: Number(e.target.value) })} /></Field>
      <Field label="Discount rate (%)" htmlFor="s-r"><input id="s-r" type="number" min={0} max={50} step={0.5} className="input num" disabled={!editable} value={s.rate} onChange={(e) => setS({ ...s, rate: Number(e.target.value) })} /></Field>
      <Field label="Benefits realised (%)" htmlFor="s-f" hint="Stress test: 75 means savings 25% lower than projected."><input id="s-f" type="number" min={0} max={500} step={5} className="input num" disabled={!editable} value={s.bf} onChange={(e) => setS({ ...s, bf: Number(e.target.value) })} /></Field>
      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" disabled={!editable} checked={s.rules} onChange={(e) => setS({ ...s, rules: e.target.checked })} />Enforce protected-service floors</label>
      {editable && dirty && <div className="col-span-2 flex justify-end"><button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(async () => {
        await backend.update('scenarios', scenario.id, { budget: s.budget, staff_hours: s.staff || null, years: s.years, discount_rate: s.rate / 100, benefit_factor: s.bf / 100, include_service_rules: s.rules });
        onChanged();
      }, 'Scenario saved.')}>Save scenario</button></div>}
    </div>
  );
}

function CandidateList({ candidates, services, editable, onChanged }: { candidates: Candidate[]; services: { id: string; name: string }[]; editable: boolean; onChanged: () => void }) {
  const { backend } = useData();
  const { run } = useAction();
  const svc = new Map(services.map((s) => [s.id, s.name]));
  return (
    <ul className="max-h-[520px] divide-y divide-line overflow-auto text-sm">
      {candidates.map((c) => (
        <li key={c.id} className="py-2">
          <div className="flex items-start justify-between gap-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={c.status === 'ready'} disabled={!editable} aria-label={`Include ${c.title} in planning`}
                onChange={(e) => run(async () => { await backend.update('candidates', c.id, { status: e.target.checked ? 'ready' : 'draft' }); onChanged(); })} />
              <span className={clsx(c.status !== 'ready' && 'text-muted line-through')}>{c.title}</span>
            </label>
            <span className="num shrink-0 text-xs text-muted">{inr(c.capital, { compact: true })}</span>
          </div>
          <div className="ml-6 mt-1 flex flex-wrap gap-1 text-[11px]">
            {c.annual_benefit > 0 && <Chip>{inr(c.annual_benefit)}/yr</Chip>}
            {Object.entries(c.service_effects).map(([k, v]) => <Chip key={k} tone={Number(v) < 0 ? 'bad' : 'ok'}>{Number(v) > 0 ? '+' : ''}{v} {svc.get(k) ?? 'service'}</Chip>)}
            {c.exclusive_group && <Chip tone="info">alternative: {c.exclusive_group}</Chip>}
            <Chip tone={c.evidence_status === 'estimated' ? 'warn' : 'neutral'}>{c.evidence_status}</Chip>
          </div>
        </li>
      ))}
    </ul>
  );
}

function CandidateForm({ services, onDone }: { services: { id: string; name: string; unit: string }[]; onDone: () => void }) {
  const { backend, identity } = useData();
  const { run, busy } = useAction();
  const [f, setF] = useState({ title: '', category: 'energy', capital: 0, benefit: 0, om: 0, downside: 75, staff: 0, group: '', service: '', effect: 0 });
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => {
      await backend.insert('candidates', { org_id: identity.orgId, site_id: null, title: f.title, category: f.category, exclusive_group: f.group, capital: f.capital, annual_benefit: f.benefit, annual_om: f.om,
        downside_factor: f.downside / 100, staff_hours: f.staff, kwh_year: 0, water_kl_year: 0, service_effects: f.service && f.effect ? { [f.service]: f.effect } : {}, depends_on: [], mandatory: false, evidence_status: 'estimated', status: 'ready' });
      onDone();
    }, 'Measure added.'); }}>
      <Field label="Title" htmlFor="c-t"><input id="c-t" className="input" required minLength={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category" htmlFor="c-c"><select id="c-c" className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['energy', 'water', 'accessibility', 'safety', 'teaching', 'waste', 'maintenance', 'other'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Capital cost (₹)" htmlFor="c-k"><input id="c-k" type="number" min={0} required className="input num" value={f.capital} onChange={(e) => setF({ ...f, capital: Number(e.target.value) })} /></Field>
        <Field label="Annual saving (₹)" htmlFor="c-b"><input id="c-b" type="number" min={0} className="input num" value={f.benefit} onChange={(e) => setF({ ...f, benefit: Number(e.target.value) })} /></Field>
        <Field label="Annual upkeep (₹)" htmlFor="c-o"><input id="c-o" type="number" min={0} className="input num" value={f.om} onChange={(e) => setF({ ...f, om: Number(e.target.value) })} /></Field>
        <Field label="Saving in a bad year (%)" htmlFor="c-d"><input id="c-d" type="number" min={0} max={100} className="input num" value={f.downside} onChange={(e) => setF({ ...f, downside: Number(e.target.value) })} /></Field>
        <Field label="Staff hours" htmlFor="c-s"><input id="c-s" type="number" min={0} className="input num" value={f.staff} onChange={(e) => setF({ ...f, staff: Number(e.target.value) })} /></Field>
        <Field label="Alternative group (optional)" htmlFor="c-g" hint="Measures in the same group are alternatives; at most one is chosen."><input id="c-g" className="input" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} /></Field>
        <Field label="Effect on a protected service" htmlFor="c-sv"><select id="c-sv" className="input" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}><option value="">None</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        {f.service && <Field label="Change (+ or −)" htmlFor="c-e"><input id="c-e" type="number" step="any" className="input num" value={f.effect} onChange={(e) => setF({ ...f, effect: Number(e.target.value) })} /></Field>}
      </div>
      <div className="flex justify-end"><button className="btn btn-primary" disabled={busy}>Add measure</button></div>
    </form>
  );
}

function Result({ run, scenario, onSubmit, busy, canSubmit }: { run: Run; scenario: Scenario; onSubmit: (r: Run) => void; busy: boolean; canSubmit: boolean }) {
  const { inputs, result } = run;
  const [sweep, setSweep] = useState<ReturnType<typeof budgetSweep> | null>(null);
  const [switches, setSwitches] = useState<Record<string, number | null> | null>(null);
  const opt = new Map(inputs.options.map((o) => [o.id, o]));
  const af = annuityFactor(inputs.scenario.rate, inputs.scenario.years);
  const diag = useMemo(() => (result.status === 'infeasible' ? diagnose(inputs) : null), [inputs, result.status]);

  if (result.status === 'infeasible' || result.status === 'stopped') {
    return (
      <Section title={result.status === 'infeasible' ? 'No plan satisfies every rule' : 'Search stopped before finding a plan'}>
        <p className="text-sm">{result.status === 'infeasible' ? 'The search covered every combination; none fits the budget while keeping every protected service at its floor.' : 'The time limit was reached. Nothing is claimed about whether a plan exists.'}</p>
        {diag && (
          <div className="mt-3 space-y-2 text-sm">
            {diag.minimumBudget !== null && scenario.budget !== null && <p className="rounded-lg bg-bad-soft p-3 text-bad">Protecting every service needs at least <b>{inr(diag.minimumBudget)}</b>. This scenario is short by <b>{inr(diag.minimumBudget - Number(scenario.budget))}</b>.</p>}
            <div className="font-semibold">Relaxing one rule at a time</div>
            <ul className="space-y-1">{diag.groups.map((g) => <li key={g.group} className="flex justify-between gap-2"><span>{g.label}</span><Chip tone={g.fixes ? 'warn' : 'neutral'}>{g.fixes ? 'lifting this would make a plan possible' : 'not enough on its own'}</Chip></li>)}</ul>
            <p className="text-xs text-muted">Lifting a protected-service rule means accepting that service falls below its floor. That is a decision for people, recorded with reasons — not something the planner does by itself.</p>
          </div>
        )}
      </Section>
    );
  }
  const e = result.evaluation!;
  const fin = run.financialOnly.evaluation;
  const finGaps = fin ? evaluate(inputs, fin.ids).failures.filter((x) => x.startsWith('protected')) : [];
  const pbGaps = run.paybackFirst.failures.filter((x) => x.startsWith('protected'));
  return (
    <div className="space-y-4">
      <Section title="Recommended plan" aside={<div className="flex gap-1">{result.status === 'optimal' ? <Chip tone="ok" title={`${num(result.nodes)} search nodes in ${result.ms} ms`}>optimal — search completed</Chip> : <Chip tone="warn">feasible — search stopped early, optimality not claimed</Chip>}<Basis kind="modelled" /></div>}>
        <div className="grid gap-3 sm:grid-cols-4">
          <div><div className="text-xs text-muted">Capital</div><div className="text-xl font-semibold num">{inr(e.capital, { compact: true })}</div><div className="text-xs text-muted">of {inr(inputs.scenario.budget, { compact: true })}</div></div>
          <div><div className="text-xs text-muted">NPV, {inputs.scenario.years} yr</div><div className="text-xl font-semibold num">{inr(e.npv, { compact: true })}</div></div>
          <div><div className="text-xs text-muted">NPV if savings fall short</div><div className="text-xl font-semibold num">{inr(e.npv_downside, { compact: true })}</div></div>
          <div><div className="text-xs text-muted">Staff hours</div><div className="text-xl font-semibold num">{e.staff}{inputs.scenario.staff_hours !== null && <span className="text-sm text-muted"> / {inputs.scenario.staff_hours}</span>}</div></div>
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Recommended measures"><table className="mt-4 w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="py-1">Measure</th><th className="text-right">Capital</th><th className="pl-3 text-right">Own NPV</th><th className="pl-3">Why it is in the plan</th></tr></thead>
          <tbody>
            {e.ids.map((id) => {
              const o = opt.get(id)!;
              const own = af * netBenefit(o, inputs.scenario.benefit_factor) - o.capital;
              const svc = Object.entries(o.service).filter(([, v]) => v > 0).map(([k]) => inputs.rules.find((r) => r.id === k)?.name).filter(Boolean);
              return <tr key={id} className="border-t border-line align-top"><td className="py-1.5 pr-2">{o.title}</td><td className="pl-2 text-right num">{inr(o.capital)}</td><td className={clsx('pl-3 text-right num', own < 0 && 'text-bad')}>{inr(own)}</td>
                <td className="pl-3 text-xs">{svc.length ? `Needed for: ${svc.join(', ')}` : o.mandatory ? 'Mandatory' : own > 0 ? 'Pays back within the horizon and fits the remaining budget' : 'Enables another chosen measure'}</td></tr>;
            })}
          </tbody>
        </table></div>
        {inputs.rules.length > 0 && (
          <div className="mt-4"><div className="mb-1 text-xs font-semibold text-muted">Protected services after this plan</div>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">{inputs.rules.map((r) => { const s = e.service[r.id]; return <li key={r.id} className="flex justify-between gap-2"><span>{r.name}</span><span className="num text-ok">{num(s.achieved)} ≥ {num(s.required)}</span></li>; })}</ul>
          </div>
        )}
        {canSubmit && <div className="mt-4 flex justify-end"><button className="btn btn-primary" disabled={busy} onClick={() => onSubmit(run)}><Send className="size-4" aria-hidden />Submit for approval</button></div>}
      </Section>
      <Section title="What protecting services costs">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Cost of protecting services"><table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-muted"><tr><th>Rule</th><th className="text-right">Capital</th><th className="text-right">NPV</th><th className="text-right">Bad-year NPV</th><th className="pl-3">Protected services</th></tr></thead>
          <tbody>
            <tr className="border-t border-line"><td className="py-1.5">Shortest payback first</td><td className="text-right num">{inr(run.paybackFirst.capital, { compact: true })}</td><td className="text-right num">{inr(run.paybackFirst.npv, { compact: true })}</td><td className="text-right num">{inr(run.paybackFirst.npv_downside, { compact: true })}</td><td className="pl-3">{pbGaps.length ? <Chip tone="bad">{pbGaps.length} below floor</Chip> : <Chip tone="ok">all met</Chip>}</td></tr>
            {fin && <tr className="border-t border-line"><td className="py-1.5">Best NPV, services ignored</td><td className="text-right num">{inr(fin.capital, { compact: true })}</td><td className="text-right num">{inr(fin.npv, { compact: true })}</td><td className="text-right num">{inr(fin.npv_downside, { compact: true })}</td><td className="pl-3">{finGaps.length ? <Chip tone="bad">{finGaps.length} below floor</Chip> : <Chip tone="ok">all met</Chip>}</td></tr>}
            <tr className="border-t border-line font-semibold"><td className="py-1.5">Recommended (services protected)</td><td className="text-right num">{inr(e.capital, { compact: true })}</td><td className="text-right num">{inr(e.npv, { compact: true })}</td><td className="text-right num">{inr(e.npv_downside, { compact: true })}</td><td className="pl-3"><Chip tone="ok">all met</Chip></td></tr>
          </tbody>
        </table></div>
        {fin && fin.npv > e.npv && <p className="mt-2 text-sm">Keeping every protected service costs <b>{inr(fin.npv - e.npv)}</b> of modelled NPV in this scenario.</p>}
      </Section>
      <Section title="How robust is it?">
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost btn-sm" onClick={() => setSweep(budgetSweep(inputs))}>Budget sweep</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setSwitches(Object.fromEntries(e.ids.map((id) => [id, switchingPoint(inputs, id)])))}>Switching points</button>
        </div>
        {sweep && <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Budget sweep"><table className="mt-3 w-full min-w-[420px] text-sm"><thead className="text-left text-xs text-muted"><tr><th>Budget</th><th>Result</th><th className="text-right">NPV</th><th className="pl-4">Same plan?</th></tr></thead><tbody>
          {sweep.map((s) => <tr key={s.factor} className="border-t border-line"><td className="py-1 num">{inr(s.budget, { compact: true })}</td><td>{s.status}</td><td className="text-right num">{inr(s.npv, { compact: true })}</td><td className="pl-4">{s.status === 'infeasible' ? '—' : s.ids.join() === e.ids.join() ? <Chip tone="ok">same</Chip> : <Chip tone="warn">changes</Chip>}</td></tr>)}
        </tbody></table></div>}
        {switches && <ul className="mt-3 space-y-1 text-sm">{Object.entries(switches).map(([id, v]) => <li key={id} className="flex justify-between gap-2"><span>{opt.get(id)!.title}</span><span className="num">{v === null ? 'stays in the plan even with no saving (needed for a protected service or another measure)' : v >= 1 ? 'chosen only at full projected saving' : `leaves the plan if its saving is below ${(v * 100).toFixed(1)}% of projection`}</span></li>)}</ul>}
        <p className="mt-2 text-xs text-muted">A switching point says which assumptions are worth verifying: if a measure's saving is close to its switching point, measure it before committing.</p>
      </Section>
    </div>
  );
}
