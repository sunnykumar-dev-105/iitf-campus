import { useState } from 'react';
import { useAction, useData, useNames, useTable } from '../data/context';
import type { Project, ProjectStatus } from '../data/types';
import { Gantt } from '../ui/charts';
import { Basis, Chip, Empty, Field, Loading, PageHeader, Section, Sheet, inr, type Tone } from '../ui/ui';

const TONE: Record<ProjectStatus, Tone> = { planned: 'neutral', in_progress: 'warn', completed: 'info', verified: 'ok', returned: 'bad' };
const BAR: Record<ProjectStatus, string> = { planned: 'bg-line', in_progress: 'bg-amber', completed: 'bg-forest-2', verified: 'bg-ok', returned: 'bg-bad' };

export default function Roadmap() {
  const projects = useTable('projects');
  const sites = useTable('sites');
  const names = useNames();
  const [open, setOpen] = useState<Project | null>(null);
  if (projects.loading) return <Loading />;
  const from = new Date(); from.setDate(1); from.setMonth(from.getMonth() - 1);
  const to = new Date(from); to.setMonth(to.getMonth() + 9);
  const site = new Map(sites.rows.map((s) => [s.id, s.name]));
  const totals = { budget: projects.rows.reduce((a, p) => a + Number(p.budget_amount), 0), verified: projects.rows.filter((p) => p.status === 'verified').length };
  return (
    <div className="fade-in">
      <PageHeader kicker="Transformation roadmap" title="Approved projects, from plan to verified result">
        Projects appear here when a plan is approved. Completion is recorded by the people doing the work; verification is by someone independent.
      </PageHeader>
      {projects.rows.length === 0 ? <Empty title="No approved projects yet">Approve a plan under Approvals to create its projects.</Empty> : <>
        <div className="mb-4 flex flex-wrap gap-2 text-sm"><Chip>{projects.rows.length} projects</Chip><Chip>{inr(totals.budget, { compact: true })} reserved</Chip><Chip tone="ok">{totals.verified} verified</Chip></div>
        <Section title="Timeline">
          <Gantt from={from} to={to} rows={projects.rows.map((p) => ({ id: p.id, label: p.title, start: p.start_on, end: p.due_on, status: p.status, tone: BAR[p.status] }))} />
        </Section>
        <Section title="Projects" className="mt-4">
          <ul className="divide-y divide-line text-sm">
            {projects.rows.map((p) => (
              <li key={p.id}><button className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:bg-paper-2" onClick={() => setOpen(p)}>
                <span>{p.title}<span className="ml-2 text-xs text-muted">{site.get(p.site_id ?? '') ?? ''}</span></span>
                <span className="flex items-center gap-2 text-xs"><span className="num text-muted">{inr(p.budget_amount, { compact: true })}</span><Chip tone={TONE[p.status]}>{p.status.replace('_', ' ')}</Chip></span>
              </button></li>
            ))}
          </ul>
        </Section>
      </>}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ''}>
        {open && <ProjectDetail project={projects.rows.find((p) => p.id === open.id) ?? open} names={names} />}
      </Sheet>
    </div>
  );
}

function ProjectDetail({ project, names }: { project: Project; names: (id: string | null) => string }) {
  const { backend, can, identity } = useData();
  const members = useTable('memberships');
  const { run, busy } = useAction();
  const [s, setS] = useState({ start: project.start_on ?? '', due: project.due_on ?? '', owner: project.owner ?? '' });
  const [note, setNote] = useState('');
  const canManage = can('project.manage') && ['planned', 'in_progress', 'returned'].includes(project.status);
  const canComplete = (can('project.complete') || can('project.manage') || project.owner === identity.userId) && ['in_progress', 'returned'].includes(project.status);
  const canVerify = can('project.verify') && project.status === 'completed' && ![project.completed_by, project.owner].includes(identity.userId);
  const p = project.projected as { annual_benefit?: number; kwh?: number };
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2"><Chip tone={TONE[project.status]}>{project.status.replace('_', ' ')}</Chip><Chip>{inr(project.budget_amount)}</Chip></div>
      <div className="rounded-lg bg-paper-2 p-3 text-xs"><div className="mb-1 flex items-center gap-2 font-semibold">Projected at approval <Basis kind="projection" /></div>
        {p.annual_benefit ? `${inr(p.annual_benefit)} a year` : 'No financial saving projected'}{p.kwh ? ` · ${p.kwh.toLocaleString('en-IN')} kWh a year` : ''}. Observed results are recorded separately and never overwrite this projection.</div>
      <dl className="grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted">Owner</dt><dd>{names(project.owner)}</dd></div><div><dt className="text-muted">Completed by</dt><dd>{names(project.completed_by)}</dd></div><div><dt className="text-muted">Verified by</dt><dd>{names(project.verified_by)}</dd></div></dl>
      {project.completion_note && <p><b>Completion:</b> {project.completion_note}</p>}
      {project.verification_note && <p><b>Verification:</b> {project.verification_note}</p>}
      {canManage && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Start" htmlFor="pj-s"><input id="pj-s" type="date" className="input" value={s.start} onChange={(e) => setS({ ...s, start: e.target.value })} /></Field>
          <Field label="Due" htmlFor="pj-d"><input id="pj-d" type="date" className="input" value={s.due} onChange={(e) => setS({ ...s, due: e.target.value })} /></Field>
          <Field label="Owner" htmlFor="pj-o"><select id="pj-o" className="input" value={s.owner} onChange={(e) => setS({ ...s, owner: e.target.value })}><option value="">—</option>{members.rows.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select></Field>
          <div className="flex gap-2 sm:col-span-3 sm:justify-end">
            <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => backend.rpc('update_project', { p_project: project.id, p_status: 'planned', p_start: s.start || null, p_due: s.due || null, p_owner: s.owner || null }), 'Schedule saved.')}>Save schedule</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('update_project', { p_project: project.id, p_status: 'in_progress', p_start: s.start || new Date().toISOString().slice(0, 10), p_due: s.due || null, p_owner: s.owner || null }), 'Work started.')}>Start work</button>
          </div>
        </div>
      )}
      {(canComplete || canVerify) && <Field label={canVerify ? 'What did you inspect?' : 'What was completed?'} htmlFor="pj-n"><textarea id="pj-n" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      <div className="flex justify-end gap-2">
        {canComplete && <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('complete_project', { p_project: project.id, p_note: note }), 'Marked complete. Waiting for verification.')}>Mark complete</button>}
        {canVerify && <><button className="btn btn-ghost" disabled={busy} onClick={() => run(() => backend.rpc('verify_project', { p_project: project.id, p_accept: false, p_note: note }), 'Returned for more work.')}>Return</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('verify_project', { p_project: project.id, p_accept: true, p_note: note }), 'Verified.')}>Verify</button></>}
        {can('project.verify') && project.status === 'completed' && !canVerify && <p className="text-xs text-amber">You completed or own this project, so someone else must verify it.</p>}
      </div>
    </div>
  );
}
