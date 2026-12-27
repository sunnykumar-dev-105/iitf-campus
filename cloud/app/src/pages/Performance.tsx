import { useMemo, useState } from 'react';
import { useData, useTable } from '../data/context';
import type { Reading, Resource } from '../data/types';
import { FloorMeter, MonthlyBars } from '../ui/charts';
import { Basis, Chip, Empty, Loading, PageHeader, Section, Stat, inr, num } from '../ui/ui';
import { RESOURCE_LABEL } from './Evidence';

/** Illustrative grid factor; labelled as such everywhere it is used. Replace with a verified factor before reporting. */
const GRID_KG_PER_KWH = 0.71;

export default function Performance() {
  const { backend } = useData();
  const readings = useTable('readings');
  const issues = useTable('issue_board');
  const sites = useTable('sites');
  const services = useTable('service_requirements');
  const projects = useTable('projects');
  const [resource, setResource] = useState<Resource>('electricity_kwh');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const months = useMemo(() => monthly(readings.rows, resource, verifiedOnly), [readings.rows, resource, verifiedOnly]);
  if (readings.loading || issues.loading) return <Loading />;
  const used = readings.rows.filter((r) => r.resource === resource && r.status !== 'rejected');
  const total = used.reduce((a, r) => a + (r.value ?? 0), 0);
  const cost = used.reduce((a, r) => a + (r.cost_inr ?? 0), 0);
  const verifiedShare = used.length ? used.filter((r) => r.status === 'verified').length / used.length : 0;
  const missing = used.filter((r) => r.value === null).length;
  const closed = issues.rows.filter((i) => i.resolved_at);
  const onTime = closed.filter((i) => !i.due_at || Date.parse(i.resolved_at!) <= Date.parse(i.due_at)).length;
  const open = issues.rows.filter((i) => !['verified', 'closed'].includes(i.status));
  const teaching = sites.rows.filter((s) => ['classroom', 'lab', 'library'].includes(s.kind));
  const accessible = teaching.filter((s) => s.accessible).length;
  const projected = projects.rows.reduce((a, p) => a + Number((p.projected as { annual_benefit?: number }).annual_benefit ?? 0), 0);
  const projectedVerified = projects.rows.filter((p) => p.status === 'verified').reduce((a, p) => a + Number((p.projected as { annual_benefit?: number }).annual_benefit ?? 0), 0);
  return (
    <div className="fade-in">
      <PageHeader kicker="Performance" title="Environmental, social and economic performance">
        Every figure says what it is: measured from readings, verified by an independent check, or projected at approval. Missing months stay missing; they are never filled with zero.
        {backend.mode === 'demo' && ' All data in the demo campus is fictional.'}
      </PageHeader>
      <Section title="Resource use" aside={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label><span className="sr-only">Resource</span><select className="input !w-auto !py-1" value={resource} onChange={(e) => setResource(e.target.value as Resource)}>{(['electricity_kwh', 'water_kl', 'diesel_l', 'solar_kwh'] as Resource[]).map((r) => <option key={r} value={r}>{RESOURCE_LABEL[r]}</option>)}</select></label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />verified only</label>
        </div>}>
        {months.length === 0 ? <Empty title="No readings for this resource">Confirm bills or meter photos under Evidence.</Empty> : <>
          <div className="mb-3 grid gap-3 sm:grid-cols-4">
            <Stat label="Total recorded" value={num(total)} sub={RESOURCE_LABEL[resource]} />
            <Stat label="Billed cost" value={inr(cost, { compact: true })} sub="from confirmed bills" />
            <Stat label="Verified share" value={`${Math.round(verifiedShare * 100)}%`} sub="of readings" tone={verifiedShare < 0.5 ? 'warn' : 'ok'} />
            <Stat label="Missing" value={missing} sub="meter-months with no reading" tone={missing ? 'warn' : undefined} />
          </div>
          <MonthlyBars title={RESOURCE_LABEL[resource]} unit={RESOURCE_LABEL[resource]} points={months} />
          {resource === 'electricity_kwh' && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">≈ {num((total * GRID_KG_PER_KWH) / 1000, 1)} t CO₂ at {GRID_KG_PER_KWH} kg/kWh <Chip tone="warn">illustrative factor</Chip> Replace with the current published grid factor before using this in a report.</p>}
        </>}
      </Section>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Campus Care service">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Open" value={open.length} />
            <Stat label="Overdue" value={open.filter((i) => i.overdue).length} tone={open.some((i) => i.overdue) ? 'bad' : 'ok'} />
            <Stat label="On time" value={closed.length ? `${Math.round((onTime / closed.length) * 100)}%` : '—'} sub={`${closed.length} resolved`} />
          </div>
          <p className="mt-2 text-xs text-muted">Target times depend on priority (urgent 4 hours, high 24 hours, normal 3 days, low 7 days). Only independently verified repairs count as done.</p>
        </Section>
        <Section title="Access and essential services">
          <p className="mb-2 text-sm">{accessible} of {teaching.length} teaching spaces have step-free access <Basis kind="measured" /></p>
          <ul className="space-y-3">
            {services.rows.map((s) => (
              <li key={s.id}>
                <div className="flex justify-between text-sm"><span>{s.name}</span><span className="num text-xs text-muted">{num(s.current_value ?? s.baseline)} / floor {num(s.floor)} {s.unit}</span></div>
                <FloorMeter label={s.name} value={Number(s.current_value ?? s.baseline ?? 0)} floor={Number(s.floor)} max={Math.max(Number(s.floor) * 1.5, Number(s.baseline ?? 0))} />
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Economic results of approved projects">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Projected savings" value={inr(projected, { compact: true })} sub={<span className="inline-flex items-center gap-1">a year, all projects <Basis kind="projection" /></span>} />
            <Stat label="From verified projects" value={inr(projectedVerified, { compact: true })} sub={<span className="inline-flex items-center gap-1">projection only <Basis kind="projection" /></span>} />
          </div>
          <p className="mt-2 text-xs text-muted">Observed savings need several months of verified readings after completion. This page does not yet compute before-and-after savings, so none are claimed.</p>
        </Section>
      </div>
    </div>
  );
}

function monthly(rows: Reading[], resource: Resource, verifiedOnly: boolean) {
  const by = new Map<string, { sum: number; any: boolean; missing: boolean }>();
  for (const r of rows) {
    if (r.resource !== resource || r.status === 'rejected' || (verifiedOnly && r.status !== 'verified')) continue;
    const k = r.period_start.slice(0, 7);
    const m = by.get(k) ?? { sum: 0, any: false, missing: false };
    if (r.value === null) m.missing = true; else { m.sum += Number(r.value); m.any = true; }
    by.set(k, m);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([k, m]) => ({
    label: new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' }),
    value: m.any ? Math.round(m.sum) : null,
    note: m.missing && m.any ? 'some meters missing' : undefined,
  }));
}
