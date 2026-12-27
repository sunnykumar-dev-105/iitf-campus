import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useAction, useData, useNames, useTable } from '../data/context';
import type { Plan } from '../data/types';
import { Chip, Denied, Empty, Field, Loading, PageHeader, Section, inr, when } from '../ui/ui';

export default function Approvals() {
  const { can, identity, backend } = useData();
  const plans = useTable('plans');
  const budgets = useTable('budgets');
  const reservations = useTable('budget_reservations');
  const candidates = useTable('candidates');
  const scenarios = useTable('scenarios');
  const names = useNames();
  if (!can('plan.approve') && !can('budget.manage')) return <Denied what="Approvals are made by finance officers and administrators." />;
  if (plans.loading || budgets.loading) return <Loading />;
  const available = (id: string) => (budgets.rows.find((b) => b.id === id)?.amount ?? 0) - reservations.rows.filter((r) => r.budget_id === id).reduce((a, r) => a + Number(r.amount), 0);
  const pending = plans.rows.filter((p) => p.status === 'submitted');
  return (
    <div className="fade-in">
      <PageHeader kicker="Approvals" title="Decide on checked plans">
        Every plan here has been re-evaluated by the server: same inputs, every constraint satisfied, same NPV. Approving reserves the budget in one transaction; a plan whose inputs changed since submission is refused as stale.
      </PageHeader>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {budgets.rows.map((b) => (
          <div key={b.id} className="card p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">{b.name} · {b.fiscal_year}</div>
            <div className="mt-1 text-2xl font-semibold num">{inr(available(b.id), { compact: true })}</div>
            <div className="text-xs text-muted">available of {inr(b.amount, { compact: true })}</div>
          </div>
        ))}
      </div>
      {pending.length === 0 ? <Empty title="Nothing waiting">Plans submitted from the Decision Studio appear here.</Empty> : pending.map((p) => (
        <PlanDecision key={p.id} plan={p} mine={p.submitted_by === identity.userId} author={names(p.submitted_by)} scenario={scenarios.rows.find((s) => s.id === p.scenario_id)?.name ?? ''}
          titles={new Map(candidates.rows.map((c) => [c.id, c.title]))} budgets={budgets.rows.map((b) => ({ id: b.id, name: b.name, available: available(b.id) }))} backend={backend} canApprove={can('plan.approve')} />
      ))}
      <Section title="Decided" className="mt-4">
        <ul className="divide-y divide-line text-sm">
          {plans.rows.filter((p) => p.status !== 'submitted').map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{scenarios.rows.find((s) => s.id === p.scenario_id)?.name} · {inr(p.capital, { compact: true })}</span><span className="flex items-center gap-2 text-xs text-muted">{names(p.decided_by)} — “{p.decision_note}”<Chip tone={p.status === 'approved' ? 'ok' : 'bad'}>{p.status}</Chip></span></li>)}
        </ul>
      </Section>
    </div>
  );
}

function PlanDecision({ plan, mine, author, scenario, titles, budgets, backend, canApprove }: { plan: Plan; mine: boolean; author: string; scenario: string; titles: Map<string, string>; budgets: { id: string; name: string; available: number }[]; backend: ReturnType<typeof useData>['backend']; canApprove: boolean }) {
  const { run, busy } = useAction();
  const [note, setNote] = useState('');
  const [budget, setBudget] = useState(budgets[0]?.id ?? '');
  const fits = (budgets.find((b) => b.id === budget)?.available ?? 0) >= plan.capital;
  const checks = plan.checks as { optimality?: string; failures?: string[] };
  return (
    <Section title={`${scenario}: ${inr(plan.capital, { compact: true })}`} aside={<Chip tone="warn">awaiting decision</Chip>} className="mb-3">
      <div className="grid gap-4 md:grid-cols-[1fr_320px]">
        <div className="text-sm">
          <ul className="list-disc pl-5">{plan.selected.map((id) => <li key={id}>{titles.get(id) ?? id}</li>)}</ul>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div><dt className="text-muted">NPV (server-computed)</dt><dd className="num">{inr(plan.npv)}</dd></div>
            <div><dt className="text-muted">NPV if savings fall short</dt><dd className="num">{inr(plan.npv_downside)}</dd></div>
            <div><dt className="text-muted">Submitted by</dt><dd>{author} · {when(plan.created_at)}</dd></div>
            <div><dt className="text-muted">Solver</dt><dd>{plan.solver} ({plan.solver_status})</dd></div>
          </dl>
          <p className="mt-2 text-xs text-muted">Server check: all constraints satisfied ({(checks.failures ?? []).length} failures). Optimality: {checks.optimality}.</p>
        </div>
        <div className="space-y-2">
          {mine ? <p className="rounded-lg bg-amber-soft p-3 text-sm text-amber">You submitted this plan, so someone else must decide on it.</p> : !canApprove ? <p className="text-sm text-muted">Your role can see this plan but not decide on it.</p> : <>
            <Field label="Charge to budget" htmlFor={`b-${plan.id}`}><select id={`b-${plan.id}`} className="input" value={budget} onChange={(e) => setBudget(e.target.value)}>{budgets.map((b) => <option key={b.id} value={b.id}>{b.name} — {inr(b.available, { compact: true })} available</option>)}</select></Field>
            {!fits && <p className="text-xs text-bad">Not enough left in this budget. Approval will be refused.</p>}
            <Field label="Reason for your decision" htmlFor={`n-${plan.id}`}><textarea id={`n-${plan.id}`} className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex justify-end gap-2">
              <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => backend.rpc('decide_plan', { p_plan: plan.id, p_approve: false, p_budget: null, p_note: note }), 'Plan rejected.')}><X className="size-4" aria-hidden />Reject</button>
              <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('decide_plan', { p_plan: plan.id, p_approve: true, p_budget: budget, p_note: note }), 'Approved. Budget reserved and projects created.')}><Check className="size-4" aria-hidden />Approve and reserve</button>
            </div>
          </>}
        </div>
      </div>
    </Section>
  );
}
